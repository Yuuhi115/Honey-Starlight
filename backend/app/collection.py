from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Response
from sqlalchemy import delete, func, select

from .catalog import find_track, paginate, summarize_tracks, track_query
from .db import upsert_insert
from .dependencies import CurrentUser, DB
from .errors import APIError
from .models import Favorite, Playlist, PlaylistTrack, PlayHistory, Track, utc_timestamp, utcnow
from .schemas import Page, PageSize, Play, PlaylistCreate, PlaylistTracks, PlaylistUpdate

router = APIRouter(tags=["collection"])


@router.get("/favorites")
def favorites(
    db: DB, user: CurrentUser, page: Annotated[Page, Query()] = 1,
    page_size: Annotated[PageSize, Query()] = 20,
):
    statement = track_query().join(Favorite).where(
        Favorite.user_id == user.id, Track.status == "published"
    ).order_by(Favorite.created_at.desc(), Track.id)
    return paginate(db, statement, page, page_size, lambda rows: summarize_tracks(db, rows, user.id))


@router.post("/favorites/{track_id}", status_code=204)
def add_favorite(track_id: UUID, db: DB, user: CurrentUser):
    find_track(db, track_id)
    db.execute(upsert_insert(db, Favorite).values(user_id=user.id, track_id=track_id)
               .on_conflict_do_nothing(index_elements=[Favorite.user_id, Favorite.track_id]))
    db.commit()
    return Response(status_code=204)


@router.delete("/favorites/{track_id}", status_code=204)
def remove_favorite(track_id: UUID, db: DB, user: CurrentUser):
    db.execute(delete(Favorite).where(Favorite.user_id == user.id, Favorite.track_id == track_id))
    db.commit()
    return Response(status_code=204)


def playlist_data(playlist: Playlist, track_count: int):
    return {
        "id": playlist.id, "user_id": playlist.user_id, "name": playlist.name,
        "description": playlist.description, "track_count": track_count,
        "created_at": utc_timestamp(playlist.created_at), "updated_at": utc_timestamp(playlist.updated_at),
    }


def playlist_track_count(playlist_id):
    return select(func.count(PlaylistTrack.track_id)).join(Track).where(
        PlaylistTrack.playlist_id == playlist_id, Track.status == "published"
    )


def owned_playlist(db: DB, playlist_id: UUID, user_id: UUID, *, lock=False):
    statement = select(Playlist).where(Playlist.id == playlist_id, Playlist.user_id == user_id)
    if lock:
        statement = statement.with_for_update()
    playlist = db.scalar(statement)
    if playlist is None:
        raise APIError(404, "歌单不存在")
    return playlist


@router.get("/playlists")
def playlists(db: DB, user: CurrentUser):
    counts = playlist_track_count(Playlist.id).scalar_subquery()
    statement = select(Playlist, counts).where(Playlist.user_id == user.id).order_by(
        Playlist.updated_at.desc(), Playlist.id
    )
    return {"items": [playlist_data(*row) for row in db.execute(statement)]}


@router.post("/playlists", status_code=201)
def create_playlist(body: PlaylistCreate, db: DB, user: CurrentUser):
    playlist = Playlist(user_id=user.id, **body.model_dump())
    db.add(playlist)
    db.commit()
    return playlist_data(playlist, 0)


def playlist_details(db: DB, playlist: Playlist, user_id: UUID):
    tracks = db.scalars(track_query().join(PlaylistTrack).where(
        PlaylistTrack.playlist_id == playlist.id, Track.status == "published"
    ).order_by(PlaylistTrack.position, Track.id)).all()
    return {**playlist_data(playlist, len(tracks)), "tracks": summarize_tracks(db, tracks, user_id)}


@router.get("/playlists/{playlist_id}")
def playlist_detail(playlist_id: UUID, db: DB, user: CurrentUser):
    return playlist_details(db, owned_playlist(db, playlist_id, user.id), user.id)


@router.patch("/playlists/{playlist_id}")
def update_playlist(playlist_id: UUID, body: PlaylistUpdate, db: DB, user: CurrentUser):
    playlist = owned_playlist(db, playlist_id, user.id, lock=True)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(playlist, field, value)
    db.commit()
    return playlist_data(playlist, db.scalar(playlist_track_count(playlist.id)))


@router.delete("/playlists/{playlist_id}", status_code=204)
def delete_playlist(playlist_id: UUID, db: DB, user: CurrentUser):
    db.delete(owned_playlist(db, playlist_id, user.id, lock=True))
    db.commit()
    return Response(status_code=204)


@router.post("/playlists/{playlist_id}/tracks")
def add_playlist_tracks(playlist_id: UUID, body: PlaylistTracks, db: DB, user: CurrentUser):
    playlist = owned_playlist(db, playlist_id, user.id, lock=True)
    ids = list(dict.fromkeys(body.track_ids))
    published = set(db.scalars(select(Track.id).where(Track.status == "published", Track.id.in_(ids))))
    if published != set(ids):
        raise APIError(404, "一个或多个曲目不存在")
    entries = db.execute(select(PlaylistTrack.track_id, PlaylistTrack.position).where(
        PlaylistTrack.playlist_id == playlist.id
    )).all()
    existing = {track_id for track_id, _ in entries}
    position = max((position for _, position in entries), default=-1) + 1
    for track_id in ids:
        if track_id not in existing:
            db.add(PlaylistTrack(playlist_id=playlist.id, track_id=track_id, position=position))
            playlist.updated_at = utcnow()
            position += 1
    db.commit()
    return playlist_details(db, playlist, user.id)


@router.delete("/playlists/{playlist_id}/tracks/{track_id}", status_code=204)
def remove_playlist_track(playlist_id: UUID, track_id: UUID, db: DB, user: CurrentUser):
    playlist = owned_playlist(db, playlist_id, user.id, lock=True)
    deleted = db.execute(delete(PlaylistTrack).where(
        PlaylistTrack.playlist_id == playlist.id, PlaylistTrack.track_id == track_id
    ))
    if deleted.rowcount:
        playlist.updated_at = utcnow()
    db.commit()
    return Response(status_code=204)


@router.post("/history/plays", status_code=204)
def record_play(body: Play, db: DB, user: CurrentUser):
    find_track(db, body.track_id)
    db.add(PlayHistory(user_id=user.id, track_id=body.track_id))
    db.commit()
    return Response(status_code=204)


@router.get("/history/plays")
def recent_plays(db: DB, user: CurrentUser, limit: Annotated[int, Query(ge=1, le=200)] = 30):
    recent = select(PlayHistory.track_id, func.max(PlayHistory.played_at).label("played_at")).where(
        PlayHistory.user_id == user.id
    ).group_by(PlayHistory.track_id).subquery()
    statement = track_query().add_columns(recent.c.played_at).join(recent, recent.c.track_id == Track.id).where(
        Track.status == "published"
    ).order_by(recent.c.played_at.desc(), Track.id).limit(limit)
    rows = db.execute(statement).all()
    tracks = summarize_tracks(db, [track for track, _ in rows], user.id)
    return {"items": [{**track, "played_at": utc_timestamp(played_at)} for track, (_, played_at) in zip(tracks, rows)]}
