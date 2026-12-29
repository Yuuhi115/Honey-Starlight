from pathlib import Path
from typing import get_args
from urllib.parse import unquote

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import TypeAdapter, ValidationError
from sqlalchemy import or_, select

from .dependencies import Admin, AppSettings, CurrentUser, DB
from .db import upsert_insert
from .errors import APIError
from .mailer import verification_enabled
from .media import (
    ASSET_URL_PREFIX, COVER_LIMIT, THEME_ASSET_DIRECTORIES, asset_url, commit_storage,
    image_asset, media_stage, save_cover, save_theme_image, uploaded_form,
)
from .models import Album, ClientThemeConfig, SmtpConfig, Track, utc_timestamp, utcnow
from .schemas import AssetKind, ThemeUpdate

router = APIRouter(tags=["theme"])
THEME_ID = 1
IMAGE_FIELDS = {
    "hero_image_url": "hero_image_path",
    "backdrop_image_dark_url": "backdrop_image_dark_path",
    "backdrop_image_light_url": "backdrop_image_light_path",
}
TEXT_AND_STYLE_FIELDS = (
    "app_name", "hero_title", "hero_subtitle", "hero_overlay_color", "hero_overlay_opacity",
    "backdrop_blur_px", "backdrop_opacity", "accent_honey_dark", "accent_honey_light",
)
COVER_KINDS = {"album_cover", "track_cover"}
ASSET_KIND = TypeAdapter(AssetKind)
UPLOAD_SCHEMA = {"requestBody": {"required": True, "content": {"multipart/form-data": {"schema": {
    "type": "object",
    "properties": {"file": {"type": "string", "format": "binary"},
                   "kind": {"type": "string", "enum": list(get_args(AssetKind))}},
    "required": ["file", "kind"],
}}}}}


def ensure_theme(db: DB):
    db.execute(upsert_insert(db, ClientThemeConfig).values(id=THEME_ID)
               .on_conflict_do_nothing(index_elements=[ClientThemeConfig.id]))


def theme_response(config: ClientThemeConfig):
    response = {name: getattr(config, name) for name in TEXT_AND_STYLE_FIELDS}
    response.update({name: asset_url(getattr(config, path)) for name, path in IMAGE_FIELDS.items()})
    return {**response, "client_server_url": config.client_server_url, "updated_at": utc_timestamp(config.updated_at)}


def resolve_image_url(root: Path, url: str | None) -> str | None:
    if url is None:
        return None
    if url.startswith(ASSET_URL_PREFIX):
        try:
            relative = unquote(url[len(ASSET_URL_PREFIX):], errors="strict")
            if len(relative) <= 500:
                image_asset(root, relative, directories=THEME_ASSET_DIRECTORIES)
                return relative
        except (APIError, ValueError):
            pass
    raise APIError(400, "图片 URL 必须指向本站现有的 theme 或 images 素材")


def image_paths(config: ClientThemeConfig) -> set[str]:
    return {path for field in IMAGE_FIELDS.values() if (path := getattr(config, field)) is not None}


def unreferenced_theme_images(db: DB, root: Path, paths: set[str]) -> list[str]:
    removable = []
    for path in paths:
        try:
            image_asset(root, path, directories={"theme"})
        except APIError:
            continue
        for model in (Track, Album):
            used = select(model.id).where(or_(model.cover_full_path == path, model.cover_thumb_path == path))
            if db.scalar(used.limit(1)) is not None:
                break
        else:
            removable.append(path)
    return removable


@router.get("/config/bootstrap")
def get_bootstrap(db: DB, settings: AppSettings):
    row = db.execute(select(
        ClientThemeConfig.client_server_url, ClientThemeConfig.updated_at
    ).where(ClientThemeConfig.id == THEME_ID)).one_or_none()
    return {
        "client_server_url": row.client_server_url if row else None,
        "email_verification_enabled": verification_enabled(db.get(SmtpConfig, 1), settings),
        "updated_at": utc_timestamp(row.updated_at) if row else None,
    }


@router.get("/config/client-theme")
def get_theme(db: DB, _user: CurrentUser):
    config = db.get(ClientThemeConfig, THEME_ID)
    if config is None:
        ensure_theme(db)
        db.commit()
        config = db.get(ClientThemeConfig, THEME_ID)
    return theme_response(config)


@router.put("/admin/config/client-theme")
def put_theme(body: ThemeUpdate, db: DB, settings: AppSettings, _admin: Admin):
    ensure_theme(db)
    config = db.get(ClientThemeConfig, THEME_ID, with_for_update=True)
    old_paths = image_paths(config)
    changes = body.model_dump(exclude_unset=True)
    for name, value in changes.items():
        if name in IMAGE_FIELDS:
            setattr(config, IMAGE_FIELDS[name], resolve_image_url(settings.storage_root, value))
        else:
            setattr(config, name, value)
    if changes:
        config.updated_at = utcnow()
    remove = unreferenced_theme_images(db, settings.storage_root, old_paths - image_paths(config))
    if remove:
        with media_stage(settings) as directory:
            commit_storage(db, settings, Path(directory), {}, remove)
    else:
        db.commit()
    return theme_response(config)


def store_asset(file, kind: AssetKind, db: DB, settings: AppSettings):
    with media_stage(settings) as directory:
        stage = Path(directory)
        if kind in COVER_KINDS:
            thumb, full = save_cover(file, stage)
            thumb_path, full_path = f"images/{thumb.name}", f"images/{full.name}"
            replacements = {thumb_path: thumb, full_path: full}
            result = {"asset_url": asset_url(full_path), "thumb_url": asset_url(thumb_path),
                      "full_url": asset_url(full_path)}
        else:
            image = save_theme_image(file, stage, kind)
            path = f"theme/{image.name}"
            replacements = {path: image}
            result = {"asset_url": asset_url(path), "thumb_url": None, "full_url": None}
        commit_storage(db, settings, stage, replacements, [])
    return result


@router.post("/admin/assets/upload", openapi_extra=UPLOAD_SCHEMA)
async def upload_asset(request: Request, db: DB, settings: AppSettings, _admin: Admin):
    async with uploaded_form(request, COVER_LIMIT) as (file, form):
        kinds = form.getlist("kind")
        if len(kinds) != 1:
            raise APIError(400, "必须提供一个 kind 字段")
        try:
            kind = ASSET_KIND.validate_python(kinds[0])
        except ValidationError as exc:
            raise APIError(400, "不支持的素材 kind") from exc
        return await run_in_threadpool(store_asset, file, kind, db, settings)
