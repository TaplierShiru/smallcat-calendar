from sqlalchemy import select

from app.cleanup import delete_orphan_files
from app.models import User

PNG_BYTES = b"\x89PNG\r\n\x1a\navatar-one"
PNG_ALT_BYTES = b"\x89PNG\r\n\x1a\navatar-two"


def test_avatar_upload_download_replace_and_delete(api, register, storage) -> None:
    client = api()
    user = register(client, "avatar@example.com")
    assert user["avatar_url"] is None

    uploaded = client.post(
        "/api/users/me/avatar",
        files={"file": ("avatar.png", PNG_BYTES, "image/png")},
    )
    assert uploaded.status_code == 200, uploaded.text
    body = uploaded.json()
    avatar_url = f"/api/users/{user['id']}/avatar"
    assert body["avatar_url"] == avatar_url

    downloaded = client.get(avatar_url)
    assert downloaded.status_code == 200
    assert downloaded.content == PNG_BYTES
    assert downloaded.headers["content-type"] == "image/png"

    assert api().get(avatar_url).status_code == 401
    assert client.post(
        "/api/users/me/avatar",
        files={"file": ("avatar.svg", b"<svg/>", "image/svg+xml")},
    ).status_code == 415

    replaced = client.post(
        "/api/users/me/avatar",
        files={"file": ("avatar.png", PNG_ALT_BYTES, "image/png")},
    )
    assert replaced.status_code == 200, replaced.text
    assert client.get(avatar_url).content == PNG_ALT_BYTES

    deleted = client.delete("/api/users/me/avatar")
    assert deleted.status_code == 204
    assert client.get(avatar_url).status_code == 404
    assert client.get("/api/auth/me").json()["avatar_url"] is None
    assert storage.files == {}


def test_avatar_is_not_treated_as_orphan(api, register, storage, session_factory) -> None:
    client = api()
    user = register(client, "avatar-cleanup@example.com")

    uploaded = client.post(
        "/api/users/me/avatar",
        files={"file": ("avatar.png", PNG_BYTES, "image/png")},
    )
    assert uploaded.status_code == 200, uploaded.text

    storage.files["orphan/stale.png"] = b"stale"

    with session_factory() as db:
        removed = delete_orphan_files(storage, db)
        user_row = db.scalar(select(User).where(User.id == user["id"]))

    assert removed == 1
    assert user_row is not None
    assert user_row.avatar_key in storage.files
    assert "orphan/stale.png" not in storage.files
