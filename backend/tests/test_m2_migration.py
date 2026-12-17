from alembic import command
from alembic.migration import MigrationContext
from fastapi.testclient import TestClient
from sqlalchemy import inspect

from app.db import database_engine
from app.main import create_app
from conftest import API, add_album, add_track, headers, login, make_invite, migration_config, register


def test_upgrade_0001_preserves_all_m1_tables_and_records(settings):
    engine = database_engine("sqlite:///:memory:")
    try:
        with engine.begin() as conn:
            command.upgrade(migration_config(conn), "0001")
        with TestClient(create_app(settings, engine=engine)) as client:
            admin = login(client).json()
            user = register(client, make_invite(client, admin)).json()
            album = add_album(client, admin)
            track_id = add_track(client, admin, album_id=album["id"], aliases=[{"alias": "歌", "lang": "ja"}])["id"]
            auth = headers(user)
            assert client.post(f"{API}/favorites/{track_id}", headers=auth).status_code == 204
            playlist = client.post(f"{API}/playlists", headers=auth, json={"name": "已有歌单"}).json()
            assert client.post(f"{API}/playlists/{playlist['id']}/tracks", headers=auth,
                               json={"track_ids": [track_id]}).status_code == 200
            assert client.post(f"{API}/history/plays", headers=auth, json={"track_id": track_id}).status_code == 204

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
            assert client.get(route, headers=auth).json()["album_id"] == album["id"]
            assert client.get(f"{route}/lyrics", headers=auth).json()["has_lyrics"] is False
            assert client.put(f"{API}/admin/tracks/{track_id}/lyrics", headers=headers(admin), json={
                "offset_ms": 0, "source": "manual", "lines": [{"time_ms": 0, "text": "首行"}],
            }).status_code == 200
            assert client.get(f"{route}/lyrics", headers=auth).json()["has_lyrics"] is True
            assert client.get(f"{API}/config/client-theme", headers=auth).json()["backdrop_blur_px"] == 18
    finally:
        engine.dispose()
