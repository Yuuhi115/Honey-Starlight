from collections.abc import Iterator
from typing import Annotated
from uuid import UUID

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .config import Settings
from .errors import APIError
from .models import User

bearer = HTTPBearer(auto_error=False)
BearerCredentials = Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]


def get_db(request: Request) -> Iterator[Session]:
    with request.app.state.sessions() as db:
        yield db


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


DB = Annotated[Session, Depends(get_db)]
AppSettings = Annotated[Settings, Depends(get_settings)]


def active_user(user: User | None) -> User:
    if user is None:
        raise APIError(401, "登录凭据无效")
    if user.status == "banned":
        raise APIError(403, "账号已被封禁", "USER_BANNED")
    return user


def current_user(
    db: DB, settings: AppSettings,
    credentials: BearerCredentials,
) -> User:
    from .security import decode_token

    if credentials is None:
        raise APIError(401, "请先登录", headers={"WWW-Authenticate": "Bearer"})
    claims = decode_token(credentials.credentials, settings, "access")
    return active_user(db.get(User, UUID(claims["sub"])))


CurrentUser = Annotated[User, Depends(current_user)]


def require_admin(user: CurrentUser) -> User:
    if user.role != "admin":
        raise APIError(403, "需要管理员权限", "ADMIN_REQUIRED")
    return user


Admin = Annotated[User, Depends(require_admin)]
