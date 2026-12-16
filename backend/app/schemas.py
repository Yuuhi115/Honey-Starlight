from datetime import date, datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, model_validator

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


class UserProfile(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: str
    nickname: str
    role: Literal["user", "admin"]
    status: UserStatus
    created_at: datetime
