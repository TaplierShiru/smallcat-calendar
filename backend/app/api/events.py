from datetime import date as Date
from typing import Annotated

from fastapi import APIRouter, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import selectinload

from app.api.access import get_calendar_access, get_event_access, require_editor
from app.api.deps import CurrentUser, DbSession, StorageDep
from app.models import Calendar, CalendarMember, Event
from app.schemas import EventCreate, EventRead, EventUpdate

router = APIRouter(prefix="/api/events", tags=["events"])


@router.get("", response_model=list[EventRead])
def list_events(
    user: CurrentUser,
    db: DbSession,
    calendar_id: Annotated[
        str | None,
        Query(description="Only include events from this calendar"),
    ] = None,
    start: Annotated[
        Date | None,
        Query(description="Include events on or after this date"),
    ] = None,
    end: Annotated[
        Date | None,
        Query(description="Include events on or before this date"),
    ] = None,
) -> list[Event]:
    if calendar_id is not None:
        get_calendar_access(db, calendar_id, user)

    owned_calendar_ids = select(Calendar.id).where(Calendar.owner_id == user.id)
    member_calendar_ids = select(CalendarMember.calendar_id).where(
        CalendarMember.user_id == user.id
    )

    statement = (
        select(Event)
        .options(selectinload(Event.attachments), selectinload(Event.created_by))
        .where(
            or_(
                Event.calendar_id.in_(owned_calendar_ids),
                Event.calendar_id.in_(member_calendar_ids),
            )
        )
        .order_by(Event.date, Event.all_day.desc(), Event.start, Event.end)
    )

    if calendar_id is not None:
        statement = statement.where(Event.calendar_id == calendar_id)
    if start is not None:
        statement = statement.where(Event.date >= start)
    if end is not None:
        statement = statement.where(Event.date <= end)

    return list(db.scalars(statement).all())


@router.post("", response_model=EventRead, status_code=status.HTTP_201_CREATED)
def create_event(
    payload: EventCreate,
    user: CurrentUser,
    db: DbSession,
) -> Event:
    _, role = get_calendar_access(db, payload.calendar_id, user)
    require_editor(role)

    event = Event(**payload.model_dump(), created_by_id=user.id)
    db.add(event)
    db.commit()
    db.refresh(event)
    return event


@router.get("/{event_id}", response_model=EventRead)
def get_event(event_id: str, user: CurrentUser, db: DbSession) -> Event:
    event, _, _ = get_event_access(db, event_id, user)
    return event


@router.put("/{event_id}", response_model=EventRead)
def update_event(
    event_id: str,
    payload: EventUpdate,
    user: CurrentUser,
    db: DbSession,
) -> Event:
    event, _, role = get_event_access(db, event_id, user)
    require_editor(role)

    if payload.calendar_id != event.calendar_id:
        _, target_role = get_calendar_access(db, payload.calendar_id, user)
        require_editor(target_role)

    for field, value in payload.model_dump().items():
        setattr(event, field, value)

    db.commit()
    db.refresh(event)
    return event


@router.delete("/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_event(
    event_id: str,
    user: CurrentUser,
    db: DbSession,
    storage: StorageDep,
) -> None:
    event, _, role = get_event_access(db, event_id, user)
    require_editor(role)

    for attachment in list(event.attachments):
        storage.delete(attachment.storage_key)

    db.delete(event)
    db.commit()
