from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_session
from app.config import settings
from app.models import User, UserSession
from app.security import hash_session_token


class FakeRequest:
    def __init__(self, cookies: dict[str, str]) -> None:
        self.cookies = cookies


def _expect_unauthorized(call: Callable[[], object]) -> None:
    with pytest.raises(HTTPException) as raised:
        call()

    assert raised.value.status_code == 401


def test_current_session_resolves_user(db: Session) -> None:
    user = User(email="valid@example.com", password_hash="x")
    db.add(user)
    db.flush()
    db.add(
        UserSession(
            user=user,
            token_hash=hash_session_token("valid-token"),
            expires_at=datetime.now(UTC) + timedelta(days=1),
        )
    )
    db.commit()

    session = get_current_session(
        FakeRequest({settings.session_cookie_name: "valid-token"}),
        db,
    )

    assert session.user.id == user.id
    assert session.user.email == "valid@example.com"


def test_current_session_rejects_invalid_cases(db: Session) -> None:
    user = User(email="active@example.com", password_hash="x")
    inactive = User(email="inactive@example.com", password_hash="x", is_active=False)
    db.add_all([user, inactive])
    db.flush()

    db.add_all(
        [
            UserSession(
                user=user,
                token_hash=hash_session_token("expired-token"),
                expires_at=datetime.now(UTC) - timedelta(days=1),
            ),
            UserSession(
                user=inactive,
                token_hash=hash_session_token("inactive-token"),
                expires_at=datetime.now(UTC) + timedelta(days=1),
            ),
        ]
    )
    db.commit()

    _expect_unauthorized(lambda: get_current_session(FakeRequest({}), db))
    _expect_unauthorized(
        lambda: get_current_session(
            FakeRequest({settings.session_cookie_name: "unknown-token"}),
            db,
        )
    )
    _expect_unauthorized(
        lambda: get_current_session(
            FakeRequest({settings.session_cookie_name: "expired-token"}),
            db,
        )
    )
    _expect_unauthorized(
        lambda: get_current_session(
            FakeRequest({settings.session_cookie_name: "inactive-token"}),
            db,
        )
    )
