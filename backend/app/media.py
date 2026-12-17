import hashlib
import os
import re
import tempfile
import time
import warnings
import wave
from contextlib import asynccontextmanager, contextmanager
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath
from threading import BoundedSemaphore
from typing import BinaryIO
from urllib.parse import quote
from uuid import UUID, uuid4

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, StreamingResponse
from PIL import Image, ImageOps
from python_multipart.exceptions import FormParserError
from sqlalchemy import select
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from .config import Settings
from .dependencies import AppSettings, BearerCredentials, CurrentUser, DB, active_user, current_user
from .errors import APIError
from .models import Track, User, utc_timestamp
from .schemas import AssetKind
from .security import decode_token, encode_token

router = APIRouter(tags=["media"])

MIB = 1024 * 1024
AUDIO_LIMIT = 500 * MIB
AUDIO_TOO_LARGE = "音频超出 500 MB 限制"
COVER_LIMIT = 10 * MIB
CHUNK = 256 * 1024
AUDIO_TYPES = {
    ".m4a": "audio/mp4", ".mp3": "audio/mpeg", ".opus": "audio/ogg",
    ".ogg": "audio/ogg", ".flac": "audio/flac", ".wav": "audio/wav",
}
IMAGE_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}
ASSET_URL_PREFIX = "/api/v1/media/assets/"
THEME_ASSET_DIRECTORIES = frozenset({"theme", "images"})
IMAGE_DIRECTORIES = THEME_ASSET_DIRECTORIES | {"covers"}
Image.MAX_IMAGE_PIXELS = 16_000_000
image_slots = BoundedSemaphore(1)


def storage_path(root: Path, relative: str) -> Path:
    parts = PurePosixPath(relative)
    if parts.is_absolute() or "\\" in relative or ":" in relative or "\x00" in relative or ".." in parts.parts:
        raise APIError(404, "文件不存在")
    try:
        root = root.resolve()
        path = (root / parts).resolve()
    except (OSError, ValueError, RuntimeError) as exc:
        raise APIError(404, "文件不存在") from exc
    if path == root or not path.is_relative_to(root):
        raise APIError(404, "文件不存在")
    return path


class MultipartTooLarge(MultiPartException):
    pass


class AudioFormParser(MultiPartParser):
    """Stream the single file part into the caller's request-scoped staging file."""

    def __init__(self, headers, stream, target: BinaryIO, limit: int):
        super().__init__(headers, stream, max_files=1, max_fields=4)
        self.target = target
        self.limit = limit
        self.file_bytes = 0

    def on_headers_finished(self):
        super().on_headers_finished()
        upload = self._current_part.file
        if upload is not None:
            # Swap out Starlette's empty spool before any bytes roll over to /tmp.
            upload.file.close()
            upload.file = self.target

    def on_part_data(self, data: bytes, start: int, end: int):
        if self._current_part.file is not None:
            self.file_bytes += end - start
            if self.file_bytes > self.limit:
                raise MultipartTooLarge(AUDIO_TOO_LARGE)
        super().on_part_data(data, start, end)


@asynccontextmanager
async def uploaded_form(request: Request, limit: int, *, audio_target: BinaryIO | None = None):
    # Reserve space for multipart framing and text fields in addition to the file limit.
    body_limit = limit + MIB
    too_large = AUDIO_TOO_LARGE if audio_target is not None else "上传文件超出大小限制"

    async def bounded_stream():
        size = 0
        async for chunk in request.stream():
            size += len(chunk)
            if size > body_limit:
                raise MultipartTooLarge("Upload body too large")
            for offset in range(0, len(chunk), CHUNK):
                yield chunk[offset:offset + CHUNK]

    content_type = request.headers.get("content-type", "").partition(";")[0].lower()
    if content_type != "multipart/form-data":
        raise APIError(400, "请使用 multipart/form-data 上传")
    try:
        content_length = int(request.headers.get("content-length", "0"))
    except ValueError as exc:
        raise APIError(400, "Content-Length 格式无效") from exc
    if content_length > body_limit:
        raise APIError(413, too_large)
    try:
        if audio_target is not None:
            parser = AudioFormParser(request.headers, bounded_stream(), audio_target, limit)
        else:
            parser = MultiPartParser(request.headers, bounded_stream(), max_files=1, max_fields=4)
        form = await parser.parse()
    except MultipartTooLarge as exc:
        raise APIError(413, too_large) from exc
    except (MultiPartException, FormParserError) as exc:
        raise APIError(400, "上传表单格式无效") from exc
    try:
        file = form.get("file")
        if not isinstance(file, UploadFile) or not file.filename:
            raise APIError(400, "缺少 file 文件字段")
        if file.size is not None and file.size > limit:
            raise APIError(413, too_large)
        yield file, form
    finally:
        await form.close()


def save_audio(incoming: Path, filename: str, duration_sec: int | None):
    extension = Path(filename).suffix.lower()
    if extension not in AUDIO_TYPES:
        raise APIError(400, "不支持的音频扩展名")
    size = incoming.stat().st_size
    if size > AUDIO_LIMIT:
        raise APIError(413, AUDIO_TOO_LARGE)
    if not size:
        raise APIError(400, "音频文件为空")
    path = incoming.with_suffix(extension)
    incoming.replace(path)
    digest = hashlib.sha256()
    with path.open("rb") as source:
        while chunk := source.read(CHUNK):
            digest.update(chunk)
    if duration_sec is None:
        duration_sec = audio_duration(path)
    return path, {
        "audio_mime": AUDIO_TYPES[extension], "audio_size_bytes": size,
        "audio_sha256": digest.hexdigest(), "duration_sec": duration_sec,
    }


def audio_duration(path: Path) -> int:
    if path.suffix == ".wav":
        try:
            with wave.open(str(path), "rb") as audio:
                return round(audio.getnframes() / audio.getframerate())
        except (wave.Error, EOFError):
            pass  # Mutagen also handles WAV encodings outside the wave module's PCM support.

    import mutagen

    try:
        audio = mutagen.File(path)
        return round(audio.info.length)
    except (mutagen.MutagenError, AttributeError, OverflowError, ValueError) as exc:
        raise APIError(400, "无法读取音频时长，请检查文件或提供 duration_sec") from exc


@contextmanager
def open_uploaded_image(file: UploadFile):
    if Path(file.filename).suffix.lower() not in IMAGE_TYPES:
        raise APIError(400, "图片仅支持 PNG、JPG 和 WebP")
    with image_slots, warnings.catch_warnings():
        warnings.simplefilter("error", Image.DecompressionBombWarning)
        try:
            with Image.open(file.file, formats=("PNG", "JPEG", "WEBP")) as source:
                ImageOps.exif_transpose(source, in_place=True)
                yield source
        except (Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
            raise APIError(413, "图片像素尺寸超出限制") from exc
        except (OSError, ValueError, SyntaxError) as exc:
            if isinstance(exc, OSError) and exc.errno is not None:
                raise  # Preserve operating system errors such as a full storage volume.
            raise APIError(400, "无法读取图片") from exc


def save_cover(file: UploadFile, stage: Path):
    marker = uuid4().hex
    thumb = stage / f"thumb_{marker}.webp"
    full = stage / f"full_{marker}.jpg"
    with open_uploaded_image(file) as source:
        with source.convert("RGB") as image:
            image.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
            image.save(full, "JPEG", quality=88, optimize=True)
            image.thumbnail((320, 320), Image.Resampling.LANCZOS)
            image.save(thumb, "WEBP", quality=83)
    return thumb, full


def save_theme_image(file: UploadFile, stage: Path, kind: AssetKind) -> Path:
    path = stage / f"{kind}_{uuid4().hex}.webp"
    with open_uploaded_image(file) as source:
        mode = "RGBA" if source.has_transparency_data else "RGB"
        with source.convert(mode) as image:
            image.thumbnail((1920, 1920), Image.Resampling.LANCZOS)
            image.save(path, "WEBP", quality=85, method=4)
    return path


def media_stage(settings: Settings):
    return tempfile.TemporaryDirectory(dir=settings.storage_root / ".staging", prefix="upload-")


def commit_storage(db: DB, settings: Settings, stage: Path, replacements: dict[str, Path], remove):
    root = settings.storage_root
    backups = {}
    created = []
    paths = dict.fromkeys(path for path in (*remove, *replacements) if path)
    try:
        db.flush()
        for index, relative in enumerate(paths):
            destination = storage_path(root, relative)
            if destination.is_file():
                backup = stage / f"backup-{index}"
                destination.replace(backup)
                backups[destination] = backup
        for relative, staged in replacements.items():
            destination = storage_path(root, relative)
            staged.replace(destination)
            created.append(destination)
        db.commit()
    except Exception:
        db.rollback()
        for path in created:
            path.unlink(missing_ok=True)
        for destination, backup in backups.items():
            backup.replace(destination)
        raise


def playback_track(db: DB, track_id: UUID, *, lock=False):
    statement = select(Track.audio_path, Track.audio_mime, Track.audio_size_bytes, Track.audio_sha256).where(
        Track.id == track_id, Track.status == "published", Track.audio_path.is_not(None)
    )
    if lock:
        statement = statement.with_for_update(read=True)
    track = db.execute(statement).one_or_none()
    if not track:
        raise APIError(404, "该曲目的音频不存在")
    return track


@router.post("/tracks/{track_id}/play-ticket")
def play_ticket(track_id: UUID, db: DB, user: CurrentUser, settings: AppSettings):
    track = playback_track(db, track_id)
    if not storage_path(settings.storage_root, track.audio_path).is_file():
        raise APIError(404, "该曲目的音频不存在")
    expires = int(time.time()) + settings.play_ticket_seconds
    ticket = encode_token(settings, user.id, "play", expires, track_id=str(track_id))
    return {
        "stream_url": f"/api/v1/media/stream/{track_id}?ticket={ticket}",
        "expires_at": utc_timestamp(datetime.fromtimestamp(expires, UTC)),
        "audio_sha256": track.audio_sha256,
        "audio_size_bytes": track.audio_size_bytes,
    }


def parse_range(value: str, size: int) -> tuple[int, int]:
    match = re.fullmatch(r"bytes=([0-9]{0,20})-([0-9]{0,20})", value.strip(), re.IGNORECASE)
    if match and size > 0:
        first, last = match.groups()
        if first:
            start = int(first)
            end = min(int(last), size - 1) if last else size - 1
            if start <= end:
                return start, end
        elif last and int(last) > 0:
            return max(0, size - int(last)), size - 1
    raise APIError(416, "请求的字节范围无效", headers={"Content-Range": f"bytes */{size}"})


class AudioResponse(StreamingResponse):
    def __init__(self, file, length, **kwargs):
        self.file = file
        super().__init__(read_chunks(file, length), **kwargs)

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            self.file.close()


def read_chunks(file, remaining):
    while remaining and (chunk := file.read(min(CHUNK, remaining))):
        remaining -= len(chunk)
        yield chunk


@router.get("/media/stream/{track_id}")
def stream(track_id: UUID, request: Request, db: DB, settings: AppSettings, ticket: str = ""):
    claims = decode_token(ticket, settings, "play")
    if claims.get("track_id") != str(track_id):
        raise APIError(403, "播放票据与曲目不匹配")
    active_user(db.get(User, UUID(claims["sub"])))
    track = playback_track(db, track_id, lock=True)
    path = storage_path(settings.storage_root, track.audio_path)
    try:
        file = path.open("rb")
    except FileNotFoundError as exc:
        raise APIError(404, "该曲目的音频不存在") from exc
    try:
        size = os.fstat(file.fileno()).st_size
        etag = f'"{track.audio_sha256}"'
        db.rollback()  # Release the row lock before the client starts consuming the open file.
        headers = {"Accept-Ranges": "bytes", "ETag": etag, "Cache-Control": "private, no-store"}
        range_header = request.headers.get("range")
        if range_header and request.headers.get("if-range", etag) == etag:
            try:
                start, end = parse_range(range_header, size)
            except APIError as exc:
                exc.headers.update(headers)
                raise
            headers["Content-Range"] = f"bytes {start}-{end}/{size}"
            status = 206
        else:
            start, end, status = 0, size - 1, 200
        length = end - start + 1
        file.seek(start)
        headers["Content-Length"] = str(length)
        return AudioResponse(file, length, status_code=status, media_type=track.audio_mime, headers=headers)
    except BaseException:
        file.close()
        raise


def asset_url(path: str | None) -> str | None:
    return ASSET_URL_PREFIX + quote(path) if path is not None else None


def image_asset(root: Path, relative: str, *, directories=IMAGE_DIRECTORIES) -> tuple[Path, str]:
    parts = relative.split("/")
    if (len(parts) < 2 or parts[0] not in directories
            or any(not part or part.startswith(".") for part in parts)
            or any(ord(char) < 32 or char in "%?#" for char in relative)):
        raise APIError(404, "图片不存在")
    path = storage_path(root, relative)
    if path.relative_to(root.resolve()).as_posix() != relative:
        raise APIError(404, "图片不存在")
    mime = IMAGE_TYPES.get(path.suffix.lower())
    if mime is None or not path.is_file():
        raise APIError(404, "图片不存在")
    return path, mime


@router.get("/media/assets/{asset_path:path}")
def asset(asset_path: str, db: DB, settings: AppSettings, credentials: BearerCredentials, ticket: str = ""):
    if ticket:
        claims = decode_token(ticket, settings, "asset")
        active_user(db.get(User, UUID(claims["sub"])))
    else:
        current_user(db, settings, credentials)
    path, mime = image_asset(settings.storage_root, asset_path)
    return FileResponse(path, media_type=mime, headers={
        "Cache-Control": "private, max-age=604800, immutable",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
    })
