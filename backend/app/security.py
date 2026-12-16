import hashlib
import secrets
import time
from threading import BoundedSemaphore
from uuid import UUID

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHash, VerificationError

from .config import Settings
from .errors import APIError

passwords = PasswordHasher(time_cost=3, memory_cost=19456, parallelism=1)
# Verify a hash on both failed-login paths to reduce account enumeration by timing.
DUMMY_PASSWORD_HASH = passwords.hash(secrets.token_urlsafe(32))
password_slots = BoundedSemaphore(4)


def hash_password(password: str) -> str:
    with password_slots:
        return passwords.hash(password)


def verify_password(stored: str, password: str) -> bool:
    try:
        with password_slots:
            return passwords.verify(stored, password)
    except (VerificationError, InvalidHash):
        return False


def signing_key(settings: Settings, kind: str):
    secret = settings.jwt_secret if kind == "access" else settings.media_secret
    return secret.get_secret_value()


def encode_token(settings: Settings, user_id: UUID, kind: str, exp: int, **claims) -> str:
    return jwt.encode(
        {"sub": str(user_id), "kind": kind, "exp": exp, "jti": secrets.token_hex(16), **claims},
        signing_key(settings, kind),
        algorithm="HS256",
    )


def decode_token(token: str, settings: Settings, kind: str) -> dict:
    try:
        claims = jwt.decode(
            token, signing_key(settings, kind), algorithms=["HS256"],
            options={"require": ["sub", "exp", "kind"]},
        )
        if claims["kind"] != kind:
            raise ValueError("Wrong token type")
        UUID(claims["sub"])
        return claims
    except jwt.ExpiredSignatureError as exc:
        raise APIError(401, "登录凭据或票据已过期", "TOKEN_EXPIRED") from exc
    except (jwt.InvalidTokenError, ValueError, TypeError, AttributeError) as exc:
        raise APIError(401, "登录凭据或票据无效") from exc


def rate_limit(cache, scope: str, address: str, limit: int, window: int = 60):
    key = f"honey:rate:{scope}:{address}"
    if not cache.record_attempt(key, time.time(), window, limit, secrets.token_hex(12)):
        raise APIError(429, "请求过于频繁", headers={"Retry-After": str(window)})


def refresh_key(user_id: UUID) -> str:
    return f"honey:refresh:{user_id}"


def refresh_owner(token: str) -> UUID:
    try:
        user_id, secret = token.split(".", 1)
        if len(secret) != 43:
            raise ValueError("Invalid refresh token")
        return UUID(user_id)
    except ValueError as exc:
        raise APIError(401, "刷新凭据无效") from exc


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def revoke_refresh(cache, user_id: UUID, token: str | None = None):
    cache.revoke(refresh_key(user_id), token_digest(token) if token else None)


def issue_tokens(cache, settings: Settings, user_id: UUID, previous: str | None = None):
    refresh = f"{user_id}.{secrets.token_urlsafe(32)}"
    key = refresh_key(user_id)
    now = time.time()
    lifetime = settings.refresh_token_seconds
    old_digest = token_digest(previous) if previous is not None else None

    if not cache.store_refresh(key, now, lifetime, token_digest(refresh), old_digest):
        raise APIError(401, "刷新凭据已失效")

    return {
        "access_token": encode_token(settings, user_id, "access", int(now) + settings.access_token_seconds),
        "refresh_token": refresh,
        "media_ticket": encode_token(settings, user_id, "asset", int(now) + settings.media_ticket_seconds),
    }
