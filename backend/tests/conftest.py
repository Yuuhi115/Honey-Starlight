import io
import wave
from datetime import timedelta

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app.config import BACKEND, Settings
from app.db import database_engine
from app.main import create_app
from app.models import InviteCode, utcnow

API = "/api/v1"
ADMIN_EMAIL = "admin@example.com"
ADMIN_PASSWORD = "Bootstrap-Pass-1!"
USER_PASSWORD = "Listener-Pass-2!"


def headers(session):
    return {"Authorization": f"Bearer {session['access_token']}"}


def login(client, email=ADMIN_EMAIL, password=ADMIN_PASSWORD):
    return client.post(f"{API}/auth/login", json={"email": email, "password": password})


def make_invite(client, admin, **data):
    response = client.post(f"{API}/admin/invites", headers=headers(admin), json=data)
    assert response.status_code == 201, response.text
    return response.json()["items"][0]


def make_registration(invite, email="listener@example.com"):
    return {"invite_code": invite["code"], "email": email, "password": USER_PASSWORD, "nickname": "星夜听众"}


def register(client, invite, email="listener@example.com"):
    return client.post(f"{API}/auth/register", json=make_registration(invite, email))


def add_track(client, admin, **data):
    response = client.post(f"{API}/admin/tracks", headers=headers(admin), json={
        "title": "Twilight Line", "status": "published", **data,
    })
    assert response.status_code == 201, response.text
    return response.json()


def add_album(client, admin, **data):
    response = client.post(f"{API}/admin/albums", headers=headers(admin), json={"title": "Midnight Blue", **data})
    assert response.status_code == 201, response.text
    return response.json()


def expire_invite(app, invite):
    from uuid import UUID

    with app.state.sessions() as db:
        record = db.get(InviteCode, UUID(invite["id"]))
        record.expires_at = utcnow() - timedelta(seconds=10)
        db.commit()


def expect_error(response, status, code):
    assert response.status_code == status, response.text
    assert set(response.json()) == {"error"}
    error = response.json()["error"]
    assert set(error) == {"code", "message", "details"}
    assert error["code"] == code
    assert error["message"]
    return error


@pytest.fixture
def settings(tmp_path):
    return Settings(
        database_url="sqlite:///:memory:", storage_root=tmp_path / "media",
        environment="development", redis_backend="memory",
        jwt_secret="test-access-key-" * 4, media_secret="test-media-key-" * 4,
        bootstrap_admin_email=ADMIN_EMAIL, bootstrap_admin_password=ADMIN_PASSWORD,
        bootstrap_admin_nickname="Studio", cors_origins="https://desktop.example.com",
    )


def migration_config(connection):
    config = Config(str(BACKEND / "alembic.ini"))
    config.attributes["connection"] = connection
    return config


def migrate(engine):
    with engine.begin() as connection:
        command.upgrade(migration_config(connection), "head")


@pytest.fixture
def app(settings):
    engine = database_engine(settings.database_url)
    migrate(engine)
    application = create_app(settings, engine=engine)
    yield application
    engine.dispose()


@pytest.fixture
def client(app):
    with TestClient(app) as client:
        yield client


@pytest.fixture
def admin(client):
    response = login(client)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.fixture
def user(client, admin):
    response = register(client, make_invite(client, admin))
    assert response.status_code == 201, response.text
    return response.json()


@pytest.fixture
def audio():
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(8000)
        file.writeframes(bytes(range(256)) * 125)
    return buffer.getvalue()


@pytest.fixture
def cover():
    from PIL import Image

    buffer = io.BytesIO()
    Image.new("RGBA", (640, 400), "#edbc64").save(buffer, "PNG")
    return buffer.getvalue()
