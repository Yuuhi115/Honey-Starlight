from uuid import UUID

from alembic import command
from alembic.migration import MigrationContext
from fastapi.testclient import TestClient
from sqlalchemy import inspect

from app.db import database_engine
from app.main import create_app
from app.models import InviteCode, PlaylistTrack, Track, TrackAlias, User
from app.security import hash_password
from conftest import API, add_album, headers, login, make_invite, migration_config


def test_upgrade_0001_preserves_all_m1_tables_and_records(settings):
    engine = database_engine("sqlite:///:memory:")
    try:
        with engine.begin() as conn:
            command.upgrade(migration_config(conn), "0001")
        with TestClient(create_app(settings, engine=engine)) as client:
            admin = login(client).json()
            # The current registration route requires smtp_config, absent in the M1 schema.
            invite = make_invite(client, admin)
            with client.app.state.sessions() as db:
                db.add(User(email="fan@example.com", nickname="Fan", password_hash=hash_password("test-pass")))
                db.get(InviteCode, UUID(invite["id"])).used_count = 1
                db.commit()
            user = login(client, "fan@example.com", "test-pass").json()
            album = add_album(client, admin)
            # Seed old rows without requesting summaries that now require the M3 tables.
            with client.app.state.sessions() as db:
                track = Track(title="Song", status="published", album_id=UUID(album["id"]),
                              aliases=[TrackAlias(alias="歌", lang="ja")])
                db.add(track)
                db.commit()
                track_id = track.id
            auth = headers(user)
            assert client.post(f"{API}/favorites/{track_id}", headers=auth).status_code == 204
            playlist = client.post(f"{API}/playlists", headers=auth, json={"name": "已有歌单"}).json()
            with client.app.state.sessions() as db:
                db.add(PlaylistTrack(playlist_id=UUID(playlist["id"]), track_id=track_id, position=0))
                db.commit()
            assert client.post(f"{API}/history/plays", headers=auth, json={"track_id": str(track_id)}).status_code == 204

            with engine.begin() as conn:
                tables = set(inspect(conn).get_table_names()) - {"alembic_version"}
                before = {name: conn.exec_driver_sql(f"SELECT * FROM {name}").all() for name in tables}
                assert len(tables) == 9 and all(before.values())
                command.upgrade(migration_config(conn), "0002")
                assert MigrationContext.configure(conn).get_current_revision() == "0002"
                assert set(inspect(conn).get_table_names()) == tables | {
                    "alembic_version", "track_lyrics", "client_theme_config",
                }
                assert {name: conn.exec_driver_sql(f"SELECT * FROM {name}").all() for name in tables} == before

            route = f"{API}/tracks/{track_id}"
            assert client.get(f"{route}/lyrics", headers=auth).json()["has_lyrics"] is False
            assert client.put(f"{API}/admin/tracks/{track_id}/lyrics", headers=headers(admin), json={
                "offset_ms": 0, "source": "manual", "lines": [{"time_ms": 0, "text": "首行"}],
            }).status_code == 200
            assert client.get(f"{route}/lyrics", headers=auth).json()["has_lyrics"] is True
            with engine.begin() as conn:
                command.upgrade(migration_config(conn), "head")
            assert client.get(route, headers=auth).json()["album_id"] == album["id"]
            assert client.get(f"{API}/playlists/{playlist['id']}", headers=auth).json()["tracks"][0]["id"] == str(track_id)
            assert client.get(f"{API}/config/client-theme", headers=auth).json()["backdrop_blur_px"] == 18
    finally:
        engine.dispose()


def test_upgrade_0002_adds_overlay_defaults_and_preserves_custom_theme():
    engine = database_engine("sqlite:///:memory:")
    try:
        with engine.begin() as conn:
            config = migration_config(conn)
            command.upgrade(config, "0002")
            conn.exec_driver_sql("""
                UPDATE client_theme_config
                SET hero_title = 'Custom Hero', hero_image_path = 'theme/hero_existing.webp',
                    backdrop_opacity = 0.72, accent_honey_light = '#ABC123'
                WHERE id = 1
            """)
            query = "SELECT * FROM client_theme_config"
            original = dict(conn.exec_driver_sql(query).mappings().one())

            command.upgrade(config, "0003")
            assert MigrationContext.configure(conn).get_current_revision() == "0003"
            assert dict(conn.exec_driver_sql(query).mappings().one()) == {
                **original, "hero_overlay_color": "dark", "hero_overlay_opacity": 0.45,
            }

            command.downgrade(config, "0002")
            assert dict(conn.exec_driver_sql(query).mappings().one()) == original
    finally:
        engine.dispose()
