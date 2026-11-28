from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import Attachment, User
from app.storage import FileStorage, get_storage

_ORPHAN_GRACE_PERIOD = timedelta(days=1)


def delete_orphan_files(storage: FileStorage, db: Session) -> int:
    """Delete old stored files that no attachment row references."""
    referenced = set(db.scalars(select(Attachment.storage_key)).all())
    referenced.update(
        key for key in db.scalars(select(User.avatar_key)).all() if key is not None
    )
    removed = 0
    cutoff = datetime.now(UTC) - _ORPHAN_GRACE_PERIOD

    for key, modified_at in storage.list_objects():
        if key in referenced or modified_at > cutoff:
            continue
        storage.delete(key)
        removed += 1

    return removed


def main() -> None:
    storage = get_storage()
    with SessionLocal() as db:
        removed = delete_orphan_files(storage, db)

    print(f"Deleted {removed} orphaned file(s).")


if __name__ == "__main__":
    main()
