from io import StringIO
from uuid import uuid4

import pytest
from alembic import command
from sqlalchemy import inspect
from sqlalchemy.exc import IntegrityError

from app.db import database_engine
from app.models import Track, TrackLyrics
from conftest import API, add_track, expect_error, headers, migration_config

LINES = [
    {"time_ms": 1200, "text": "星が見える", "translation": "看得见星星", "romaji": "Hoshi ga mieru"},
    {"time_ms": 3400, "text": "[笑场]", "translation": "[笑场]", "romaji": "[warai]"},
    {"time_ms": 5200, "text": "もう一度！", "translation": "再来一次！", "romaji": "Mou ichido!"},
]


@pytest.mark.parametrize("release_type", ["stream_cut", "live"])
def test_ai_byok_lyrics_lifecycle(client, admin, user, release_type):
    track = add_track(client, admin, release_type=release_type, category="live")
    assert track["lyrics_supported"] is True and track["has_lyrics"] is False
    detail = f"{API}/tracks/{track['id']}"
    edit = f"{API}/admin/tracks/{track['id']}/lyrics"
    auth = headers(user)
    staff = headers(admin)
    empty = client.get(f"{detail}/lyrics", headers=auth)
    assert empty.status_code == 200
    assert empty.json() == {
        "track_id": track["id"], "lyrics_supported": True, "has_lyrics": False,
        "offset_ms": 0, "has_translation": False, "has_romaji": False, "source": None, "lines": [],
    }

    payload = {"offset_ms": -250, "source": "ai_byok", "lines": LINES[::-1]}
    expect_error(client.put(edit, headers=auth, json=payload), 403, "ADMIN_REQUIRED")
    saved = client.put(edit, headers=staff, json=payload)
    assert saved.status_code == 200, saved.text
    data = saved.json()
    assert data["lyrics_supported"] is True and data["has_lyrics"] is True
    assert data["has_translation"] is True and data["has_romaji"] is True
    assert data["source"] == "ai_byok" and data["offset_ms"] == -250
    assert data["lines"] == LINES and data["updated_at"]

    invalid = client.put(edit, headers=staff, json={**payload, "source": "unknown"})
    expect_error(invalid, 400, "VALIDATION_ERROR")
    fetched = client.get(f"{detail}/lyrics", headers=auth)
    assert fetched.status_code == 200 and fetched.json() == data
    summary = client.get(detail, headers=auth).json()
    assert summary["lyrics_supported"] is True and summary["has_lyrics"] is True

    assert client.delete(edit, headers=staff).status_code == 204
    assert client.get(f"{detail}/lyrics", headers=auth).json() == empty.json()
    summary = client.get(detail, headers=auth).json()
    assert summary["lyrics_supported"] is True and summary["has_lyrics"] is False


def test_lyrics_source_migration_round_trip():
    engine = database_engine("sqlite:///:memory:")
    try:
        with engine.begin() as conn:
            cfg = migration_config(conn)
            command.upgrade(cfg, "0005")

            def insert_lyrics(source):
                track_id = uuid4()
                conn.execute(Track.__table__.insert().values(id=track_id, title=source, has_lyrics=True))
                conn.execute(TrackLyrics.__table__.insert().values(
                    track_id=track_id, source=source, lines_json=LINES, offset_ms=-250,
                    has_translation=True, has_romaji=True,
                ))

            def snapshot():
                rows = conn.exec_driver_sql("SELECT * FROM track_lyrics").mappings()
                return {row["track_id"]: dict(row) for row in rows}

            for source in ("manual", "netease", "lrclib", "youtube_sub"):
                insert_lyrics(source)
            original = snapshot()
            command.upgrade(cfg, "0006")
            assert snapshot() == original
            insert_lyrics("ai_byok")
            with pytest.raises(IntegrityError, match="lyrics_source"):
                conn.exec_driver_sql("UPDATE track_lyrics SET source = 'unknown'")

            expected = snapshot()
            assert len(expected) == 5
            for row in expected.values():
                if row["source"] == "ai_byok":
                    row["source"] = "manual"
            command.downgrade(cfg, "0005")
            assert snapshot() == expected
            with pytest.raises(IntegrityError, match="lyrics_source"):
                conn.exec_driver_sql("UPDATE track_lyrics SET source = 'ai_byok'")

            command.upgrade(cfg, "0006")
            assert snapshot() == expected
            insert_lyrics("ai_byok")
            checks = inspect(conn).get_check_constraints("track_lyrics")
            assert {c["name"] for c in checks} == {"lyrics_source", "lyrics_offset"}
            assert not conn.exec_driver_sql("PRAGMA foreign_key_check").all()
    finally:
        engine.dispose()


def test_postgresql_lyrics_source_offline_sql(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://localhost/offline")
    cfg = migration_config(None)

    def statements(action, revisions):
        cfg.output_buffer = StringIO()
        action(cfg, revisions, sql=True)
        return [line.strip() for line in cfg.output_buffer.getvalue().splitlines()
                if line.strip() and not line.startswith(("--", "BEGIN", "COMMIT", "UPDATE alembic_version"))]

    drop = "ALTER TABLE track_lyrics DROP CONSTRAINT lyrics_source;"
    add = "ALTER TABLE track_lyrics ADD CONSTRAINT lyrics_source CHECK (source IN "
    assert statements(command.upgrade, "0005:0006") == [
        drop, add + "('lrclib', 'youtube_sub', 'netease', 'manual', 'ai_byok'));",
    ]
    assert statements(command.downgrade, "0006:0005") == [
        "UPDATE track_lyrics SET source = 'manual' WHERE source = 'ai_byok';",
        drop, add + "('lrclib', 'youtube_sub', 'netease', 'manual'));",
    ]
