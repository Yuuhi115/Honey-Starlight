import secrets
from datetime import timedelta
from pathlib import Path
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import TypeAdapter, ValidationError
from sqlalchemy import delete, func, or_, select, update

from . import mailer
from .auth import locked_user
from .catalog import (
    active_ratings, contains, find_track, get_album_summary, list_albums, paginate, summarize_tracks,
    track_matches, track_query,
)
from .db import upsert_insert
from .dependencies import Admin, AppSettings, DB, require_admin
from .errors import APIError
from .media import (
    AUDIO_LIMIT, COVER_LIMIT, IMAGE_DIRECTORIES, commit_storage, media_stage, save_audio, save_cover, uploaded_form,
)
from .models import (
    Album, Comment, CommentReport, InviteCode, SmtpConfig, Track, TrackAlias, User, UserTierEntry, utc_timestamp, utcnow,
)
from .schemas import (
    AlbumCreate, AlbumUpdate, AliasUpdate, Category, Duration, InviteCreate, Page, PageSize,
    QueryText, SmtpConfigResponse, SmtpConfigUpdate, SmtpTest, StatusUpdate, TrackCreate, TrackUpdate, UserProfile,
)
from .security import revoke_refresh

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin)])


def update_fields(item, body):
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(item, field, value)


def check_album(db: DB, album_id: UUID | None):
    if album_id is not None and db.get(Album, album_id) is None:
        raise APIError(404, "专辑不存在")


def lock_album(db: DB, album_id: UUID):
    album = db.scalar(select(Album).where(Album.id == album_id).with_for_update())
    if album is None:
        raise APIError(404, "专辑不存在")
    return album


def with_aliases(track: Track, aliases):
    track.aliases = [TrackAlias(**alias.model_dump()) for alias in aliases]


@router.get("/tracks")
def admin_tracks(
    db: DB, admin: Admin, page: Annotated[Page, Query()] = 1,
    page_size: Annotated[PageSize, Query()] = 30, status: Literal["draft", "published", "all"] = "all",
    category: Category | None = None, q: Annotated[QueryText | None, Query()] = None,
):
    statement = track_query().order_by(Track.created_at.desc(), Track.id)
    if status != "all":
        statement = statement.where(Track.status == status)
    if category:
        statement = statement.where(Track.category == category)
    if q and q.strip():
        statement = statement.where(track_matches(q.strip()))
    return paginate(db, statement, page, page_size, lambda rows: summarize_tracks(db, rows, admin.id))


@router.post("/tracks", status_code=201)
def create_track(body: TrackCreate, db: DB, admin: Admin):
    check_album(db, body.album_id)
    track = Track(**body.model_dump(exclude_unset=True, exclude={"aliases"}))
    with_aliases(track, body.aliases)
    db.add(track)
    db.commit()
    return summarize_tracks(db, [track], admin.id)[0]


@router.patch("/tracks/{track_id}")
def update_track(track_id: UUID, body: TrackUpdate, db: DB, admin: Admin):
    track = find_track(db, track_id, published=False, lock=True)
    if "album_id" in body.model_fields_set:
        check_album(db, body.album_id)
    update_fields(track, body)
    db.commit()
    return summarize_tracks(db, [track], admin.id)[0]


def exclusive_covers(db: DB, item: Album | Track):
    paths = []
    for path in (item.cover_thumb_path, item.cover_full_path):
        if not path:
            continue
        shared = False
        for model in (Album, Track):
            query = select(model.id).where(or_(model.cover_thumb_path == path, model.cover_full_path == path))
            if isinstance(item, model):
                query = query.where(model.id != item.id)
            if db.scalar(query.limit(1)) is not None:
                shared = True
                break
        if not shared:
            paths.append(path)
    return paths


@router.delete("/tracks/{track_id}", status_code=204)
def delete_track(track_id: UUID, db: DB, settings: AppSettings):
    track = find_track(db, track_id, published=False, lock=True)
    removed = [track.audio_path, *exclusive_covers(db, track)]
    db.execute(delete(Comment).where(Comment.target_type == "track", Comment.target_id == track_id))
    db.delete(track)
    with media_stage(settings) as stage:
        commit_storage(db, settings, Path(stage), {}, removed)
    return Response(status_code=204)


@router.put("/tracks/{track_id}/aliases")
def replace_aliases(track_id: UUID, body: AliasUpdate, db: DB, admin: Admin):
    track = find_track(db, track_id, published=False, lock=True)
    with_aliases(track, body.aliases)
    track.updated_at = utcnow()
    db.commit()
    return summarize_tracks(db, [track], admin.id)[0]


def upload_schema(*, audio=False):
    properties = {"file": {"type": "string", "format": "binary"}}
    if audio:
        properties["duration_sec"] = {"type": "integer", "minimum": 0}
    return {"requestBody": {"required": True, "content": {"multipart/form-data": {
        "schema": {"type": "object", "properties": properties, "required": ["file"]}
    }}}}


def attach_audio(db, admin, settings, track_id, stage, staged, metadata):
    track = find_track(db, track_id, published=False, lock=True)
    old = track.audio_path
    target = f"audio/{track.id}{staged.suffix}"
    track.audio_path = target
    for field, value in metadata.items():
        setattr(track, field, value)
    track.updated_at = utcnow()
    commit_storage(db, settings, stage, {target: staged}, [old])
    return summarize_tracks(db, [track], admin.id)[0]


@router.post("/tracks/{track_id}/audio", openapi_extra=upload_schema(audio=True))
async def upload_audio(track_id: UUID, request: Request, db: DB, admin: Admin, settings: AppSettings):
    with media_stage(settings) as directory:
        stage = Path(directory)
        incoming = stage / "audio.part"
        with incoming.open("w+b") as target:
            async with uploaded_form(request, AUDIO_LIMIT, audio_target=target) as (file, form):
                try:
                    duration = TypeAdapter(Duration | None).validate_python(form.get("duration_sec"))
                except ValidationError as exc:
                    raise APIError(400, "duration_sec 必须为非负整数") from exc
        staged, metadata = await run_in_threadpool(save_audio, incoming, file.filename, duration)
        return await run_in_threadpool(attach_audio, db, admin, settings, track_id, stage, staged, metadata)


def attach_cover(db, admin, settings, item_id, stage, thumb, full, *, album=False):
    if album:
        item = lock_album(db, item_id)
    else:
        item = find_track(db, item_id, published=False, lock=True)
    old = exclusive_covers(db, item)
    item.cover_thumb_path = f"covers/{thumb.name}"
    item.cover_full_path = f"covers/{full.name}"
    item.updated_at = utcnow()
    commit_storage(db, settings, stage, {item.cover_thumb_path: thumb, item.cover_full_path: full}, old)
    if album:
        return get_album_summary(db, item.id, published=False)
    return summarize_tracks(db, [item], admin.id)[0]


async def upload_cover(request, db, admin, settings, item_id, *, album=False):
    async with uploaded_form(request, COVER_LIMIT) as (file, _form):
        with media_stage(settings) as directory:
            stage = Path(directory)
            thumb, full = await run_in_threadpool(save_cover, file, stage)
            return await run_in_threadpool(attach_cover, db, admin, settings, item_id, stage, thumb, full, album=album)


@router.post("/tracks/{track_id}/cover", openapi_extra=upload_schema())
async def upload_track_cover(track_id: UUID, request: Request, db: DB, admin: Admin, settings: AppSettings):
    return await upload_cover(request, db, admin, settings, track_id)


@router.get("/albums")
def admin_albums(db: DB):
    items = list_albums(db, published=False)
    return {"items": items, "total": len(items)}


@router.post("/albums", status_code=201)
def create_album(body: AlbumCreate, db: DB):
    album = Album(**body.model_dump(exclude_unset=True))
    db.add(album)
    db.commit()
    return get_album_summary(db, album.id, published=False)


@router.patch("/albums/{album_id}")
def update_album(album_id: UUID, body: AlbumUpdate, db: DB):
    album = lock_album(db, album_id)
    update_fields(album, body)
    if "release_date" in body.model_fields_set and album.release_type == "live":
        db.execute(update(Track).where(
            Track.album_id == album.id,
            or_(Track.release_type == "stream_cut", Track.category == "live"),
        ).values(release_date=album.release_date, updated_at=utcnow()))
    db.commit()
    return get_album_summary(db, album.id, published=False)


@router.delete("/albums/{album_id}", status_code=204)
def delete_album(album_id: UUID, db: DB, settings: AppSettings):
    album = lock_album(db, album_id)
    removed = exclusive_covers(db, album)
    db.execute(delete(Comment).where(Comment.target_type == "album", Comment.target_id == album_id))
    db.delete(album)
    with media_stage(settings) as stage:
        commit_storage(db, settings, Path(stage), {}, removed)
    return Response(status_code=204)


@router.post("/albums/{album_id}/cover", openapi_extra=upload_schema())
async def upload_album_cover(album_id: UUID, request: Request, db: DB, admin: Admin, settings: AppSettings):
    return await upload_cover(request, db, admin, settings, album_id, album=True)


def invite_data(invite: InviteCode):
    return {
        "id": invite.id, "code": invite.code, "max_uses": invite.max_uses, "used_count": invite.used_count,
        "expires_at": utc_timestamp(invite.expires_at), "is_active": invite.is_active, "note": invite.note,
        "created_by": invite.created_by, "created_at": utc_timestamp(invite.created_at),
    }


@router.get("/invites")
def invites(db: DB):
    items = db.scalars(select(InviteCode).order_by(InviteCode.created_at.desc(), InviteCode.id))
    return {"items": [invite_data(item) for item in items]}


@router.post("/invites", status_code=201)
def create_invites(body: InviteCreate, db: DB, admin: Admin):
    expiry = None if body.expires_in_days is None else utcnow() + timedelta(days=body.expires_in_days)
    items = [
        InviteCode(code=f"HACHI-{secrets.token_hex(8).upper()}", max_uses=body.max_uses,
                   expires_at=expiry, note=body.note, created_by=admin.id)
        for _ in range(body.count)
    ]
    db.add_all(items)
    db.commit()
    return {"items": [invite_data(item) for item in items]}


@router.delete("/invites/{invite_id}", status_code=204)
def disable_invite(invite_id: UUID, db: DB):
    invite = db.get(InviteCode, invite_id)
    if invite is None:
        raise APIError(404, "邀请码不存在")
    invite.is_active = False
    db.commit()
    return Response(status_code=204)


@router.get("/users")
def users(
    db: DB, page: Annotated[Page, Query()] = 1, page_size: Annotated[PageSize, Query()] = 30,
    q: Annotated[QueryText | None, Query()] = None,
):
    statement = select(User).order_by(User.created_at.desc(), User.id)
    if q and q.strip():
        statement = statement.where(or_(contains(User.email, q.strip()), contains(User.nickname, q.strip())))
    return paginate(db, statement, page, page_size, lambda rows: [UserProfile.model_validate(row) for row in rows])


@router.patch("/users/{user_id}/status", response_model=UserProfile)
def update_status(user_id: UUID, body: StatusUpdate, request: Request, db: DB, admin: Admin):
    if user_id == admin.id and body.status == "banned":
        raise APIError(403, "不能封禁自己的账号")
    user = locked_user(db, user_id)
    if user is None:
        raise APIError(404, "用户不存在")
    user.status = body.status
    if body.status == "banned":
        revoke_refresh(request.app.state.cache, user.id)
    db.commit()
    return user


def smtp_response(config: SmtpConfig | None, settings: AppSettings) -> SmtpConfigResponse:
    if config is None:
        return SmtpConfigResponse()
    return SmtpConfigResponse(
        enabled=config.enabled, host=config.host, port=config.port, security=config.security,
        username=config.username, has_password=bool(config.password_encrypted),
        from_name=config.from_name, from_email=config.from_email,
        is_ready=mailer.smtp_ready(config, settings), updated_at=config.updated_at,
    )


@router.get("/config/smtp", response_model=SmtpConfigResponse)
def get_smtp(db: DB, settings: AppSettings):
    return smtp_response(db.get(SmtpConfig, 1), settings)


@router.put("/config/smtp", response_model=SmtpConfigResponse)
def put_smtp(body: SmtpConfigUpdate, db: DB, settings: AppSettings):
    db.execute(upsert_insert(db, SmtpConfig).values(id=1).on_conflict_do_nothing(index_elements=[SmtpConfig.id]))
    config = db.get(SmtpConfig, 1, with_for_update=True)
    for name, value in body.model_dump(exclude_unset=True, exclude={"password", "clear_password"}).items():
        setattr(config, name, value)
    if body.clear_password:
        config.password_encrypted = None
        config.enabled = False
    elif body.password and body.password.get_secret_value().strip():
        config.password_encrypted = mailer.encrypt_smtp_password(settings, body.password.get_secret_value())
    if config.enabled and not mailer.smtp_ready(config, settings):
        raise APIError(400, "请检查 SMTP 主机、端口、登录账号和发件邮箱，并填写有效授权码")
    db.commit()
    return smtp_response(config, settings)


def send_smtp_test(body: SmtpTest, db: DB, settings: AppSettings):
    config = db.get(SmtpConfig, 1)
    if not mailer.smtp_ready(config, settings):
        raise APIError(400, "请先保存完整的 SMTP 配置和有效授权码")
    db.close()
    mailer.send_email(config, settings, body.to_email)
    return {"ok": True, "message": f"测试邮件已发送至 {body.to_email}"}


@router.post("/config/smtp/test")
async def test_smtp(body: SmtpTest, db: DB, settings: AppSettings):
    return await run_in_threadpool(send_smtp_test, body, db, settings)


def disk_bytes(directory: Path):
    size = 0
    for path in directory.rglob("*"):
        try:
            if not path.is_symlink() and path.is_file():
                size += path.stat().st_size
        except FileNotFoundError:
            continue
    return size


@router.get("/system/stats")
def system_stats(db: DB, settings: AppSettings):
    counts = dict(db.execute(select(Track.status, func.count()).group_by(Track.status)).all())
    root = settings.storage_root
    ratings = db.execute(active_ratings(
        func.count(UserTierEntry.track_id.distinct()).label("rated_track_count"),
        func.count().label("total_rating_entries"),
        func.count(UserTierEntry.user_id.distinct()).label("active_rater_count"),
    )).mappings().one()
    return {
        **ratings,
        "comment_count": db.scalar(select(func.count()).select_from(Comment)),
        "pending_report_count": db.scalar(select(func.count()).select_from(CommentReport).where(
            CommentReport.status == "pending"
        )),
        "track_count": sum(counts.values()),
        "draft_track_count": counts.get("draft", 0),
        "published_track_count": counts.get("published", 0),
        "album_count": db.scalar(select(func.count()).select_from(Album)),
        "user_count": db.scalar(select(func.count()).select_from(User)),
        "audio_bytes": disk_bytes(root / "audio"),
        "image_bytes": sum(disk_bytes(root / directory) for directory in IMAGE_DIRECTORIES),
    }
