from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, DbSession
from app.config import settings
from app.models import Calendar, CalendarMember, User, UserSession
from app.schemas import PasswordChange, UserLogin, UserRead, UserRegister, UserUpdate
from app.security import hash_password, hash_session_token, new_session_token, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _ensure_default_calendar(db: Session, user: User) -> None:
    # Users created outside the API (e.g. via SQL) have no calendar. Give them one
    # so the UI has something to select.
    # shortcut: recreates "My Calendar" if a user deletes every calendar and logs in
    # again; add an explicit "no calendars" state if that becomes a real workflow.
    has_calendar = db.scalar(
        select(Calendar.id)
        .outerjoin(CalendarMember, CalendarMember.calendar_id == Calendar.id)
        .where((Calendar.owner_id == user.id) | (CalendarMember.user_id == user.id))
        .limit(1)
    )
    if has_calendar is None:
        db.add(Calendar(name="My Calendar", color="green", owner=user))


def _session_ttl() -> timedelta:
    return timedelta(days=settings.session_ttl_days)


def _set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=settings.session_cookie_name,
        value=token,
        max_age=int(_session_ttl().total_seconds()),
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite=settings.session_cookie_samesite,
        path="/",
    )


def _clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite=settings.session_cookie_samesite,
    )


def _start_session(db: Session, user: User) -> str:
    token = new_session_token()
    db.add(
        UserSession(
            user=user,
            token_hash=hash_session_token(token),
            expires_at=datetime.now(UTC) + _session_ttl(),
        )
    )
    return token


@router.post("/register", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def register(payload: UserRegister, response: Response, db: DbSession) -> User:
    # TODO: single-user deployment for now; remove this guard to re-enable registration.
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Registration is disabled",
    )

    if db.scalar(select(User.id).where(User.email == payload.email)) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email already registered",
        )
    if db.scalar(select(User.id).where(User.username == payload.username)) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Username already taken",
        )

    user = User(
        email=payload.email,
        username=payload.username,
        password_hash=hash_password(payload.password),
        display_name=payload.display_name,
    )
    calendar = Calendar(name="My Calendar", color="green", owner=user)
    token = _start_session(db, user)

    db.add_all([user, calendar])
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        if db.scalar(select(User.id).where(User.email == payload.email)) is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Email already registered",
            ) from error
        if db.scalar(select(User.id).where(User.username == payload.username)) is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Username already taken",
            ) from error
        raise

    db.refresh(user)
    _set_session_cookie(response, token)
    return user


@router.post("/login", response_model=UserRead)
def login(payload: UserLogin, response: Response, db: DbSession) -> User:
    # shortcut: one lowercased compare covers both; emails and usernames are stored lowercase
    identifier = payload.login.strip().lower()
    user = db.scalar(
        select(User).where((User.email == identifier) | (User.username == identifier))
    )
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid login or password",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid login or password",
        )

    _ensure_default_calendar(db, user)
    token = _start_session(db, user)
    db.commit()
    _set_session_cookie(response, token)
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request, response: Response, db: DbSession) -> None:
    token = request.cookies.get(settings.session_cookie_name)
    if token is not None:
        db.execute(
            delete(UserSession).where(UserSession.token_hash == hash_session_token(token))
        )
        db.commit()

    _clear_session_cookie(response)


@router.get("/me", response_model=UserRead)
def read_current_user(user: CurrentUser) -> User:
    return user


@router.patch("/me", response_model=UserRead)
def update_current_user(
    payload: UserUpdate,
    user: CurrentUser,
    db: DbSession,
) -> User:
    if "display_name" in payload.model_fields_set:
        user.display_name = payload.display_name
    if payload.time_zone is not None:
        user.time_zone = payload.time_zone
    if payload.calendar_view is not None:
        user.calendar_view = payload.calendar_view
    if payload.visible_calendar_ids is not None:
        user.visible_calendar_ids = payload.visible_calendar_ids
    db.commit()
    db.refresh(user)
    return user


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    payload: PasswordChange,
    response: Response,
    user: CurrentUser,
    db: DbSession,
) -> None:
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect",
        )

    user.password_hash = hash_password(payload.new_password)
    db.execute(delete(UserSession).where(UserSession.user_id == user.id))
    token = _start_session(db, user)
    db.commit()
    _set_session_cookie(response, token)
