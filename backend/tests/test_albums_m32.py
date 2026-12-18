from datetime import UTC, datetime

import pytest
from sqlalchemy import select

from app.models import Track
from conftest import API, add_album, add_track, headers


def test_album_visibility_follows_published_tracks(client, admin, user):
    empty = add_album(client, admin, title="Show A")
    live = add_album(client, admin, title="Show B", release_type="live")
    cut = add_track(client, admin, album_id=live["id"], release_type="stream_cut", status="draft")
    add_track(client, admin, album_id=live["id"], status="draft")
    auth = headers(user)
    staff = headers(admin)

    def check_public(expected):
        listed = client.get(f"{API}/albums", headers=auth).json()
        assert listed == {"items": expected, "total": len(expected)}
        search = client.get(f"{API}/search", headers=auth, params={"q": "Show", "limit": 1})
        assert search.json()["albums"] == expected

    check_public([])
    managed = client.get(f"{API}/admin/albums", headers=staff).json()
    assert managed == {"items": [empty, {**live, "track_count": 2}], "total": 2}
    detail = client.get(f"{API}/albums/{live['id']}", headers=auth).json()
    assert detail["album"] == live and detail["tracks"] == []

    for status in ("published", "draft"):
        response = client.patch(f"{API}/admin/tracks/{cut['id']}", headers=staff, json={"status": status})
        assert response.status_code == 200
        check_public([{**live, "track_count": 1}] if status == "published" else [])


def test_live_date_sync_is_explicit_and_scoped(client, admin, monkeypatch):
    album = add_album(client, admin, release_type="live", release_date="2020-01-01")
    other = add_album(client, admin, release_type="live")
    url = f"{API}/admin/albums/{album['id']}"
    auth = headers(admin)

    def track(parent, **fields):
        return add_track(client, admin, album_id=parent["id"], release_date="2021-02-03", **fields)["id"]

    cut = track(album, release_type="stream_cut", category="cover")
    live = track(album, release_type="single", category="live", status="draft")
    single = track(album, release_type="single", category="original")
    unrelated = track(other, release_type="stream_cut", category="live")

    def snapshots():
        with client.app.state.sessions() as db:
            rows = db.execute(select(Track.id, Track.release_date, Track.updated_at))
            return {str(key): (date.isoformat() if date else None, stamp) for key, date, stamp in rows}

    before = snapshots()
    assert client.patch(url, headers=auth, json={"title": "New name"}).status_code == 200
    assert snapshots() == before

    for day, date in enumerate(("2024-05-06", None), start=1):
        now = datetime(2030, 1, day, tzinfo=UTC)
        monkeypatch.setattr("app.admin.utcnow", lambda: now)
        result = client.patch(url, headers=auth, json={"release_date": date})
        assert result.status_code == 200 and result.json()["release_date"] == date
        assert snapshots() == {
            cut: (date, now), live: (date, now), single: before[single], unrelated: before[unrelated],
        }


@pytest.mark.parametrize("release_type", ["album", "ep", "single", "cover"])
def test_date_sync_depends_on_updated_album_type(client, admin, release_type):
    album = add_album(client, admin, release_type=release_type)
    cut = add_track(client, admin, album_id=album["id"], release_type="stream_cut",
                    category="live", release_date="2020-01-01")
    url = f"{API}/admin/albums/{album['id']}"
    auth = headers(admin)
    for changes, expected in [
        ({"release_date": "2021-01-01"}, "2020-01-01"),
        ({"release_type": "live", "release_date": "2022-01-01"}, "2022-01-01"),
        ({"release_type": release_type, "release_date": "2023-01-01"}, "2022-01-01"),
    ]:
        assert client.patch(url, headers=auth, json=changes).status_code == 200
        assert client.get(f"{API}/tracks/{cut['id']}", headers=auth).json()["release_date"] == expected
