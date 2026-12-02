from collections.abc import Generator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.deps import get_storage
from app.config import settings
from app.database import Base, get_db
from app.main import app
from app.models import Calendar, User, UserSession
from app.security import hash_session_token, new_session_token
from app.storage import LocalFileStorage

TEST_CALENDAR_ID = "test-calendar"


@pytest.fixture
def client(tmp_path: Path) -> Generator[TestClient, None, None]:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    testing_session = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    def override_get_db() -> Generator[Session, None, None]:
        with testing_session() as session:
            yield session

    storage = LocalFileStorage(tmp_path / "files", max_bytes=1024)

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_storage] = lambda: storage

    token = new_session_token()
    with testing_session() as session:
        user = User(email="test@example.com", password_hash="x")
        calendar = Calendar(id=TEST_CALENDAR_ID, owner=user, name="Test Calendar")
        session.add_all(
            [
                user,
                calendar,
                UserSession(
                    user=user,
                    token_hash=hash_session_token(token),
                    expires_at=datetime.now(UTC) + timedelta(days=1),
                ),
            ]
        )
        session.commit()

    try:
        client = TestClient(app)
        client.cookies.set(settings.session_cookie_name, token)
        yield client
    finally:
        app.dependency_overrides.clear()


def event_payload(**overrides) -> dict[str, str | bool | None]:
    payload: dict[str, str | bool | None] = {
        "title": "Team standup",
        "date": "2026-11-04",
        "end_date": "2026-11-04",
        "start": "09:30",
        "end": "10:00",
        "all_day": False,
        "color": "blue",
        "notes": "Daily sync",
        "calendar_id": TEST_CALENDAR_ID,
    }
    payload.update(overrides)
    return payload


def test_health(client: TestClient) -> None:
    response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_metrics_endpoint(client: TestClient) -> None:
    client.get("/api/events")

    response = client.get("/metrics")

    assert response.status_code == 200
    assert "calendar_http_requests_total" in response.text
    assert 'path="/api/events"' in response.text
    assert "calendar_http_request_duration_seconds" in response.text
    assert "process_resident_memory_bytes" in response.text


def test_event_crud(client: TestClient) -> None:
    created = client.post("/api/events", json=event_payload())
    assert created.status_code == 201

    event = created.json()
    event_id = event["id"]
    assert event["start"] == "09:30"
    assert event["end"] == "10:00"
    assert event["end_date"] == "2026-11-04"
    assert event["all_day"] is False
    assert event["attachments"] == []

    listed = client.get("/api/events")
    assert listed.status_code == 200
    assert len(listed.json()) == 1

    updated = client.put(
        f"/api/events/{event_id}",
        json=event_payload(title="Updated standup", start="11:00", end="12:00"),
    )
    assert updated.status_code == 200
    assert updated.json()["title"] == "Updated standup"
    assert updated.json()["start"] == "11:00"

    deleted = client.delete(f"/api/events/{event_id}")
    assert deleted.status_code == 204
    assert client.get(f"/api/events/{event_id}").status_code == 404


def test_event_color_defaults_to_green(client: TestClient) -> None:
    payload = event_payload()
    payload.pop("color")

    created = client.post("/api/events", json=payload)

    assert created.status_code == 201
    assert created.json()["color"] == "green"


def test_all_day_and_multi_day_events(client: TestClient) -> None:
    all_day = client.post(
        "/api/events",
        json=event_payload(
            title="Company offsite",
            date="2026-11-04",
            end_date="2026-11-06",
            start=None,
            end=None,
            all_day=True,
        ),
    )
    assert all_day.status_code == 201
    all_day_event = all_day.json()
    assert all_day_event["all_day"] is True
    assert all_day_event["date"] == "2026-11-04"
    assert all_day_event["end_date"] == "2026-11-06"
    assert all_day_event["start"] is None
    assert all_day_event["end"] is None

    # Clock times are ignored for all-day events.
    normalized = client.post(
        "/api/events",
        json=event_payload(
            title="Holiday",
            date="2026-11-10",
            end_date="2026-11-10",
            start="09:00",
            end="17:00",
            all_day=True,
        ),
    )
    assert normalized.status_code == 201
    assert normalized.json()["start"] is None

    overnight = client.post(
        "/api/events",
        json=event_payload(
            title="Overnight deploy",
            date="2026-11-04",
            end_date="2026-11-05",
            start="22:00",
            end="02:00",
        ),
    )
    assert overnight.status_code == 201
    assert overnight.json()["date"] == "2026-11-04"
    assert overnight.json()["end_date"] == "2026-11-05"


def test_event_validation(client: TestClient) -> None:
    bad_time = client.post("/api/events", json=event_payload(start="12:00", end="11:00"))
    assert bad_time.status_code == 422

    missing_time = client.post("/api/events", json=event_payload(start=None))
    assert missing_time.status_code == 422

    bad_end_date = client.post(
        "/api/events",
        json=event_payload(date="2026-11-05", end_date="2026-11-04"),
    )
    assert bad_end_date.status_code == 422

    empty_title = client.post("/api/events", json=event_payload(title=""))
    assert empty_title.status_code == 422


def test_attachment_lifecycle(client: TestClient) -> None:
    event = client.post("/api/events", json=event_payload()).json()

    upload = client.post(
        f"/api/events/{event['id']}/attachments",
        files={"file": ("notes.txt", b"hello calendar", "text/plain")},
    )
    assert upload.status_code == 201

    attachment = upload.json()
    assert attachment["filename"] == "notes.txt"
    assert attachment["size"] == len(b"hello calendar")

    listed = client.get(f"/api/events/{event['id']}/attachments")
    assert listed.status_code == 200
    assert len(listed.json()) == 1

    download = client.get(f"/api/attachments/{attachment['id']}/download")
    assert download.status_code == 200
    assert download.content == b"hello calendar"
    assert download.headers["content-type"].startswith("text/plain")

    deleted = client.delete(f"/api/attachments/{attachment['id']}")
    assert deleted.status_code == 204
    assert client.get(f"/api/attachments/{attachment['id']}/download").status_code == 404


def test_attachment_size_limit(client: TestClient) -> None:
    event = client.post("/api/events", json=event_payload()).json()

    response = client.post(
        f"/api/events/{event['id']}/attachments",
        files={"file": ("big.bin", b"x" * 1025, "application/octet-stream")},
    )
    assert response.status_code == 413
    assert client.get(f"/api/events/{event['id']}/attachments").json() == []


def test_deleting_event_removes_attachments(client: TestClient) -> None:
    event = client.post("/api/events", json=event_payload()).json()
    attachment = client.post(
        f"/api/events/{event['id']}/attachments",
        files={"file": ("notes.txt", b"hello", "text/plain")},
    ).json()

    assert client.delete(f"/api/events/{event['id']}").status_code == 204
    assert client.get(f"/api/attachments/{attachment['id']}/download").status_code == 404
