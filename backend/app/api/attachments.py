import re
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import quote
from uuid import uuid4

from fastapi import APIRouter, HTTPException, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select

from app.api.access import (
    get_attachment_access,
    get_event_access,
    get_note_access,
    require_editor,
)
from app.api.deps import CurrentUser, DbSession, StorageDep
from app.models import Attachment
from app.schemas import AttachmentRead, CalendarRole
from app.storage import FileTooLargeError, StorageObjectNotFoundError

router = APIRouter(prefix="/api", tags=["attachments"])

_SAFE_SUFFIX = re.compile(r"^\.[a-z0-9]{1,10}$")


@router.post(
    "/events/{event_id}/attachments",
    response_model=AttachmentRead,
    status_code=status.HTTP_201_CREATED,
)
def upload_attachment(
    event_id: str,
    file: UploadFile,
    user: CurrentUser,
    db: DbSession,
    storage: StorageDep,
) -> Attachment:
    _, _, role = get_event_access(db, event_id, user)
    return _save_attachment(file, db, storage, event_id=event_id, role=role)


@router.post(
    "/notes/{note_id}/attachments",
    response_model=AttachmentRead,
    status_code=status.HTTP_201_CREATED,
)
def upload_note_attachment(
    note_id: str,
    file: UploadFile,
    user: CurrentUser,
    db: DbSession,
    storage: StorageDep,
) -> Attachment:
    _, _, role = get_note_access(db, note_id, user)
    return _save_attachment(file, db, storage, note_id=note_id, role=role)


def _save_attachment(
    file: UploadFile,
    db: DbSession,
    storage: StorageDep,
    *,
    event_id: str | None = None,
    note_id: str | None = None,
    role: CalendarRole,
) -> Attachment:
    require_editor(role)

    original_name = (file.filename or "file").strip() or "file"
    suffix = Path(original_name).suffix.lower()
    if not _SAFE_SUFFIX.match(suffix):
        suffix = ""

    storage_key = f"{datetime.now(UTC).strftime('%Y/%m')}/{uuid4().hex}{suffix}"

    try:
        size = storage.save(storage_key, file.file)
    except FileTooLargeError as error:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=str(error),
        ) from error

    attachment = Attachment(
        event_id=event_id,
        note_id=note_id,
        filename=original_name[:255],
        content_type=file.content_type or "application/octet-stream",
        size=size,
        storage_key=storage_key,
    )
    db.add(attachment)

    try:
        db.commit()
    except Exception:
        storage.delete(storage_key)
        raise

    db.refresh(attachment)
    return attachment


@router.get("/events/{event_id}/attachments", response_model=list[AttachmentRead])
def list_attachments(
    event_id: str,
    user: CurrentUser,
    db: DbSession,
) -> list[Attachment]:
    get_event_access(db, event_id, user)

    statement = (
        select(Attachment)
        .where(Attachment.event_id == event_id)
        .order_by(Attachment.created_at)
    )
    return list(db.scalars(statement).all())


@router.get("/notes/{note_id}/attachments", response_model=list[AttachmentRead])
def list_note_attachments(
    note_id: str,
    user: CurrentUser,
    db: DbSession,
) -> list[Attachment]:
    get_note_access(db, note_id, user)
    statement = (
        select(Attachment)
        .where(Attachment.note_id == note_id)
        .order_by(Attachment.created_at)
    )
    return list(db.scalars(statement).all())


@router.get("/attachments/{attachment_id}/download")
def download_attachment(
    attachment_id: str,
    user: CurrentUser,
    db: DbSession,
    storage: StorageDep,
) -> StreamingResponse:
    attachment, _, _, _ = get_attachment_access(db, attachment_id, user)

    try:
        file_handle = storage.open(attachment.storage_key)
    except StorageObjectNotFoundError as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Stored file is missing",
        ) from error

    encoded_name = quote(attachment.filename)
    headers = {"Content-Disposition": f"attachment; filename*=UTF-8''{encoded_name}"}

    def iter_file():
        try:
            while chunk := file_handle.read(64 * 1024):
                yield chunk
        finally:
            file_handle.close()

    return StreamingResponse(
        iter_file(),
        media_type=attachment.content_type,
        headers=headers,
    )


@router.delete("/attachments/{attachment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_attachment(
    attachment_id: str,
    user: CurrentUser,
    db: DbSession,
    storage: StorageDep,
) -> None:
    attachment, _, _, role = get_attachment_access(db, attachment_id, user)
    require_editor(role)

    storage.delete(attachment.storage_key)
    db.delete(attachment)
    db.commit()
