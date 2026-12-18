from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel
from sqlalchemy import delete

from .catalog import find_track
from .dependencies import Admin, CurrentUser, DB, require_admin
from .errors import APIError
from .lyric_lookup import lookup_lyrics
from .models import Track, TrackLyrics, utc_timestamp, utcnow
from .schemas import LyricsSearchCandidate, LyricsUpdate
from .security import rate_limit

router = APIRouter(tags=["lyrics"])


class LyricsSearchResponse(BaseModel):
    items: list[LyricsSearchCandidate]


def lyrics_response(track: Track, lyrics: TrackLyrics | None):
    response = {
        "track_id": track.id, "lyrics_supported": track.lyrics_supported,
        "has_lyrics": False, "offset_ms": 0, "has_translation": False,
        "has_romaji": False, "source": None, "lines": [],
    }
    if lyrics is not None:
        response.update(
            has_lyrics=bool(lyrics.lines_json), offset_ms=lyrics.offset_ms,
            has_translation=lyrics.has_translation, has_romaji=lyrics.has_romaji,
            source=lyrics.source, lines=lyrics.lines_json, updated_at=utc_timestamp(lyrics.updated_at),
        )
    return response


@router.get("/tracks/{track_id}/lyrics")
def get_lyrics(track_id: UUID, db: DB, user: CurrentUser):
    track = find_track(db, track_id, published=user.role != "admin")
    lyrics = db.get(TrackLyrics, track_id) if track.lyrics_supported else None
    return lyrics_response(track, lyrics)


@router.put("/admin/tracks/{track_id}/lyrics")
def put_lyrics(track_id: UUID, body: LyricsUpdate, db: DB, _admin: Admin):
    track = find_track(db, track_id, published=False, lock=True)
    if not track.lyrics_supported:
        raise APIError(400, "歌回/现场曲目在当前版本不适用歌词系统", "LYRICS_NOT_SUPPORTED")
    lines = sorted(body.lines, key=lambda line: line.time_ms)
    lyrics = db.get(TrackLyrics, track_id)
    if lyrics is None:
        lyrics = TrackLyrics(track_id=track_id)
        db.add(lyrics)
    lyrics.offset_ms = body.offset_ms
    lyrics.source = body.source
    lyrics.lines_json = [line.model_dump() for line in lines]
    lyrics.has_translation = any(line.translation is not None for line in lines)
    lyrics.has_romaji = any(line.romaji is not None for line in lines)
    lyrics.updated_at = utcnow()
    track.has_lyrics = bool(lines)
    db.commit()
    return lyrics_response(track, lyrics)


@router.delete("/admin/tracks/{track_id}/lyrics", status_code=204)
def delete_lyrics(track_id: UUID, db: DB, _admin: Admin):
    track = find_track(db, track_id, published=False, lock=True)
    db.execute(delete(TrackLyrics).where(TrackLyrics.track_id == track.id))
    track.has_lyrics = False
    db.commit()
    return Response(status_code=204)


def limit_lyrics_search(request: Request, user: CurrentUser):
    rate_limit(request.app.state.cache, "lyrics_search", str(user.id), limit=20, window=60)


@router.get("/lyrics/search", response_model=LyricsSearchResponse, dependencies=[Depends(limit_lyrics_search)])
@router.get("/admin/lyrics/search", response_model=LyricsSearchResponse, dependencies=[Depends(require_admin)])
async def search_lyrics(
    title: Annotated[str, Query(min_length=1, max_length=255)],
    artist: Annotated[str, Query(max_length=255)] = "",
    provider: Literal["all", "netease", "lrclib"] = "all",
):
    if not title.strip():
        raise APIError(400, "曲名不能为空")
    return {"items": await lookup_lyrics(title.strip(), artist.strip(), provider)}
