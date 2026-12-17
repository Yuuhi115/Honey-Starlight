import hashlib
import json
import re
from pathlib import Path
from uuid import UUID

import pytest
from PIL import Image
from starlette.datastructures import UploadFile

from app import media
from app.config import BACKEND
from app.security import encode_token
from conftest import API, add_album, add_track, expect_error, headers


def upload_audio(client, admin, track, content, filename="sound.wav", data=None):
    return client.post(f"{API}/admin/tracks/{track['id']}/audio", headers=headers(admin),
                       files={"file": (filename, content, "application/octet-stream")}, data=data)


def upload_cover(client, admin, target, content):
    return client.post(f"{API}/admin/{target}/cover", headers=headers(admin),
                       files={"file": ("cover.png", content, "image/png")})


def asset_file(settings, url):
    return settings.storage_root / url.split("/media/assets/", 1)[1]


def test_admin_crud_files_and_stats(client, settings, admin, audio, cover):
    album = add_album(client, admin, release_type="ep")
    album_id = album["id"]
    album_url = f"{API}/admin/albums/{album_id}"
    auth = headers(admin)
    album = client.patch(album_url, headers=auth, json={"description": "星光", "release_date": "2024-10-16"}).json()
    assert album["description"] == "星光"
    album_cover = upload_cover(client, admin, f"albums/{album_id}", cover)
    assert album_cover.status_code == 200, album_cover.text
    album_cover_path = asset_file(settings, album_cover.json()["cover_thumb_url"])

    track = add_track(client, admin, album_id=album_id, status="draft")
    track_id = track["id"]
    track_url = f"{API}/admin/tracks/{track_id}"
    assert client.get(f"{API}/admin/tracks?status=draft", headers=auth).json()["total"] == 1
    assert client.get(f"{API}/admin/albums", headers=auth).json()["items"][0]["track_count"] == 1
    expect_error(client.get(f"{API}/tracks/{track_id}", headers=auth), 404, "NOT_FOUND")
    published = client.patch(track_url, headers=auth, json={"title": "Moon", "status": "published", "notes": "试音"})
    assert published.json()["title"] == "Moon"
    assert published.json()["album_title"] == album["title"]
    aliases = [{"lang": "ja", "alias": "月"}, {"lang": "romaji", "alias": "tsuki"}, {"lang": "zh", "alias": "月亮"}]
    response = client.put(f"{track_url}/aliases", headers=auth, json={"aliases": aliases})
    assert {item["alias"] for item in response.json()["aliases"]} == {"月", "tsuki", "月亮"}
    response = client.put(f"{track_url}/aliases", headers=auth, json={"aliases": aliases[:1]})
    assert len(response.json()["aliases"]) == 1

    uploaded = upload_audio(client, admin, track, audio)
    assert uploaded.status_code == 200, uploaded.text
    uploaded = uploaded.json()
    audio_path = settings.storage_root / "audio" / f"{track_id}.wav"
    assert audio_path.read_bytes() == audio
    assert uploaded["audio_sha256"] == hashlib.sha256(audio).hexdigest()
    assert uploaded["audio_size_bytes"] == len(audio)
    assert uploaded["audio_mime"] == "audio/wav"
    assert uploaded["duration_sec"] == 2
    assert upload_audio(client, admin, track, audio, data={"duration_sec": "12"}).json()["duration_sec"] == 12
    uploaded_cover = upload_cover(client, admin, f"tracks/{track_id}", cover)
    assert uploaded_cover.status_code == 200, uploaded_cover.text
    thumb = asset_file(settings, uploaded_cover.json()["cover_thumb_url"])
    full = asset_file(settings, uploaded_cover.json()["cover_full_url"])
    assert thumb.name.startswith("thumb_") and full.name.startswith("full_")
    with Image.open(thumb) as image:
        assert image.format == "WEBP" and max(image.size) == 320
    with Image.open(full) as image:
        assert image.format == "JPEG" and image.size == (640, 400)
    replacement = upload_cover(client, admin, f"tracks/{track_id}", cover)
    assert replacement.status_code == 200
    assert not thumb.exists() and not full.exists()

    stats = client.get(f"{API}/admin/system/stats", headers=auth).json()
    assert stats == {
        "track_count": 1, "draft_track_count": 0, "published_track_count": 1, "album_count": 1,
        "user_count": 1, "audio_bytes": len(audio),
        "comment_count": 0, "pending_report_count": 0,
        "rated_track_count": 0, "total_rating_entries": 0, "active_rater_count": 0,
        "image_bytes": sum(path.stat().st_size for path in (settings.storage_root / "covers").iterdir()),
    }
    assert client.delete(album_url, headers=auth).status_code == 204
    assert not album_cover_path.exists()
    assert client.get(f"{API}/tracks/{track_id}", headers=auth).json()["album_id"] is None
    assert client.delete(track_url, headers=auth).status_code == 204
    assert not audio_path.exists()
    assert not list((settings.storage_root / "covers").iterdir())
    assert not list((settings.storage_root / ".staging").iterdir())
    assert client.get(f"{API}/admin/system/stats", headers=auth).json()["audio_bytes"] == 0


def test_upload_failures_preserve_existing_audio(monkeypatch, client, settings, admin, audio):
    track = add_track(client, admin)
    expect_error(upload_audio(client, admin, track, b"unknown", "test.exe"), 400, "VALIDATION_ERROR")
    expect_error(upload_audio(client, admin, track, audio, data={"duration_sec": "-1"}), 400, "VALIDATION_ERROR")
    assert upload_audio(client, admin, track, audio).status_code == 200
    monkeypatch.setattr("app.admin.AUDIO_LIMIT", len(audio) - 1)
    expect_error(upload_audio(client, admin, track, audio), 413, "PAYLOAD_TOO_LARGE")
    path = settings.storage_root / "audio" / f"{track['id']}.wav"
    assert path.read_bytes() == audio
    expect_error(upload_cover(client, admin, f"tracks/{track['id']}", b"fake PNG"), 400, "VALIDATION_ERROR")


@pytest.mark.parametrize("origin", ["tauri://localhost", "http://tauri.localhost"])
def test_audio_declared_oversize_returns_readable_413(client, admin, settings, origin):
    assert media.AUDIO_LIMIT == 500 * 1024 * 1024
    track = add_track(client, admin)
    response = client.post(f"{API}/admin/tracks/{track['id']}/audio", headers={
        **headers(admin), "Origin": origin, "Content-Type": "multipart/form-data; boundary=sample",
        "Content-Length": str(media.AUDIO_LIMIT + media.MIB + 1),
    })
    error = expect_error(response, 413, "PAYLOAD_TOO_LARGE")
    assert error["message"] == "音频超出 500 MB 限制"
    assert response.headers["access-control-allow-origin"] == origin
    assert not list((settings.storage_root / ".staging").iterdir())


def test_audio_streams_into_media_volume_at_limit(monkeypatch, client, admin, settings):
    track = add_track(client, admin)
    sample = b"a" * (media.MIB + 17)
    monkeypatch.setattr("app.admin.AUDIO_LIMIT", len(sample))
    writes = []
    original_write = UploadFile.write

    async def check_write(upload, data):
        path = Path(upload.file.name)
        assert path.parent.parent == settings.storage_root / ".staging"
        assert len(data) <= media.CHUNK
        writes.append(len(data))
        await original_write(upload, data)

    monkeypatch.setattr(UploadFile, "write", check_write)
    response = upload_audio(client, admin, track, sample, "show.m4a", {"duration_sec": "18000"})
    assert response.status_code == 200, response.text
    assert len(writes) > 1 and sum(writes) == len(sample)
    assert response.json()["audio_size_bytes"] == len(sample)
    assert response.json()["audio_sha256"] == hashlib.sha256(sample).hexdigest()
    assert response.json()["audio_mime"] == "audio/mp4"
    assert response.json()["duration_sec"] == 18000

    # Exceed the file limit by one byte without declaring a Content-Length.
    chunks = iter([
        b'--part\r\nContent-Disposition: form-data; name="file"; filename="show.m4a"\r\n\r\n',
        b"b" * (len(sample) + 1), b"\r\n--part--\r\n",
    ])
    response = client.post(f"{API}/admin/tracks/{track['id']}/audio", content=chunks, headers={
        **headers(admin), "Content-Type": "multipart/form-data; boundary=part",
    })
    assert "content-length" not in response.request.headers
    error = expect_error(response, 413, "PAYLOAD_TOO_LARGE")
    assert error["message"] == "音频超出 500 MB 限制"
    assert (settings.storage_root / "audio" / f"{track['id']}.m4a").read_bytes() == sample
    assert not list((settings.storage_root / ".staging").iterdir())


def test_nginx_long_audio_limits_and_cors():
    config = (BACKEND.parent / "deploy" / "nginx.conf").read_text(encoding="utf-8")
    assert "client_max_body_size 520m;" in config
    assert "proxy_request_buffering off;" in config
    for directive in ("client_body_timeout", "send_timeout", "proxy_read_timeout", "proxy_send_timeout"):
        assert re.search(rf"(?m)^\s*{directive}\s+600s;", config)
    assert "error_page 413 = @upload_too_large;" in config
    assert 'map $http_origin $upload_origin' in config
    for origin in ("tauri://localhost", "http://tauri.localhost"):
        assert f'"{origin}" $http_origin;' in config
    handler = config.split("location @upload_too_large {", 1)[1].split("\n        }", 1)[0]
    assert "add_header Access-Control-Allow-Origin $upload_origin always;" in handler
    assert 'add_header Access-Control-Allow-Credentials "true" always;' in handler
    assert 'add_header Vary "Origin" always;' in handler
    payload = re.search(r"return 413 '([^']+)';", handler)
    assert payload and json.loads(payload.group(1))["error"]["code"] == "PAYLOAD_TOO_LARGE"


def playable(client, admin, user, audio):
    track = add_track(client, admin)
    assert upload_audio(client, admin, track, audio).status_code == 200
    response = client.post(f"{API}/tracks/{track['id']}/play-ticket", headers=headers(user))
    assert response.status_code == 200
    data = response.json()
    assert data["audio_size_bytes"] == len(audio)
    assert data["audio_sha256"] == hashlib.sha256(audio).hexdigest()
    return track, data["stream_url"]


@pytest.mark.parametrize(("range_header", "first", "last"), [
    ("bytes=0-1023", 0, 1023), ("bytes=101-", 101, None), ("bytes=-128", -128, None),
    ("bytes=300-999999", 300, None),
])
def test_ranges(client, admin, user, audio, range_header, first, last):
    _, stream = playable(client, admin, user, audio)
    first %= len(audio)
    last = len(audio) - 1 if last is None else last
    response = client.get(stream, headers={"Range": range_header})
    assert response.status_code == 206
    assert response.headers["Accept-Ranges"] == "bytes"
    assert response.headers["Content-Range"] == f"bytes {first}-{last}/{len(audio)}"
    assert response.headers["Content-Length"] == str(last - first + 1)
    assert response.headers["ETag"] == f'"{hashlib.sha256(audio).hexdigest()}"'
    assert response.content == audio[first:last + 1]


def test_stream_full_unsatisfiable_tampered_and_expired(client, settings, admin, user, audio):
    track, stream = playable(client, admin, user, audio)
    response = client.get(stream, headers={"Range": "bytes=0-9", "If-Range": '"stale"'})
    assert response.status_code == 200
    assert response.content == audio
    invalid = client.get(stream, headers={"Range": "bytes=9999999-"})
    expect_error(invalid, 416, "VALIDATION_ERROR")
    assert invalid.headers["Content-Range"] == f"bytes */{len(audio)}"
    base, ticket = stream.split("=", 1)
    prefix, signature = ticket.rsplit(".", 1)
    signature = ("A" if signature[0] != "A" else "B") + signature[1:]
    expect_error(client.get(f"{base}={prefix}.{signature}"), 401, "UNAUTHORIZED")
    user_id = UUID(user["user"]["id"])
    expired = encode_token(settings, user_id, "play", 1, track_id=track["id"])
    expect_error(client.get(f"{base}={expired}"), 401, "TOKEN_EXPIRED")
    other = add_track(client, admin)
    expect_error(client.get(stream.replace(track["id"], other["id"])), 403, "FORBIDDEN")
    client.patch(f"{API}/admin/tracks/{track['id']}", headers=headers(admin), json={"status": "draft"})
    expect_error(client.get(stream), 404, "NOT_FOUND")


def test_asset_ticket_and_traversal(client, settings, admin, user, cover, audio):
    track, _ = playable(client, admin, user, audio)
    image = upload_cover(client, admin, f"tracks/{track['id']}", cover).json()
    url = image["cover_thumb_url"]
    expect_error(client.get(url), 401, "UNAUTHORIZED")
    asset = client.get(url, params={"ticket": user["media_ticket"]})
    assert asset.status_code == 200
    assert asset.headers["Content-Type"] == "image/webp"
    assert "private" in asset.headers["Cache-Control"] and "max-age=" in asset.headers["Cache-Control"]
    expect_error(client.get(url, params={"ticket": user["access_token"]}), 401, "UNAUTHORIZED")
    for relative in (f"covers/%2e%2e/audio/{track['id']}.wav", f"audio/{track['id']}.wav",
                     "covers/%2e%2e%5c%2e%2e%5csecrets.jpg"):
        response = client.get(f"{API}/media/assets/{relative}", params={"ticket": user["media_ticket"]})
        expect_error(response, 404, "NOT_FOUND")
    expired = encode_token(settings, UUID(user["user"]["id"]), "asset", 1)
    expect_error(client.get(url, params={"ticket": expired}), 401, "TOKEN_EXPIRED")
    client.patch(f"{API}/admin/users/{user['user']['id']}/status", headers=headers(admin), json={"status": "banned"})
    expect_error(client.get(url, params={"ticket": user["media_ticket"]}), 403, "USER_BANNED")
