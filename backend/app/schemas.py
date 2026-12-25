from datetime import date, datetime, time
from typing import Annotated, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    field_serializer,
    field_validator,
    model_validator,
)

from app.utils import norm_email

EmailAddress = Annotated[str, Field(max_length=320), AfterValidator(norm_email)]


def _iana_time_zone(value: str) -> str:
    try:
        ZoneInfo(value)
    except (ValueError, ZoneInfoNotFoundError) as error:
        raise ValueError("time_zone must be a valid IANA time zone") from error
    return value


TimeZone = Annotated[str, Field(max_length=64), AfterValidator(_iana_time_zone)]


EventColor = Literal["blue", "teal", "green", "purple", "orange", "red"]
EventRecurrence = Literal["none", "daily", "weekly", "monthly", "yearly"]
NoteColor = Literal["yellow", "blue", "green", "pink", "purple"]
CalendarRole = Literal["owner", "editor", "viewer"]
MemberRole = Literal["editor", "viewer"]
InvitationStatus = Literal["pending", "accepted", "declined", "revoked"]
CalendarView = Literal["day", "week", "month"]
CalendarId = Annotated[str, Field(max_length=36)]


class UserRegister(BaseModel):
    email: EmailAddress
    password: str = Field(min_length=8, max_length=120)
    username: str = Field(min_length=3, max_length=30, pattern=r"^[A-Za-z0-9_.-]+$")
    display_name: str | None = None

    @field_validator("username", mode="before")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        return str(value).strip().lower()


class UserLogin(BaseModel):
    login: str
    password: str


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    email: str
    username: str | None
    display_name: str | None
    time_zone: str
    avatar_url: str | None = None
    calendar_view: CalendarView | None = None
    visible_calendar_ids: list[str] = Field(default_factory=list)
    is_active: bool 
    created_at: datetime


class UserUpdate(BaseModel):
    display_name: str | None = Field(default=None, max_length=120)
    time_zone: TimeZone | None = None
    calendar_view: CalendarView | None = None
    visible_calendar_ids: list[CalendarId] | None = Field(default=None, max_length=200)

    @field_validator("display_name")
    @classmethod
    def normalize_display_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=120)


class CalendarCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    color: str | None = None


class CalendarUpdate(CalendarCreate):
    pass


class CalendarRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    owner_id: str
    name: str
    color: str | None
    created_at: datetime
    updated_at: datetime
    role: CalendarRole


class CalendarMemberRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    user: UserRead
    role: MemberRole
    created_at: datetime


class CalendarMemberUpdate(BaseModel):
    role: MemberRole


class CalendarInvitationCreate(BaseModel):
    email: EmailAddress
    role: MemberRole = Field(default="viewer")


class CalendarInvitationCreated(BaseModel):
    token: str


class CalendarInvitationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    calendar_id: str
    email: str
    role: MemberRole
    status: InvitationStatus
    expires_at: datetime
    created_at: datetime
    responded_at: datetime | None
    invited_by: UserRead


class CalendarInvitationMineRead(BaseModel):
    """Pending invitation addressed to the current user, for the notification list."""

    id: str
    calendar_name: str
    role: MemberRole
    expires_at: datetime
    invited_by: UserRead


class AttachmentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    filename: str
    content_type: str
    size: int
    created_at: datetime


class EventBase(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    date: date
    end_date: date
    start: time | None = None
    end: time | None = None
    all_day: bool = False
    color: EventColor = "green"
    recurrence: EventRecurrence = "none"
    recurrence_until: date | None = None
    recurrence_exdates: list[str] = Field(default_factory=list)
    notes: str | None = Field(default=None, max_length=10_000)

    @field_validator("recurrence_exdates")
    @classmethod
    def validate_recurrence_exdates(cls, values: list[str]) -> list[str]:
        try:
            parsed = [date.fromisoformat(value).isoformat() for value in values]
        except ValueError as error:
            raise ValueError("recurrence_exdates must use YYYY-MM-DD") from error
        return sorted(set(parsed))

    @model_validator(mode="after")
    def validate_schedule(self) -> "EventBase":
        if self.end_date < self.date:
            raise ValueError("end_date must be on or after date")

        if self.recurrence == "none":
            self.recurrence_until = None
        elif self.recurrence_until is not None and self.recurrence_until < self.date:
            raise ValueError("recurrence_until must be on or after date")

        if self.all_day:
            # All-day events do not carry clock times.
            self.start = None
            self.end = None
            return self

        if self.start is None or self.end is None:
            raise ValueError("start and end are required for timed events")

        if self.date == self.end_date and self.end <= self.start:
            raise ValueError("end time must be after start time")

        return self


class EventCreate(EventBase):
    calendar_id: str


class EventUpdate(EventCreate):
    pass


class EventRead(EventCreate):
    model_config = ConfigDict(from_attributes=True)

    id: str
    attachments: list[AttachmentRead] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime
    created_by_id: str | None
    created_by_email: str | None = None

    # The frontend's <input type="time"> expects "HH:MM", not "HH:MM:SS".
    @field_serializer("start", "end")
    def serialize_time(self, value: time | None) -> str | None:
        return value.strftime("%H:%M") if value is not None else None


def _validate_note_position(x: float, y: float, width: float, height: float) -> None:
    if x + width > 1:
        raise ValueError("note must fit horizontally within the week")
    # shortcut: bounds assume 48px/hour; normalize height if the grid scale changes.
    if y + height / 1152 > 1:
        raise ValueError("note must fit vertically within the week")


class CalendarNoteContent(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    notes: str = Field(default="", max_length=10_000)
    color: NoteColor = "green"

    @field_validator("title")
    @classmethod
    def normalize_title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("title must not be blank")
        return value


class CalendarNoteCreate(CalendarNoteContent):
    calendar_id: CalendarId
    week_start: date
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    width: float = Field(gt=0, le=1)
    height: float = Field(ge=72, le=1152)
    hidden: bool = False

    @field_validator("week_start")
    @classmethod
    def validate_week_start(cls, value: date) -> date:
        if value.weekday() != 0:
            raise ValueError("week_start must be a Monday")
        return value

    @model_validator(mode="after")
    def validate_position(self) -> "CalendarNoteCreate":
        _validate_note_position(self.x, self.y, self.width, self.height)
        return self


class CalendarNoteUpdate(CalendarNoteContent):
    calendar_id: CalendarId


class CalendarNotePosition(BaseModel):
    x: float | None = Field(default=None, ge=0, le=1)
    y: float | None = Field(default=None, ge=0, le=1)
    width: float | None = Field(default=None, gt=0, le=1)
    height: float | None = Field(default=None, ge=72, le=1152)

    @model_validator(mode="after")
    def require_position(self) -> "CalendarNotePosition":
        if not self.model_fields_set or any(
            getattr(self, field) is None for field in self.model_fields_set
        ):
            raise ValueError("at least one position field is required")
        return self


class CalendarNoteVisibility(BaseModel):
    hidden: bool


class CalendarNoteRead(CalendarNoteCreate):
    model_config = ConfigDict(from_attributes=True)

    id: str
    attachments: list[AttachmentRead] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
