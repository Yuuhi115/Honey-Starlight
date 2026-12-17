import asyncio
import re
from bisect import bisect_left
from collections.abc import Awaitable

import httpx

from .schemas import LyricLine, LyricsSearchCandidate

NETEASE_SEARCH = "https://music.163.com/api/search/get"
NETEASE_LYRICS = "https://music.163.com/api/song/lyric"
LRCLIB_SEARCH = "https://lrclib.net/api/search"
TIMEOUT_SECONDS = 6.0
NETEASE_LIMIT = 6
NETEASE_HEADERS = {
    "Referer": "https://music.163.com/",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
}
TIMESTAMP = re.compile(r"\[([0-9]{1,6}):([0-5]?[0-9])(?:[.:]([0-9]{1,3}))?\]")


def lookup_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=TIMEOUT_SECONDS, headers={"User-Agent": "Honey & Starlight/1.0"})


async def request_json(client: httpx.AsyncClient, method: str, url: str, **kwargs):
    try:
        response = await client.request(method, url, **kwargs)
        return response.json() if response.status_code == 200 else None
    except (httpx.HTTPError, ValueError):
        return None


def parse_lrc(value: str) -> list[LyricLine]:
    lines = []
    for raw in value.splitlines():
        raw = raw.lstrip("\ufeff \t")
        timestamps = []
        while match := TIMESTAMP.match(raw):
            minutes, seconds, fraction = match.groups()
            millis = int((fraction or "").ljust(3, "0"))
            timestamps.append((int(minutes) * 60 + int(seconds)) * 1000 + millis)
            raw = raw[match.end():].lstrip()
        text = raw.strip()
        if text:
            lines.extend(LyricLine(time_ms=stamp, text=text) for stamp in timestamps)
    return sorted(lines, key=lambda line: line.time_ms)


def parse_plain(value: str) -> list[LyricLine]:
    return [LyricLine(time_ms=0, text=text) for raw in value.splitlines() if (text := raw.strip())]


def align_track(original: list[LyricLine], auxiliary: list[LyricLine]) -> dict[int, str]:
    """Assign each auxiliary line to its nearest original timestamp within 300 ms."""
    times = sorted({line.time_ms for line in original})
    matches: dict[int, tuple[int, str]] = {}
    for line in auxiliary:
        index = bisect_left(times, line.time_ms)
        nearest = times[max(0, index - 1):index + 1]
        if not nearest:
            break
        stamp = min(nearest, key=lambda time: abs(time - line.time_ms))
        gap = abs(stamp - line.time_ms)
        old_match = matches.get(stamp)
        if gap <= 300 and (old_match is None or gap < old_match[0]):
            matches[stamp] = (gap, line.text)
    return {stamp: text for stamp, (_, text) in matches.items()}


def as_object(value) -> dict:
    return value if isinstance(value, dict) else {}


def as_text(value) -> str:
    return value if isinstance(value, str) else ""


def duration_seconds(value, unit: int = 1) -> int | None:
    if type(value) in (int, float) and 0 <= value < 2**31 * unit:
        return round(value / unit)
    return None


async def netease_lyrics(client: httpx.AsyncClient, song: dict) -> LyricsSearchCandidate | None:
    song_id = song.get("id")
    title = as_text(song.get("name")).strip()
    if type(song_id) is not int or song_id <= 0 or not title:
        return None
    payload = as_object(await request_json(
        client, "GET", NETEASE_LYRICS, headers=NETEASE_HEADERS,
        params={"id": song_id, "lv": 1, "tv": 1, "rv": 1},
    ))
    original = parse_lrc(as_text(as_object(payload.get("lrc")).get("lyric")))
    if not original:
        return None
    translation = align_track(original, parse_lrc(as_text(as_object(payload.get("tlyric")).get("lyric"))))
    romaji = align_track(original, parse_lrc(as_text(as_object(payload.get("romalrc")).get("lyric"))))
    for line in original:
        line.translation = translation.get(line.time_ms)
        line.romaji = romaji.get(line.time_ms)
    artists = song.get("artists") or song.get("ar")
    names = [as_text(as_object(artist).get("name")) for artist in artists] if isinstance(artists, list) else []
    return LyricsSearchCandidate(
        provider="netease", title=title, artist=" / ".join(filter(None, names)),
        duration_sec=duration_seconds(song.get("duration", song.get("dt")), 1000),
        synced=True, has_translation=bool(translation), has_romaji=bool(romaji), lines=original,
    )


async def search_netease(client: httpx.AsyncClient, title: str, artist: str) -> list[LyricsSearchCandidate]:
    payload = as_object(await request_json(
        client, "POST", NETEASE_SEARCH, headers=NETEASE_HEADERS,
        data={"s": f"{title} {artist}".strip(), "type": 1, "limit": NETEASE_LIMIT},
    ))
    songs = as_object(payload.get("result")).get("songs")
    if not isinstance(songs, list):
        return []
    results = await asyncio.gather(*(netease_lyrics(client, as_object(song)) for song in songs[:NETEASE_LIMIT]))
    return [item for item in results if item is not None]


async def search_lrclib(client: httpx.AsyncClient, title: str, artist: str) -> list[LyricsSearchCandidate]:
    params = {"track_name": title}
    if artist:
        params["artist_name"] = artist
    records = await request_json(client, "GET", LRCLIB_SEARCH, params=params)
    if not isinstance(records, list):
        return []
    results = []
    for record in records:
        record = as_object(record)
        name = as_text(record.get("trackName") or record.get("name")).strip()
        if not name or record.get("instrumental") is True:
            continue
        lines = parse_lrc(as_text(record.get("syncedLyrics")))
        synced = bool(lines)
        if not lines:
            lines = parse_plain(as_text(record.get("plainLyrics")))
        if lines:
            results.append(LyricsSearchCandidate(
                provider="lrclib", title=name, artist=as_text(record.get("artistName")),
                duration_sec=duration_seconds(record.get("duration")), synced=synced,
                has_translation=False, has_romaji=False, lines=lines,
            ))
    return results


async def source_with_deadline(search: Awaitable[list[LyricsSearchCandidate]]) -> list[LyricsSearchCandidate]:
    try:
        async with asyncio.timeout(TIMEOUT_SECONDS):
            return await search
    except (TimeoutError, httpx.HTTPError):
        return []


async def lookup_lyrics(title: str, artist: str, provider: str) -> list[LyricsSearchCandidate]:
    sources = {"netease": search_netease, "lrclib": search_lrclib}
    selected = sources.values() if provider == "all" else (sources[provider],)
    async with lookup_client() as client:
        results = await asyncio.gather(*(source_with_deadline(search(client, title, artist)) for search in selected))
    return [item for source in results for item in source]
