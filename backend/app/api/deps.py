from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.database import get_db
from app.models import User, UserSession
from app.security import hash_session_token
from app.storage import FileStorage, get_storage

DbSession = Annotated[Session, Depends(get_db)]


StorageDep = Annotated[FileStorage, Depends(get_storage)]


def _unauthorized() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Not authenticated",
    )


def get_current_session(request: Request, db: DbSession) -> UserSession:
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        raise _unauthorized()

    user_session = db.scalar(
        select(UserSession)
        .options(joinedload(UserSession.user))
        .where(UserSession.token_hash == hash_session_token(token))
    )
    if user_session is None:
        raise _unauthorized()

    # SQLite returns naive datetimes; normalize before comparing.
    expires_at = user_session.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)
    if expires_at <= datetime.now(UTC):
        raise _unauthorized()

    if not user_session.user.is_active:
        raise _unauthorized()

    return user_session


CurrentSession = Annotated[UserSession, Depends(get_current_session)]


def get_current_user(user_session: CurrentSession) -> User:
    return user_session.user


CurrentUser = Annotated[User, Depends(get_current_user)]
