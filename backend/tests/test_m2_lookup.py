import asyncio
from urllib.parse import parse_qs

import httpx
import pytest

from app import lyric_lookup
from conftest import API, expect_error, headers

SEARCH = f"{API}/admin/lyrics/search"


def provider_stub(monkeypatch, callback):
    def client():
        return httpx.AsyncClient(transport=httpx.MockTransport(callback))

    monkeypatch.setattr(lyric_lookup, "lookup_client", client)


def lrclib_records():
    return [
        {"trackName": "星光", "artistName": "HACHI", "duration": 125,
         "syncedLyrics": "[ar:HACHI]\n[00:20.50]第二行\n[00:10.005][00:25.00]第一行"},
        {"trackName": "纯文本", "artistName": "HACHI", "duration": 90,
         "syncedLyrics": None, "plainLyrics": "甲\n\n乙"},
        {"trackName": "伴奏", "instrumental": True},
    ]


def test_all_sources_are_concurrent_and_netease_first(client, admin, monkeypatch):
    lrclib_started = asyncio.Event()

    async def mock(request):
        if request.url.host == "lrclib.net":
            assert request.url.path == "/api/search"
            assert dict(request.url.params) == {"track_name": "星光", "artist_name": "HACHI"}
            lrclib_started.set()
            return httpx.Response(200, json=lrclib_records())
        assert request.headers["Referer"] == "https://music.163.com/"
        assert "Mozilla" in request.headers["User-Agent"]
        if request.url.path == "/api/search/get":
            await asyncio.wait_for(lrclib_started.wait(), 1.0)
            assert request.method == "POST"
            assert parse_qs(request.content.decode()) == {"s": ["星光 HACHI"], "type": ["1"], "limit": ["6"]}
            return httpx.Response(200, json={"result": {"songs": [
                {"id": 4, "name": "星光", "artists": [{"name": "HACHI"}], "duration": 125432}
            ]}})
        assert request.url.path == "/api/song/lyric"
        assert dict(request.url.params) == {"id": "4", "lv": "1", "tv": "1", "rv": "1"}
        return httpx.Response(200, json={
            "lrc": {"lyric": "[00:21.100]二\n[00:10.00]一\n[00:30.00]三"},
            "tlyric": {"lyric": "[00:09.90]模糊译文\n[00:10.00]第一\n[00:21.40]第二\n[00:30.301]超出范围"},
            "romalrc": {"lyric": "[00:10.08]ichi\n[00:21.100]ni"},
        })

    provider_stub(monkeypatch, mock)
    response = client.get(SEARCH, headers=headers(admin), params={"title": "星光", "artist": "HACHI"})
    assert response.status_code == 200, response.text
    netease, synced, plain = response.json()["items"]
    assert netease == {
        "provider": "netease", "title": "星光", "artist": "HACHI", "duration_sec": 125,
        "synced": True, "has_translation": True, "has_romaji": True,
        "lines": [
            {"time_ms": 10000, "text": "一", "translation": "第一", "romaji": "ichi"},
            {"time_ms": 21100, "text": "二", "translation": "第二", "romaji": "ni"},
            {"time_ms": 30000, "text": "三", "translation": None, "romaji": None},
        ],
    }
    assert synced["provider"] == "lrclib" and synced["synced"] is True
    assert [line["time_ms"] for line in synced["lines"]] == [10005, 20500, 25000]
    assert plain["provider"] == "lrclib" and plain["synced"] is False
    assert [(line["time_ms"], line["text"]) for line in plain["lines"]] == [(0, "甲"), (0, "乙")]


@pytest.mark.parametrize("failure", ["timeout", "connection", "status", "invalid-json"])
def test_provider_failure_falls_back_to_other_source(client, admin, monkeypatch, failure):
    def mock(request):
        if request.url.host == "lrclib.net":
            return httpx.Response(200, json=lrclib_records()[:1])
        if failure == "timeout":
            raise httpx.ReadTimeout("Mock timeout", request=request)
        if failure == "connection":
            raise httpx.ConnectError("Mock failure", request=request)
        if failure == "status":
            return httpx.Response(503)
        return httpx.Response(200, content=b"<html>not json</html>")

    provider_stub(monkeypatch, mock)
    response = client.get(SEARCH, headers=headers(admin), params={"title": "星光", "provider": "all"})
    assert response.status_code == 200
    assert [item["provider"] for item in response.json()["items"]] == ["lrclib"]


@pytest.mark.parametrize("provider, host", [("netease", "music.163.com"), ("lrclib", "lrclib.net")])
def test_single_provider_no_results(client, admin, monkeypatch, provider, host):
    calls = []

    def mock(request):
        calls.append(request.url.host)
        return httpx.Response(200, json={"result": {"songs": []}} if provider == "netease" else [])

    provider_stub(monkeypatch, mock)
    response = client.get(SEARCH, headers=headers(admin), params={"title": "missing", "provider": provider})
    assert response.status_code == 200 and response.json() == {"items": []}
    assert calls == [host]


def test_search_validation_and_permission(client, admin, user, monkeypatch):
    def mock(_request):
        pytest.fail("Invalid or forbidden searches must not make an upstream call")

    provider_stub(monkeypatch, mock)
    expect_error(client.get(SEARCH, headers=headers(user), params={"title": "stars"}), 403, "ADMIN_REQUIRED")
    for params in ({}, {"title": "  "}, {"title": "stars", "provider": "unknown"}):
        expect_error(client.get(SEARCH, headers=headers(admin), params=params), 400, "VALIDATION_ERROR")
