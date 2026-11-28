from app.models import Calendar
from app.schemas import CalendarRead, CalendarRole


def calendar_read(calendar: Calendar, role: CalendarRole) -> CalendarRead:
    return CalendarRead(
        id=calendar.id,
        owner_id=calendar.owner_id,
        name=calendar.name,
        color=calendar.color,
        created_at=calendar.created_at,
        updated_at=calendar.updated_at,
        role=role,
    )
