from types import SimpleNamespace
from unittest.mock import AsyncMock
from urllib.parse import parse_qs

import httpx
import pytest
from sqlalchemy import event

from app import lyric_lookup, lyrics, security
from conftest import API, expect_error, headers

SEARCH = f"{API}/lyrics/search"


def test_proxy_requires_active_user(client, admin, user, monkeypatch):
    lookup = AsyncMock(return_value=[])
    monkeypatch.setattr(lyrics, "lookup_lyrics", lookup)
    params = {"title": "Stars"}
    expect_error(client.get(SEARCH, params=params), 401, "UNAUTHORIZED")
    for invalid in ({}, {"title": "  "}, {**params, "provider": "unknown"}):
        expect_error(client.get(SEARCH, headers=headers(user), params=invalid), 400, "VALIDATION_ERROR")

    status = f"{API}/admin/users/{user['user']['id']}/status"
    assert client.patch(status, headers=headers(admin), json={"status": "banned"}).status_code == 200
    expect_error(client.get(SEARCH, headers=headers(user), params=params), 403, "USER_BANNED")
    lookup.assert_not_awaited()


@pytest.mark.parametrize("provider, expected", [
    (None, ["netease", "lrclib"]),
    ("all", ["netease", "lrclib"]),
    ("netease", ["netease"]),
    ("lrclib", ["lrclib"]),
])
def test_proxy_provider_selection_and_read_only_sql(client, user, monkeypatch, provider, expected):
    calls = []

    def upstream(request):
        if request.url.host == "lrclib.net":
            calls.append("lrclib")
            assert dict(request.url.params) == {"track_name": "Stars", "artist_name": "Singer"}
            return httpx.Response(200, json=[{
                "trackName": "Stars", "artistName": "Singer", "duration": 90, "syncedLyrics": "[00:01]Hello",
            }])
        if request.url.path == "/api/search/get":
            calls.append("netease")
            assert parse_qs(request.content.decode())["s"] == ["Stars Singer"]
            return httpx.Response(200, json={"result": {"songs": [
                {"id": 1, "name": "Stars", "artists": [{"name": "Singer"}], "duration": 90000},
            ]}})
        assert request.url.path == "/api/song/lyric"
        return httpx.Response(200, json={"lrc": {"lyric": "[00:01]Hello"}})

    monkeypatch.setattr(lyric_lookup, "lookup_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(upstream)))
    params = {"title": " Stars ", "artist": " Singer "}
    if provider is not None:
        params["provider"] = provider

    statements = []

    def capture(conn, cursor, statement, *args):
        statements.append(statement)

    engine = client.app.state.sessions.kw["bind"]
    event.listen(engine, "before_cursor_execute", capture)
    try:
        response = client.get(SEARCH, headers=headers(user), params=params)
    finally:
        event.remove(engine, "before_cursor_execute", capture)

    assert statements and all(sql.lstrip().upper().startswith("SELECT") for sql in statements)
    assert response.status_code == 200, response.text
    assert sorted(calls) == sorted(expected)
    assert response.json() == {"items": [
        {
            "provider": name, "title": "Stars", "artist": "Singer", "duration_sec": 90,
            "synced": True, "has_translation": False, "has_romaji": False,
            "lines": [{"time_ms": 1000, "text": "Hello", "translation": None, "romaji": None}],
        }
        for name in expected
    ]}


def test_admin_can_use_proxy_with_one_source_down(client, admin, monkeypatch):
    def upstream(request):
        if request.url.host == "music.163.com":
            raise httpx.ReadTimeout("timeout", request=request)
        return httpx.Response(200, json=[{"trackName": "Stars", "plainLyrics": "Hello"}])

    monkeypatch.setattr(lyric_lookup, "lookup_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(upstream)))
    response = client.get(SEARCH, headers=headers(admin), params={"title": "Stars"})
    assert response.status_code == 200
    assert [item["provider"] for item in response.json()["items"]] == ["lrclib"]


def test_proxy_sliding_window_per_user(client, admin, user, monkeypatch):
    lookup = AsyncMock(return_value=[])
    monkeypatch.setattr(lyrics, "lookup_lyrics", lookup)
    now = 1000
    monkeypatch.setattr(security, "time", SimpleNamespace(time=lambda: now))

    def search(session, provider):
        return client.get(SEARCH, headers=headers(session), params={"title": "Stars", "provider": provider})

    for _ in range(20):
        assert search(user, "netease").status_code == 200
    now += 59
    blocked = search(user, "lrclib")
    expect_error(blocked, 429, "RATE_LIMITED")
    assert blocked.headers["Retry-After"] == "60"
    assert lookup.await_count == 20
    assert search(admin, "all").status_code == 200
    now += 1
    assert search(user, "lrclib").status_code == 200
    assert lookup.await_count == 22
