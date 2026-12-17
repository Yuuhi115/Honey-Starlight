from datetime import datetime
from uuid import UUID, uuid4

import pytest

from app.models import Track, TrackLyrics
from conftest import API, add_track, expect_error, headers


def lines_payload():
    return {
        "offset_ms": -1200, "source": "manual", "lines": [
            {"time_ms": 2020, "text": "第二声", "romaji": "daini", "translation": " \t"},
            {"time_ms": 500, "text": "第一声", "translation": "第一声译文", "romaji": ""},
        ],
    }


def empty_response(track_id, *, supported=True):
    return {
        "track_id": track_id, "lyrics_supported": supported, "has_lyrics": False,
        "offset_ms": 0, "has_translation": False, "has_romaji": False, "source": None, "lines": [],
    }


def test_lyrics_save_replace_delete_and_track_flag(client, app, admin, user):
    track_id = add_track(client, admin)["id"]
    path = f"{API}/tracks/{track_id}/lyrics"
    edit = f"{API}/admin/tracks/{track_id}/lyrics"
    assert client.get(path, headers=headers(user)).json() == empty_response(track_id)

    response = client.put(edit, headers=headers(admin), json=lines_payload())
    assert response.status_code == 200, response.text
    saved = response.json()
    assert datetime.fromisoformat(saved.pop("updated_at")).utcoffset().total_seconds() == 0
    assert saved == {
        "track_id": track_id, "lyrics_supported": True, "has_lyrics": True, "offset_ms": -1200,
        "has_translation": True, "has_romaji": True, "source": "manual", "lines": [
            {"time_ms": 500, "text": "第一声", "translation": "第一声译文", "romaji": None},
            {"time_ms": 2020, "text": "第二声", "translation": None, "romaji": "daini"},
        ],
    }
    fetched = client.get(path, headers=headers(user)).json()
    assert fetched == response.json()
    assert client.get(f"{API}/tracks/{track_id}", headers=headers(user)).json()["has_lyrics"] is True

    replaced = client.put(edit, headers=headers(admin), json={
        "offset_ms": 60000, "source": "lrclib", "lines": [{"time_ms": 1, "text": "新歌词"}],
    }).json()
    assert replaced["source"] == "lrclib"
    assert replaced["has_translation"] is False and replaced["has_romaji"] is False
    assert len(replaced["lines"]) == 1

    empty = client.put(edit, headers=headers(admin), json={
        "offset_ms": -60000, "source": "youtube_sub", "lines": [],
    })
    assert empty.status_code == 200 and empty.json()["has_lyrics"] is False
    assert client.get(path, headers=headers(user)).json() == empty.json()
    assert client.get(f"{API}/tracks/{track_id}", headers=headers(user)).json()["has_lyrics"] is False

    client.put(edit, headers=headers(admin), json=lines_payload())
    for _ in range(2):
        response = client.delete(edit, headers=headers(admin))
        assert response.status_code == 204 and response.content == b""
    assert client.get(path, headers=headers(user)).json() == empty_response(track_id)
    with app.state.sessions() as db:
        assert db.get(Track, UUID(track_id)).has_lyrics is False
        assert db.get(TrackLyrics, UUID(track_id)) is None


@pytest.mark.parametrize("properties", [
    {"release_type": "live"}, {"release_type": "stream_cut", "category": "cover"},
    {"category": "collab"}, {"category": "live"},
])
def test_ineligible_tracks_reject_lyrics(client, admin, user, properties):
    track_id = add_track(client, admin, **properties)["id"]
    edit = f"{API}/admin/tracks/{track_id}/lyrics"
    expect_error(client.put(edit, headers=headers(admin), json=lines_payload()), 400, "LYRICS_NOT_SUPPORTED")
    response = client.get(f"{API}/tracks/{track_id}/lyrics", headers=headers(user))
    assert response.status_code == 200 and response.json() == empty_response(track_id, supported=False)
    assert client.delete(edit, headers=headers(admin)).status_code == 204


def test_draft_visibility_permissions_and_missing_track(client, admin, user):
    track_id = add_track(client, admin, status="draft")["id"]
    path = f"{API}/tracks/{track_id}/lyrics"
    edit = f"{API}/admin/tracks/{track_id}/lyrics"
    expect_error(client.get(path), 401, "UNAUTHORIZED")
    expect_error(client.get(path, headers=headers(user)), 404, "NOT_FOUND")
    assert client.get(path, headers=headers(admin)).json() == empty_response(track_id)
    expect_error(client.put(edit, headers=headers(user), json=lines_payload()), 403, "ADMIN_REQUIRED")
    expect_error(client.delete(edit, headers=headers(user)), 403, "ADMIN_REQUIRED")
    assert client.put(edit, headers=headers(admin), json=lines_payload()).status_code == 200
    assert client.get(path, headers=headers(admin)).json()["has_lyrics"] is True

    missing = uuid4()
    expect_error(client.get(f"{API}/tracks/{missing}/lyrics", headers=headers(admin)), 404, "NOT_FOUND")
    expect_error(client.put(f"{API}/admin/tracks/{missing}/lyrics", headers=headers(admin), json=lines_payload()),
                 404, "NOT_FOUND")


@pytest.mark.parametrize("patch", [
    {"offset_ms": -60001}, {"offset_ms": 60001}, {"offset_ms": "1"}, {"source": "other"},
    {"extra": True}, {"lines": [{"time_ms": -1, "text": "A"}]},
    {"lines": [{"time_ms": 0, "text": "A", "extra": True}]},
])
def test_lyrics_validation(client, admin, patch):
    track_id = add_track(client, admin)["id"]
    edit = f"{API}/admin/tracks/{track_id}/lyrics"
    expect_error(client.put(edit, headers=headers(admin), json={**lines_payload(), **patch}),
                 400, "VALIDATION_ERROR")


def test_track_eligibility_change_and_delete_cascade(client, app, admin, user):
    track_id = add_track(client, admin)["id"]
    route = f"{API}/admin/tracks/{track_id}"
    assert client.put(f"{route}/lyrics", headers=headers(admin), json=lines_payload()).status_code == 200
    changed = client.patch(route, headers=headers(admin), json={"release_type": "live"})
    assert changed.json()["has_lyrics"] is False
    public = f"{API}/tracks/{track_id}/lyrics"
    assert client.get(public, headers=headers(user)).json() == empty_response(track_id, supported=False)
    assert client.patch(route, headers=headers(admin), json={"release_type": "single"}).json()["has_lyrics"] is True
    assert client.get(public, headers=headers(user)).json()["has_lyrics"] is True
    assert client.delete(route, headers=headers(admin)).status_code == 204
    with app.state.sessions() as db:
        assert db.get(TrackLyrics, UUID(track_id)) is None
