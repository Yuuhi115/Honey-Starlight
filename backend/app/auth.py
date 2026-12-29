import secrets
from uuid import UUID

from fastapi import APIRouter, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import EmailStr, TypeAdapter
from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session

from . import mailer
from .config import Settings
from .db import upsert_insert
from .dependencies import AppSettings, CurrentUser, DB, active_user
from .errors import APIError
from .models import InviteCode, SmtpConfig, User, utcnow
from .schemas import (
    CodeLogin, EmailCodeSend, Login, Nickname, Password, PasswordReset, PasswordUpdate, ProfileUpdate,
    Refresh, Registration, UserProfile,
)
from .security import (
    DUMMY_PASSWORD_HASH, hash_password, issue_tokens, rate_limit, refresh_owner,
    revoke_refresh, verify_password,
)
from .sessions import EMAIL_COOLDOWN, EMAIL_TTL, email_digest, email_key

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


def valid_invite(code: str | None):
    return (
        InviteCode.code == code,
        InviteCode.is_active.is_(True),
        InviteCode.used_count < InviteCode.max_uses,
        or_(InviteCode.expires_at.is_(None), InviteCode.expires_at > utcnow()),
    )


def require_email_service(db: DB, settings: AppSettings) -> SmtpConfig:
    config = db.get(SmtpConfig, 1)
    if not mailer.verification_enabled(config, settings):
        raise APIError(503, "邮箱验证码服务尚未启用", "EMAIL_SERVICE_DISABLED")
    return config


def email_user(db: DB, email: str, *, lock=False) -> User:
    query = select(User).where(User.email == email)
    user = db.scalar(query.with_for_update() if lock else query)
    if user is None:
        raise APIError(404, "该邮箱尚未注册", "USER_NOT_FOUND")
    return active_user(user)


def check_cooldown(remaining: int):
    if remaining:
        raise APIError(429, f"请在 {remaining} 秒后重新获取验证码", "EMAIL_CODE_COOLDOWN",
                       headers={"Retry-After": str(remaining)})


def send_code(body: EmailCodeSend, request: Request, db: DB, settings: AppSettings):
    config = require_email_service(db, settings)
    cache = request.app.state.cache
    email = normalize_email(body.email)
    key = email_key(body.purpose, email)
    check_cooldown(cache.email_cooldown(key))
    rate_limit(cache, "email_ip", client_address(request), limit=20, window=3600)
    rate_limit(cache, "email_address", email, limit=10, window=86400)
    if body.purpose == "register":
        if db.scalar(select(InviteCode.id).where(*valid_invite(body.invite_code))) is None:
            raise APIError(409, "邀请码无效、已用完或已过期", "INVITE_CODE_INVALID")
        if db.scalar(select(User.id).where(User.email == email)) is not None:
            raise APIError(409, "该邮箱已注册", "EMAIL_EXISTS")
    else:
        email_user(db, email)
    db.close()  # Release the connection before waiting on SMTP.

    code = f"{secrets.randbelow(1_000_000):06d}"
    generation = secrets.token_hex(16)
    check_cooldown(cache.store_email_code(key, generation, email_digest(body.purpose, email, code)))
    try:
        mailer.send_email(config, settings, email, body.purpose, code)
    except APIError:
        cache.rollback_email_code(key, generation)
        raise
    return {"sent": True, "expires_in_sec": EMAIL_TTL, "cooldown_sec": EMAIL_COOLDOWN}


@router.post("/auth/email-code/send")
async def send_email_code(body: EmailCodeSend, request: Request, db: DB, settings: AppSettings):
    return await run_in_threadpool(send_code, body, request, db, settings)


def invalid_code():
    return APIError(400, "邮箱验证码无效、已过期或输错次数过多", "EMAIL_CODE_INVALID")


def verify_code(cache, purpose: str, email: str, code: str | None):
    if not code:
        raise invalid_code()
    key = email_key(purpose, email)
    generation = cache.check_email_code(key, email_digest(purpose, email, code))
    if not generation:
        raise invalid_code()
    return key, generation


@router.post("/auth/register", status_code=201)
def register(body: Registration, request: Request, db: DB, settings: AppSettings):
    cache = request.app.state.cache
    rate_limit(cache, "register", client_address(request), 5)
    email = normalize_email(body.email)
    verified = None
    if mailer.verification_enabled(db.get(SmtpConfig, 1), settings):
        verified = verify_code(cache, "register", email, body.verification_code)
    statement = upsert_insert(db, User).values(
        email=email, password_hash=hash_password(body.password), nickname=body.nickname
    ).on_conflict_do_nothing(index_elements=[User.email]).returning(User)
    user = db.scalar(statement)
    if user is None:
        raise APIError(409, "该邮箱已注册", "EMAIL_EXISTS")
    consumed = db.execute(
        update(InviteCode).where(*valid_invite(body.invite_code)).values(used_count=InviteCode.used_count + 1)
    )
    if consumed.rowcount != 1:
        raise APIError(409, "邀请码无效、已用完或已过期", "INVITE_CODE_INVALID")
    tokens = issue_tokens(cache, settings, user.id)
    db.commit()
    if verified:
        cache.consume_email_code(*verified)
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


def verified_user(body: CodeLogin, purpose: str, request: Request, db: DB, settings: AppSettings):
    require_email_service(db, settings)
    cache = request.app.state.cache
    rate_limit(cache, f"verify_{purpose}", client_address(request), 10)
    email = normalize_email(body.email)
    verified = verify_code(cache, purpose, email, body.verification_code)
    user = email_user(db, email, lock=True)
    # Only one concurrent request may redeem this generation.
    if not cache.consume_email_code(*verified):
        raise invalid_code()
    return user


@router.post("/auth/login-code")
def login_code(body: CodeLogin, request: Request, db: DB, settings: AppSettings):
    user = verified_user(body, "login", request, db, settings)
    tokens = issue_tokens(request.app.state.cache, settings, user.id)
    return {"user": UserProfile.model_validate(user), **tokens}


@router.post("/auth/password/reset", status_code=204)
def reset_password(body: PasswordReset, request: Request, db: DB, settings: AppSettings):
    user = verified_user(body, "reset_password", request, db, settings)
    user.password_hash = hash_password(body.new_password)
    revoke_refresh(request.app.state.cache, user.id)
    db.commit()
    return Response(status_code=204)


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
