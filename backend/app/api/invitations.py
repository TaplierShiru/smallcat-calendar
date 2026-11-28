from datetime import UTC, datetime
from typing import cast

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.api.deps import CurrentUser, DbSession
from app.api.serializers import calendar_read
from app.models import CalendarInvitation, CalendarMember, User
from app.schemas import (
    CalendarInvitationMineRead,
    CalendarRead,
    CalendarRole,
)
from app.security import hash_session_token

router = APIRouter(prefix="/api/invitations", tags=["invitations"])


def _ensure_pending(invitation: CalendarInvitation) -> None:
    if invitation.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Invitation is no longer pending",
        )
    if not _is_active(invitation):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invitation has expired",
        )


def _is_active(invitation: CalendarInvitation) -> bool:
    expires_at = invitation.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)
    return expires_at > datetime.now(UTC)


def _get_pending_invitation(
    db: Session, credential: str, user: User
) -> CalendarInvitation:
    # The path segment is either the secret token from the email link or the
    # invitation id used by the in-app notification list; try both.
    invitation = db.scalar(
        select(CalendarInvitation)
        .options(
            selectinload(CalendarInvitation.calendar),
            selectinload(CalendarInvitation.invited_by),
        )
        .where(CalendarInvitation.token_hash == hash_session_token(credential))
    )
    if invitation is not None and invitation.email != user.email:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invitation was issued to a different email address",
        )

    if invitation is None:
        # 404 (not 403) on email mismatch so users cannot probe other people's invitations.
        invitation = db.scalar(
            select(CalendarInvitation)
            .options(
                selectinload(CalendarInvitation.calendar),
                selectinload(CalendarInvitation.invited_by),
            )
            .where(
                CalendarInvitation.id == credential,
                CalendarInvitation.email == user.email,
            )
        )
    if invitation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invitation not found",
        )

    _ensure_pending(invitation)
    return invitation


def _accept(db: Session, user: User, invitation: CalendarInvitation) -> CalendarRead:
    calendar = invitation.calendar

    if calendar.owner_id == user.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You already have access to this calendar",
        )

    existing = db.scalar(
        select(CalendarMember).where(
            CalendarMember.calendar_id == calendar.id,
            CalendarMember.user_id == user.id,
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You are already a member of this calendar",
        )

    member = CalendarMember(calendar=calendar, user=user, role=invitation.role)
    invitation.status = "accepted"
    invitation.responded_at = datetime.now(UTC)
    db.add(member)

    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You are already a member of this calendar",
        ) from error

    return calendar_read(calendar, cast(CalendarRole, invitation.role))


def _decline(db: Session, invitation: CalendarInvitation) -> None:
    invitation.status = "declined"
    invitation.responded_at = datetime.now(UTC)
    db.commit()


@router.get("", response_model=list[CalendarInvitationMineRead])
def list_my_invitations(
    user: CurrentUser, db: DbSession
) -> list[CalendarInvitationMineRead]:
    invitations = (
        db.scalars(
            select(CalendarInvitation)
            .options(
                selectinload(CalendarInvitation.calendar),
                selectinload(CalendarInvitation.invited_by),
            )
            .where(
                CalendarInvitation.email == user.email,
                CalendarInvitation.status == "pending",
            )
            .order_by(CalendarInvitation.created_at.desc())
        )
        .all()
    )
    # Expiry is checked in Python (not SQL) so naive SQLite test dates compare correctly.
    return [
        CalendarInvitationMineRead(
            id=invitation.id,
            calendar_name=invitation.calendar.name,
            role=invitation.role,
            expires_at=invitation.expires_at,
            invited_by=invitation.invited_by,
        )
        for invitation in invitations
        if _is_active(invitation)
    ]


@router.post("/{credential}/accept", response_model=CalendarRead)
def accept_invitation(
    credential: str,
    user: CurrentUser,
    db: DbSession,
) -> CalendarRead:
    invitation = _get_pending_invitation(db, credential, user)
    return _accept(db, user, invitation)


@router.post("/{credential}/decline", status_code=status.HTTP_204_NO_CONTENT)
def decline_invitation(
    credential: str,
    user: CurrentUser,
    db: DbSession,
) -> None:
    invitation = _get_pending_invitation(db, credential, user)
    _decline(db, invitation)
