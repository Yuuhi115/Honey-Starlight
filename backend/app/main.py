from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from . import admin, auth, catalog, collection, comments, lyrics, media, rankings, theme
from .config import Settings
from .db import database_engine, session_factory
from .errors import install_error_handlers
from .models import utc_timestamp, utcnow
from .sessions import MemorySessions, RedisSessions

VERSION = "1.0.0"
PREFIX = "/api/v1"


class UTF8JSONResponse(JSONResponse):
    media_type = "application/json; charset=utf-8"


def create_app(settings: Settings | None = None, *, cache=None, engine=None):
    settings = settings or Settings()
    own_engine = engine is None
    engine = engine if engine is not None else database_engine(settings.database_url)
    sessions = session_factory(engine)
    own_cache = cache is None
    if cache is None:
        cache = MemorySessions() if settings.redis_backend == "memory" else RedisSessions(settings.redis_url)

    def initialize():
        for name in {"audio", ".staging"} | media.IMAGE_DIRECTORIES:
            (settings.storage_root / name).mkdir(parents=True, exist_ok=True)
        with sessions() as db:
            auth.bootstrap_admin(db, settings)

    @asynccontextmanager
    async def lifespan(_app):
        try:
            await run_in_threadpool(initialize)
            yield
        finally:
            if own_cache:
                cache.close()
            if own_engine:
                engine.dispose()

    app = FastAPI(
        title="Honey & Starlight", version=VERSION, lifespan=lifespan,
        default_response_class=UTF8JSONResponse,
        openapi_url="/openapi.json" if settings.environment == "development" else None,
        redoc_url=None,
    )
    app.state.settings = settings
    app.state.sessions = sessions
    app.state.cache = cache
    install_error_handlers(app)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_origin_regex=r"http://(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?",
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Range", "If-Range"],
        expose_headers=["Accept-Ranges", "Content-Range", "Content-Length", "ETag", "Retry-After"],
    )

    @app.get(f"{PREFIX}/health", tags=["system"])
    def health():
        return {
            "status": "ok", "app": "honey-starlight", "version": VERSION,
            "server_time": utc_timestamp(utcnow()),
        }

    for router in (
        auth.router, catalog.router, collection.router, media.router, admin.router, lyrics.router,
        theme.router, comments.router, rankings.router,
    ):
        app.include_router(router, prefix=PREFIX)
    return app
