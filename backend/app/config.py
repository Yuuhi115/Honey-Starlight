import json
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND = Path(__file__).resolve().parents[1]


class DatabaseSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND / ".env", extra="ignore")

    database_url: str = "postgresql+psycopg://honey:honey@localhost:5432/honey"


class Settings(DatabaseSettings):
    redis_url: str = "redis://localhost:6379/0"
    storage_root: Path = BACKEND / "storage"
    jwt_secret: SecretStr
    media_secret: SecretStr
    access_token_seconds: int = Field(1800, gt=0)
    refresh_token_seconds: int = Field(30 * 86400, gt=0)
    play_ticket_seconds: int = Field(7200, gt=0)
    media_ticket_seconds: int = Field(7200, gt=0)
    cors_origins: str = ""
    bootstrap_admin_email: str | None = None
    bootstrap_admin_password: SecretStr | None = None
    bootstrap_admin_nickname: str = "Admin"
    environment: Literal["development", "production"] = "production"
    redis_backend: Literal["redis", "memory"] = "redis"

    @model_validator(mode="after")
    def check_settings(self):
        jwt_key = self.jwt_secret.get_secret_value()
        media_key = self.media_secret.get_secret_value()
        if min(len(jwt_key.encode()), len(media_key.encode())) < 32 or jwt_key == media_key:
            raise ValueError("JWT_SECRET and MEDIA_SECRET must be distinct and at least 32 bytes each")
        if self.redis_backend == "memory" and self.environment != "development":
            raise ValueError("In-memory sessions are only available in development")
        if bool(self.bootstrap_admin_email) != bool(self.bootstrap_admin_password):
            raise ValueError("Set both BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD")
        return self

    @property
    def allowed_origins(self):
        configured = self.cors_origins.strip()
        origins = json.loads(configured) if configured.startswith("[") else configured.split(",")
        return ["tauri://localhost", "http://tauri.localhost",
                *(origin.strip() for origin in origins if origin.strip())]
