from datetime import UTC, datetime
from uuid import uuid4


def uuid() -> str:
    return str(uuid4())


def utcnow() -> datetime:
    return datetime.now(UTC)


def norm_email(email: str) -> str:
    return email.strip().lower()

