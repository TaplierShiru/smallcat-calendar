from types import SimpleNamespace

import pytest
from sqlalchemy import select

from app.models import Calendar, CalendarMember, User


@pytest.fixture
def note_context(api, register, session_factory) -> SimpleNamespace:
    owner = api()
    editor = api()
    viewer = api()
    outsider = api()
    register(owner, "note-owner@example.com")
    register(editor, "note-editor@example.com")
    register(viewer, "note-viewer@example.com")
    register(outsider, "note-outsider@example.com")

    calendar = owner.post(
        "/api/calendars", json={"name": "Notes", "color": "blue"}
    ).json()
    with session_factory() as db:
        editor_user = db.scalar(
            select(User).where(User.email == "note-editor@example.com")
        )
        viewer_user = db.scalar(
            select(User).where(User.email == "note-viewer@example.com")
        )
        calendar_row = db.scalar(select(Calendar).where(Calendar.id == calendar["id"]))
        assert editor_user and viewer_user and calendar_row
        db.add_all(
            [
                CalendarMember(calendar=calendar_row, user=editor_user, role="editor"),
                CalendarMember(calendar=calendar_row, user=viewer_user, role="viewer"),
            ]
        )
        db.commit()

    return SimpleNamespace(
        owner=owner,
        editor=editor,
        viewer=viewer,
        outsider=outsider,
        calendar_id=calendar["id"],
    )


def test_note_persistence_week_scope_and_access(note_context: SimpleNamespace, api) -> None:
    context = note_context
    week_start = "2026-11-02"
    payload = {
        "calendar_id": context.calendar_id,
        "week_start": week_start,
        "title": "Plan",
        "notes": "Move this around",
        "color": "yellow",
        "x": 0.4,
        "y": 0.45,
        "width": 0.2,
        "height": 112,
    }

    anonymous = api()
    assert anonymous.get(f"/api/notes?week_start={week_start}").status_code == 401
    assert context.viewer.post("/api/notes", json=payload).status_code == 403
    assert context.owner.post(
        "/api/notes", json={**payload, "week_start": "2026-11-03"}
    ).status_code == 422
    assert context.owner.post(
        "/api/notes", json={**payload, "x": 0.9}
    ).status_code == 422

    created = context.owner.post("/api/notes", json=payload)
    assert created.status_code == 201, created.text
    note = created.json()
    note_id = note["id"]
    assert note["week_start"] == week_start
    assert note["x"] == 0.4
    assert len(context.editor.get(f"/api/notes?week_start={week_start}").json()) == 1
    assert len(context.viewer.get(f"/api/notes?week_start={week_start}").json()) == 1
    assert context.outsider.get(f"/api/notes?week_start={week_start}").json() == []
    assert (
        context.outsider.get(
            f"/api/notes?week_start={week_start}&calendar_id={context.calendar_id}"
        ).status_code
        == 404
    )
    assert context.owner.get("/api/notes?week_start=2026-11-09").json() == []

    assert context.viewer.patch(
        f"/api/notes/{note_id}/position", json={"x": 0.5}
    ).status_code == 403
    moved = context.editor.patch(
        f"/api/notes/{note_id}/position", json={"x": 0.5, "y": 0.2}
    )
    assert moved.status_code == 200, moved.text
    reloaded = context.owner.get(f"/api/notes?week_start={week_start}").json()[0]
    assert (reloaded["x"], reloaded["y"]) == (0.5, 0.2)
    assert context.editor.patch(
        f"/api/notes/{note_id}/position", json={"x": 0.9}
    ).status_code == 422

    assert context.viewer.put(
        f"/api/notes/{note_id}",
        json={"calendar_id": context.calendar_id, "title": "No", "notes": "", "color": "blue"},
    ).status_code == 403
    assert context.outsider.delete(f"/api/notes/{note_id}").status_code == 404
    assert context.viewer.delete(f"/api/notes/{note_id}").status_code == 403

    updated = context.editor.put(
        f"/api/notes/{note_id}",
        json={
            "calendar_id": context.calendar_id,
            "title": "Updated",
            "notes": "Persisted",
            "color": "green",
        },
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["title"] == "Updated"
    assert updated.json()["x"] == 0.5

    assert context.owner.delete(f"/api/notes/{note_id}").status_code == 204
    assert context.owner.get(f"/api/notes?week_start={week_start}").json() == []


def test_note_attachments_follow_note_access_and_lifecycle(
    note_context: SimpleNamespace, storage
) -> None:
    context = note_context
    note = context.owner.post(
        "/api/notes",
        json={
            "calendar_id": context.calendar_id,
            "week_start": "2026-11-02",
            "title": "Files",
            "x": 0.4,
            "y": 0.45,
            "width": 0.2,
            "height": 112,
        },
    ).json()
    assert note["color"] == "green"
    upload_url = f"/api/notes/{note['id']}/attachments"

    assert (
        context.viewer.post(
            upload_url, files={"file": ("note.txt", b"private", "text/plain")}
        ).status_code
        == 403
    )
    uploaded = context.editor.post(
        upload_url, files={"file": ("note.txt", b"private", "text/plain")}
    )
    assert uploaded.status_code == 201, uploaded.text
    attachment_id = uploaded.json()["id"]

    assert len(context.owner.get(upload_url).json()) == 1
    listed_note = context.owner.get("/api/notes?week_start=2026-11-02").json()[0]
    assert len(listed_note["attachments"]) == 1
    assert context.viewer.get(f"/api/attachments/{attachment_id}/download").content == b"private"
    assert context.outsider.get(upload_url).status_code == 404
    assert context.viewer.delete(f"/api/attachments/{attachment_id}").status_code == 403

    assert context.owner.delete(f"/api/notes/{note['id']}").status_code == 204
    assert storage.files == {}
    assert context.owner.get(f"/api/attachments/{attachment_id}/download").status_code == 404

    note = context.owner.post(
        "/api/notes",
        json={
            "calendar_id": context.calendar_id,
            "week_start": "2026-11-02",
            "title": "Calendar cleanup",
            "x": 0.4,
            "y": 0.45,
            "width": 0.2,
            "height": 112,
        },
    ).json()
    context.editor.post(
        f"/api/notes/{note['id']}/attachments",
        files={"file": ("another.txt", b"stored", "text/plain")},
    )
    deleted = context.owner.delete(f"/api/calendars/{context.calendar_id}")
    assert deleted.status_code == 204
    assert storage.files == {}
