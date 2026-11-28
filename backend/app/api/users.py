from uuid import uuid4

from fastapi import APIRouter, HTTPException, UploadFile, status
from fastapi.responses import StreamingResponse

from app.api.deps import CurrentUser, DbSession, StorageDep
from app.models import User
from app.schemas import UserRead
from app.storage import FileTooLargeError, StorageObjectNotFoundError

router = APIRouter(prefix="/api/users", tags=["users"])

_AVATAR_CONTENT_TYPES = {
    "image/avif",
    "image/gif",
    "image/jpeg",
    "image/png",
    "image/webp",
}


@router.post("/me/avatar", response_model=UserRead)
def upload_avatar(
    file: UploadFile,
    user: CurrentUser,
    db: DbSession,
    storage: StorageDep,
) -> User:
    content_type = (file.content_type or "").split(";", 1)[0].strip().lower()
    if content_type not in _AVATAR_CONTENT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Avatar must be a PNG, JPEG, GIF, WebP, or AVIF image",
        )

    storage_key = f"avatars/{user.id}/{uuid4().hex}"
    try:
        storage.save(storage_key, file.file)
    except FileTooLargeError as error:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=str(error),
        ) from error

    previous_key = user.avatar_key
    user.avatar_key = storage_key
    user.avatar_content_type = content_type

    try:
        db.commit()
    except Exception:
        storage.delete(storage_key)
        raise

    if previous_key:
        try:
            storage.delete(previous_key)
        except Exception:
            # Orphaned-file cleanup removes a stale avatar if this fails.
            pass

    db.refresh(user)
    return user


@router.get("/{user_id}/avatar")
def get_avatar(
    user_id: str,
    _user: CurrentUser,
    db: DbSession,
    storage: StorageDep,
) -> StreamingResponse:
    target = db.get(User, user_id)
    if target is None or target.avatar_key is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Avatar not found",
        )

    try:
        file_handle = storage.open(target.avatar_key)
    except StorageObjectNotFoundError as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Avatar not found",
        ) from error

    def iter_file():
        try:
            while chunk := file_handle.read(64 * 1024):
                yield chunk
        finally:
            file_handle.close()

    return StreamingResponse(
        iter_file(),
        media_type=target.avatar_content_type or "application/octet-stream",
        headers={"Cache-Control": "no-cache"},
    )


@router.delete("/me/avatar", status_code=status.HTTP_204_NO_CONTENT)
def delete_avatar(
    user: CurrentUser,
    db: DbSession,
    storage: StorageDep,
) -> None:
    if user.avatar_key is None:
        return

    storage_key = user.avatar_key
    user.avatar_key = None
    user.avatar_content_type = None
    db.commit()

    try:
        storage.delete(storage_key)
    except Exception:
        # Orphaned-file cleanup removes a stale avatar if this fails.
        pass
