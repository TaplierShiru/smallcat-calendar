from datetime import UTC, datetime, timedelta
from typing import cast

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.orm import selectinload

from app.api.access import get_calendar_access, require_owner
from app.api.deps import CurrentUser, DbSession, StorageDep
from app.api.serializers import calendar_read
from app.config import settings
from app.models import (
    Attachment,
    Calendar,
    CalendarInvitation,
    CalendarMember,
    CalendarNote,
    Event,
    User,
)
from app.schemas import (
    CalendarCreate,
    CalendarInvitationCreate,
    CalendarInvitationCreated,
    CalendarInvitationRead,
    CalendarMemberRead,
    CalendarMemberUpdate,
    CalendarRead,
    CalendarRole,
    CalendarUpdate,
)
from app.security import hash_session_token, new_session_token

router = APIRouter(prefix="/api/calendars", tags=["calendars"])


@router.get("", response_model=list[CalendarRead])
def list_calendars(
    user: CurrentUser,
    db: DbSession,
    role: CalendarRole | None = None,
) -> list[CalendarRead]:
    items: list[tuple[Calendar, CalendarRole]] = []
    if role in (None, "owner"):
        items = [
            (calendar, "owner")
            for calendar in db.scalars(
                select(Calendar).where(Calendar.owner_id == user.id)
            ).all()
        ]
    shared = (
        select(Calendar, CalendarMember.role)
        .join(CalendarMember)
        .where(
            CalendarMember.user_id == user.id,
            Calendar.owner_id != user.id,
        )
    )
    if role is not None:
        shared = shared.where(CalendarMember.role == role)
    items.extend(
        (calendar, cast(CalendarRole, member_role))
        for calendar, member_role in db.execute(shared).all()
    )
    items.sort(key=lambda item: item[0].name.lower())
    return [calendar_read(calendar, role) for calendar, role in items]


@router.post("", response_model=CalendarRead, status_code=status.HTTP_201_CREATED)
def create_calendar(
    payload: CalendarCreate,
    user: CurrentUser,
    db: DbSession,
) -> CalendarRead:
    calendar = Calendar(
        owner=user,
        name=payload.name,
        color=payload.color if payload.color is not None else "green",
    )
    db.add(calendar)
    db.commit()
    db.refresh(calendar)
    return calendar_read(calendar, "owner")


@router.get("/{calendar_id}", response_model=CalendarRead)
def get_calendar(
    calendar_id: str,
    user: CurrentUser,
    db: DbSession,
) -> CalendarRead:
    calendar, role = get_calendar_access(db, calendar_id, user)
    return calendar_read(calendar, role)


@router.put("/{calendar_id}", response_model=CalendarRead)
def update_calendar(
    calendar_id: str,
    payload: CalendarUpdate,
    user: CurrentUser,
    db: DbSession,
) -> CalendarRead:
    calendar, role = get_calendar_access(db, calendar_id, user)
    require_owner(role)

    calendar.name = payload.name
    calendar.color = payload.color
    db.commit()
    db.refresh(calendar)
    return calendar_read(calendar, "owner")


@router.delete("/{calendar_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_calendar(
    calendar_id: str,
    user: CurrentUser,
    db: DbSession,
    storage: StorageDep,
) -> None:
    calendar, role = get_calendar_access(db, calendar_id, user)
    require_owner(role)

    storage_keys = db.scalars(
        select(Attachment.storage_key)
        .where(
            or_(
                Attachment.event_id.in_(
                    select(Event.id).where(Event.calendar_id == calendar.id)
                ),
                Attachment.note_id.in_(
                    select(CalendarNote.id).where(CalendarNote.calendar_id == calendar.id)
                ),
            )
        )
    ).all()
    for storage_key in storage_keys:
        storage.delete(storage_key)

    db.delete(calendar)
    db.commit()


@router.get("/{calendar_id}/members", response_model=list[CalendarMemberRead])
def list_members(
    calendar_id: str,
    user: CurrentUser,
    db: DbSession,
) -> list[CalendarMember]:
    calendar, _ = get_calendar_access(db, calendar_id, user)
    members = db.scalars(
        select(CalendarMember)
        .options(selectinload(CalendarMember.user))
        .where(CalendarMember.calendar_id == calendar.id)
        .order_by(CalendarMember.created_at)
    ).all()
    return list(members)


@router.put("/{calendar_id}/members/{user_id}", response_model=CalendarMemberRead)
def update_member(
    calendar_id: str,
    user_id: str,
    payload: CalendarMemberUpdate,
    user: CurrentUser,
    db: DbSession,
) -> CalendarMember:
    calendar, role = get_calendar_access(db, calendar_id, user)
    require_owner(role)

    if user_id == calendar.owner_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The calendar owner's role cannot be changed",
        )

    member = db.scalar(
        select(CalendarMember)
        .options(selectinload(CalendarMember.user))
        .where(
            CalendarMember.calendar_id == calendar.id,
            CalendarMember.user_id == user_id,
        )
    )
    if member is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Calendar member not found",
        )

    member.role = payload.role
    db.commit()
    db.refresh(member)
    return member


@router.delete("/{calendar_id}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_member(
    calendar_id: str,
    user_id: str,
    user: CurrentUser,
    db: DbSession,
) -> None:
    calendar, role = get_calendar_access(db, calendar_id, user)

    if role != "owner" and user_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions",
        )
    if user_id == calendar.owner_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The calendar owner cannot be removed",
        )

    member = db.scalar(
        select(CalendarMember).where(
            CalendarMember.calendar_id == calendar.id,
            CalendarMember.user_id == user_id,
        )
    )
    if member is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Calendar member not found",
        )

    db.delete(member)
    db.commit()


@router.get(
    "/{calendar_id}/invitations",
    response_model=list[CalendarInvitationRead],
)
def list_invitations(
    calendar_id: str,
    user: CurrentUser,
    db: DbSession,
) -> list[CalendarInvitation]:
    calendar, role = get_calendar_access(db, calendar_id, user)
    require_owner(role)

    invitations = db.scalars(
        select(CalendarInvitation)
        .options(selectinload(CalendarInvitation.invited_by))
        .where(CalendarInvitation.calendar_id == calendar.id)
        .order_by(CalendarInvitation.created_at.desc())
    ).all()
    return list(invitations)


@router.post(
    "/{calendar_id}/invitations",
    response_model=CalendarInvitationCreated,
    status_code=status.HTTP_201_CREATED,
)
def create_invitation(
    calendar_id: str,
    payload: CalendarInvitationCreate,
    user: CurrentUser,
    db: DbSession,
) -> CalendarInvitationCreated:
    calendar, role = get_calendar_access(db, calendar_id, user)
    require_owner(role)

    if payload.email == user.email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot invite yourself",
        )

    target_user = db.scalar(select(User).where(User.email == payload.email))
    if target_user is not None:
        if target_user.id == calendar.owner_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="That user already has access to this calendar",
            )
        existing_member = db.scalar(
            select(CalendarMember).where(
                CalendarMember.calendar_id == calendar.id,
                CalendarMember.user_id == target_user.id,
            )
        )
        if existing_member is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="That user is already a member of this calendar",
            )

    pending = db.scalar(
        select(CalendarInvitation).where(
            CalendarInvitation.calendar_id == calendar.id,
            CalendarInvitation.email == payload.email,
            CalendarInvitation.status == "pending",
        )
    )
    if pending is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An invitation is already pending for that email",
        )

    token = new_session_token()
    invitation = CalendarInvitation(
        calendar=calendar,
        invited_by=user,
        email=payload.email,
        role=payload.role,
        token_hash=hash_session_token(token),
        expires_at=datetime.now(UTC) + timedelta(days=settings.invitation_ttl_days),
        status="pending",
    )
    db.add(invitation)
    db.commit()
    db.refresh(invitation)
    return CalendarInvitationCreated(token=token)


@router.delete(
    "/{calendar_id}/invitations/{invitation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def revoke_invitation(
    calendar_id: str,
    invitation_id: str,
    user: CurrentUser,
    db: DbSession,
) -> None:
    calendar, role = get_calendar_access(db, calendar_id, user)
    require_owner(role)

    invitation = db.scalar(
        select(CalendarInvitation).where(
            CalendarInvitation.id == invitation_id,
            CalendarInvitation.calendar_id == calendar.id,
        )
    )
    if invitation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invitation not found",
        )
    if invitation.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only pending invitations can be revoked",
        )

    invitation.status = "revoked"
    db.commit()
