from collections.abc import Callable
from datetime import date
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.api.access import (
    get_attachment_access,
    get_calendar_access,
    get_event_access,
    require_editor,
    require_owner,
)
from app.models import Attachment, Calendar, CalendarMember, Event, User


def _expect_status(status_code: int, call: Callable[[], object]) -> None:
    with pytest.raises(HTTPException) as raised:
        call()
    assert raised.value.status_code == status_code


@pytest.fixture
def access_context(db: Session) -> SimpleNamespace:
    owner = User(email="owner@example.com", password_hash="x")
    editor = User(email="editor@example.com", password_hash="x")
    viewer = User(email="viewer@example.com", password_hash="x")
    outsider = User(email="outsider@example.com", password_hash="x")
    db.add_all([owner, editor, viewer, outsider])
    db.flush()

    calendar = Calendar(name="Work", owner=owner)
    db.add(calendar)
    db.flush()

    db.add_all(
        [
            CalendarMember(calendar=calendar, user=editor, role="editor"),
            CalendarMember(calendar=calendar, user=viewer, role="viewer"),
        ]
    )

    event = Event(
        title="Standup",
        date=date(2026, 11, 6),
        end_date=date(2026, 11, 6),
        all_day=True,
        calendar=calendar,
        created_by=owner,
    )
    db.add(event)
    db.flush()

    attachment = Attachment(
        event=event,
        filename="notes.txt",
        content_type="text/plain",
        size=5,
        storage_key="test/notes.txt",
    )
    db.add(attachment)
    db.commit()

    return SimpleNamespace(
        owner=owner,
        editor=editor,
        viewer=viewer,
        outsider=outsider,
        calendar=calendar,
        event=event,
        attachment=attachment,
        db=db,
    )


def test_calendar_access_roles_and_hiding(access_context: SimpleNamespace) -> None:
    context = access_context

    assert get_calendar_access(context.db, context.calendar.id, context.owner)[1] == "owner"
    assert get_calendar_access(context.db, context.calendar.id, context.editor)[1] == "editor"
    assert get_calendar_access(context.db, context.calendar.id, context.viewer)[1] == "viewer"

    _expect_status(
        404,
        lambda: get_calendar_access(context.db, context.calendar.id, context.outsider),
    )
    _expect_status(
        404,
        lambda: get_calendar_access(context.db, "missing", context.owner),
    )


def test_event_access_roles_and_hiding(access_context: SimpleNamespace) -> None:
    context = access_context

    assert get_event_access(context.db, context.event.id, context.owner)[2] == "owner"
    assert get_event_access(context.db, context.event.id, context.editor)[2] == "editor"
    assert get_event_access(context.db, context.event.id, context.viewer)[2] == "viewer"

    _expect_status(
        404,
        lambda: get_event_access(context.db, context.event.id, context.outsider),
    )
    _expect_status(
        404,
        lambda: get_event_access(context.db, "missing", context.owner),
    )


def test_attachment_access_roles_and_hiding(access_context: SimpleNamespace) -> None:
    context = access_context

    assert get_attachment_access(
        context.db, context.attachment.id, context.owner
    )[3] == "owner"
    assert get_attachment_access(
        context.db, context.attachment.id, context.viewer
    )[3] == "viewer"

    _expect_status(
        404,
        lambda: get_attachment_access(
            context.db, context.attachment.id, context.outsider
        ),
    )
    _expect_status(
        404,
        lambda: get_attachment_access(context.db, "missing", context.owner),
    )


def test_role_requirements() -> None:
    require_editor("owner")
    require_editor("editor")
    _expect_status(403, lambda: require_editor("viewer"))

    require_owner("owner")
    _expect_status(403, lambda: require_owner("editor"))
    _expect_status(403, lambda: require_owner("viewer"))
