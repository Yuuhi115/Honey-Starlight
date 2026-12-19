import io
from datetime import datetime

import pytest
from PIL import Image
from sqlalchemy import delete

from app.media import ASSET_URL_PREFIX
from app.models import ClientThemeConfig
from conftest import API, expect_error, headers

PUBLIC = f"{API}/config/client-theme"
EDIT = f"{API}/admin/config/client-theme"
UPLOAD = f"{API}/admin/assets/upload"
IMAGE_FIELDS = ("hero_image_url", "backdrop_image_dark_url", "backdrop_image_light_url")


def upload(client, admin, content, kind, filename="image.png"):
    return client.post(UPLOAD, headers=headers(admin), data={"kind": kind},
                       files={"file": (filename, content, "image/png")})


def asset_path(settings, url):
    return settings.storage_root / url.removeprefix(ASSET_URL_PREFIX)


def test_config_defaults_and_permissions(client, app, admin, user, cover):
    expect_error(client.get(PUBLIC), 401, "UNAUTHORIZED")
    expect_error(client.put(EDIT, headers=headers(user), json={"app_name": "New"}), 403, "ADMIN_REQUIRED")
    expect_error(upload(client, user, cover, "hero"), 403, "ADMIN_REQUIRED")
    with app.state.sessions() as db:
        db.execute(delete(ClientThemeConfig))
        db.commit()
    defaults = client.get(PUBLIC, headers=headers(user)).json()
    assert datetime.fromisoformat(defaults.pop("updated_at")).utcoffset().total_seconds() == 0
    assert defaults == {
        "app_name": "Honey & Starlight", "hero_title": "Midnight Singing Stream",
        "hero_subtitle": "在深夜星光与蜂蜜旋律里慢慢听歌",
        "hero_image_url": None, "backdrop_image_dark_url": None, "backdrop_image_light_url": None,
        "hero_overlay_color": "dark", "hero_overlay_opacity": 0.45,
        "backdrop_blur_px": 18, "backdrop_opacity": 0.35,
        "accent_honey_dark": "#F5B041", "accent_honey_light": "#D48817",
        "client_server_url": None,
    }


def test_hero_overlay_boundaries_and_partial_updates(client, admin, user):
    for color, opacity in (("cream", 0.0), ("dark", 0.9)):
        overlay = {"hero_overlay_color": color, "hero_overlay_opacity": opacity}
        saved = client.put(EDIT, headers=headers(admin), json=overlay)
        assert saved.status_code == 200, saved.text
        assert {key: saved.json()[key] for key in overlay} == overlay
        assert client.get(PUBLIC, headers=headers(user)).json() == saved.json()

        partial = client.put(EDIT, headers=headers(admin), json={"backdrop_opacity": 0.2})
        assert partial.status_code == 200
        assert {key: partial.json()[key] for key in overlay} == overlay


def test_dual_background_update_clear_and_cleanup(client, settings, admin, user, cover):
    dark = upload(client, admin, cover, "backdrop_dark").json()["asset_url"]
    light = upload(client, admin, cover, "backdrop_light").json()["asset_url"]
    payload = {
        "app_name": "星光", "hero_title": "新主题", "hero_subtitle": "",
        "hero_image_url": dark, "backdrop_image_dark_url": dark, "backdrop_image_light_url": light,
        "backdrop_blur_px": 40, "backdrop_opacity": 0.9,
        "accent_honey_dark": "#123abc", "accent_honey_light": "#ABCDEF",
    }
    response = client.put(EDIT, headers=headers(admin), json=payload)
    assert response.status_code == 200, response.text
    saved = response.json()
    assert {name: saved[name] for name in payload} == payload
    assert client.get(PUBLIC, headers=headers(user)).json() == saved

    cleared = client.put(EDIT, headers=headers(admin), json={"backdrop_image_dark_url": None})
    assert cleared.json()["backdrop_image_dark_url"] is None
    assert cleared.json()["backdrop_image_light_url"] == light
    assert asset_path(settings, dark).is_file()  # Hero still uses the image.
    response = client.put(EDIT, headers=headers(admin), json={"hero_image_url": None})
    assert response.status_code == 200
    assert not asset_path(settings, dark).exists()
    assert asset_path(settings, light).is_file()
    response = client.put(EDIT, headers=headers(admin), json={name: None for name in IMAGE_FIELDS})
    assert all(response.json()[name] is None for name in IMAGE_FIELDS)
    assert not asset_path(settings, light).exists()


@pytest.mark.parametrize("patch", [
    {"hero_overlay_color": "white"}, {"hero_overlay_color": None},
    {"hero_overlay_opacity": -0.1}, {"hero_overlay_opacity": 0.95}, {"hero_overlay_opacity": None},
    {"hero_overlay_opacity": "0.45"}, {"hero_overlay_opacity": True},
    {"backdrop_blur_px": -1}, {"backdrop_blur_px": 41}, {"backdrop_opacity": -0.1}, {"backdrop_opacity": 0.91},
    {"accent_honey_dark": "#ABGDEF"}, {"accent_honey_light": "#1234"}, {"app_name": None},
    {"unexpected": "field"}, {"hero_image_url": "https://example.com/api/v1/media/assets/theme/image.webp"},
    {"hero_image_url": "//example.com/api/v1/media/assets/images/image.png"},
    {"hero_image_url": f"{ASSET_URL_PREFIX}theme/../images/existing.png"},
    {"hero_image_url": f"{ASSET_URL_PREFIX}theme/%2e%2e/images/existing.png"},
    {"hero_image_url": f"{ASSET_URL_PREFIX}theme/%252e%252e/images/existing.png"},
    {"hero_image_url": f"{ASSET_URL_PREFIX}theme/..%5cimages/existing.png"},
    {"hero_image_url": f"{ASSET_URL_PREFIX}audio/existing.png"},
    {"hero_image_url": f"{ASSET_URL_PREFIX}covers/existing.png"},
    {"hero_image_url": f"{ASSET_URL_PREFIX}images/missing.png"},
    {"hero_image_url": f"{ASSET_URL_PREFIX}images/existing.png?ticket=anything"},
])
def test_theme_rejects_invalid_update(client, settings, admin, cover, patch):
    for folder in ("images", "audio", "covers"):
        (settings.storage_root / folder / "existing.png").write_bytes(cover)
    before = client.get(PUBLIC, headers=headers(admin)).json()
    expect_error(client.put(EDIT, headers=headers(admin), json=patch), 400, "VALIDATION_ERROR")
    assert client.get(PUBLIC, headers=headers(admin)).json() == before


@pytest.mark.parametrize("kind", ["hero", "backdrop", "backdrop_dark", "backdrop_light"])
def test_theme_upload_optimizes_and_serves_webp(client, settings, admin, user, kind):
    buffer = io.BytesIO()
    Image.new("RGBA", (2000, 20), (110, 60, 40, 128)).save(buffer, "PNG")
    response = upload(client, admin, buffer.getvalue(), kind)
    assert response.status_code == 200, response.text
    result = response.json()
    url = result["asset_url"]
    assert url.startswith(f"{ASSET_URL_PREFIX}theme/{kind}_")
    assert result["thumb_url"] is None and result["full_url"] is None
    path = asset_path(settings, url)
    with Image.open(path) as image:
        assert image.format == "WEBP" and max(image.size) == 1920
        assert image.mode == "RGBA"
    expect_error(client.get(url), 401, "UNAUTHORIZED")
    served = client.get(url, params={"ticket": user["media_ticket"]})
    assert served.status_code == 200 and served.content == path.read_bytes()
    assert served.headers["content-type"] == "image/webp"
    assert client.get(url, headers=headers(user)).content == served.content


@pytest.mark.parametrize("kind", ["album_cover", "track_cover"])
def test_cover_upload_urls_and_disk_stats(client, settings, admin, user, cover, kind):
    response = upload(client, admin, cover, kind)
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["asset_url"] == result["full_url"]
    expected_size = 0
    for field, filename, image_format in (("thumb_url", "thumb_", "WEBP"), ("full_url", "full_", "JPEG")):
        url = result[field]
        assert url.startswith(f"{ASSET_URL_PREFIX}images/{filename}")
        path = asset_path(settings, url)
        expected_size += path.stat().st_size
        with Image.open(path) as image:
            assert image.format == image_format
        assert client.get(url, params={"ticket": user["media_ticket"]}).content == path.read_bytes()

    hero = upload(client, admin, cover, "hero").json()["asset_url"]
    expected_size += asset_path(settings, hero).stat().st_size
    stats = client.get(f"{API}/admin/system/stats", headers=headers(admin)).json()
    assert stats["image_bytes"] == expected_size
    for url in (f"{ASSET_URL_PREFIX}audio/example.png", f"{ASSET_URL_PREFIX}theme/%2e%2e/images/other.png"):
        expect_error(client.get(url, params={"ticket": user["media_ticket"]}), 404, "NOT_FOUND")

    saved = client.put(EDIT, headers=headers(admin), json={"hero_image_url": result["full_url"]}).json()
    assert saved["hero_image_url"] == result["full_url"]
    assert client.put(EDIT, headers=headers(admin), json={"hero_image_url": None}).status_code == 200
    assert asset_path(settings, result["full_url"]).is_file()


def test_upload_validation(client, settings, admin, cover, monkeypatch):
    expect_error(upload(client, admin, cover, "bogus"), 400, "VALIDATION_ERROR")
    expect_error(upload(client, admin, cover, "hero", "image.svg"), 400, "VALIDATION_ERROR")
    expect_error(upload(client, admin, b"not an image", "hero"), 400, "VALIDATION_ERROR")
    response = client.post(UPLOAD, headers=headers(admin), files={"file": ("image.png", cover)})
    expect_error(response, 400, "VALIDATION_ERROR")
    monkeypatch.setattr("app.theme.COVER_LIMIT", len(cover) - 1)
    expect_error(upload(client, admin, cover, "hero"), 413, "PAYLOAD_TOO_LARGE")
    assert not list((settings.storage_root / "theme").iterdir())
