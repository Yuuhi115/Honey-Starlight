from uuid import uuid4

from alembic import command
from alembic.migration import MigrationContext
from sqlalchemy import inspect

from app.db import database_engine
from app.models import Album, Track, TrackLyrics, User
from conftest import migration_config


def test_m3_round_trip_preserves_existing_tables():
    engine = database_engine("sqlite:///:memory:")
    added = {"comments", "comment_likes", "comment_reports", "user_tier_configs", "user_tier_entries"}
    try:
        with engine.begin() as conn:
            cfg = migration_config(conn)
            command.upgrade(cfg, "0003")
            album, track = uuid4(), uuid4()
            conn.execute(User.__table__.insert(), dict(email="a@example.com", nickname="Ada", password_hash="test"))
            conn.execute(Album.__table__.insert(), dict(id=album, title="Album"))
            conn.execute(Track.__table__.insert(), dict(id=track, title="Song", album_id=album, has_lyrics=True))
            conn.execute(TrackLyrics.__table__.insert(), dict(track_id=track, source="manual", lines_json=[]))
            tables = set(inspect(conn).get_table_names()) - {"alembic_version"}

            def snapshot():
                return {name: conn.exec_driver_sql(f"SELECT * FROM {name}").all() for name in tables}

            before = snapshot()
            for action, revision in [(command.upgrade, "0004"), (command.downgrade, "0003"), (command.upgrade, "0004")]:
                action(cfg, revision)
                assert MigrationContext.configure(conn).get_current_revision() == revision
                expected = tables | {"alembic_version"} | (added if revision == "0004" else set())
                assert set(inspect(conn).get_table_names()) == expected
                assert snapshot() == before
    finally:
        engine.dispose()
