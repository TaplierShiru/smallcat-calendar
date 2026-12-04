from datetime import date
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import selectinload

from app.api.access import get_calendar_access, get_note_access, require_editor
from app.api.deps import CurrentUser, DbSession, StorageDep
from app.models import Calendar, CalendarMember, CalendarNote
from app.schemas import (
    CalendarId,
    CalendarNoteCreate,
    CalendarNotePosition,
    CalendarNoteRead,
    CalendarNoteUpdate,
)

router = APIRouter(prefix="/api/notes", tags=["notes"])


@router.get("", response_model=list[CalendarNoteRead])
def list_notes(
    user: CurrentUser,
    db: DbSession,
    week_start: Annotated[date, Query(description="Monday starting the calendar week")],
    calendar_id: Annotated[CalendarId | None, Query()] = None,
) -> list[CalendarNote]:
    if week_start.weekday() != 0:
        raise HTTPException(status_code=422, detail="week_start must be a Monday")
    if calendar_id is not None:
        get_calendar_access(db, calendar_id, user)

    owned_calendar_ids = select(Calendar.id).where(Calendar.owner_id == user.id)
    member_calendar_ids = select(CalendarMember.calendar_id).where(
        CalendarMember.user_id == user.id
    )
    statement = (
        select(CalendarNote)
        .options(selectinload(CalendarNote.attachments))
        .where(
            CalendarNote.week_start == week_start,
            or_(
                CalendarNote.calendar_id.in_(owned_calendar_ids),
                CalendarNote.calendar_id.in_(member_calendar_ids),
            ),
        )
    )
    if calendar_id is not None:
        statement = statement.where(CalendarNote.calendar_id == calendar_id)
    return list(
        db.scalars(statement.order_by(CalendarNote.created_at, CalendarNote.id)).all()
    )


@router.post("", response_model=CalendarNoteRead, status_code=status.HTTP_201_CREATED)
def create_note(
    payload: CalendarNoteCreate,
    user: CurrentUser,
    db: DbSession,
) -> CalendarNote:
    _, role = get_calendar_access(db, payload.calendar_id, user)
    require_editor(role)

    note = CalendarNote(**payload.model_dump())
    db.add(note)
    db.commit()
    db.refresh(note)
    return note


@router.put("/{note_id}", response_model=CalendarNoteRead)
def update_note(
    note_id: str,
    payload: CalendarNoteUpdate,
    user: CurrentUser,
    db: DbSession,
) -> CalendarNote:
    note, _, role = get_note_access(db, note_id, user)
    require_editor(role)
    if payload.calendar_id != note.calendar_id:
        _, target_role = get_calendar_access(db, payload.calendar_id, user)
        require_editor(target_role)

    for field, value in payload.model_dump().items():
        setattr(note, field, value)
    db.commit()
    db.refresh(note)
    return note


@router.patch("/{note_id}/position", response_model=CalendarNoteRead)
def update_note_position(
    note_id: str,
    payload: CalendarNotePosition,
    user: CurrentUser,
    db: DbSession,
) -> CalendarNote:
    note, _, role = get_note_access(db, note_id, user)
    require_editor(role)

    changes = payload.model_dump(exclude_unset=True)
    x = changes.get("x", note.x)
    y = changes.get("y", note.y)
    width = changes.get("width", note.width)
    height = changes.get("height", note.height)
    if x + width > 1 or y + height / 1152 > 1:
        raise HTTPException(status_code=422, detail="Note must fit within the week")

    for field, value in changes.items():
        setattr(note, field, value)
    db.commit()
    db.refresh(note)
    return note


@router.delete("/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_note(
    note_id: str,
    user: CurrentUser,
    db: DbSession,
    storage: StorageDep,
) -> None:
    note, _, role = get_note_access(db, note_id, user)
    require_editor(role)
    for attachment in list(note.attachments):
        storage.delete(attachment.storage_key)
    db.delete(note)
    db.commit()
