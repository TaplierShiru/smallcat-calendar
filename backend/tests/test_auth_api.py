from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select

from app.config import settings
from app.models import Calendar, User, UserSession
from app.security import hash_password, hash_session_token


def test_registration_disabled(api) -> None:
    client = api()

    response = client.post(
        "/api/auth/register",
        json={
            "email": "alice@example.com",
            "password": "secret123",
            "username": "alice",
        },
    )

    assert response.status_code == 403
    assert response.json()["detail"] == "Registration is disabled"


def test_login_logout_flow(api, register, session_factory) -> None:
    client = api()
    register(client, "alice@example.com", display_name="Alice", username="alice.doe")

    assert client.get("/api/auth/me").status_code == 200
    assert client.get("/api/auth/me").json()["email"] == "alice@example.com"

    with session_factory() as db:
        user = db.scalar(select(User).where(User.email == "alice@example.com"))
        assert user is not None
        calendars = db.scalars(select(Calendar).where(Calendar.owner_id == user.id)).all()
        assert [calendar.name for calendar in calendars] == ["My Calendar"]
        assert db.scalar(select(func.count()).select_from(UserSession)) == 1

    logout = client.post("/api/auth/logout")
    assert logout.status_code == 204
    assert "max-age=0" in logout.headers["set-cookie"].lower()
    assert client.get("/api/auth/me").status_code == 401

    with session_factory() as db:
        assert db.scalar(select(func.count()).select_from(UserSession)) == 0

    wrong = client.post(
        "/api/auth/login",
        json={"login": "alice@example.com", "password": "wrong-password"},
    )
    assert wrong.status_code == 401

    login = client.post(
        "/api/auth/login",
        json={"login": "ALICE@EXAMPLE.COM", "password": "secret123"},
    )
    assert login.status_code == 200
    assert login.json()["email"] == "alice@example.com"
    cookie = login.headers["set-cookie"].lower()
    assert "httponly" in cookie
    assert "samesite=lax" in cookie
    assert client.get("/api/auth/me").status_code == 200

    with session_factory() as db:
        assert db.scalar(select(func.count()).select_from(UserSession)) == 1

    client.post("/api/auth/logout")

    login_by_username = client.post(
        "/api/auth/login",
        json={"login": "Alice.Doe", "password": "secret123"},
    )
    assert login_by_username.status_code == 200
    assert login_by_username.json()["username"] == "alice.doe"


def test_login_creates_default_calendar_for_manual_user(api, session_factory) -> None:
    with session_factory() as db:
        db.add(
            User(
                email="manual@example.com",
                username="manual",
                password_hash=hash_password("secret123"),
            )
        )
        db.commit()

    client = api()
    login = client.post(
        "/api/auth/login",
        json={"login": "manual@example.com", "password": "secret123"},
    )
    assert login.status_code == 200

    calendars = client.get("/api/calendars").json()
    assert [calendar["name"] for calendar in calendars] == ["My Calendar"]
    assert calendars[0]["color"] == "green"


def test_me_requires_cookie(api) -> None:
    client = api()

    assert client.get("/api/auth/me").status_code == 401


def test_inactive_user_cannot_login(api, register, session_factory) -> None:
    client = api()
    user = register(client, "inactive@example.com")

    with session_factory() as db:
        stored = db.get(User, user["id"])
        assert stored is not None
        stored.is_active = False
        db.commit()

    client.post("/api/auth/logout")

    login = client.post(
        "/api/auth/login",
        json={"login": "inactive@example.com", "password": "secret123"},
    )
    assert login.status_code == 401
    assert client.get("/api/auth/me").status_code == 401


def test_expired_session_rejected(api, register, session_factory) -> None:
    client = api()
    register(client, "expired@example.com")

    token = client.cookies.get(settings.session_cookie_name)
    assert token is not None

    with session_factory() as db:
        session = db.scalar(
            select(UserSession).where(
                UserSession.token_hash == hash_session_token(token)
            )
        )
        assert session is not None
        session.expires_at = datetime.now(UTC) - timedelta(days=1)
        db.commit()

    assert client.get("/api/auth/me").status_code == 401


def test_update_profile(api, register) -> None:
    client = api()
    register(client, "profile@example.com")

    updated = client.patch(
        "/api/auth/me",
        json={"display_name": "  New Name  ", "time_zone": "Europe/Berlin"},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["display_name"] == "New Name"
    assert updated.json()["time_zone"] == "Europe/Berlin"

    cleared = client.patch("/api/auth/me", json={"display_name": "   "})
    assert cleared.status_code == 200
    assert cleared.json()["display_name"] is None
    assert cleared.json()["time_zone"] == "Europe/Berlin"

    invalid = client.patch("/api/auth/me", json={"time_zone": "Mars/Olympus"})
    assert invalid.status_code == 422

    assert api().patch("/api/auth/me", json={"display_name": "Anon"}).status_code == 401


def test_update_calendar_preferences(api, register) -> None:
    client = api()
    register(client, "prefs@example.com")

    initial = client.get("/api/auth/me").json()
    assert initial["calendar_view"] is None
    assert initial["visible_calendar_ids"] == []

    saved = client.patch(
        "/api/auth/me",
        json={"calendar_view": "month", "visible_calendar_ids": ["cal-1", "cal-2"]},
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["calendar_view"] == "month"
    assert saved.json()["visible_calendar_ids"] == ["cal-1", "cal-2"]

    # A later profile update keeps the saved calendar preferences.
    profile = client.patch("/api/auth/me", json={"display_name": "Prefs"})
    assert profile.status_code == 200
    assert profile.json()["calendar_view"] == "month"
    assert profile.json()["visible_calendar_ids"] == ["cal-1", "cal-2"]

    invalid = client.patch("/api/auth/me", json={"calendar_view": "year"})
    assert invalid.status_code == 422


def test_change_password(api, register) -> None:
    client = api()
    register(client, "password@example.com")

    old_token = client.cookies.get(settings.session_cookie_name)
    assert old_token is not None

    stale = api()
    stale.cookies.set(settings.session_cookie_name, old_token)

    wrong = client.post(
        "/api/auth/password",
        json={"current_password": "wrong-password", "new_password": "newsecret123"},
    )
    assert wrong.status_code == 400
    assert client.get("/api/auth/me").status_code == 200

    changed = client.post(
        "/api/auth/password",
        json={"current_password": "secret123", "new_password": "newsecret123"},
    )
    assert changed.status_code == 204, changed.text
    assert "set-cookie" in changed.headers
    assert stale.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me").status_code == 200

    client.post("/api/auth/logout")
    assert (
        client.post(
            "/api/auth/login",
            json={"login": "password@example.com", "password": "secret123"},
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/auth/login",
            json={"login": "password@example.com", "password": "newsecret123"},
        ).status_code
        == 200
    )

    too_short = client.post(
        "/api/auth/password",
        json={"current_password": "newsecret123", "new_password": "short"},
    )
    assert too_short.status_code == 422
