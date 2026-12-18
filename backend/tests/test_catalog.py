import pytest

from app.models import Track
from conftest import API, add_album, add_track, expect_error, headers


@pytest.mark.parametrize(("category", "release_type", "supported"), [
    ("original", "single", True), ("cover", "cover", True), ("original", "live", False),
    ("cover", "stream_cut", False), ("live", "single", False), ("collab", "album", False),
])
def test_lyrics_fields(client, admin, category, release_type, supported):
    track = add_track(client, admin, category=category, release_type=release_type)
    assert track["lyrics_supported"] is supported
    assert track["has_lyrics"] is False
    assert track["community_avg_score"] is None
    assert track["community_rating_count"] == 0
    detail = client.get(f"{API}/tracks/{track['id']}", headers=headers(admin))
    assert detail.json() == {**track, "comment_count": 0}


def test_search_multilingual_and_filters(client, admin, user):
    album = add_album(client, admin, title="Midnight Blue")
    first = add_track(client, admin, title="Zeta", album_id=album["id"], category="cover",
                      release_type="cover", original_artist="米津玄師", vocal="duet", release_date="2024-10-16",
                      aliases=[{"alias": "トワイライト", "lang": "ja"},
                               {"alias": "Towairaito", "lang": "romaji"}, {"alias": "暮光曲", "lang": "zh"},
                               {"alias": "Ōgon", "lang": "romaji"}])
    second = add_track(client, admin, title="Alpha", album_id=album["id"], category="cover",
                       original_artist="米津玄師", release_date="2025-01-01")
    hidden = add_track(client, admin, title="Hidden", status="draft", album_id=album["id"],
                       original_artist="米津玄師", aliases=[{"alias": "暮光曲", "lang": "zh"}])
    auth = headers(user)
    for term in ("トワイ", "WAIRA", "暮光", "ōgon"):
        result = client.get(f"{API}/search", headers=auth, params={"q": term}).json()
        assert [track["id"] for track in result["tracks"]] == [first["id"]]
    original = client.get(f"{API}/search", headers=auth, params={"q": "玄師", "limit": 1}).json()
    assert len(original["tracks"]) == 1
    assert original["original_artists"] == [{"name": "米津玄師", "track_count": 2}]
    album_result = client.get(f"{API}/search", headers=auth, params={"q": "midnight"}).json()
    assert [track["id"] for track in album_result["tracks"]] == [second["id"], first["id"]]
    assert album_result["albums"][0]["track_count"] == 2
    assert client.get(f"{API}/search", headers=auth, params={"q": "%"}).json()["tracks"] == []

    filtered = client.get(f"{API}/tracks", headers=auth, params={
        "category": "cover", "release_type": "cover", "vocal": "duet", "album_id": album["id"],
        "original_artist": "米津玄師", "q": "towairaito", "page": 1, "page_size": 1,
    }).json()
    assert filtered["items"][0]["id"] == first["id"]
    assert (filtered["total"], filtered["page"], filtered["page_size"]) == (1, 1, 1)
    for sort in ("newest", "release_date", "title"):
        response = client.get(f"{API}/tracks", headers=auth, params={"sort": sort, "page": 2, "page_size": 1})
        assert response.json()["total"] == 2
        assert response.json()["items"][0]["id"] == first["id"]
    expect_error(client.get(f"{API}/tracks/{hidden['id']}", headers=auth), 404, "NOT_FOUND")
    listed = client.get(f"{API}/albums", headers=auth).json()
    assert listed["items"][0]["track_count"] == 2
    detail = client.get(f"{API}/albums/{album['id']}", headers=auth).json()
    assert len(detail["tracks"]) == 2
    assert detail["comment_count"] == 0
    artists = client.get(f"{API}/original-artists", headers=auth).json()
    assert artists == {"items": [{"name": "米津玄師", "track_count": 2}]}


@pytest.mark.parametrize("category", ["cover", "live"])
def test_artist_index_and_search_exclude_only_exact_hachi_and_blank_names(client, user, category):
    # Seed untrimmed values directly because the admin request schema strips whitespace.
    with client.app.state.sessions() as db:
        for artist in (None, "", "   ", "HACHI", "hachi", " Hachi ", "hachitaya"):
            db.add(Track(title="Song", category=category, status="published", original_artist=artist))
        db.commit()

    auth = headers(user)
    expected = [{"name": "hachitaya", "track_count": 1}]
    assert client.get(f"{API}/original-artists", headers=auth).json()["items"] == expected
    result = client.get(f"{API}/search", headers=auth, params={"q": "HACHI"}).json()
    assert result["original_artists"] == expected
    assert len(result["tracks"]) == 4  # The artist index filter must not hide matching tracks.


def test_artist_counts_exclude_originals_and_drafts(client, admin, user):
    for category in ("original", "cover", "live"):
        add_track(client, admin, category=category, original_artist="ヨルシカ")
    add_track(client, admin, category="cover", original_artist="ヨルシカ", status="draft")
    add_track(client, admin, category="original", original_artist="Original Only")

    auth = headers(user)
    expected = [{"name": "ヨルシカ", "track_count": 2}]
    assert client.get(f"{API}/original-artists", headers=auth).json()["items"] == expected
    for term, artists in [("ヨル", expected), ("Original Only", [])]:
        result = client.get(f"{API}/search", headers=auth, params={"q": term}).json()
        assert result["original_artists"] == artists


def test_favorites_playlists_recent_plays(client, admin, user):
    first = add_track(client, admin, title="First")
    second = add_track(client, admin, title="Second")
    user_auth = headers(user)
    first_id, second_id = first["id"], second["id"]
    for _ in range(2):
        assert client.post(f"{API}/favorites/{first_id}", headers=user_auth).status_code == 204
    favorites = client.get(f"{API}/favorites", headers=user_auth).json()
    assert favorites["total"] == 1
    assert favorites["items"][0]["is_favorited"] is True
    filtered = client.get(f"{API}/tracks", headers=user_auth, params={"favorited_only": "true"}).json()
    assert [track["id"] for track in filtered["items"]] == [first_id]
    assert client.delete(f"{API}/favorites/{first_id}", headers=user_auth).status_code == 204

    response = client.post(f"{API}/playlists", headers=user_auth, json={"name": "深夜治愈", "description": ""})
    assert response.status_code == 201
    playlist_id = response.json()["id"]
    playlist = f"{API}/playlists/{playlist_id}"
    expect_error(client.get(playlist, headers=headers(admin)), 404, "NOT_FOUND")
    assert client.patch(playlist, headers=user_auth, json={"name": "星夜"}).json()["name"] == "星夜"
    added = client.post(f"{playlist}/tracks", headers=user_auth, json={"track_ids": [second_id, first_id, second_id]})
    assert [track["id"] for track in added.json()["tracks"]] == [second_id, first_id]
    listed = client.get(f"{API}/playlists", headers=user_auth).json()
    assert listed["items"][0]["track_count"] == 2
    assert client.delete(f"{playlist}/tracks/{second_id}", headers=user_auth).status_code == 204
    assert [track["id"] for track in client.get(playlist, headers=user_auth).json()["tracks"]] == [first_id]

    for item in (first_id, second_id, first_id):
        assert client.post(f"{API}/history/plays", headers=user_auth, json={"track_id": item}).status_code == 204
    recent = client.get(f"{API}/history/plays", headers=user_auth).json()
    assert [track["id"] for track in recent["items"]] == [first_id, second_id]
    assert recent["items"][0]["played_at"] >= recent["items"][1]["played_at"]
    assert len(client.get(f"{API}/history/plays?limit=1", headers=user_auth).json()["items"]) == 1
    assert client.get(f"{API}/history/plays", headers=headers(admin)).json() == {"items": []}

    client.patch(f"{API}/admin/tracks/{first_id}", headers=headers(admin), json={"status": "draft"})
    assert client.get(playlist, headers=user_auth).json()["tracks"] == []
    assert client.get(f"{API}/history/plays", headers=user_auth).json()["items"][0]["id"] == second_id
    assert client.delete(playlist, headers=user_auth).status_code == 204
    assert client.get(f"{API}/playlists", headers=user_auth).json() == {"items": []}
