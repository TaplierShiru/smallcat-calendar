from datetime import date as date_type
from datetime import datetime, time

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    Time,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship, validates

from app.database import Base
from app.utils import norm_email, utcnow, uuid


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid)
    email: Mapped[str] = mapped_column(
        String(320), unique=True, index=True,
    )
    username: Mapped[str | None] = mapped_column(String(30), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    display_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    time_zone: Mapped[str] = mapped_column(
        String(64), nullable=False, default="UTC", server_default="UTC"
    )
    avatar_key: Mapped[str | None] = mapped_column(String(512), nullable=True)
    avatar_content_type: Mapped[str | None] = mapped_column(String(255), nullable=True)
    calendar_view: Mapped[str | None] = mapped_column(String(16), nullable=True)
    visible_calendar_ids: Mapped[list[str]] = mapped_column(
        JSON, nullable=False, default=list, server_default="[]"
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    owned_calendars: Mapped[list["Calendar"]] = relationship(
        back_populates="owner", cascade="all, delete-orphan", passive_deletes=True
    )
    memberships: Mapped[list["CalendarMember"]] = relationship(
        back_populates="user", cascade="all, delete-orphan", passive_deletes=True
    )
    sessions: Mapped[list["UserSession"]] = relationship(
        back_populates="user", cascade="all, delete-orphan", passive_deletes=True
    )

    @validates("email")
    def _user_norm_email(self, _key: str, value: str) -> str:
        return norm_email(value)

    @property
    def avatar_url(self) -> str | None:
        return f"/api/users/{self.id}/avatar" if self.avatar_key else None


class UserSession(Base):
    __tablename__ = "user_sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid)
    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), index=True, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    user: Mapped[User] = relationship(back_populates='sessions')


class Calendar(Base):
    __tablename__ = "calendars"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid)
    owner_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    color: Mapped[str | None] = mapped_column(String(32), nullable=True, default="green")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    owner: Mapped[User] = relationship(back_populates="owned_calendars")
    members: Mapped[list["CalendarMember"]] = relationship(
        back_populates="calendar", cascade="all, delete-orphan", passive_deletes=True
    )
    events: Mapped[list["Event"]] = relationship(
        back_populates="calendar", cascade="all, delete-orphan", passive_deletes=True
    )
    notes: Mapped[list["CalendarNote"]] = relationship(
        back_populates="calendar", cascade="all, delete-orphan", passive_deletes=True
    )
    invitations: Mapped[list["CalendarInvitation"]] = relationship(
        back_populates="calendar", cascade="all, delete-orphan", passive_deletes=True
    )


class CalendarMember(Base):
    __tablename__ = "calendar_members"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid)
    calendar_id: Mapped[str] = mapped_column(ForeignKey("calendars.id", ondelete="CASCADE"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(
        String(16), CheckConstraint("role IN ('editor', 'viewer')", name="calendar_member_role")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    calendar: Mapped[Calendar] = relationship(back_populates="members")
    user: Mapped[User] = relationship(back_populates="memberships")

    __table_args__ = (UniqueConstraint("calendar_id", "user_id", name="unique_calendar_user"),)


class CalendarInvitation(Base):
    __tablename__ = "calendar_invitations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid)
    calendar_id: Mapped[str] = mapped_column(
        ForeignKey("calendars.id", ondelete="CASCADE"), index=True
    )
    invited_by_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    email: Mapped[str] = mapped_column(String(320), index=True)
    role: Mapped[str] = mapped_column(
        String(16), CheckConstraint("role IN ('editor', 'viewer')", name="calendar_invitation_role")
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    status: Mapped[str] = mapped_column(
        String(16),
        CheckConstraint(
            "status IN ('pending', 'accepted', 'declined', 'revoked')",
            name="calendar_invitation_status",
        ),
        default="pending",
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    calendar: Mapped[Calendar] = relationship(back_populates="invitations")
    invited_by: Mapped[User] = relationship()

    @validates("email")
    def _calendar_invitation_norm_email(self, _key: str, value: str) -> str:
        return norm_email(value)


class Event(Base):
    __tablename__ = "events"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid)
    calendar_id: Mapped[str] = mapped_column(
        ForeignKey("calendars.id", ondelete="CASCADE"), index=True, nullable=False
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    date: Mapped[date_type] = mapped_column(Date, nullable=False, index=True)
    end_date: Mapped[date_type] = mapped_column(Date, nullable=False, index=True)
    start: Mapped[time | None] = mapped_column(Time, nullable=True)
    end: Mapped[time | None] = mapped_column(Time, nullable=True)
    all_day: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    color: Mapped[str] = mapped_column(String(20), nullable=False, default="green")
    recurrence: Mapped[str] = mapped_column(
        String(16), nullable=False, default="none", server_default="none"
    )
    recurrence_until: Mapped[date_type | None] = mapped_column(Date, nullable=True)
    recurrence_exdates: Mapped[list[str]] = mapped_column(
        JSON, nullable=False, default=list
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=utcnow,
    )
    created_by_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    calendar: Mapped[Calendar] = relationship(back_populates="events")
    created_by: Mapped[User | None] = relationship()
    attachments: Mapped[list["Attachment"]] = relationship(
        back_populates="event", cascade="all, delete-orphan", passive_deletes=True
    )

    @property
    def created_by_email(self) -> str | None:
        return self.created_by.email if self.created_by else None

    __table_args__ = (
        CheckConstraint(
            "recurrence IN ('none', 'daily', 'weekly', 'monthly', 'yearly')",
            name="event_recurrence",
        ),
    )


class CalendarNote(Base):
    __tablename__ = "calendar_notes"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid)
    calendar_id: Mapped[str] = mapped_column(
        ForeignKey("calendars.id", ondelete="CASCADE"), nullable=False
    )
    week_start: Mapped[date_type] = mapped_column(Date, nullable=False)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    color: Mapped[str] = mapped_column(String(16), nullable=False, default="green")
    x: Mapped[float] = mapped_column(nullable=False, default=0.4)
    y: Mapped[float] = mapped_column(nullable=False, default=0.4513888889)
    width: Mapped[float] = mapped_column(nullable=False, default=0.2)
    height: Mapped[float] = mapped_column(nullable=False, default=112)
    hidden: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        default=utcnow,
        onupdate=utcnow,
    )

    calendar: Mapped[Calendar] = relationship(back_populates="notes")
    attachments: Mapped[list["Attachment"]] = relationship(
        back_populates="note", cascade="all, delete-orphan", passive_deletes=True
    )

    __table_args__ = (
        CheckConstraint(
            "color IN ('yellow', 'blue', 'green', 'pink', 'purple')",
            name="calendar_note_color",
        ),
        CheckConstraint("x >= 0 AND x + width <= 1", name="calendar_note_x_bounds"),
        CheckConstraint(
            "y >= 0 AND y + height / 1152.0 <= 1", name="calendar_note_y_bounds"
        ),
        CheckConstraint("width > 0 AND width <= 1", name="calendar_note_width"),
        CheckConstraint(
            "height >= 72 AND height <= 1152", name="calendar_note_height"
        ),
        Index("ix_calendar_notes_calendar_week", "calendar_id", "week_start"),
    )


class Attachment(Base):
    __tablename__ = "attachments"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid)
    event_id: Mapped[str | None] = mapped_column(
        ForeignKey("events.id", ondelete="CASCADE"), nullable=True, index=True
    )
    note_id: Mapped[str | None] = mapped_column(
        ForeignKey("calendar_notes.id", ondelete="CASCADE"), nullable=True, index=True
    )
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(
        String(255), nullable=False, default="application/octet-stream"
    )
    size: Mapped[int] = mapped_column(nullable=False)
    storage_key: Mapped[str] = mapped_column(String(512), nullable=False, unique=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )

    event: Mapped[Event | None] = relationship(back_populates="attachments")
    note: Mapped[CalendarNote | None] = relationship(back_populates="attachments")

    __table_args__ = (
        CheckConstraint(
            "(event_id IS NOT NULL AND note_id IS NULL) OR "
            "(event_id IS NULL AND note_id IS NOT NULL)",
            name="attachment_one_parent",
        ),
    )
