from typing import Annotated, Literal

from fastapi import APIRouter, Query
from sqlalchemy import and_, delete, func, select

from .auth import locked_user
from .catalog import rating_totals, summarize_tracks, track_matches, track_query
from .dependencies import CurrentUser, DB, active_user
from .errors import APIError
from .models import Track, UserTierConfig, UserTierEntry, utc_timestamp, utcnow
from .schemas import Category, Page, PageSize, QueryText, TierBoardUpdate

router = APIRouter(tags=["rankings"])
DEFAULT_TIERS = [
    {"tier_index": i, "label": label, "color": color}
    for i, (label, color) in enumerate(zip("SABCD", ("#F5B041", "#7AA2F7", "#4ADE80", "#A78BFA", "#9CA8C7")))
]


def board_data(config, entries):
    tiers = config.tiers_json if config else DEFAULT_TIERS
    count = len(tiers)
    return {
        "tier_count": count,
        "tiers": [{**tier, "raw_score": count - tier["tier_index"]} for tier in tiers],
        "entries": [
            {
                "track_id": entry.track_id, "tier_index": entry.tier_index, "position": entry.position,
                "raw_score": entry.raw_score, "normalized_score": float(entry.normalized_score),
                "updated_at": utc_timestamp(entry.updated_at),
            }
            for entry in entries
        ],
        "updated_at": utc_timestamp(config.updated_at) if config else None,
    }


@router.get("/tier-list/me")
def my_board(db: DB, user: CurrentUser):
    config = db.get(UserTierConfig, user.id)
    if config is None:
        return board_data(None, [])
    entries = db.scalars(select(UserTierEntry).join(Track).where(
        UserTierEntry.user_id == user.id, Track.status == "published"
    ).order_by(UserTierEntry.tier_index, UserTierEntry.position, UserTierEntry.track_id))
    return board_data(config, entries)


@router.put("/tier-list/me")
def save_board(body: TierBoardUpdate, db: DB, user: CurrentUser):
    # Serialize replacements even before this user's first board exists.
    active_user(locked_user(db, user.id))
    ids = [entry.track_id for entry in body.entries]
    if ids:
        published = db.scalars(select(Track.id).where(
            Track.id.in_(ids), Track.status == "published"
        ).order_by(Track.id).with_for_update(read=True)).all()
        if len(published) != len(ids):
            raise APIError(400, "梯度表仅允许已上架曲目")

    now = utcnow()
    config = db.get(UserTierConfig, user.id) or UserTierConfig(user_id=user.id)
    config.tier_count = body.tier_count
    config.tiers_json = [t.model_dump() for t in sorted(body.tiers, key=lambda t: t.tier_index)]
    config.updated_at = now
    db.add(config)
    db.execute(delete(UserTierEntry).where(UserTierEntry.user_id == user.id))
    for entry in body.entries:
        raw = body.tier_count - entry.tier_index
        db.add(UserTierEntry(
            user_id=user.id, **entry.model_dump(), raw_score=raw,
            normalized_score=round(raw / body.tier_count * 10, 2), updated_at=now,
        ))
    db.flush()
    result = my_board(db, user)
    db.commit()
    return result


@router.get("/rankings/tracks")
def rankings(
    db: DB, user: CurrentUser, page: Annotated[Page, Query()] = 1,
    page_size: Annotated[PageSize, Query()] = 30, category: Category | None = None,
    sort: Literal["score_desc", "score_asc", "count_desc"] = "score_desc",
    min_ratings: Annotated[int, Query(ge=0)] = 1, q: Annotated[QueryText | None, Query()] = None,
):
    totals = rating_totals().subquery()
    avg = totals.c.avg_score
    count = func.coalesce(totals.c.rating_count, 0)
    query = track_query().outerjoin(totals, totals.c.track_id == Track.id).where(
        Track.status == "published", count >= min_ratings
    )
    if category:
        query = query.where(Track.category == category)
    if q and q.strip():
        query = query.where(track_matches(q.strip()))
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    order = {
        "score_desc": (avg.desc().nulls_last(), count.desc()),
        "score_asc": (avg.asc().nulls_last(), count.desc()),
        "count_desc": (count.desc(), avg.desc().nulls_last()),
    }
    offset = (page - 1) * page_size
    query = query.add_columns(avg, count, UserTierEntry).outerjoin(UserTierEntry, and_(
        UserTierEntry.track_id == Track.id, UserTierEntry.user_id == user.id,
    )).order_by(*order[sort], Track.created_at.desc(), Track.id)
    rows = db.execute(query.offset(offset).limit(page_size)).all()
    ratings = {t.id: (float(score) if score is not None else None, n) for t, score, n, _ in rows}
    summaries = summarize_tracks(db, [row[0] for row in rows], user.id, ratings=ratings)
    config = db.get(UserTierConfig, user.id)
    labels = {t["tier_index"]: t["label"] for t in config.tiers_json} if config else {}
    items = []
    for rank, (summary, row) in enumerate(zip(summaries, rows), start=offset + 1):
        track, _, _, mine = row
        score, n = ratings[track.id]
        items.append({
            "rank": rank, "track": summary, "avg_score": score, "rating_count": n,
            "my_tier_label": labels.get(mine.tier_index) if mine else None,
            "my_raw_score": mine.raw_score if mine else None,
            "my_tier_count": config.tier_count if mine and config else None,
            "my_normalized_score": float(mine.normalized_score) if mine else None,
        })
    return {"items": items, "total": total, "page": page, "page_size": page_size}
