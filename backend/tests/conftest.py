import io
from collections.abc import Callable, Generator
from datetime import UTC, datetime, timedelta
from typing import Any, BinaryIO

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.deps import get_storage
from app.database import Base, get_db
from app.main import app
from app.models import Calendar, User
from app.security import hash_password
from app.storage import StorageObjectNotFoundError


class FakeStorage:
    def __init__(self) -> None:
        self.files: dict[str, bytes] = {}
        self.modified_at: dict[str, datetime] = {}

    def save(self, key: str, source: BinaryIO) -> int:
        data = source.read()
        self.files[key] = data
        self.modified_at[key] = datetime.now(UTC)
        return len(data)

    def open(self, key: str) -> BinaryIO:
        if key not in self.files:
            raise StorageObjectNotFoundError(key)
        return io.BytesIO(self.files[key])

    def delete(self, key: str) -> None:
        self.files.pop(key, None)
        self.modified_at.pop(key, None)

    def list_objects(self) -> list[tuple[str, datetime]]:
        old = datetime.now(UTC) - timedelta(days=2)
        return [(key, self.modified_at.get(key, old)) for key in self.files]


@pytest.fixture
def engine() -> Generator[Engine, None, None]:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    try:
        yield engine
    finally:
        engine.dispose()


@pytest.fixture
def session_factory(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


@pytest.fixture
def db(session_factory: sessionmaker[Session]) -> Generator[Session, None, None]:
    with session_factory() as session:
        yield session


@pytest.fixture
def storage() -> FakeStorage:
    return FakeStorage()


@pytest.fixture
def api(
    session_factory: sessionmaker[Session],
    storage: FakeStorage,
) -> Generator[Callable[[], TestClient], None, None]:
    def override_get_db() -> Generator[Session, None, None]:
        with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_storage] = lambda: storage
    clients: list[TestClient] = []

    def make_client() -> TestClient:
        client = TestClient(app)
        clients.append(client)
        return client

    try:
        yield make_client
    finally:
        for client in clients:
            client.close()
        app.dependency_overrides.clear()


@pytest.fixture
def register(session_factory: sessionmaker[Session]) -> Callable[..., dict[str, Any]]:
    def _register(
        client: TestClient,
        email: str,
        password: str = "secret123",
        display_name: str | None = None,
        username: str | None = None,
    ) -> dict[str, Any]:
        # Registration is disabled, so seed the user directly and log in.
        with session_factory() as db:
            user = User(
                email=email,
                username=(username or email.split("@")[0]).lower(),
                password_hash=hash_password(password),
                display_name=display_name,
            )
            db.add_all([user, Calendar(name="My Calendar", color="blue", owner=user)])
            db.commit()

        response = client.post(
            "/api/auth/login",
            json={"login": email, "password": password},
        )
        assert response.status_code == 200, response.text
        return response.json()

    return _register


@pytest.fixture
def event_payload() -> Callable[..., dict[str, Any]]:
    def _payload(calendar_id: str, **overrides: Any) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "title": "Standup",
            "date": "2026-11-06",
            "end_date": "2026-11-06",
            "start": None,
            "end": None,
            "all_day": True,
            "color": "blue",
            "notes": None,
            "calendar_id": calendar_id,
        }
        payload.update(overrides)
        return payload

    return _payload
