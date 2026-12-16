from datetime import UTC, date, datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger, Boolean, CheckConstraint, Date, DateTime, Enum, ForeignKey,
    Index, Integer, String, Text, false, func, true,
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
        return self.category in ("original", "cover") and self.release_type not in ("stream_cut", "live")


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
