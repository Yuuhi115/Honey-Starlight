import base64
import hashlib
import smtplib
import socket
import ssl
from concurrent.futures import ThreadPoolExecutor
from io import StringIO
from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import UUID

import pytest
from alembic import command
from alembic.migration import MigrationContext
from cryptography.fernet import Fernet
from sqlalchemy import delete, inspect, select
from sqlalchemy.exc import IntegrityError

from app import auth, mailer, security, sessions
from app.db import database_engine
from app.models import ClientThemeConfig, InviteCode, SmtpConfig, User
from conftest import (
    ADMIN_EMAIL, API, USER_PASSWORD, expect_error, expire_invite, headers, login,
    make_invite, make_registration, migration_config, register,
)

SMTP = f"{API}/admin/config/smtp"
TEST = SMTP + "/test"
BOOT = f"{API}/config/bootstrap"
SEND = f"{API}/auth/email-code/send"
REGISTER = f"{API}/auth/register"
LOGIN = f"{API}/auth/login-code"
RESET = f"{API}/auth/password/reset"
EMAIL = "listener@example.com"
ACCOUNT = "sender@163.com"
SECRET = "test-only-authorization-secret"
CONFIG = {"username": ACCOUNT, "password": SECRET}
CODE = "001234"


@pytest.fixture(autouse=True)
def smtp(monkeypatch):
    # Exercise the complete mailer including message construction, without network access.
    client = MagicMock()
    client.__enter__.return_value = client
    for name in ("SMTP", "SMTP_SSL"):
        monkeypatch.setattr(smtplib, name, MagicMock(return_value=client))
    monkeypatch.setattr(auth.secrets, "randbelow", lambda n: 1234)
    return client


@pytest.fixture
def clock(monkeypatch):
    timer = SimpleNamespace(now=1000)
    monkeypatch.setattr(sessions, "time", SimpleNamespace(monotonic=lambda: timer.now))
    monkeypatch.setattr(security, "time", SimpleNamespace(time=lambda: timer.now))
    return timer


def configure(client, admin, **values):
    response = client.put(SMTP, headers=headers(admin), json={**CONFIG, "enabled": True, **values})
    assert response.status_code == 200, response.text
    return response.json()


def send(client, purpose="login", email=EMAIL, **data):
    return client.post(SEND, json={"email": email, "purpose": purpose, **data})


def verify(client, endpoint=LOGIN, code=CODE, email=EMAIL):
    data = {"email": email, "verification_code": code}
    if endpoint == RESET:
        data["new_password"] = "new-password"
    return client.post(endpoint, json=data)


def test_empty_config_and_disabled_service(client, admin, app, smtp):
    with app.state.sessions() as db:
        db.execute(delete(SmtpConfig))
        db.execute(delete(ClientThemeConfig))
        db.commit()
    assert client.get(BOOT).json() == {
        "client_server_url": None, "updated_at": None, "email_verification_enabled": False,
    }
    assert client.get(SMTP, headers=headers(admin)).json() == {
        "enabled": False, "host": "smtp.163.com", "port": 465, "security": "ssl", "username": None,
        "has_password": False, "from_name": "Honey & Starlight", "from_email": None,
        "is_ready": False, "updated_at": None,
    }
    expect_error(client.post(TEST, headers=headers(admin), json={"to_email": EMAIL}), 400, "VALIDATION_ERROR")
    expect_error(client.put(SMTP, headers=headers(admin), json={"enabled": True}), 400, "VALIDATION_ERROR")
    for response in (send(client), verify(client), verify(client, RESET)):
        expect_error(response, 503, "EMAIL_SERVICE_DISABLED")
    smtp.send_message.assert_not_called()
    assert register(client, make_invite(client, admin)).status_code == 201
    assert configure(client, admin)["is_ready"]
    assert client.get(BOOT).json()["email_verification_enabled"] is True
    assert login(client).status_code == 200


def test_smtp_encryption_partial_update_and_clear(client, app, settings, admin):
    staff = headers(admin)
    saved = configure(client, admin)
    assert saved["has_password"] and saved["is_ready"] and saved["enabled"]
    assert saved["updated_at"].endswith("Z")
    assert "password" not in saved and "password_encrypted" not in saved
    with app.state.sessions() as db:
        encrypted = db.get(SmtpConfig, 1).password_encrypted
    key = hashlib.sha256((settings.jwt_secret.get_secret_value() + ":smtp-config-v1").encode()).digest()
    assert Fernet(base64.urlsafe_b64encode(key)).decrypt(encrypted.encode()).decode() == SECRET
    assert SECRET not in encrypted
    assert client.get(SMTP, headers=staff).json() == saved
    for change in ({"from_name": "星光"}, {"password": ""}, {"password": None}, {"password": "  "}):
        response = client.put(SMTP, headers=staff, json=change)
        assert response.json()["from_name"] == "星光"
        assert encrypted not in response.text and SECRET not in response.text
        with app.state.sessions() as db:
            assert db.get(SmtpConfig, 1).password_encrypted == encrypted
    cleared = client.put(SMTP, headers=staff, json={"clear_password": True, "password": "ignored"}).json()
    assert not any(cleared[k] for k in ("enabled", "has_password", "is_ready"))
    assert client.get(BOOT).json()["email_verification_enabled"] is False
    with app.state.sessions() as db:
        assert db.get(SmtpConfig, 1).password_encrypted is None


def test_invalid_config_never_overwrites_saved_values(client, admin):
    saved = configure(client, admin)
    staff = headers(admin)
    for change in [
        {"port": 0}, {"port": 65536}, {"host": " "}, {"host": "smtp://163.com"},
        {"security": "tls"}, {"from_name": "Name\r\nBcc: test@example.com"}, {"from_email": "invalid"},
        {"username": None}, {"password_encrypted": SECRET}, {"enabled": None},
    ]:
        response = client.put(SMTP, headers=staff, json={**change, "password": SECRET})
        expect_error(response, 400, "VALIDATION_ERROR")
        assert SECRET not in response.text
    assert client.get(SMTP, headers=staff).json() == saved


def test_unreadable_secret_does_not_enable_verification(client, app, admin, smtp):
    configure(client, admin)
    with app.state.sessions() as db:
        db.get(SmtpConfig, 1).password_encrypted = "bad-token"
        db.commit()
    assert not client.get(BOOT).json()["email_verification_enabled"]
    assert not client.get(SMTP, headers=headers(admin)).json()["is_ready"]
    expect_error(send(client), 503, "EMAIL_SERVICE_DISABLED")
    expect_error(client.post(TEST, headers=headers(admin), json={"to_email": EMAIL}), 400, "VALIDATION_ERROR")
    smtp.login.assert_not_called()


def test_smtp_admin_only(client, user, smtp):
    for method, url, payload in [("GET", SMTP, None), ("PUT", SMTP, CONFIG), ("POST", TEST, {"to_email": EMAIL})]:
        expect_error(client.request(method, url, json=payload), 401, "UNAUTHORIZED")
        expect_error(client.request(method, url, json=payload, headers=headers(user)), 403, "ADMIN_REQUIRED")
    smtp.send_message.assert_not_called()


def test_163_ssl_test_before_enabling(client, admin, smtp):
    saved = configure(client, admin, enabled=False, from_name="蜂蜜与星光")
    assert saved["is_ready"] and not saved["enabled"]
    expect_error(send(client), 503, "EMAIL_SERVICE_DISABLED")
    response = client.post(TEST, headers=headers(admin), json={"to_email": EMAIL})
    assert response.status_code == 200
    assert response.json() == {"ok": True, "message": f"测试邮件已发送至 {EMAIL}"}
    smtplib.SMTP.assert_not_called()
    args, kwargs = smtplib.SMTP_SSL.call_args
    assert args == ("smtp.163.com", 465)
    assert kwargs["timeout"] == 15 and kwargs["context"].verify_mode == ssl.CERT_REQUIRED
    smtp.starttls.assert_not_called()
    smtp.login.assert_called_once_with(ACCOUNT, SECRET)
    message = smtp.send_message.call_args.args[0]
    assert message["From"].addresses[0].display_name == "蜂蜜与星光"
    assert message["From"].addresses[0].addr_spec == ACCOUNT
    assert message["To"] == EMAIL and "测试邮件" in message["Subject"]
    assert message["Date"].datetime.tzinfo and message["Message-ID"].endswith("@163.com>")
    for part in ("plain", "html"):
        assert "测试邮件" in message.get_body((part,)).get_content()
    assert SECRET not in message.as_string()


@pytest.mark.parametrize("mode", ["starttls", "none"])
def test_custom_server(client, admin, smtp, mode):
    configure(client, admin, host="smtp.example.com", port=587, security=mode, from_email="other@example.com")
    assert client.post(TEST, headers=headers(admin), json={"to_email": EMAIL}).status_code == 200
    smtplib.SMTP.assert_called_once_with("smtp.example.com", 587, timeout=15)
    smtplib.SMTP_SSL.assert_not_called()
    methods = [call[0] for call in smtp.method_calls]
    assert methods == (["starttls"] if mode == "starttls" else []) + ["login", "send_message"]
    assert smtp.send_message.call_args.args[0]["From"].addresses[0].addr_spec == "other@example.com"


@pytest.mark.parametrize("exc,diagnosis", [
    (smtplib.SMTPAuthenticationError(535, SECRET.encode()), "535"),
    (smtplib.SMTPSenderRefused(553, SECRET.encode(), ACCOUNT), "553"),
    (TimeoutError(SECRET), "超时"),
    (ConnectionRefusedError(SECRET), "拒绝"),
    (socket.gaierror(SECRET), "DNS"),
    (smtplib.SMTPException(SECRET), "发送失败"),
])
def test_smtp_diagnostics_are_sanitized(client, admin, smtp, exc, diagnosis, caplog):
    configure(client, admin)
    smtp.login.side_effect = exc
    response = client.post(TEST, headers=headers(admin), json={"to_email": EMAIL})
    error = expect_error(response, 502, "EMAIL_SEND_FAILED")
    assert diagnosis in error["message"]
    assert SECRET not in response.text and SECRET not in caplog.text


def test_registration_prechecks_then_redeems_only_on_success(client, app, admin, smtp):
    configure(client, admin)
    invite = make_invite(client, admin)
    expired = make_invite(client, admin)
    expire_invite(app, expired)
    disabled = make_invite(client, admin)
    client.delete(f"{API}/admin/invites/{disabled['id']}", headers=headers(admin))
    for invalid in [None, "missing", expired["code"], disabled["code"]]:
        expect_error(send(client, "register", invite_code=invalid), 409, "INVITE_CODE_INVALID")
    expect_error(send(client, "register", ADMIN_EMAIL, invite_code=invite["code"]), 409, "EMAIL_EXISTS")
    expect_error(send(client, "unknown"), 400, "VALIDATION_ERROR")
    smtp.send_message.assert_not_called()
    sent = send(client, "register", EMAIL.upper(), invite_code=invite["code"])
    assert sent.status_code == 200
    assert sent.json() == {"sent": True, "expires_in_sec": 600, "cooldown_sec": 60}
    message = smtp.send_message.call_args.args[0]
    assert "注册" in message["Subject"] and message["To"] == EMAIL
    for part in ("plain", "html"):
        content = message.get_body((part,)).get_content()
        assert CODE in content and "10 分钟" in content
    key = sessions.email_key("register", EMAIL)
    assert app.state.cache.codes[key].digest == hashlib.sha256(f"register:{EMAIL}:{CODE}".encode()).hexdigest()
    data = make_registration(invite)
    expect_error(client.post(REGISTER, json=data), 400, "EMAIL_CODE_INVALID")
    expect_error(client.post(REGISTER, json={**data, "verification_code": "1234"}), 400, "EMAIL_CODE_INVALID")
    data["verification_code"] = CODE
    expect_error(client.post(REGISTER, json={**data, "invite_code": "bad"}), 409, "INVITE_CODE_INVALID")
    with app.state.sessions() as db:
        assert db.get(InviteCode, UUID(invite["id"])).used_count == 0
        assert db.scalar(select(User.id).where(User.email == EMAIL)) is None
    result = client.post(REGISTER, json=data)
    assert result.status_code == 201 and set(result.json()) == set(admin)
    expect_error(client.post(REGISTER, json=data), 400, "EMAIL_CODE_INVALID")
    expect_error(send(client, "register", "another@example.com", invite_code=invite["code"]),
                 409, "INVITE_CODE_INVALID")


@pytest.mark.parametrize("purpose,endpoint", [("login", LOGIN), ("reset_password", RESET)])
def test_unknown_and_banned_before_send_and_after_issue(client, admin, user, smtp, purpose, endpoint):
    configure(client, admin)
    expect_error(send(client, purpose, "missing@example.com"), 404, "USER_NOT_FOUND")
    assert send(client, purpose).status_code == 200
    url = f"{API}/admin/users/{user['user']['id']}/status"
    assert client.patch(url, headers=headers(admin), json={"status": "banned"}).status_code == 200
    expect_error(verify(client, endpoint), 403, "USER_BANNED")
    other = "login" if purpose == "reset_password" else "reset_password"
    expect_error(send(client, other), 403, "USER_BANNED")
    smtp.send_message.assert_called_once()


def test_smtp_failure_rolls_back_code_and_cooldown(client, admin, user, smtp, caplog):
    configure(client, admin)
    smtp.send_message.side_effect = TimeoutError(SECRET)
    failed = send(client)
    expect_error(failed, 502, "EMAIL_SEND_FAILED")
    assert SECRET not in failed.text and SECRET not in caplog.text
    expect_error(verify(client), 400, "EMAIL_CODE_INVALID")
    smtp.send_message.side_effect = None
    assert send(client).status_code == 200
    assert verify(client).status_code == 200


def test_login_cooldown_expiry_and_scoping(client, admin, user, clock, smtp):
    configure(client, admin)
    assert send(client).status_code == 200
    expect_error(verify(client, RESET), 400, "EMAIL_CODE_INVALID")
    expect_error(verify(client, email=ADMIN_EMAIL), 400, "EMAIL_CODE_INVALID")
    clock.now += 17
    blocked = send(client, email=EMAIL.upper())
    expect_error(blocked, 429, "EMAIL_CODE_COOLDOWN")
    assert blocked.headers["Retry-After"] == "43"
    assert send(client, "reset_password").status_code == 200
    clock.now += 43
    assert send(client).status_code == 200
    assert smtp.send_message.call_count == 3
    clock.now += 600
    expect_error(verify(client), 400, "EMAIL_CODE_INVALID")


def test_fifth_wrong_code_invalidates_without_releasing_cooldown(client, admin, user, clock):
    configure(client, admin)
    assert send(client).status_code == 200
    for _ in range(5):
        expect_error(verify(client, code="999999"), 400, "EMAIL_CODE_INVALID")
    expect_error(verify(client), 400, "EMAIL_CODE_INVALID")
    expect_error(send(client), 429, "EMAIL_CODE_COOLDOWN")
    clock.now += 60
    assert send(client).status_code == 200
    assert verify(client).status_code == 200


def test_code_login_and_password_reset_revoke_all_refresh_tokens(client, admin, user, smtp):
    configure(client, admin)
    assert send(client).status_code == 200
    assert "登录" in smtp.send_message.call_args.args[0]["Subject"]
    for _ in range(4):
        expect_error(verify(client, code="999999"), 400, "EMAIL_CODE_INVALID")
    result = verify(client, email=EMAIL.upper())
    assert result.status_code == 200
    session = result.json()
    assert set(session) == set(user) and session["user"] == user["user"]
    assert client.get(f"{API}/users/me", headers=headers(session)).json() == user["user"]
    expect_error(verify(client), 400, "EMAIL_CODE_INVALID")
    assert send(client, "reset_password").status_code == 200
    assert "重置密码" in smtp.send_message.call_args.args[0]["Subject"]
    expect_error(verify(client, RESET, code="999999"), 400, "EMAIL_CODE_INVALID")
    third = login(client, EMAIL, USER_PASSWORD).json()
    response = verify(client, RESET)
    assert response.status_code == 204 and response.content == b""
    expect_error(verify(client, RESET), 400, "EMAIL_CODE_INVALID")
    for old in (user, session, third):
        expect_error(client.post(f"{API}/auth/refresh", json={"refresh_token": old["refresh_token"]}),
                     401, "UNAUTHORIZED")
    assert client.post(f"{API}/auth/refresh", json={"refresh_token": admin["refresh_token"]}).status_code == 200
    expect_error(login(client, EMAIL, USER_PASSWORD), 401, "UNAUTHORIZED")
    assert login(client, EMAIL, "new-password").status_code == 200


@pytest.mark.parametrize("endpoint", [LOGIN, RESET])
def test_verification_ip_rate_limit(client, admin, endpoint):
    configure(client, admin)
    for _ in range(10):
        expect_error(verify(client, endpoint), 400, "EMAIL_CODE_INVALID")
    expect_error(verify(client, endpoint), 429, "RATE_LIMITED")


def test_email_limit_across_purposes_and_shorter_windows(client, admin, user, clock, smtp):
    configure(client, admin)
    for i in range(10):
        assert send(client, "login" if i % 2 else "reset_password").status_code == 200
        clock.now += 61
        expect_error(verify(client, code="999999"), 400, "EMAIL_CODE_INVALID")
    clock.now += 3600
    blocked = send(client, email=EMAIL.upper())
    expect_error(blocked, 429, "RATE_LIMITED")
    assert blocked.headers["Retry-After"] == "86400"
    assert smtp.send_message.call_count == 10
    clock.now += 86400
    assert send(client).status_code == 200


def test_ip_limit_across_emails(client, admin, clock, smtp):
    configure(client, admin)
    invite = make_invite(client, admin)
    for i in range(20):
        assert send(client, "register", f"fan{i}@example.com", invite_code=invite["code"]).status_code == 200
    blocked = send(client, "register", invite_code=invite["code"])
    expect_error(blocked, 429, "RATE_LIMITED")
    assert blocked.headers["Retry-After"] == "3600"
    assert smtp.send_message.call_count == 20
    clock.now += 3600
    assert send(client, "register", invite_code=invite["code"]).status_code == 200


def test_concurrent_send_redeem_and_late_rollback(clock):
    cache = sessions.MemorySessions()
    key = sessions.email_key("login", EMAIL)
    digest = sessions.email_digest("login", EMAIL, CODE)
    with ThreadPoolExecutor(4) as pool:
        results = list(pool.map(lambda i: cache.store_email_code(key, str(i), digest), range(4)))
        assert sorted(results) == [0, 60, 60, 60]
        old = cache.check_email_code(key, digest)
        clock.now += 60
        assert cache.store_email_code(key, "new", digest) == 0
        cache.rollback_email_code(key, old)
        assert not cache.consume_email_code(key, old)
        assert cache.email_cooldown(key) == 60
        assert cache.check_email_code(key, digest) == "new"
        assert sum(pool.map(lambda _: cache.consume_email_code(key, "new"), range(4))) == 1
        assert cache.email_cooldown(key) == 60


def test_0007_round_trip_preserves_data_and_constraints():
    engine = database_engine("sqlite:///:memory:")
    try:
        with engine.begin() as conn:
            cfg = migration_config(conn)
            command.upgrade(cfg, "0006")
            conn.execute(User.__table__.insert().values(email=EMAIL, nickname="Fan", password_hash="old"))
            tables = set(inspect(conn).get_table_names()) - {"alembic_version"}

            def snapshot():
                return {name: conn.exec_driver_sql(f"SELECT * FROM {name}").all() for name in tables}

            before = snapshot()
            for action, revision in [(command.upgrade, "0007"), (command.downgrade, "0006"), (command.upgrade, "0007")]:
                action(cfg, revision)
                assert MigrationContext.configure(conn).get_current_revision() == revision
                assert snapshot() == before
                if revision == "0006":
                    assert not inspect(conn).has_table("smtp_config")
                    continue
                row = conn.execute(select(SmtpConfig.__table__)).mappings().one()
                assert row["id"] == 1 and not row["enabled"] and row["updated_at"].tzinfo
                assert row["host"] == "smtp.163.com" and row["port"] == 465 and row["security"] == "ssl"
                assert row["from_name"] == "Honey & Starlight" and row["password_encrypted"] is None
                for invalid in ("id=2", "port=0", "port=65536", "security='invalid'"):
                    with pytest.raises(IntegrityError):
                        conn.exec_driver_sql(f"UPDATE smtp_config SET {invalid}")
    finally:
        engine.dispose()


def test_postgresql_0007_offline_sql(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://localhost/offline")
    cfg = migration_config(None)
    cfg.output_buffer = StringIO()
    command.upgrade(cfg, "0006:0007", sql=True)
    ddl = cfg.output_buffer.getvalue()
    assert "CREATE TABLE smtp_config" in ddl and "INSERT INTO smtp_config" in ddl
    assert "TIMESTAMP WITH TIME ZONE" in ddl and "DEFAULT false" in ddl
    assert "ALTER TABLE" not in ddl
    cfg.output_buffer = StringIO()
    command.downgrade(cfg, "0007:0006", sql=True)
    assert "DROP TABLE smtp_config" in cfg.output_buffer.getvalue()
