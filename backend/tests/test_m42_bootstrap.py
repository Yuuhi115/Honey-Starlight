from datetime import datetime
from io import StringIO

import pytest
from alembic import command
from alembic.migration import MigrationContext
from sqlalchemy import delete, inspect

from app.db import database_engine
from app.models import ClientThemeConfig
from conftest import API, expect_error, headers, migration_config

BOOTSTRAP = f"{API}/config/bootstrap"
THEME = f"{API}/config/client-theme"
EDIT = f"{API}/admin/config/client-theme"
MAX_URL = "https://example.org/" + "x" * (255 - len("https://example.org/"))


def test_client_server_url_round_trip():
    engine = database_engine("sqlite:///:memory:")
    try:
        with engine.begin() as conn:
            cfg = migration_config(conn)
            command.upgrade(cfg, "0004")
            conn.exec_driver_sql("""
                UPDATE client_theme_config SET hero_title = 'Existing Hero', hero_overlay_color = 'cream',
                    hero_overlay_opacity = 0.7, backdrop_image_dark_path = 'theme/night.webp'
                WHERE id = 1
            """)

            def theme_row():
                return dict(conn.exec_driver_sql("SELECT * FROM client_theme_config").mappings().one())

            def theme_schema():
                return conn.exec_driver_sql(
                    "SELECT sql FROM sqlite_master WHERE type='table' AND name='client_theme_config'"
                ).scalar_one()

            original_schema = theme_schema()
            before = theme_row()
            tables = set(inspect(conn).get_table_names())
            for action, revision in [(command.upgrade, "0005"), (command.downgrade, "0004"), (command.upgrade, "0005")]:
                action(cfg, revision)
                assert MigrationContext.configure(conn).get_current_revision() == revision
                assert set(inspect(conn).get_table_names()) == tables
                if revision == "0005":
                    assert theme_row() == {**before, "client_server_url": None}
                    conn.exec_driver_sql("UPDATE client_theme_config SET client_server_url = 'https://example.org'")
                else:
                    assert theme_row() == before
                    assert theme_schema() == original_schema
    finally:
        engine.dispose()


def test_postgresql_offline_ddl(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://localhost/offline")
    cfg = migration_config(None)
    cfg.output_buffer = StringIO()
    command.upgrade(cfg, "0004:0005", sql=True)
    statements = [line.strip() for line in cfg.output_buffer.getvalue().splitlines()
                  if line.strip() and not line.startswith(("--", "BEGIN", "COMMIT", "UPDATE alembic_version"))]
    assert statements == ["ALTER TABLE client_theme_config ADD COLUMN client_server_url VARCHAR(255);"]


def test_anonymous_bootstrap_without_config(client, app):
    expect_error(client.get(THEME), 401, "UNAUTHORIZED")
    response = client.get(BOOTSTRAP)
    assert response.status_code == 200
    data = response.json()
    assert set(data) == {"client_server_url", "email_verification_enabled", "updated_at"}
    assert data["email_verification_enabled"] is False
    assert data["client_server_url"] is None
    assert datetime.fromisoformat(data["updated_at"]).utcoffset().total_seconds() == 0

    with app.state.sessions() as db:
        db.execute(delete(ClientThemeConfig))
        db.commit()
    response = client.get(BOOTSTRAP)
    assert response.status_code == 200
    assert response.json() == {"client_server_url": None, "email_verification_enabled": False, "updated_at": None}
    with app.state.sessions() as db:
        assert db.get(ClientThemeConfig, 1) is None


@pytest.mark.parametrize("url, clear", [
    ("http://127.0.0.1:8000", None),
    ("https://music.example.org/api", ""),
    ("http://[::1]:8080", "   "),
    (MAX_URL, None),
])
def test_server_url_updates_and_public_projection(client, admin, user, url, clear):
    payload = {"client_server_url": f"  {url}///  ", "hero_title": "Private theme"}
    expect_error(client.put(EDIT, headers=headers(user), json=payload), 403, "ADMIN_REQUIRED")
    saved = client.put(EDIT, headers=headers(admin), json=payload)
    assert saved.status_code == 200, saved.text
    assert saved.json()["client_server_url"] == url
    assert client.get(THEME, headers=headers(user)).json() == saved.json()
    assert client.get(BOOTSTRAP).json() == {
        "client_server_url": url, "email_verification_enabled": False, "updated_at": saved.json()["updated_at"],
    }

    partial = client.put(EDIT, headers=headers(admin), json={"hero_title": "Updated"})
    assert partial.json()["client_server_url"] == url
    cleared = client.put(EDIT, headers=headers(admin), json={"client_server_url": clear})
    assert cleared.status_code == 200 and cleared.json()["client_server_url"] is None
    assert client.get(BOOTSTRAP).json() == {
        "client_server_url": None, "email_verification_enabled": False, "updated_at": cleared.json()["updated_at"],
    }


def test_invalid_server_urls_leave_config_unchanged(client, admin):
    auth = headers(admin)
    saved = client.put(EDIT, headers=auth, json={"client_server_url": "https://example.org"}).json()
    for url in [
        "ftp://example.org", "javascript:alert(1)", "http://", "https://:8080", "http://bad host",
        "https://example.org/a b", "https://ex\tample.org", "https://example.org/\x00path",
        "https://example.org?a=1", "https://example.org#hash", "http://example.org?", "http://example.org#",
        "http://example.org:abc", "http://example.org:65536", "http://example.org:", "http://example.org:0",
        "http://[::1", "http://[::1]suffix", "http://prefix[::1]",
        "http://256.0.0.1", "https://-invalid.org", "https://user:secret@example.org",
        "https://example.org\\other", MAX_URL + "x",
    ]:
        response = client.put(EDIT, headers=auth, json={"client_server_url": url, "hero_title": "Invalid"})
        expect_error(response, 400, "VALIDATION_ERROR")
    assert client.get(THEME, headers=auth).json() == saved
