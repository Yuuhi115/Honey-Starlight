from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import lazyload, selectinload

from .dependencies import CurrentUser, DB
from .errors import APIError
from .media import asset_url
from .models import Album, Comment, Favorite, Track, TrackAlias, User, UserTierEntry, utc_timestamp
from .schemas import Category, Page, PageSize, QueryText, ReleaseType, Vocal

router = APIRouter(tags=["library"])


def contains(column, keyword):
    return column.icontains(keyword, autoescape=True)


def track_matches(q: str):
    return or_(
        contains(Track.title, q),
        contains(Track.original_artist, q),
        Track.aliases.any(contains(TrackAlias.alias, q)),
        Track.album.has(contains(Album.title, q)),
    )


def paginate(db: DB, statement, page: int, page_size: int, serialize):
    total = db.scalar(select(func.count()).select_from(statement.order_by(None).subquery()))
    rows = db.scalars(statement.limit(page_size).offset((page - 1) * page_size)).all()
    return {"items": serialize(rows), "total": total, "page": page, "page_size": page_size}


def cover_urls(item):
    return {
        "cover_thumb_url": asset_url(item.cover_thumb_path),
        "cover_full_url": asset_url(item.cover_full_path),
    }


def active_ratings(*columns):
    return (select(*columns).select_from(UserTierEntry)
            .join(User, User.id == UserTierEntry.user_id)
            .join(Track, Track.id == UserTierEntry.track_id)
            .where(User.status == "active", Track.status == "published"))


def rating_totals():
    # Average whole hundredths so SQLite floating-point storage cannot skew half-cent ties.
    hundredths = func.round(UserTierEntry.normalized_score * 100, 0)
    average = func.round(func.avg(hundredths), 0) / 100.0
    return active_ratings(
        UserTierEntry.track_id,
        average.label("avg_score"),
        func.count().label("rating_count"),
    ).group_by(UserTierEntry.track_id)


def track_summary(track: Track, favorited: bool, ratings, comment_count: int):
    return {
        "id": track.id,
        "title": track.title,
        "artist": track.artist,
        "album_id": track.album_id,
        "album_title": track.album.title if track.album else None,
        "release_date": track.release_date,
        "release_type": track.release_type,
        "category": track.category,
        "vocal": track.vocal,
        "original_artist": track.original_artist,
        "duration_sec": track.duration_sec,
        "disc_no": track.disc_no,
        "track_no": track.track_no,
        "audio_mime": track.audio_mime,
        "audio_size_bytes": track.audio_size_bytes,
        "audio_sha256": track.audio_sha256,
        **cover_urls(track),
        "lyrics_supported": track.lyrics_supported,
        "has_lyrics": track.has_lyrics and track.lyrics_supported,
        "is_favorited": favorited,
        "community_avg_score": ratings[0],
        "community_rating_count": ratings[1],
        "comment_count": comment_count,
        "status": track.status,
        "source_url": track.source_url,
        "notes": track.notes,
        "aliases": [{"id": alias.id, "alias": alias.alias, "lang": alias.lang} for alias in track.aliases],
        "created_at": utc_timestamp(track.created_at),
    }


def summarize_tracks(db: DB, tracks, user_id: UUID, *, ratings=None):
    if not tracks:
        return []
    ids = [track.id for track in tracks]
    favorites = set(db.scalars(select(Favorite.track_id).where(
        Favorite.user_id == user_id, Favorite.track_id.in_(ids)
    )))
    comments = dict(db.execute(select(Comment.target_id, func.count()).where(
        Comment.target_type == "track", Comment.target_id.in_(ids)
    ).group_by(Comment.target_id)).all())
    if ratings is None:
        query = rating_totals().where(UserTierEntry.track_id.in_(ids))
        ratings = {key: (float(avg), count) for key, avg, count in db.execute(query)}
    return [
        track_summary(track, track.id in favorites, ratings.get(track.id, (None, 0)), comments.get(track.id, 0))
        for track in tracks
    ]


def track_query():
    return select(Track).options(selectinload(Track.aliases))


def find_track(db: DB, track_id: UUID, *, published=True, lock=False):
    statement = track_query().where(Track.id == track_id)
    if published:
        statement = statement.where(Track.status == "published")
    if lock:
        statement = statement.options(lazyload(Track.album)).with_for_update()
    track = db.scalar(statement)
    if track is None:
        raise APIError(404, "曲目不存在")
    return track


def album_query(published: bool):
    count = select(func.count(Track.id)).where(Track.album_id == Album.id)
    if published:
        count = count.where(Track.status == "published")
    return select(Album, count.scalar_subquery().label("track_count"))


def album_summary(album: Album, track_count: int):
    return {
        "id": album.id,
        "title": album.title,
        "release_date": album.release_date,
        "release_type": album.release_type,
        "description": album.description,
        **cover_urls(album),
        "track_count": track_count,
    }


def get_album_summary(db: DB, album_id: UUID, *, published: bool):
    row = db.execute(album_query(published).where(Album.id == album_id)).one_or_none()
    if row is None:
        raise APIError(404, "专辑不存在")
    return album_summary(*row)


def list_albums(db: DB, *, published: bool, q: str | None = None, limit: int | None = None):
    statement = album_query(published).order_by(Album.release_date.desc().nulls_last(), Album.title, Album.id)
    if published:
        statement = statement.where(select(Track.id).where(
            Track.album_id == Album.id, Track.status == "published"
        ).exists())
    if q:
        statement = statement.where(contains(Album.title, q))
    return [album_summary(*row) for row in db.execute(statement.limit(limit))]


def list_original_artists(db: DB, q: str | None = None, limit: int | None = None):
    count = func.count(Track.id)
    trimmed_artist = func.trim(Track.original_artist)
    statement = select(Track.original_artist, count).where(
        Track.status == "published",
        Track.category != "original",
        Track.original_artist.is_not(None),
        trimmed_artist != "",
        func.lower(trimmed_artist) != "hachi",
    )
    if q:
        statement = statement.where(contains(Track.original_artist, q))
    statement = statement.group_by(Track.original_artist).order_by(
        count.desc(), Track.original_artist
    ).limit(limit)
    return [{"name": name, "track_count": total} for name, total in db.execute(statement)]


@router.get("/tracks")
def tracks(
    db: DB, user: CurrentUser, page: Annotated[Page, Query()] = 1,
    page_size: Annotated[PageSize, Query()] = 20, category: Category | None = None,
    release_type: ReleaseType | None = None, vocal: Vocal | None = None, album_id: UUID | None = None,
    original_artist: Annotated[QueryText | None, Query()] = None, favorited_only: bool = False,
    sort: Literal["newest", "release_date", "title"] = "newest",
    q: Annotated[QueryText | None, Query()] = None,
):
    statement = track_query().where(Track.status == "published")
    for field, value in (
        (Track.category, category), (Track.release_type, release_type), (Track.vocal, vocal),
        (Track.album_id, album_id), (Track.original_artist, original_artist),
    ):
        if value is not None:
            statement = statement.where(field == value)
    if favorited_only:
        statement = statement.join(Favorite).where(Favorite.user_id == user.id)
    if q and q.strip():
        statement = statement.where(track_matches(q.strip()))
    order = {
        "newest": Track.created_at.desc(),
        "release_date": Track.release_date.desc().nulls_last(),
        "title": func.lower(Track.title),
    }
    statement = statement.order_by(order[sort], Track.id)
    return paginate(db, statement, page, page_size, lambda rows: summarize_tracks(db, rows, user.id))


@router.get("/tracks/{track_id}")
def track_detail(track_id: UUID, db: DB, user: CurrentUser):
    track = find_track(db, track_id)
    return summarize_tracks(db, [track], user.id)[0]


@router.get("/albums")
def albums(db: DB, _user: CurrentUser):
    items = list_albums(db, published=True)
    return {"items": items, "total": len(items)}


@router.get("/albums/{album_id}")
def album_detail(album_id: UUID, db: DB, user: CurrentUser):
    album = get_album_summary(db, album_id, published=True)
    tracks = db.scalars(track_query().where(
        Track.album_id == album_id, Track.status == "published"
    ).order_by(Track.disc_no, Track.track_no.nulls_last(), Track.title, Track.id)).all()
    count = db.scalar(select(func.count()).select_from(Comment).where(
        Comment.target_type == "album", Comment.target_id == album_id
    ))
    return {"album": album, "tracks": summarize_tracks(db, tracks, user.id), "comment_count": count}


@router.get("/original-artists")
def original_artists(db: DB, _user: CurrentUser):
    return {"items": list_original_artists(db)}


@router.get("/search")
def search(
    db: DB, user: CurrentUser, q: Annotated[QueryText, Query()],
    limit: Annotated[int, Query(ge=1, le=200)] = 20,
):
    q = q.strip()
    if not q:
        return {"tracks": [], "albums": [], "original_artists": []}
    tracks = db.scalars(track_query().where(
        Track.status == "published", track_matches(q)
    ).order_by(func.lower(Track.title), Track.id).limit(limit)).all()
    return {
        "tracks": summarize_tracks(db, tracks, user.id),
        "albums": list_albums(db, published=True, q=q, limit=limit),
        "original_artists": list_original_artists(db, q, limit),
    }
