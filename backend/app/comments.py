from datetime import timedelta
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Request, Response
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import joinedload

from .catalog import contains, paginate
from .db import upsert_insert
from .dependencies import Admin, CurrentUser, DB
from .errors import APIError
from .models import Album, Comment, CommentLike, CommentReport, Track, User, utc_timestamp, utcnow
from .schemas import CommentCreate, Page, PageSize, QueryText, ReportCreate, ReportUpdate
from .security import rate_limit

router = APIRouter(tags=["comments"])
Sort = Literal["latest", "hot"]
TARGETS = {"track": Track, "album": Album}


def check_target(db, user, kind, target_id, *, lock=False):
    model = TARGETS[kind]
    query = select(model.id).where(model.id == target_id)
    if model is Track and user.role != "admin":
        query = query.where(Track.status == "published")
    if lock:
        # Target IDs are polymorphic. Prevent deletion between validation and INSERT.
        query = query.with_for_update(read=True)
    if db.scalar(query) is None:
        raise APIError(404, "评论对象不存在")


def visible_comment(db, user, comment_id):
    comment = db.get(Comment, comment_id, with_for_update=True)
    if comment is None:
        raise APIError(404, "评论不存在")
    check_target(db, user, comment.target_type, comment.target_id)
    return comment


def author(user):
    return {"id": user.id, "nickname": user.nickname, "role": user.role}


def summary(comment):
    return {
        "id": comment.id, "target_type": comment.target_type, "target_id": comment.target_id,
        "parent_id": comment.parent_id, "content": comment.content, "user": author(comment.user),
        "created_at": utc_timestamp(comment.created_at),
    }


def target_titles(db, comments):
    titles = {}
    for kind, model in TARGETS.items():
        ids = {c.target_id for c in comments if c.target_type == kind}
        if ids:
            for key, title in db.execute(select(model.id, model.title).where(model.id.in_(ids))):
                titles[kind, key] = title
    return titles


def comment_items(db, rows, user_id, *, admin_list=False):
    if not rows:
        return []
    ids = [row.id for row in rows]
    if admin_list:
        titles = target_titles(db, rows)
        counts = dict(db.execute(select(Comment.parent_id, func.count()).where(
            Comment.parent_id.in_(ids)
        ).group_by(Comment.parent_id)).all())
        replies = []
    else:
        replies = db.scalars(select(Comment).options(joinedload(Comment.user)).where(
            Comment.parent_id.in_(ids)
        ).order_by(Comment.created_at, Comment.id)).all()

    likes = {
        key: (count, bool(mine)) for key, count, mine in db.execute(
            select(CommentLike.comment_id, func.count(), func.count().filter(CommentLike.user_id == user_id))
            .where(CommentLike.comment_id.in_(ids + [r.id for r in replies])).group_by(CommentLike.comment_id)
        )
    }

    def item(c):
        count, mine = likes.get(c.id, (0, False))
        data = {
            **summary(c), "reply_to_nickname": c.reply_to_nickname,
            "like_count": count, "liked_by_me": mine, "replies": [], "reply_count": 0,
        }
        if admin_list:
            data.update(target_title=titles.get((c.target_type, c.target_id)), reply_count=counts.get(c.id, 0))
        return data

    items = {row.id: item(row) for row in rows}
    for reply in replies:
        parent = items[reply.parent_id]
        parent["replies"].append(item(reply))
        parent["reply_count"] += 1
    return list(items.values())


def thread_page(db, user, kind, target_id, page, page_size, sort):
    check_target(db, user, kind, target_id)
    query = select(Comment).options(joinedload(Comment.user)).where(
        Comment.target_type == kind, Comment.target_id == target_id, Comment.parent_id.is_(None)
    )
    if sort == "hot":
        likes = select(func.count()).select_from(CommentLike).where(CommentLike.comment_id == Comment.id)
        query = query.order_by(likes.scalar_subquery().desc())
    query = query.order_by(Comment.created_at.desc(), Comment.id)
    return paginate(db, query, page, page_size, lambda rows: comment_items(db, rows, user.id))


def post_comment(db, user, request, kind, target_id, body):
    check_target(db, user, kind, target_id, lock=True)
    comment = Comment(target_type=kind, target_id=target_id, content=body.content, user=user, created_at=utcnow())
    if body.parent_id:
        parent = db.get(Comment, body.parent_id, with_for_update={"read": True})
        if not parent or (parent.target_type, parent.target_id) != (kind, target_id):
            raise APIError(400, "父评论不存在或不属于该评论区")
        # A reply must follow its addressee even when both requests share a clock tick.
        comment.created_at = max(comment.created_at, parent.created_at + timedelta(microseconds=1))
        comment.parent_id = parent.parent_id or parent.id
        if parent.parent_id:
            # Existing M1 nicknames can be longer than the 64-character reply snapshot.
            comment.reply_to_nickname = parent.user.nickname[:64]
    rate_limit(request.app.state.cache, "comment", str(user.id), 10)
    db.add(comment)
    db.flush()
    result = {**summary(comment), "reply_to_nickname": comment.reply_to_nickname,
              "like_count": 0, "liked_by_me": False, "reply_count": 0, "replies": []}
    db.commit()
    return result


@router.get("/tracks/{track_id}/comments")
def track_comments(track_id: UUID, db: DB, user: CurrentUser, page: Annotated[Page, Query()] = 1,
                   page_size: Annotated[PageSize, Query()] = 20, sort: Sort = "latest"):
    return thread_page(db, user, "track", track_id, page, page_size, sort)


@router.post("/tracks/{track_id}/comments", status_code=201)
def post_track_comment(track_id: UUID, body: CommentCreate, request: Request, db: DB, user: CurrentUser):
    return post_comment(db, user, request, "track", track_id, body)


@router.get("/albums/{album_id}/comments")
def album_comments(album_id: UUID, db: DB, user: CurrentUser, page: Annotated[Page, Query()] = 1,
                   page_size: Annotated[PageSize, Query()] = 20, sort: Sort = "latest"):
    return thread_page(db, user, "album", album_id, page, page_size, sort)


@router.post("/albums/{album_id}/comments", status_code=201)
def post_album_comment(album_id: UUID, body: CommentCreate, request: Request, db: DB, user: CurrentUser):
    return post_comment(db, user, request, "album", album_id, body)


def set_like(db, user, comment_id, liked):
    visible_comment(db, user, comment_id)
    if liked:
        db.execute(upsert_insert(db, CommentLike).values(
            comment_id=comment_id, user_id=user.id
        ).on_conflict_do_nothing())
    else:
        db.execute(delete(CommentLike).where(CommentLike.comment_id == comment_id, CommentLike.user_id == user.id))
    count = db.scalar(select(func.count()).select_from(CommentLike).where(CommentLike.comment_id == comment_id))
    db.commit()
    return {"like_count": count, "liked_by_me": liked}


@router.post("/comments/{comment_id}/like")
def like(comment_id: UUID, db: DB, user: CurrentUser):
    return set_like(db, user, comment_id, True)


@router.delete("/comments/{comment_id}/like")
def unlike(comment_id: UUID, db: DB, user: CurrentUser):
    return set_like(db, user, comment_id, False)


@router.delete("/comments/{comment_id}", status_code=204)
def delete_comment(comment_id: UUID, db: DB, user: CurrentUser):
    comment = visible_comment(db, user, comment_id)
    if comment.user_id != user.id and user.role != "admin":
        raise APIError(403, "仅作者或管理员可删除评论")
    db.delete(comment)
    db.commit()
    return Response(status_code=204)


def report_data(report):
    return {
        "id": report.id, "comment_id": report.comment_id, "reason": report.reason,
        "status": report.status, "created_at": utc_timestamp(report.created_at),
    }


@router.post("/comments/{comment_id}/report", status_code=201)
def report_comment(comment_id: UUID, body: ReportCreate, db: DB, user: CurrentUser):
    visible_comment(db, user, comment_id)
    # A partial unique index also protects concurrent duplicate submissions.
    report = CommentReport(comment_id=comment_id, reporter_id=user.id, reason=body.reason)
    db.add(report)
    db.commit()
    return report_data(report)


@router.get("/admin/comments")
def admin_comments(
    db: DB, admin: Admin, page: Annotated[Page, Query()] = 1, page_size: Annotated[PageSize, Query()] = 20,
    target_type: Literal["track", "album"] | None = None, q: Annotated[QueryText | None, Query()] = None,
):
    query = select(Comment).options(joinedload(Comment.user)).order_by(Comment.created_at.desc(), Comment.id)
    if target_type:
        query = query.where(Comment.target_type == target_type)
    if q and q.strip():
        term = q.strip()
        query = query.where(or_(
            contains(Comment.content, term), Comment.user.has(contains(User.nickname, term)),
            *((Comment.target_type == kind) & Comment.target_id.in_(
                select(model.id).where(contains(model.title, term))
            ) for kind, model in TARGETS.items()),
        ))
    return paginate(db, query, page, page_size, lambda rows: comment_items(db, rows, admin.id, admin_list=True))


def report_query():
    return select(CommentReport).options(
        joinedload(CommentReport.reporter), joinedload(CommentReport.comment).joinedload(Comment.user)
    )


def report_items(db, reports):
    titles = target_titles(db, [r.comment for r in reports if r.comment])
    items = []
    for report in reports:
        c = report.comment
        items.append({
            **report_data(report), "reporter": author(report.reporter),
            "comment": {**summary(c), "target_title": titles.get((c.target_type, c.target_id))} if c else None,
            "resolved_at": utc_timestamp(report.resolved_at), "resolved_by": report.resolved_by,
        })
    return items


@router.get("/admin/reports")
def reports(
    db: DB, _admin: Admin, page: Annotated[Page, Query()] = 1, page_size: Annotated[PageSize, Query()] = 20,
    status: Literal["pending", "resolved", "dismissed", "all"] = "pending",
):
    query = report_query().order_by(CommentReport.created_at.desc(), CommentReport.id)
    if status != "all":
        query = query.where(CommentReport.status == status)
    return paginate(db, query, page, page_size, lambda rows: report_items(db, rows))


@router.patch("/admin/reports/{report_id}")
def resolve_report(report_id: UUID, body: ReportUpdate, db: DB, admin: Admin):
    report = db.get(CommentReport, report_id)
    if report is None:
        raise APIError(404, "举报不存在")
    now = utcnow()
    if body.delete_comment and report.comment_id:
        comment = db.get(Comment, report.comment_id, with_for_update=True)
        if comment:
            # Resolve the entire removed thread before SET NULL severs its audit links.
            removed = select(Comment.id).where(or_(Comment.id == comment.id, Comment.parent_id == comment.id))
            db.execute(update(CommentReport).where(
                CommentReport.comment_id.in_(removed), CommentReport.status == "pending",
                CommentReport.id != report.id,
            ).values(status="resolved", resolved_by=admin.id, resolved_at=now))
            db.delete(comment)
    report.status = body.status
    report.resolved_at = now
    report.resolved_by = admin.id
    db.flush()
    query = report_query().where(CommentReport.id == report_id).execution_options(populate_existing=True)
    result = report_items(db, [db.scalar(query)])[0]
    db.commit()
    return result
