from copy import deepcopy
from uuid import uuid4

import pytest
from sqlalchemy import event

from conftest import API, add_track, expect_error, headers

BOARD = f"{API}/tier-list/me"
RANK = f"{API}/rankings/tracks"
STATS = f"{API}/admin/system/stats"


def board(n, *entries):
    return {
        "tier_count": n,
        "tiers": [{"tier_index": i, "label": f" T{i} ", "color": "#F5b041"} for i in reversed(range(n))],
        "entries": [
            {"track_id": track["id"], "tier_index": index, "position": pos}
            for pos, (track, index) in enumerate(entries)
        ],
    }


def save(client, session, data):
    response = client.put(BOARD, headers=headers(session), json=data)
    assert response.status_code == 200, response.text
    result = response.json()
    assert result == client.get(BOARD, headers=headers(session)).json()
    return result


def rank(client, session, **params):
    response = client.get(RANK, params=params, headers=headers(session))
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize("n", range(3, 11))
def test_tier_scores_and_replace(client, admin, n):
    default = client.get(BOARD, headers=headers(admin)).json()
    assert default["tier_count"] == 5 and default["entries"] == [] and default["updated_at"] is None
    assert [t["label"] for t in default["tiers"]] == list("SABCD")
    assert [t["color"] for t in default["tiers"]] == ["#F5B041", "#7AA2F7", "#4ADE80", "#A78BFA", "#9CA8C7"]
    a, b, c = [add_track(client, admin) for _ in range(3)]
    result = save(client, admin, board(n, (a, n - 1), (b, 0), (c, n // 2)))
    assert result["updated_at"] and result["tier_count"] == n
    assert [tier["label"] for tier in result["tiers"]] == [f"T{i}" for i in range(n)]
    assert [tier["raw_score"] for tier in result["tiers"]] == list(range(n, 0, -1))
    assert [entry["track_id"] for entry in result["entries"]] == [b["id"], c["id"], a["id"]]
    assert [entry["raw_score"] for entry in result["entries"]] == [n, n - n // 2, 1]
    assert [entry["normalized_score"] for entry in result["entries"]] == [
        10, round((n - n // 2) * 10 / n, 2), round(10 / n, 2),
    ]
    assert all(e["updated_at"] == result["updated_at"] for e in result["entries"])
    save(client, admin, board(5))
    assert rank(client, admin)["total"] == 0


def test_invalid_board_never_replaces_valid_entries(client, admin, user):
    song = add_track(client, admin)
    draft = add_track(client, admin, status="draft")
    data = board(5, (song, 2))
    saved = save(client, user, data)
    assert not client.get(BOARD, headers=headers(admin)).json()["entries"]
    bad = [
        board(2), board(11), board(5, (song, 1), (song, 2)), board(5, (draft, 0)),
        board(5, ({"id": str(uuid4())}, 1)), board(5, (song, 5)),
        {**data, "tier_count": 4}, {**data, "extra": 1}, {**data, "tier_count": "5"},
    ]
    for key, changes in [
        ("tiers", [{"tier_index": 0}, {"color": "#xyzxyz"}, {"label": "  "}, {"label": "x" * 25}, {"raw_score": 1}]),
        ("entries", [{"position": -1}, {"tier_index": -1}, {"position": False}, {"normalized_score": 11}]),
    ]:
        for change in changes:
            invalid = deepcopy(data)
            invalid[key][0].update(change)
            bad.append(invalid)
    for payload in bad:
        expect_error(client.put(BOARD, headers=headers(user), json=payload), 400, "VALIDATION_ERROR")
    assert client.get(BOARD, headers=headers(user)).json() == saved
    expect_error(client.get(BOARD), 401, "UNAUTHORIZED")
    expect_error(client.get(RANK), 401, "UNAUTHORIZED")
    for params in [{"page": 0}, {"min_ratings": -1}, {"sort": "likes"}, {"category": "bad"}]:
        expect_error(client.get(RANK, headers=headers(user), params=params), 400, "VALIDATION_ERROR")


def test_ranking_order_filters_personal_scores_and_visibility(client, admin, user):
    a = add_track(client, admin, title="Mixed", category="cover", original_artist="米津玄師",
                  aliases=[{"alias": "YoRu", "lang": "romaji"}])
    b = add_track(client, admin, title="Top")
    c = add_track(client, admin, title="Low")
    d = add_track(client, admin, title="Empty")
    add_track(client, admin, status="draft")
    save(client, admin, board(5, (a, 0), (b, 0)))
    save(client, user, board(10, (a, 5), (c, 9)))

    def titles(**params):
        return [r["track"]["title"] for r in rank(client, user, **params)["items"]]

    assert titles() == ["Top", "Mixed", "Low"]
    assert titles(sort="score_asc", min_ratings=0) == ["Low", "Mixed", "Top", "Empty"]
    assert titles(sort="count_desc", min_ratings=0) == ["Mixed", "Top", "Low", "Empty"]
    assert titles(min_ratings=2) == titles(category="cover") == ["Mixed"]
    assert titles(q="yoru") == titles(q="玄師") == titles(q="mix") == ["Mixed"]
    page = rank(client, user, page=2, page_size=1)
    assert page["total"] == 3 and page["page"] == 2
    row = page["items"][0]
    assert row["rank"] == 2 and row["avg_score"] == 7.5 and row["rating_count"] == 2
    assert row["my_tier_label"] == "T5" and row["my_tier_count"] == 10
    assert row["my_raw_score"] == 5 and row["my_normalized_score"] == 5
    assert row["track"]["community_avg_score"] == 7.5 and row["track"]["community_rating_count"] == 2
    empty = rank(client, admin, min_ratings=0)["items"][-1]
    assert empty["track"]["id"] == d["id"] and empty["rating_count"] == 0
    for field in ["avg_score", "my_raw_score", "my_normalized_score", "my_tier_count", "my_tier_label"]:
        assert empty[field] is None

    auth = headers(admin)
    route = f"{API}/admin/tracks/{a['id']}"
    assert client.patch(route, headers=auth, json={"status": "draft"}).status_code == 200
    assert titles(min_ratings=0) == ["Top", "Low", "Empty"]
    assert len(client.get(BOARD, headers=auth).json()["entries"]) == 1
    assert client.get(STATS, headers=auth).json()["total_rating_entries"] == 2
    assert client.delete(f"{API}/admin/tracks/{b['id']}", headers=auth).status_code == 204
    assert client.get(BOARD, headers=auth).json()["entries"] == []


def test_active_ratings_stats_counts_and_ban_reversal(client, admin, user):
    a, b = add_track(client, admin), add_track(client, admin)
    save(client, user, board(5, (a, 4), (b, 0)))
    save(client, admin, board(5, (a, 0)))
    auth = headers(admin)
    detail = f"{API}/tracks/{a['id']}"
    root = client.post(detail + "/comments", headers=headers(user), json={"content": "Hello"}).json()
    client.post(detail + "/comments", headers=auth, json={"content": "Hi", "parent_id": root["id"]})
    for status, score, n, tracks, entries in [
        ("active", 6, 2, 2, 3), ("banned", 10, 1, 1, 1), ("active", 6, 2, 2, 3),
    ]:
        response = client.patch(f"{API}/admin/users/{user['user']['id']}/status", headers=auth, json={"status": status})
        assert response.status_code == 200
        stats = client.get(STATS, headers=auth).json()
        assert stats["rated_track_count"] == tracks and stats["total_rating_entries"] == entries
        assert stats["active_rater_count"] == n and stats["comment_count"] == 2
        data = client.get(detail, headers=auth).json()
        assert data["comment_count"] == 2 and data["community_avg_score"] == score
        assert data["community_rating_count"] == n
        items = rank(client, admin)["items"]
        assert len(items) == tracks and next(i for i in items if i["track"]["id"] == a["id"])["track"] == data


def test_summary_query_count_is_independent_of_page_size(client, admin):
    songs = [add_track(client, admin) for _ in range(5)]
    save(client, admin, board(3, *((song, 1) for song in songs)))
    engine = client.app.state.sessions.kw["bind"]
    statements = []

    def capture(conn, cursor, statement, *args):
        statements.append(statement)

    def count(url, size):
        statements.clear()
        data = client.get(url, params={"page_size": size}, headers=headers(admin)).json()
        assert len(data["items"]) == size
        return len(statements)

    event.listen(engine, "before_cursor_execute", capture)
    try:
        for url in (f"{API}/tracks", RANK):
            assert count(url, 1) == count(url, 5)
    finally:
        event.remove(engine, "before_cursor_execute", capture)


def test_average_rounds_half_hundredths_consistently(client, admin, user):
    song = add_track(client, admin)
    save(client, admin, board(10, (song, 1)))  # 9.00
    save(client, user, board(3, (song, 1)))  # 6.67
    row = rank(client, user)["items"][0]
    assert row["avg_score"] == row["track"]["community_avg_score"] == 7.84
    detail = client.get(f"{API}/tracks/{song['id']}", headers=headers(user)).json()
    assert detail["community_avg_score"] == 7.84
