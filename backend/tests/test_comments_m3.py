from datetime import datetime, timedelta
from itertools import count
from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app.models import CommentLike, utcnow
from conftest import API, add_album, add_track, expect_error, headers

COMMENTS = f"{API}/admin/comments"
REPORTS = f"{API}/admin/reports"
STATS = f"{API}/admin/system/stats"


@pytest.fixture(autouse=True)
def comment_clock(monkeypatch):
    # The first reply and the reply to it deliberately share a Windows clock tick.
    start = utcnow()
    ticks = count()
    monkeypatch.setattr("app.comments.utcnow", lambda: start + timedelta(seconds=(next(ticks) + 1) // 2))


def post(client, session, url, content, parent=None):
    response = client.post(url, headers=headers(session), json={"content": content, "parent_id": parent})
    assert response.status_code == 201, response.text
    return response.json()


def path(comment):
    return f"{API}/comments/{comment['id']}"


@pytest.mark.parametrize("kind", ["track", "album"])
def test_threads_likes_permissions_and_counts(client, admin, user, kind):
    target = (add_track if kind == "track" else add_album)(client, admin)
    detail = f"{API}/{kind}s/{target['id']}"
    url = detail + "/comments"
    auth = headers(user)
    first = post(client, user, url, "  最高！  ")
    assert first["content"] == "最高！" and first["target_type"] == kind
    second = post(client, admin, url, "回复", first["id"])
    assert second["reply_to_nickname"] is None and second["user"]["role"] == "admin"
    third = post(client, user, url, "谢谢", second["id"])
    assert third["parent_id"] == first["id"] and third["reply_to_nickname"] == "Studio"
    assert datetime.fromisoformat(third["created_at"]) > datetime.fromisoformat(second["created_at"])
    latest = post(client, admin, url, "最新")
    expect_error(client.delete(path(latest), headers=auth), 403, "FORBIDDEN")
    assert client.get(detail, headers=auth).json()["comment_count"] == 4
    for method, liked in [(client.post, True), (client.delete, False), (client.post, True)]:
        for _ in range(2):
            assert method(path(first) + "/like", headers=auth).json() == {
                "like_count": int(liked), "liked_by_me": liked,
            }
    client.post(path(second) + "/like", headers=auth)
    result = client.get(url + "?page_size=1", headers=auth).json()
    assert result["total"] == 2 and result["items"] == [latest]
    hot = client.get(url + "?sort=hot&page_size=1", headers=auth).json()["items"][0]
    assert hot["id"] == first["id"] and hot["reply_count"] == 2 and hot["liked_by_me"]
    assert [item["id"] for item in hot["replies"]] == [second["id"], third["id"]]
    assert hot["replies"][0]["liked_by_me"]
    assert not client.get(url + "?page=2&page_size=1", headers=headers(admin)).json()["items"][0]["liked_by_me"]
    report = client.post(path(second) + "/report", headers=auth, json={"reason": "test"})
    assert report.status_code == 201
    assert client.delete(path(first), headers=auth).status_code == 204
    assert client.get(detail, headers=auth).json()["comment_count"] == 1
    with client.app.state.sessions() as db:
        assert db.scalar(select(func.count()).select_from(CommentLike)) == 0
    audit = client.get(REPORTS + "?status=all", headers=headers(admin)).json()["items"][0]
    assert audit["comment_id"] is audit["comment"] is None
    expect_error(client.post(path(third) + "/like", headers=auth), 404, "NOT_FOUND")
    new = post(client, user, url, "new")
    assert client.delete(path(new), headers=headers(admin)).status_code == 204
    assert client.delete(f"{API}/admin/{kind}s/{target['id']}", headers=headers(admin)).status_code == 204
    assert client.get(COMMENTS, headers=headers(admin)).json()["total"] == 0


def test_validation_visibility_and_rate_limit(client, admin, user):
    url = f"{API}/tracks/{add_track(client, admin)['id']}/comments"
    album = f"{API}/albums/{add_album(client, admin)['id']}/comments"
    draft = f"{API}/tracks/{add_track(client, admin, status='draft')['id']}/comments"
    auth = headers(user)
    expect_error(client.get(url), 401, "UNAUTHORIZED")
    expect_error(client.get(draft, headers=auth), 404, "NOT_FOUND")
    expect_error(client.post(draft, headers=auth, json={"content": "x"}), 404, "NOT_FOUND")
    private = post(client, admin, draft, "后台")
    expect_error(client.post(path(private) + "/like", headers=auth), 404, "NOT_FOUND")
    parent = post(client, admin, album, "album")
    for body in [{"content": v} for v in (" ", "x" * 501, "<img src=x>", "<script>alert(1)</script>")] + [
        {"content": "hi", "image_url": "/x"}, {"content": "hi", "parent_id": parent["id"]},
        {"content": "hi", "parent_id": str(uuid4())},
    ]:
        expect_error(client.post(url, headers=auth, json=body), 400, "VALIDATION_ERROR")
    for _ in range(10):
        post(client, user, url, " " + "歌" * 500)
    response = client.post(album, headers=auth, json={"content": "one more"})
    expect_error(response, 429, "RATE_LIMITED")
    assert response.headers["retry-after"] == "60"
    post(client, admin, url, "管理员不受其他用户限流影响")


def test_admin_search_and_moderation(client, admin, user):
    url = f"{API}/tracks/{add_track(client, admin)['id']}/comments"
    album = f"{API}/albums/{add_album(client, admin)['id']}/comments"
    root = post(client, user, url, "起点")
    reply = post(client, admin, url, "子回复", root["id"])
    post(client, admin, album, "专辑")
    auth = headers(admin)
    for route in (COMMENTS, REPORTS):
        expect_error(client.get(route, headers=headers(user)), 403, "ADMIN_REQUIRED")
    for q, total in [("星夜", 1), ("子回复", 1), ("twilight", 2), ("midnight", 1), ("%", 0)]:
        result = client.get(COMMENTS, params={"q": q}, headers=auth).json()
        assert result["total"] == total
    items = client.get(COMMENTS + "?target_type=track", headers=auth).json()["items"]
    assert [c["id"] for c in items] == [reply["id"], root["id"]]
    assert items[1]["reply_count"] == 1 and items[1]["replies"] == []
    assert items[0]["target_title"] == "Twilight Line"
    route = path(root) + "/report"
    for invalid in ["  ", "x" * 201]:
        expect_error(client.post(route, headers=auth, json={"reason": invalid}), 400, "VALIDATION_ERROR")
    reason = {"reason": " 广告 "}
    record = client.post(route, headers=auth, json=reason)
    assert record.status_code == 201 and record.json()["reason"] == "广告"
    expect_error(client.post(route, headers=auth, json=reason), 409, "CONFLICT")
    pending = client.get(REPORTS, headers=auth).json()["items"][0]
    assert pending["comment"]["target_title"] == "Twilight Line"
    assert pending["comment"]["user"] == root["user"] and pending["reporter"]["role"] == "admin"
    patch = REPORTS + "/" + pending["id"]
    expect_error(client.patch(patch, headers=headers(user), json={"status": "resolved"}), 403, "ADMIN_REQUIRED")
    dismissed = client.patch(patch, headers=auth, json={"status": "dismissed"}).json()
    assert dismissed["status"] == "dismissed" and dismissed["comment_id"] == root["id"]
    assert client.post(route, headers=auth, json=reason).status_code == 201
    report_id = client.post(route, headers=headers(user), json=reason).json()["id"]
    client.post(path(reply) + "/report", headers=headers(user), json=reason)
    stats = client.get(STATS, headers=auth).json()
    assert stats["pending_report_count"] == stats["comment_count"] == 3
    result = client.patch(REPORTS + "/" + report_id, headers=auth, json={
        "status": "resolved", "delete_comment": True,
    }).json()
    assert result["resolved_by"] == admin["user"]["id"] and result["resolved_at"]
    assert result["comment"] is result["comment_id"] is None
    for status, count in [("pending", 0), ("resolved", 3), ("dismissed", 1), ("all", 4)]:
        data = client.get(REPORTS, params={"status": status}, headers=auth).json()
        assert data["total"] == count and all(r["comment"] is None for r in data["items"])
    stats = client.get(STATS, headers=auth).json()
    assert stats["pending_report_count"] == 0 and stats["comment_count"] == 1
