from typing import cast

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Attachment, Calendar, CalendarMember, Event, User
from app.schemas import CalendarRole

CalendarAccess = tuple[Calendar, CalendarRole]
EventAccess = tuple[Event, Calendar, CalendarRole]
AttachmentAccess = tuple[Attachment, Event, Calendar, CalendarRole]


def _role_for_calendar(
    db: Session, calendar: Calendar, user: User
) -> CalendarRole | None:
    if calendar.owner_id == user.id:
        return "owner"

    membership = db.scalar(
        select(CalendarMember).where(
            CalendarMember.calendar_id == calendar.id,
            CalendarMember.user_id == user.id,
        )
    )
    if membership is None:
        return None
    return cast(CalendarRole, membership.role)


def _not_found(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=detail)


def _forbidden() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Insufficient permissions",
    )


def get_calendar_access(db: Session, calendar_id: str, user: User) -> CalendarAccess:
    calendar = db.get(Calendar, calendar_id)
    if calendar is None:
        raise _not_found("Calendar not found")

    role = _role_for_calendar(db, calendar, user)
    if role is None:
        raise _not_found("Calendar not found")

    return calendar, role


def get_event_access(db: Session, event_id: str, user: User) -> EventAccess:
    event = db.get(Event, event_id)
    if event is None:
        raise _not_found("Event not found")

    calendar = db.get(Calendar, event.calendar_id)
    if calendar is None:
        raise _not_found("Event not found")

    role = _role_for_calendar(db, calendar, user)
    if role is None:
        raise _not_found("Event not found")

    return event, calendar, role


def get_attachment_access(
    db: Session, attachment_id: str, user: User
) -> AttachmentAccess:
    attachment = db.get(Attachment, attachment_id)
    if attachment is None:
        raise _not_found("Attachment not found")

    event = db.get(Event, attachment.event_id)
    if event is None:
        raise _not_found("Attachment not found")

    calendar = db.get(Calendar, event.calendar_id)
    if calendar is None:
        raise _not_found("Attachment not found")

    role = _role_for_calendar(db, calendar, user)
    if role is None:
        raise _not_found("Attachment not found")

    return attachment, event, calendar, role


def require_editor(role: CalendarRole) -> None:
    if role == "viewer":
        raise _forbidden()


def require_owner(role: CalendarRole) -> None:
    if role != "owner":
        raise _forbidden()
