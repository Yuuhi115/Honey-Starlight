from datetime import datetime
from uuid import UUID

import pytest
from sqlalchemy import func, select

from app.auth import bootstrap_admin
from app.models import User
from app.security import encode_token
from conftest import (
    ADMIN_EMAIL, ADMIN_PASSWORD, API, USER_PASSWORD, expect_error, expire_invite, headers,
    login, make_invite, register,
)


def test_health_bootstrap_and_profile(client, app, settings, admin):
    health = client.get(f"{API}/health")
    assert health.status_code == 200
    assert health.json() == {
        "status": "ok", "app": "honey-starlight", "version": "1.0.0",
        "server_time": health.json()["server_time"],
    }
    assert datetime.fromisoformat(health.json()["server_time"]).utcoffset().total_seconds() == 0
    assert set(admin) == {"user", "access_token", "refresh_token", "media_ticket"}
    assert admin["user"]["role"] == "admin"
    assert admin["user"]["nickname"] == "Studio"
    profile = client.get(f"{API}/users/me", headers=headers(admin))
    assert profile.json() == admin["user"]
    changed = client.patch(f"{API}/users/me", headers=headers(admin), json={"nickname": "星光"})
    assert changed.json()["nickname"] == "星光"
    with app.state.sessions() as db:
        bootstrap_admin(db, settings)
        assert db.scalar(select(func.count()).select_from(User)) == 1
        assert db.get(User, UUID(admin["user"]["id"])).nickname == "星光"


def test_invite_uses_duplicate_expired_and_revoked(client, app, admin):
    invite = make_invite(client, admin, max_uses=2, note="试听")
    first = register(client, invite)
    assert first.status_code == 201
    assert first.json()["user"]["role"] == "user"
    expect_error(register(client, invite, "LISTENER@example.com"), 409, "EMAIL_EXISTS")
    assert register(client, invite, "second@example.com").status_code == 201
    expect_error(register(client, invite, "third@example.com"), 409, "INVITE_CODE_INVALID")

    expired = make_invite(client, admin)
    expire_invite(app, expired)
    expect_error(register(client, expired, "third@example.com"), 409, "INVITE_CODE_INVALID")
    assert client.delete(f"{API}/admin/invites/{expired['id']}", headers=headers(admin)).status_code == 204

    listed = client.get(f"{API}/admin/invites", headers=headers(admin)).json()["items"]
    by_id = {item["id"]: item for item in listed}
    assert by_id[invite["id"]]["used_count"] == 2
    assert by_id[expired["id"]]["is_active"] is False


def test_disabled_unexpired_invite(client, admin):
    invite = make_invite(client, admin)
    assert client.delete(f"{API}/admin/invites/{invite['id']}", headers=headers(admin)).status_code == 204
    expect_error(register(client, invite), 409, "INVITE_CODE_INVALID")


def test_login_refresh_rotation_logout(client, admin, user):
    session = login(client, user["user"]["email"], USER_PASSWORD).json()
    old = {"refresh_token": session["refresh_token"]}
    rotated = client.post(f"{API}/auth/refresh", json=old)
    assert rotated.status_code == 200
    assert set(rotated.json()) == {"access_token", "refresh_token", "media_ticket"}
    assert rotated.json()["refresh_token"] != old["refresh_token"]
    expect_error(client.post(f"{API}/auth/refresh", json=old), 401, "UNAUTHORIZED")
    current = {"refresh_token": rotated.json()["refresh_token"]}
    expect_error(client.post(f"{API}/auth/logout", headers=headers(admin), json=current), 403, "FORBIDDEN")
    expect_error(client.post(f"{API}/auth/logout", json=current), 401, "UNAUTHORIZED")
    response = client.post(f"{API}/auth/logout", headers=headers(session), json=current)
    assert response.status_code == 204
    assert response.content == b""
    expect_error(client.post(f"{API}/auth/refresh", json=current), 401, "UNAUTHORIZED")


def test_password_change_revokes_sessions(client, user):
    endpoint = f"{API}/users/me/password"
    updated = {"old_password": USER_PASSWORD, "new_password": "New-Listener-Pass!"}
    rejected = client.put(endpoint, headers=headers(user), json={**updated, "old_password": "wrong"})
    expect_error(rejected, 400, "VALIDATION_ERROR")
    assert client.put(endpoint, headers=headers(user), json=updated).status_code == 204
    expect_error(client.post(f"{API}/auth/refresh", json={"refresh_token": user["refresh_token"]}),
                 401, "UNAUTHORIZED")
    expect_error(login(client, user["user"]["email"], USER_PASSWORD), 401, "UNAUTHORIZED")
    assert login(client, user["user"]["email"], updated["new_password"]).status_code == 200


def test_permission_isolation_and_ban(client, admin, user):
    expect_error(client.get(f"{API}/admin/tracks", headers=headers(user)), 403, "ADMIN_REQUIRED")
    expect_error(client.post(f"{API}/admin/tracks", headers=headers(user), json={"title": "No"}),
                 403, "ADMIN_REQUIRED")
    self_ban = client.patch(f"{API}/admin/users/{admin['user']['id']}/status", headers=headers(admin),
                            json={"status": "banned"})
    expect_error(self_ban, 403, "FORBIDDEN")
    status = f"{API}/admin/users/{user['user']['id']}/status"
    assert client.patch(status, headers=headers(admin), json={"status": "banned"}).json()["status"] == "banned"
    expect_error(client.get(f"{API}/users/me", headers=headers(user)), 403, "USER_BANNED")
    expect_error(login(client, user["user"]["email"], USER_PASSWORD), 403, "USER_BANNED")
    payload = {"refresh_token": user["refresh_token"]}
    expect_error(client.post(f"{API}/auth/refresh", json=payload), 403, "USER_BANNED")
    assert client.patch(status, headers=headers(admin), json={"status": "active"}).status_code == 200
    expect_error(client.post(f"{API}/auth/refresh", json=payload), 401, "UNAUTHORIZED")
    assert client.get(f"{API}/admin/users", headers=headers(admin), params={"q": "LISTENER"}).json()["total"] == 1


@pytest.mark.parametrize(("endpoint", "payload", "limit", "status", "code"), [
    ("login", {"email": ADMIN_EMAIL, "password": "bad"}, 10, 401, "UNAUTHORIZED"),
    ("register", {"email": "rate@example.com", "password": ADMIN_PASSWORD, "nickname": "Rate", "invite_code": "invalid"},
     5, 409, "INVITE_CODE_INVALID"),
])
def test_rate_limits(client, endpoint, payload, limit, status, code):
    url = f"{API}/auth/{endpoint}"
    for _ in range(limit):
        expect_error(client.post(url, json=payload), status, code)
    response = client.post(url, json=payload)
    expect_error(response, 429, "RATE_LIMITED")
    assert response.headers["Retry-After"] == "60"


def test_validation_and_access_expiry(client, settings, admin):
    expired = encode_token(settings, UUID(admin["user"]["id"]), "access", 1)
    expect_error(client.get(f"{API}/users/me", headers={"Authorization": f"Bearer {expired}"}),
                 401, "TOKEN_EXPIRED")
    expect_error(client.get(f"{API}/users/me", headers={"Authorization": f"Bearer {admin['media_ticket']}"}),
                 401, "UNAUTHORIZED")
    invalid = client.post(f"{API}/auth/login", json={"email": "invalid", "password": "hidden"})
    error = expect_error(invalid, 400, "VALIDATION_ERROR")
    assert error["details"][0]["location"] == ["body", "email"]
    assert "hidden" not in invalid.text
    expect_error(client.get(f"{API}/tracks/test", headers=headers(admin)), 400, "VALIDATION_ERROR")
    expect_error(client.get(f"{API}/unknown"), 404, "NOT_FOUND")


@pytest.mark.parametrize("origin", [
    "tauri://localhost", "http://tauri.localhost", "http://localhost:1420",
    "http://127.0.0.1:1421", "https://desktop.example.com",
])
def test_cors(client, origin):
    response = client.options(f"{API}/tracks", headers={
        "Origin": origin, "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "authorization,range",
    })
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin
