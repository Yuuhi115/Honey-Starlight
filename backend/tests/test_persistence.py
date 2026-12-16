from concurrent.futures import ThreadPoolExecutor

from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import inspect, select
from sqlalchemy.dialects import postgresql

from app.catalog import track_matches
from app.db import database_engine
from app.main import create_app
from app.models import Base, Track
from conftest import API, login, make_invite, migrate, migration_config, register


def test_migration_downgrade_and_upgrade():
    engine = database_engine("sqlite:///:memory:")
    try:
        migrate(engine)
        assert set(inspect(engine).get_table_names()) == set(Base.metadata.tables) | {"alembic_version"}
        with engine.begin() as connection:
            command.downgrade(migration_config(connection), "base")
        assert set(inspect(engine).get_table_names()) == {"alembic_version"}
        migrate(engine)
        with engine.begin() as connection:
            command.check(migration_config(connection))
    finally:
        engine.dispose()


def test_postgresql_search_compiles_parameterized_joins():
    statement = select(Track.id).where(Track.status == "published", track_matches("%_暮光"))
    compiled = statement.compile(dialect=postgresql.dialect())
    query = str(compiled)
    assert "ILIKE" in query and "EXISTS" in query
    assert "track_aliases" in query and "albums" in query
    assert "/%/_暮光" in compiled.params.values()


def test_concurrent_invite_consumption_and_refresh_rotation(tmp_path, settings):
    url = f"sqlite:///{(tmp_path / 'concurrent.db').as_posix()}"
    engine = database_engine(url)
    try:
        migrate(engine)
        with TestClient(create_app(settings, engine=engine)) as client, ThreadPoolExecutor(2) as pool:
            admin = login(client).json()
            invite = make_invite(client, admin, max_uses=1)
            attempts = [pool.submit(register, client, invite, f"listener{index}@example.com") for index in range(2)]
            responses = [attempt.result() for attempt in attempts]
            assert sorted(item.status_code for item in responses) == [201, 409]
            denied = next(item for item in responses if item.status_code == 409)
            assert denied.json()["error"]["code"] == "INVITE_CODE_INVALID"
            registered = next(item for item in responses if item.status_code == 201)
            payload = {"refresh_token": registered.json()["refresh_token"]}
            rotations = [pool.submit(client.post, f"{API}/auth/refresh", json=payload) for _ in range(2)]
            assert sorted(item.result().status_code for item in rotations) == [200, 401]
    finally:
        engine.dispose()
