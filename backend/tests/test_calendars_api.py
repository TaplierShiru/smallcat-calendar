from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.models import CalendarInvitation
from app.security import hash_session_token


def test_calendar_crud_and_listing(api, register) -> None:
    owner = api()
    member = api()
    register(owner, "owner@example.com")
    register(member, "member@example.com")

    created = owner.post("/api/calendars", json={"name": "Work", "color": "purple"})
    assert created.status_code == 201, created.text
    calendar = created.json()
    calendar_id = calendar["id"]
    assert calendar["role"] == "owner"
    assert calendar["color"] == "purple"

    owner_calendars = owner.get("/api/calendars")
    assert owner_calendars.status_code == 200
    assert {item["name"] for item in owner_calendars.json()} == {
        "My Calendar",
        "Work",
    }

    member_calendars = member.get("/api/calendars")
    assert member_calendars.status_code == 200
    assert {item["name"] for item in member_calendars.json()} == {"My Calendar"}

    assert member.get(f"/api/calendars/{calendar_id}").status_code == 404
    assert owner.get(f"/api/calendars/{calendar_id}").status_code == 200

    updated = owner.put(
        f"/api/calendars/{calendar_id}",
        json={"name": "Work Updated", "color": "blue"},
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Work Updated"

    assert (
        member.put(
            f"/api/calendars/{calendar_id}",
            json={"name": "Member Edit"},
        ).status_code
        == 404
    )

    deleted = owner.delete(f"/api/calendars/{calendar_id}")
    assert deleted.status_code == 204
    assert owner.get(f"/api/calendars/{calendar_id}").status_code == 404
    assert [item["name"] for item in owner.get("/api/calendars").json()] == [
        "My Calendar"
    ]


def test_calendar_color_defaults_to_green(api, register) -> None:
    owner = api()
    register(owner, "owner@example.com")

    created = owner.post("/api/calendars", json={"name": "New"})

    assert created.status_code == 201
    assert created.json()["color"] == "green"


def test_calendar_listing_role_filter(api, register) -> None:
    owner = api()
    viewer = api()
    register(owner, "owner@example.com")
    register(viewer, "viewer@example.com")

    shared = owner.post(
        "/api/calendars",
        json={"name": "Shared", "color": "teal"},
    ).json()
    invite = owner.post(
        f"/api/calendars/{shared['id']}/invitations",
        json={"email": "viewer@example.com", "role": "viewer"},
    )
    assert invite.status_code == 201, invite.text
    assert viewer.post(f"/api/invitations/{invite.json()['token']}/accept").status_code == 200

    def names(role: str | None) -> set[str]:
        path = "/api/calendars" if role is None else f"/api/calendars?role={role}"
        return {item["name"] for item in viewer.get(path).json()}

    assert names(None) == {"My Calendar", "Shared"}
    assert names("owner") == {"My Calendar"}
    assert names("viewer") == {"Shared"}
    assert names("editor") == set()
    assert viewer.get("/api/calendars?role=admin").status_code == 422


def test_invitation_and_member_lifecycle(api, register, session_factory) -> None:
    owner = api()
    member = api()
    outsider = api()
    other = api()
    owner_user = register(owner, "owner@example.com")
    register(member, "member@example.com")
    register(outsider, "outsider@example.com")
    register(other, "other@example.com")

    calendar = owner.post(
        "/api/calendars",
        json={"name": "Shared", "color": "teal"},
    ).json()
    calendar_id = calendar["id"]
    owner_id = owner_user["id"]

    invite = owner.post(
        f"/api/calendars/{calendar_id}/invitations",
        json={"email": "member@example.com", "role": "viewer"},
    )
    assert invite.status_code == 201, invite.text
    member_token = invite.json()["token"]

    duplicate = owner.post(
        f"/api/calendars/{calendar_id}/invitations",
        json={"email": "member@example.com", "role": "viewer"},
    )
    assert duplicate.status_code == 409

    self_invite = owner.post(
        f"/api/calendars/{calendar_id}/invitations",
        json={"email": "owner@example.com", "role": "viewer"},
    )
    assert self_invite.status_code == 400

    assert member.get(f"/api/calendars/{calendar_id}").status_code == 404
    assert outsider.get(f"/api/calendars/{calendar_id}").status_code == 404
    assert (
        other.post(f"/api/invitations/{member_token}/accept").status_code == 403
    )

    accepted = member.post(f"/api/invitations/{member_token}/accept")
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["role"] == "viewer"
    assert member.get(f"/api/calendars/{calendar_id}").json()["role"] == "viewer"

    assert member.get(f"/api/calendars/{calendar_id}/invitations").status_code == 403
    assert (
        member.put(
            f"/api/calendars/{calendar_id}",
            json={"name": "Nope"},
        ).status_code
        == 403
    )

    members = owner.get(f"/api/calendars/{calendar_id}/members")
    assert members.status_code == 200
    assert len(members.json()) == 1
    assert members.json()[0]["user"]["email"] == "member@example.com"
    assert members.json()[0]["role"] == "viewer"
    member_id = members.json()[0]["user"]["id"]

    assert (
        member.put(
            f"/api/calendars/{calendar_id}/members/{member_id}",
            json={"role": "editor"},
        ).status_code
        == 403
    )

    promoted = owner.put(
        f"/api/calendars/{calendar_id}/members/{member_id}",
        json={"role": "editor"},
    )
    assert promoted.status_code == 200
    assert promoted.json()["role"] == "editor"

    assert (
        owner.put(
            f"/api/calendars/{calendar_id}/members/{member_id}",
            json={"role": "owner"},
        ).status_code
        == 422
    )

    assert (
        member.delete(f"/api/calendars/{calendar_id}/members/{member_id}").status_code
        == 204
    )
    assert member.get(f"/api/calendars/{calendar_id}").status_code == 404

    other_invite = owner.post(
        f"/api/calendars/{calendar_id}/invitations",
        json={"email": "other@example.com", "role": "viewer"},
    )
    assert other_invite.status_code == 201
    assert (
        other.post(
            f"/api/invitations/{other_invite.json()['token']}/decline"
        ).status_code
        == 204
    )

    invitations = owner.get(f"/api/calendars/{calendar_id}/invitations")
    assert invitations.status_code == 200
    assert any(item["status"] == "declined" for item in invitations.json())
    assert all("token_hash" not in item for item in invitations.json())

    revoke_invite = owner.post(
        f"/api/calendars/{calendar_id}/invitations",
        json={"email": "other@example.com", "role": "viewer"},
    )
    assert revoke_invite.status_code == 201
    pending_id = next(
        item["id"]
        for item in owner.get(
            f"/api/calendars/{calendar_id}/invitations"
        ).json()
        if item["status"] == "pending" and item["email"] == "other@example.com"
    )
    assert (
        owner.delete(
            f"/api/calendars/{calendar_id}/invitations/{pending_id}"
        ).status_code
        == 204
    )
    assert (
        other.post(
            f"/api/invitations/{revoke_invite.json()['token']}/accept"
        ).status_code
        == 409
    )

    outsider_invite = owner.post(
        f"/api/calendars/{calendar_id}/invitations",
        json={"email": "outsider@example.com", "role": "editor"},
    )
    assert outsider_invite.status_code == 201
    outsider_token = outsider_invite.json()["token"]

    with session_factory() as db:
        invitation = db.scalar(
            select(CalendarInvitation).where(
                CalendarInvitation.token_hash == hash_session_token(outsider_token)
            )
        )
        assert invitation is not None
        invitation.expires_at = datetime.now(UTC) - timedelta(days=1)
        db.commit()

    assert (
        outsider.post(f"/api/invitations/{outsider_token}/accept").status_code
        == 400
    )

    member_invite = owner.post(
        f"/api/calendars/{calendar_id}/invitations",
        json={"email": "member@example.com", "role": "viewer"},
    )
    assert member_invite.status_code == 201
    assert (
        member.post(
            f"/api/invitations/{member_invite.json()['token']}/accept"
        ).status_code
        == 200
    )
    assert (
        owner.post(
            f"/api/calendars/{calendar_id}/invitations",
            json={"email": "member@example.com", "role": "viewer"},
        ).status_code
        == 409
    )

    assert (
        owner.put(
            f"/api/calendars/{calendar_id}/members/{owner_id}",
            json={"role": "viewer"},
        ).status_code
        == 400
    )
    assert (
        owner.delete(
            f"/api/calendars/{calendar_id}/members/{owner_id}"
        ).status_code
        == 400
    )
    assert outsider.get(f"/api/calendars/{calendar_id}/members").status_code == 404

    assert (
        owner.delete(
            f"/api/calendars/{calendar_id}/members/{member_id}"
        ).status_code
        == 204
    )
    assert member.get(f"/api/calendars/{calendar_id}").status_code == 404


def test_calendar_delete_removes_attachment_files(
    api,
    register,
    storage,
    event_payload,
) -> None:
    owner = api()
    register(owner, "owner@example.com")

    calendar = owner.post(
        "/api/calendars",
        json={"name": "With Files", "color": "orange"},
    ).json()
    calendar_id = calendar["id"]

    event = owner.post("/api/events", json=event_payload(calendar_id)).json()
    upload = owner.post(
        f"/api/events/{event['id']}/attachments",
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert upload.status_code == 201, upload.text
    assert len(storage.files) == 1

    assert owner.delete(f"/api/calendars/{calendar_id}").status_code == 204
    assert storage.files == {}
    assert owner.get(f"/api/events/{event['id']}").status_code == 404


def test_my_invitations_notification_list(api, register, session_factory) -> None:
    owner = api()
    member = api()
    outsider = api()
    other = api()
    register(owner, "owner@example.com")
    register(member, "member@example.com")
    register(outsider, "outsider@example.com")
    register(other, "other@example.com")

    calendar = owner.post(
        "/api/calendars",
        json={"name": "Team", "color": "teal"},
    ).json()

    invite = owner.post(
        f"/api/calendars/{calendar['id']}/invitations",
        json={"email": "member@example.com", "role": "editor"},
    )
    assert invite.status_code == 201, invite.text

    mine = member.get("/api/invitations")
    assert mine.status_code == 200, mine.text
    items = mine.json()
    assert len(items) == 1
    assert items[0]["calendar_name"] == "Team"
    assert items[0]["role"] == "editor"
    assert items[0]["invited_by"]["email"] == "owner@example.com"
    assert outsider.get("/api/invitations").json() == []

    invitation_id = items[0]["id"]
    assert (
        outsider.post(f"/api/invitations/{invitation_id}/accept").status_code == 404
    )

    accepted = member.post(f"/api/invitations/{invitation_id}/accept")
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["name"] == "Team"
    assert member.get("/api/invitations").json() == []
    assert member.get(f"/api/calendars/{calendar['id']}").json()["role"] == "editor"

    outsider_invite = owner.post(
        f"/api/calendars/{calendar['id']}/invitations",
        json={"email": "outsider@example.com", "role": "viewer"},
    )
    assert outsider_invite.status_code == 201, outsider_invite.text

    outsider_items = outsider.get("/api/invitations").json()
    assert len(outsider_items) == 1

    with session_factory() as db:
        invitation = db.scalar(
            select(CalendarInvitation).where(
                CalendarInvitation.id == outsider_items[0]["id"]
            )
        )
        invitation.expires_at = datetime.now(UTC) - timedelta(days=1)
        db.commit()

    # Expired invitations disappear from the notification list and cannot be accepted.
    assert outsider.get("/api/invitations").json() == []
    assert (
        outsider.post(f"/api/invitations/{outsider_items[0]['id']}/accept").status_code
        == 400
    )

    fresh_invite = owner.post(
        f"/api/calendars/{calendar['id']}/invitations",
        json={"email": "other@example.com", "role": "viewer"},
    )
    assert fresh_invite.status_code == 201, fresh_invite.text
    fresh_id = other.get("/api/invitations").json()[0]["id"]
    assert other.post(f"/api/invitations/{fresh_id}/decline").status_code == 204
    assert other.get("/api/invitations").json() == []
    assert any(
        item["status"] == "declined"
        for item in owner.get(f"/api/calendars/{calendar['id']}/invitations").json()
    )
