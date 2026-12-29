import re
from datetime import date, datetime
from ipaddress import ip_address
from typing import Annotated, Literal, Self
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, SecretStr, StringConstraints, field_validator, model_validator

ReleaseType = Literal["album", "ep", "single", "cover", "live", "stream_cut"]
Category = Literal["original", "cover", "live", "collab"]
Vocal = Literal["solo", "duet", "chorus"]
TrackStatus = Literal["draft", "published"]
UserStatus = Literal["active", "banned"]
Language = Literal["ja", "romaji", "zh"]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
Nickname = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Password = Annotated[str, Field(min_length=1, max_length=256)]
LongText = Annotated[str, Field(max_length=10000)]
Duration = Annotated[int, Field(ge=0, le=2147483647)]
TrackNumber = Annotated[int, Field(ge=1, le=2147483647)]
Page = Annotated[int, Field(ge=1, le=2147483647)]
PageSize = Annotated[int, Field(ge=1, le=200)]
QueryText = Annotated[str, Field(max_length=255)]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Login(Body):
    email: EmailStr
    password: Password


class Registration(Login):
    invite_code: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
    nickname: Nickname
    verification_code: str | None = None


class EmailCodeSend(Body):
    email: EmailStr
    purpose: Literal["register", "login", "reset_password"]
    invite_code: Annotated[str, StringConstraints(strip_whitespace=True, max_length=64)] | None = None


class CodeLogin(Body):
    email: EmailStr
    verification_code: str


class PasswordReset(CodeLogin):
    new_password: Password


class Refresh(Body):
    refresh_token: Annotated[str, Field(min_length=1, max_length=128)]


class ProfileUpdate(Body):
    nickname: Nickname


class PasswordUpdate(Body):
    old_password: Password
    new_password: Password


class AliasInput(Body):
    alias: Title
    lang: Language


class AliasUpdate(Body):
    aliases: list[AliasInput] = Field(max_length=200)


class Patch(Body):
    @model_validator(mode="after")
    def reject_null_for_required_fields(self) -> Self:
        required = self.required_on_update()
        if any(getattr(self, name) is None for name in self.model_fields_set.intersection(required)):
            raise ValueError("Non-nullable fields cannot be set to null")
        return self

    def required_on_update(self) -> set[str]:
        return set()


SmtpSecurity = Literal["ssl", "starttls", "none"]


def validate_host(host: str) -> str:
    if ":" in host or re.fullmatch(r"[0-9.]+", host):
        ip_address(host)
    else:
        labels = host.encode("idna").decode("ascii").removesuffix(".").split(".")
        if not all(re.fullmatch(r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?", label) for label in labels):
            raise ValueError("服务器主机名无效")
    return host


class SmtpConfigUpdate(Patch):
    enabled: bool | None = Field(default=None, strict=True)
    host: Title | None = None
    port: int | None = Field(default=None, strict=True, ge=1, le=65535)
    security: SmtpSecurity | None = None
    username: Annotated[str, StringConstraints(strip_whitespace=True, max_length=254, pattern=r"^[^\x00\r\n]+$")] | None = None
    password: SecretStr | None = Field(default=None, max_length=1024)
    clear_password: bool = Field(default=False, strict=True)
    from_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120, pattern=r"^[^\x00\r\n]*$")] | None = None
    from_email: EmailStr | None = None

    @field_validator("username", "from_email", mode="before")
    @classmethod
    def normalize_blank(cls, value):
        return None if isinstance(value, str) and not value.strip() else value

    @field_validator("host")
    @classmethod
    def smtp_host(cls, value):
        return validate_host(value) if value is not None else None

    def required_on_update(self) -> set[str]:
        return {"enabled", "host", "port", "security", "from_name"}


class SmtpConfigResponse(BaseModel):
    enabled: bool = False
    host: str = "smtp.163.com"
    port: int = 465
    security: SmtpSecurity = "ssl"
    username: str | None = None
    has_password: bool = False
    from_name: str = "Honey & Starlight"
    from_email: str | None = None
    is_ready: bool = False
    updated_at: datetime | None = None


class SmtpTest(Body):
    to_email: EmailStr


class TrackUpdate(Patch):
    title: Title | None = None
    artist: Title | None = None
    album_id: UUID | None = None
    release_date: date | None = None
    release_type: ReleaseType | None = None
    category: Category | None = None
    vocal: Vocal | None = None
    original_artist: Title | None = None
    duration_sec: Duration | None = None
    disc_no: TrackNumber | None = None
    track_no: TrackNumber | None = None
    status: TrackStatus | None = None
    source_url: LongText | None = None
    notes: LongText | None = None

    def required_on_update(self) -> set[str]:
        return {"title", "artist", "release_type", "category", "vocal", "disc_no", "status"}


class TrackCreate(TrackUpdate):
    title: Title
    aliases: list[AliasInput] = Field(default_factory=list, max_length=200)


class AlbumUpdate(Patch):
    title: Title | None = None
    release_date: date | None = None
    release_type: ReleaseType | None = None
    description: LongText | None = None

    def required_on_update(self) -> set[str]:
        return {"title", "release_type"}


class AlbumCreate(AlbumUpdate):
    title: Title


class PlaylistUpdate(Patch):
    name: Title | None = None
    description: LongText | None = None

    def required_on_update(self) -> set[str]:
        return {"name"}


class PlaylistCreate(PlaylistUpdate):
    name: Title


class PlaylistTracks(Body):
    track_ids: list[UUID] = Field(min_length=1, max_length=500)


class Play(Body):
    track_id: UUID


class InviteCreate(Body):
    count: int = Field(default=1, ge=1, le=100)
    max_uses: int = Field(default=1, ge=1, le=2147483647)
    expires_in_days: int | None = Field(default=30, ge=0, le=36500)
    note: LongText | None = None


class StatusUpdate(Body):
    status: UserStatus


LyricSource = Literal["lrclib", "youtube_sub", "netease", "manual", "ai_byok"]
AssetKind = Literal["backdrop_dark", "backdrop_light", "backdrop", "hero", "album_cover", "track_cover"]
Color = Annotated[str, StringConstraints(pattern=r"^#[0-9A-Fa-f]{6}$", min_length=7, max_length=7)]
AssetURL = Annotated[str, Field(max_length=2048)]


class LyricLine(Body):
    time_ms: int = Field(strict=True, ge=0)
    text: str
    translation: str | None = None
    romaji: str | None = None

    @field_validator("translation", "romaji")
    @classmethod
    def normalize_blank(cls, value: str | None) -> str | None:
        return value if value and value.strip() else None


class LyricsUpdate(Body):
    offset_ms: int = Field(strict=True, ge=-60000, le=60000)
    source: LyricSource
    lines: list[LyricLine]


class LyricsSearchCandidate(BaseModel):
    provider: Literal["netease", "lrclib"]
    title: str
    artist: str
    duration_sec: int | None
    synced: bool
    has_translation: bool
    has_romaji: bool
    lines: list[LyricLine]


class ThemeUpdate(Patch):
    app_name: Annotated[str, Field(max_length=120)] | None = None
    hero_title: Annotated[str, Field(max_length=200)] | None = None
    hero_subtitle: Annotated[str, Field(max_length=300)] | None = None
    hero_image_url: AssetURL | None = None
    hero_overlay_color: Literal["dark", "cream"] | None = None
    hero_overlay_opacity: Annotated[float, Field(strict=True, ge=0, le=0.9)] | None = None
    backdrop_image_dark_url: AssetURL | None = None
    backdrop_image_light_url: AssetURL | None = None
    backdrop_blur_px: Annotated[int, Field(strict=True, ge=0, le=40)] | None = None
    backdrop_opacity: Annotated[float, Field(strict=True, ge=0, le=0.9)] | None = None
    accent_honey_dark: Color | None = None
    accent_honey_light: Color | None = None
    client_server_url: str | None = None

    @field_validator("client_server_url")
    @classmethod
    def validate_client_server_url(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        url = value.strip().rstrip("/")
        # Check before urlsplit, which silently strips embedded tabs and newlines.
        if len(url) > 255 or not url.isprintable() or re.search(r"[\s?#\\]", url):
            raise ValueError("服务器地址过长或包含非法字符")

        parts = urlsplit(url)
        host = parts.hostname
        if parts.scheme not in ("http", "https") or not host or parts.username is not None:
            raise ValueError("请填写不含登录凭据的 HTTP 或 HTTPS 服务器地址")
        # Accessing .port also rejects non-numeric ports and values above 65535.
        if parts.netloc.endswith(":") or parts.port == 0:
            raise ValueError("服务器端口无效")
        # Some Python versions accept stray characters around a bracketed IPv6 host.
        if "[" in parts.netloc and not re.fullmatch(r"\[[0-9a-fA-F:.]+\](?::[0-9]+)?", parts.netloc):
            raise ValueError("IPv6 服务器地址无效")
        validate_host(host)
        return url

    def required_on_update(self) -> set[str]:
        return {
            "app_name", "hero_title", "hero_subtitle", "hero_overlay_color", "hero_overlay_opacity",
            "backdrop_blur_px", "backdrop_opacity", "accent_honey_dark", "accent_honey_light",
        }


class UserProfile(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: str
    nickname: str
    role: Literal["user", "admin"]
    status: UserStatus
    created_at: datetime


class CommentCreate(Body):
    content: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    parent_id: UUID | None = None

    @field_validator("content")
    @classmethod
    def plain_text(cls, value: str) -> str:
        if "\x00" in value or re.search(r"<(?:/?[a-zA-Z]|[!?])[^>]*>", value):
            raise ValueError("评论仅支持纯文字")
        return value


class ReportCreate(Body):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200, pattern=r"^[^\x00]+$")]


class ReportUpdate(Body):
    status: Literal["resolved", "dismissed"]
    delete_comment: bool = Field(default=False, strict=True)


class TierDefinition(Body):
    tier_index: int = Field(strict=True, ge=0, le=9)
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=24, pattern=r"^[^\x00]+$")]
    color: Color


class TierPlacement(Body):
    track_id: UUID
    tier_index: int = Field(strict=True, ge=0, le=9)
    position: int = Field(strict=True, ge=0, le=2147483647)


class TierBoardUpdate(Body):
    tier_count: int = Field(strict=True, ge=3, le=10)
    tiers: list[TierDefinition] = Field(min_length=3, max_length=10)
    entries: list[TierPlacement]

    @model_validator(mode="after")
    def validate_board(self) -> Self:
        if sorted(t.tier_index for t in self.tiers) != list(range(self.tier_count)):
            raise ValueError("层级必须从 0 连续编号且不重复")
        if any(entry.tier_index >= self.tier_count for entry in self.entries):
            raise ValueError("曲目档位超出范围")
        if len({entry.track_id for entry in self.entries}) != len(self.entries):
            raise ValueError("曲目不可重复")
        return self
