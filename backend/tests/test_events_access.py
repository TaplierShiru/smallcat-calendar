from datetime import UTC, datetime
from types import SimpleNamespace

import pytest
from sqlalchemy import select

from app.cleanup import delete_orphan_files
from app.models import Attachment, Calendar, CalendarMember, User


@pytest.fixture
def event_context(api, register, session_factory, event_payload) -> SimpleNamespace:
    owner = api()
    editor = api()
    viewer = api()
    outsider = api()

    owner_user = register(owner, "owner@example.com")
    register(editor, "editor@example.com")
    register(viewer, "viewer@example.com")
    register(outsider, "outsider@example.com")

    work = owner.post(
        "/api/calendars",
        json={"name": "Work", "color": "blue"},
    ).json()
    second = owner.post(
        "/api/calendars",
        json={"name": "Second", "color": "red"},
    ).json()
    outsider_calendar_id = outsider.get("/api/calendars").json()[0]["id"]

    with session_factory() as db:
        editor_user = db.scalar(select(User).where(User.email == "editor@example.com"))
        viewer_user = db.scalar(select(User).where(User.email == "viewer@example.com"))
        work_calendar = db.scalar(select(Calendar).where(Calendar.id == work["id"]))
        second_calendar = db.scalar(select(Calendar).where(Calendar.id == second["id"]))
        assert editor_user and viewer_user and work_calendar and second_calendar
        db.add_all(
            [
                CalendarMember(calendar=work_calendar, user=editor_user, role="editor"),
                CalendarMember(calendar=work_calendar, user=viewer_user, role="viewer"),
                CalendarMember(calendar=second_calendar, user=editor_user, role="viewer"),
            ]
        )
        db.commit()

    event = owner.post("/api/events", json=event_payload(work["id"])).json()
    assert event["created_by_email"] == "owner@example.com"

    return SimpleNamespace(
        owner=owner,
        editor=editor,
        viewer=viewer,
        outsider=outsider,
        owner_id=owner_user["id"],
        work_id=work["id"],
        second_id=second["id"],
        outsider_calendar_id=outsider_calendar_id,
        event=event,
    )


def test_event_visibility_and_update_rules(
    event_context: SimpleNamespace,
    api,
    event_payload,
) -> None:
    context = event_context
    anonymous = api()
    event_id = context.event["id"]

    assert anonymous.get("/api/events").status_code == 401
    assert anonymous.get(f"/api/events/{event_id}").status_code == 401
    assert anonymous.delete(f"/api/events/{event_id}").status_code == 401

    for client, expected in [
        (context.owner, 1),
        (context.editor, 1),
        (context.viewer, 1),
        (context.outsider, 0),
    ]:
        response = client.get("/api/events")
        assert response.status_code == 200
        assert len(response.json()) == expected
        if expected:
            assert response.json()[0]["created_by_email"] == "owner@example.com"

    assert context.viewer.get(f"/api/events/{event_id}").status_code == 200
    assert context.outsider.get(f"/api/events/{event_id}").status_code == 404

    filtered = context.owner.get(f"/api/events?calendar_id={context.work_id}")
    assert filtered.status_code == 200
    assert len(filtered.json()) == 1
    assert (
        context.outsider.get(
            f"/api/events?calendar_id={context.work_id}"
        ).status_code
        == 404
    )

    assert (
        context.viewer.put(
            f"/api/events/{event_id}",
            json=event_payload(context.work_id, title="Viewer edit"),
        ).status_code
        == 403
    )
    assert (
        context.outsider.put(
            f"/api/events/{event_id}",
            json=event_payload(context.work_id, title="Outsider edit"),
        ).status_code
        == 404
    )

    updated = context.editor.put(
        f"/api/events/{event_id}",
        json=event_payload(context.work_id, title="Updated"),
    )
    assert updated.status_code == 200
    assert updated.json()["title"] == "Updated"
    assert updated.json()["created_by_id"] == context.owner_id


def test_event_move_rules(
    event_context: SimpleNamespace,
    event_payload,
) -> None:
    context = event_context
    event_id = context.event["id"]

    assert (
        context.editor.put(
            f"/api/events/{event_id}",
            json=event_payload(context.second_id, title="Move"),
        ).status_code
        == 403
    )
    assert (
        context.editor.put(
            f"/api/events/{event_id}",
            json=event_payload(context.outsider_calendar_id, title="Move"),
        ).status_code
        == 404
    )

    moved = context.owner.put(
        f"/api/events/{event_id}",
        json=event_payload(context.second_id, title="Moved"),
    )
    assert moved.status_code == 200
    assert moved.json()["calendar_id"] == context.second_id
    assert context.editor.get(f"/api/events/{event_id}").status_code == 200

    moved_back = context.owner.put(
        f"/api/events/{event_id}",
        json=event_payload(context.work_id, title="Back"),
    )
    assert moved_back.status_code == 200
    assert moved_back.json()["calendar_id"] == context.work_id


def test_attachment_access_and_cleanup(
    event_context: SimpleNamespace,
    api,
    storage,
) -> None:
    context = event_context
    anonymous = api()
    event_id = context.event["id"]
    upload_url = f"/api/events/{event_id}/attachments"

    assert (
        context.viewer.post(
            upload_url,
            files={"file": ("notes.txt", b"hello", "text/plain")},
        ).status_code
        == 403
    )
    assert (
        anonymous.post(
            upload_url,
            files={"file": ("notes.txt", b"hello", "text/plain")},
        ).status_code
        == 401
    )

    uploaded = context.editor.post(
        upload_url,
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert uploaded.status_code == 201, uploaded.text
    attachment_id = uploaded.json()["id"]

    listed = context.viewer.get(upload_url)
    assert listed.status_code == 200
    assert len(listed.json()) == 1
    assert context.outsider.get(upload_url).status_code == 404

    downloaded = context.viewer.get(f"/api/attachments/{attachment_id}/download")
    assert downloaded.status_code == 200
    assert downloaded.content == b"hello"

    assert (
        context.viewer.delete(f"/api/attachments/{attachment_id}").status_code
        == 403
    )
    assert (
        context.editor.delete(f"/api/attachments/{attachment_id}").status_code
        == 204
    )
    assert storage.files == {}

    uploaded_again = context.editor.post(
        upload_url,
        files={"file": ("again.txt", b"bye", "text/plain")},
    )
    assert uploaded_again.status_code == 201
    assert len(storage.files) == 1

    assert context.viewer.delete(f"/api/events/{event_id}").status_code == 403
    assert context.editor.delete(f"/api/events/{event_id}").status_code == 204
    assert storage.files == {}
    assert context.viewer.get(f"/api/events/{event_id}").status_code == 404


def test_recurring_event_roundtrip_and_validation(
    event_context: SimpleNamespace,
    event_payload,
) -> None:
    context = event_context

    created = context.owner.post(
        "/api/events",
        json=event_payload(
            context.work_id,
            recurrence="weekly",
            recurrence_until="2026-12-31",
            recurrence_exdates=["2026-11-20", "2026-11-13"],
        ),
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["recurrence"] == "weekly"
    assert body["recurrence_until"] == "2026-12-31"
    assert body["recurrence_exdates"] == ["2026-11-13", "2026-11-20"]

    invalid = context.owner.post(
        "/api/events",
        json=event_payload(
            context.work_id,
            recurrence="weekly",
            recurrence_until="2026-11-01",
        ),
    )
    assert invalid.status_code == 422

    invalid_exdate = context.owner.post(
        "/api/events",
        json=event_payload(
            context.work_id,
            recurrence="weekly",
            recurrence_exdates=["not-a-date"],
        ),
    )
    assert invalid_exdate.status_code == 422

    normalized = context.owner.post(
        "/api/events",
        json=event_payload(
            context.work_id,
            recurrence="none",
            recurrence_until="2026-12-31",
        ),
    )
    assert normalized.status_code == 201, normalized.text
    assert normalized.json()["recurrence_until"] is None


def test_delete_orphan_files(event_context, storage, session_factory) -> None:
    event_id = event_context.event["id"]
    uploaded = event_context.owner.post(
        f"/api/events/{event_id}/attachments",
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert uploaded.status_code == 201, uploaded.text

    with session_factory() as db:
        referenced_key = db.scalar(
            select(Attachment.storage_key).where(Attachment.id == uploaded.json()["id"])
        )
    assert referenced_key is not None

    storage.files["orphan/to-delete.txt"] = b"orphan"

    with session_factory() as db:
        removed = delete_orphan_files(storage, db)

    assert removed == 1
    assert referenced_key in storage.files
    assert "orphan/to-delete.txt" not in storage.files


def test_cleanup_keeps_recent_orphaned_files(storage, session_factory) -> None:
    storage.files["orphan/recent.txt"] = b"recent"
    storage.modified_at["orphan/recent.txt"] = datetime.now(UTC)

    with session_factory() as db:
        removed = delete_orphan_files(storage, db)

    assert removed == 0
    assert "orphan/recent.txt" in storage.files
