from uuid import UUID

from fastapi import APIRouter, Request, Response
from pydantic import EmailStr, TypeAdapter
from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session

from .config import Settings
from .db import upsert_insert
from .dependencies import AppSettings, CurrentUser, DB, active_user
from .errors import APIError
from .models import InviteCode, User, utcnow
from .schemas import Login, Nickname, Password, PasswordUpdate, ProfileUpdate, Refresh, Registration, UserProfile
from .security import (
    DUMMY_PASSWORD_HASH, hash_password, issue_tokens, rate_limit, refresh_owner,
    revoke_refresh, verify_password,
)

router = APIRouter(tags=["auth"])


def normalize_email(email: str) -> str:
    return email.strip().lower()


def bootstrap_admin(db: Session, settings: Settings):
    if not settings.bootstrap_admin_email:
        return
    email = normalize_email(TypeAdapter(EmailStr).validate_python(settings.bootstrap_admin_email))
    if db.scalar(select(User.id).where(User.email == email)) is not None:
        return
    password = TypeAdapter(Password).validate_python(settings.bootstrap_admin_password.get_secret_value())
    nickname = TypeAdapter(Nickname).validate_python(settings.bootstrap_admin_nickname)
    statement = upsert_insert(db, User).values(
        email=email, password_hash=hash_password(password), nickname=nickname, role="admin", status="active"
    ).on_conflict_do_nothing(index_elements=[User.email])
    db.execute(statement)
    db.commit()


def locked_user(db: DB, user_id: UUID) -> User | None:
    return db.scalar(
        select(User).where(User.id == user_id).with_for_update().execution_options(populate_existing=True)
    )


def client_address(request: Request) -> str:
    return request.client.host if request.client else "unknown"


@router.post("/auth/register", status_code=201)
def register(body: Registration, request: Request, db: DB, settings: AppSettings):
    cache = request.app.state.cache
    rate_limit(cache, "register", client_address(request), 5)
    email = normalize_email(body.email)
    statement = upsert_insert(db, User).values(
        email=email, password_hash=hash_password(body.password), nickname=body.nickname
    ).on_conflict_do_nothing(index_elements=[User.email]).returning(User)
    user = db.scalar(statement)
    if user is None:
        raise APIError(409, "该邮箱已注册", "EMAIL_EXISTS")
    consumed = db.execute(
        update(InviteCode).where(
            InviteCode.code == body.invite_code,
            InviteCode.is_active.is_(True),
            InviteCode.used_count < InviteCode.max_uses,
            or_(InviteCode.expires_at.is_(None), InviteCode.expires_at > utcnow()),
        ).values(used_count=InviteCode.used_count + 1)
    )
    if consumed.rowcount != 1:
        raise APIError(409, "邀请码无效、已用完或已过期", "INVITE_CODE_INVALID")
    tokens = issue_tokens(cache, settings, user.id)
    db.commit()
    return {"user": UserProfile.model_validate(user), **tokens}


@router.post("/auth/login")
def login(body: Login, request: Request, db: DB, settings: AppSettings):
    cache = request.app.state.cache
    rate_limit(cache, "login", client_address(request), 10)
    user = db.scalar(select(User).where(User.email == normalize_email(body.email)).with_for_update())
    stored = user.password_hash if user else DUMMY_PASSWORD_HASH
    if not verify_password(stored, body.password):
        raise APIError(401, "邮箱或密码错误")
    user = active_user(user)
    result = issue_tokens(cache, settings, user.id)
    return {"user": UserProfile.model_validate(user), **result}


@router.post("/auth/refresh")
def refresh(body: Refresh, request: Request, db: DB, settings: AppSettings):
    user = active_user(locked_user(db, refresh_owner(body.refresh_token)))
    return issue_tokens(request.app.state.cache, settings, user.id, previous=body.refresh_token)


@router.post("/auth/logout", status_code=204)
def logout(body: Refresh, request: Request, user: CurrentUser):
    if refresh_owner(body.refresh_token) != user.id:
        raise APIError(403, "会话不属于当前用户")
    revoke_refresh(request.app.state.cache, user.id, body.refresh_token)
    return Response(status_code=204)


@router.get("/users/me", response_model=UserProfile)
def profile(user: CurrentUser):
    return user


@router.patch("/users/me", response_model=UserProfile)
def update_profile(body: ProfileUpdate, user: CurrentUser, db: DB):
    user.nickname = body.nickname
    db.commit()
    return user


@router.put("/users/me/password", status_code=204)
def change_password(body: PasswordUpdate, request: Request, user: CurrentUser, db: DB):
    user = active_user(locked_user(db, user.id))
    if not verify_password(user.password_hash, body.old_password):
        raise APIError(400, "原密码错误")
    user.password_hash = hash_password(body.new_password)
    revoke_refresh(request.app.state.cache, user.id)
    db.commit()
    return Response(status_code=204)
