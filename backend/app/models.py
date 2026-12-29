from datetime import UTC, date, datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger, Boolean, CheckConstraint, Date, DateTime, Enum, ForeignKey,
    Float, Index, Integer, JSON, Numeric, SmallInteger, String, Text, UniqueConstraint, false, func, text, true,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship
from sqlalchemy.types import TypeDecorator

RELEASE_TYPES = ("album", "ep", "single", "cover", "live", "stream_cut")
CATEGORIES = ("original", "cover", "live", "collab")
VOCALS = ("solo", "duet", "chorus")
TRACK_STATUSES = ("draft", "published")
USER_STATUSES = ("active", "banned")
ROLES = ("user", "admin")
LANGS = ("ja", "romaji", "zh")


def utcnow() -> datetime:
    return datetime.now(UTC)


def utc_timestamp(value: datetime | None) -> str | None:
    if value is None:
        return None
    return value.astimezone(UTC).isoformat().replace("+00:00", "Z")


class UTCDateTime(TypeDecorator):
    impl = DateTime(timezone=True)
    cache_ok = True

    def process_result_value(self, value, dialect):
        if value is not None and value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value


def choices(values, name):
    return Enum(*values, name=name, native_enum=False, create_constraint=True, validate_strings=True)


class Base(DeclarativeBase):
    pass


class HasID:
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)


class Created:
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, server_default=func.now())


class Timestamped(Created):
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), default=utcnow, server_default=func.now(), onupdate=utcnow
    )


class User(HasID, Timestamped, Base):
    __tablename__ = "users"

    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    nickname: Mapped[str] = mapped_column(String(100))
    role: Mapped[str] = mapped_column(choices(ROLES, "user_role"), server_default="user")
    status: Mapped[str] = mapped_column(choices(USER_STATUSES, "user_status"), server_default="active")


class InviteCode(HasID, Created, Base):
    __tablename__ = "invite_codes"
    __table_args__ = (
        CheckConstraint("max_uses > 0 AND used_count >= 0 AND used_count <= max_uses", name="invite_uses"),
    )

    code: Mapped[str] = mapped_column(String(64), unique=True)
    max_uses: Mapped[int]
    used_count: Mapped[int] = mapped_column(Integer, server_default="0")
    expires_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=true())
    note: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))


class CoverPaths:
    cover_thumb_path: Mapped[str | None] = mapped_column(String(255))
    cover_full_path: Mapped[str | None] = mapped_column(String(255))


class Album(HasID, Timestamped, CoverPaths, Base):
    __tablename__ = "albums"

    title: Mapped[str] = mapped_column(String(255))
    release_date: Mapped[date | None] = mapped_column(Date)
    release_type: Mapped[str] = mapped_column(choices(RELEASE_TYPES, "album_release_type"), server_default="album")
    description: Mapped[str | None] = mapped_column(Text)


class Track(HasID, Timestamped, CoverPaths, Base):
    __tablename__ = "tracks"
    __table_args__ = (
        Index("ix_tracks_status_created_at", "status", "created_at"),
        Index("ix_tracks_status_original_artist", "status", "original_artist"),
    )

    title: Mapped[str] = mapped_column(String(255))
    artist: Mapped[str] = mapped_column(String(255), server_default="HACHI")
    album_id: Mapped[UUID | None] = mapped_column(ForeignKey("albums.id", ondelete="SET NULL"), index=True)
    release_date: Mapped[date | None] = mapped_column(Date)
    release_type: Mapped[str] = mapped_column(choices(RELEASE_TYPES, "track_release_type"), server_default="single")
    category: Mapped[str] = mapped_column(choices(CATEGORIES, "track_category"), server_default="original")
    vocal: Mapped[str] = mapped_column(choices(VOCALS, "track_vocal"), server_default="solo")
    original_artist: Mapped[str | None] = mapped_column(String(255))
    duration_sec: Mapped[int | None]
    disc_no: Mapped[int] = mapped_column(Integer, server_default="1")
    track_no: Mapped[int | None]
    audio_path: Mapped[str | None] = mapped_column(String(255))
    audio_mime: Mapped[str | None] = mapped_column(String(64))
    audio_size_bytes: Mapped[int | None] = mapped_column(BigInteger)
    audio_sha256: Mapped[str | None] = mapped_column(String(64))
    has_lyrics: Mapped[bool] = mapped_column(Boolean, server_default=false())
    status: Mapped[str] = mapped_column(choices(TRACK_STATUSES, "track_status"), server_default="draft")
    source_url: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)
    album: Mapped[Album | None] = relationship(lazy="joined")
    aliases: Mapped[list["TrackAlias"]] = relationship(
        cascade="all, delete-orphan", passive_deletes=True, order_by="TrackAlias.id"
    )

    @property
    def lyrics_supported(self) -> bool:
        # Kept for older clients. Only has_lyrics indicates whether lyrics are present.
        return True


class TrackAlias(HasID, Base):
    __tablename__ = "track_aliases"

    track_id: Mapped[UUID] = mapped_column(ForeignKey("tracks.id", ondelete="CASCADE"), index=True)
    alias: Mapped[str] = mapped_column(String(255))
    lang: Mapped[str] = mapped_column(choices(LANGS, "alias_language"))


class Favorite(Created, Base):
    __tablename__ = "favorites"

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    track_id: Mapped[UUID] = mapped_column(ForeignKey("tracks.id", ondelete="CASCADE"), primary_key=True, index=True)


class Playlist(HasID, Timestamped, Base):
    __tablename__ = "playlists"

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(255))
    description: Mapped[str | None] = mapped_column(Text)


class PlaylistTrack(Base):
    __tablename__ = "playlist_tracks"
    __table_args__ = (Index("ix_playlist_tracks_playlist_position", "playlist_id", "position"),)

    playlist_id: Mapped[UUID] = mapped_column(ForeignKey("playlists.id", ondelete="CASCADE"), primary_key=True)
    track_id: Mapped[UUID] = mapped_column(ForeignKey("tracks.id", ondelete="CASCADE"), primary_key=True, index=True)
    position: Mapped[int]
    added_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, server_default=func.now())


class PlayHistory(HasID, Base):
    __tablename__ = "play_history"
    __table_args__ = (Index("ix_play_history_user_track_time", "user_id", "track_id", "played_at"),)

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    track_id: Mapped[UUID] = mapped_column(ForeignKey("tracks.id", ondelete="CASCADE"), index=True)
    played_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, server_default=func.now())


class TrackLyrics(Base):
    __tablename__ = "track_lyrics"
    __table_args__ = (
        CheckConstraint("source IN ('lrclib', 'youtube_sub', 'netease', 'manual', 'ai_byok')", name="lyrics_source"),
        CheckConstraint("offset_ms BETWEEN -60000 AND 60000", name="lyrics_offset"),
    )

    track_id: Mapped[UUID] = mapped_column(ForeignKey("tracks.id", ondelete="CASCADE"), primary_key=True)
    offset_ms: Mapped[int] = mapped_column(Integer, server_default="0")
    source: Mapped[str] = mapped_column(String(32))
    lines_json: Mapped[list[dict]] = mapped_column(JSON)
    has_translation: Mapped[bool] = mapped_column(Boolean, server_default=false())
    has_romaji: Mapped[bool] = mapped_column(Boolean, server_default=false())
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), default=utcnow, server_default=func.now(), onupdate=utcnow
    )


class SmtpConfig(Base):
    __tablename__ = "smtp_config"
    __table_args__ = (
        CheckConstraint("id = 1", name="smtp_singleton"),
        CheckConstraint("port BETWEEN 1 AND 65535", name="smtp_port"),
        CheckConstraint("security IN ('ssl', 'starttls', 'none')", name="smtp_security"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False, server_default="1")
    enabled: Mapped[bool] = mapped_column(Boolean, server_default=false())
    host: Mapped[str] = mapped_column(String(255), server_default="smtp.163.com")
    port: Mapped[int] = mapped_column(Integer, server_default="465")
    security: Mapped[str] = mapped_column(String(16), server_default="ssl")
    username: Mapped[str | None] = mapped_column(String(254))
    password_encrypted: Mapped[str | None] = mapped_column(Text)
    from_name: Mapped[str] = mapped_column(String(120), server_default="Honey & Starlight")
    from_email: Mapped[str | None] = mapped_column(String(254))
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), default=utcnow, server_default=func.now(), onupdate=utcnow
    )


class ClientThemeConfig(Base):
    __tablename__ = "client_theme_config"
    __table_args__ = (
        CheckConstraint("id = 1", name="theme_singleton"),
        CheckConstraint("backdrop_blur_px BETWEEN 0 AND 40", name="theme_blur"),
        CheckConstraint("backdrop_opacity BETWEEN 0 AND 0.9", name="theme_opacity"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False, server_default="1")
    app_name: Mapped[str] = mapped_column(String(120), server_default="Honey & Starlight")
    hero_title: Mapped[str] = mapped_column(String(200), server_default="Midnight Singing Stream")
    hero_subtitle: Mapped[str] = mapped_column(String(300), server_default="在深夜星光与蜂蜜旋律里慢慢听歌")
    hero_image_path: Mapped[str | None] = mapped_column(String(500))
    hero_overlay_color: Mapped[str] = mapped_column(
        String(16), CheckConstraint("hero_overlay_color IN ('dark', 'cream')", name="theme_hero_overlay_color"),
        server_default="dark",
    )
    hero_overlay_opacity: Mapped[float] = mapped_column(
        Float, CheckConstraint("hero_overlay_opacity BETWEEN 0 AND 0.9", name="theme_hero_overlay_opacity"),
        server_default="0.45",
    )
    backdrop_image_dark_path: Mapped[str | None] = mapped_column(String(500))
    backdrop_image_light_path: Mapped[str | None] = mapped_column(String(500))
    backdrop_blur_px: Mapped[int] = mapped_column(Integer, server_default="18")
    backdrop_opacity: Mapped[float] = mapped_column(Float, server_default="0.35")
    accent_honey_dark: Mapped[str] = mapped_column(String(16), server_default="#F5B041")
    accent_honey_light: Mapped[str] = mapped_column(String(16), server_default="#D48817")
    client_server_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), default=utcnow, server_default=func.now(), onupdate=utcnow
    )


class Comment(HasID, Created, Base):
    __tablename__ = "comments"
    __table_args__ = (
        Index("ix_comments_thread", "target_type", "target_id", "parent_id", "created_at"),
        CheckConstraint("length(content) BETWEEN 1 AND 500", name="comment_length"),
    )

    target_type: Mapped[str] = mapped_column(choices(("track", "album"), "comment_target"))
    target_id: Mapped[UUID] = mapped_column(index=True)
    parent_id: Mapped[UUID | None] = mapped_column(ForeignKey("comments.id", ondelete="CASCADE"), index=True)
    reply_to_nickname: Mapped[str | None] = mapped_column(String(64))
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    content: Mapped[str] = mapped_column(Text)
    user: Mapped[User] = relationship()


class CommentLike(Created, Base):
    __tablename__ = "comment_likes"

    comment_id: Mapped[UUID] = mapped_column(ForeignKey("comments.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)


class CommentReport(HasID, Created, Base):
    __tablename__ = "comment_reports"
    __table_args__ = (
        Index("ix_reports_queue", "status", "created_at"),
        Index("uq_reports_pending", "comment_id", "reporter_id", unique=True,
              sqlite_where=text("status = 'pending'"), postgresql_where=text("status = 'pending'")),
        CheckConstraint("length(reason) BETWEEN 1 AND 200", name="report_length"),
    )

    comment_id: Mapped[UUID | None] = mapped_column(ForeignKey("comments.id", ondelete="SET NULL"), index=True)
    reporter_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    reason: Mapped[str] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(
        choices(("pending", "resolved", "dismissed"), "report_status"), server_default="pending"
    )
    resolved_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    resolved_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    reporter: Mapped[User] = relationship(foreign_keys=[reporter_id])
    comment: Mapped[Comment | None] = relationship()


class UserTierConfig(Base):
    __tablename__ = "user_tier_configs"
    __table_args__ = (CheckConstraint("tier_count BETWEEN 3 AND 10", name="tier_count_range"),)

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    tier_count: Mapped[int] = mapped_column(SmallInteger, server_default="5")
    tiers_json: Mapped[list[dict]] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), default=utcnow, server_default=func.now(), onupdate=utcnow
    )


class UserTierEntry(HasID, Base):
    __tablename__ = "user_tier_entries"
    __table_args__ = (
        UniqueConstraint("user_id", "track_id", name="uq_tier_user_track"),
        CheckConstraint("tier_index BETWEEN 0 AND 9 AND position >= 0", name="tier_position"),
        CheckConstraint("raw_score BETWEEN 1 AND 10 AND normalized_score BETWEEN 1 AND 10", name="tier_scores"),
    )

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    track_id: Mapped[UUID] = mapped_column(ForeignKey("tracks.id", ondelete="CASCADE"), index=True)
    tier_index: Mapped[int] = mapped_column(SmallInteger)
    position: Mapped[int] = mapped_column(Integer, server_default="0")
    raw_score: Mapped[int] = mapped_column(SmallInteger)
    normalized_score: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), default=utcnow, server_default=func.now(), onupdate=utcnow
    )
