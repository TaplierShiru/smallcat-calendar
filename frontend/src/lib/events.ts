import type {
  CalendarEvent,
  EventDraft,
  EventPayload,
  EventRecurrence,
  EventSchedule,
} from "../types";
import {
  addDays,
  addMonths,
  daysBetween,
  formatTime,
  fromDateKey,
  minutesFromTime,
  toDateKey,
  utcDateKey,
  utcTime,
  zonedCivilToInstant,
  zonedDateKey,
  zonedTime,
} from "./date";

/** Id used for the unsaved quick-create event previewed on the grid. */
export const DRAFT_EVENT_ID = "__draft__";

export const RECURRENCE_LABELS: Record<EventRecurrence, string> = {
  none: "",
  daily: "Repeats daily",
  weekly: "Repeats weekly",
  monthly: "Repeats monthly",
  yearly: "Repeats yearly",
};

export function eventCoversDate(
  event: Pick<CalendarEvent, "date" | "end_date">,
  dateKey: string,
): boolean {
  return event.date <= dateKey && dateKey <= event.end_date;
}

export function formatEventTimeRange(
  event: Pick<CalendarEvent, "all_day" | "start" | "end">,
): string {
  if (event.all_day) {
    return "All day";
  }

  if (!event.start || !event.end) {
    return "";
  }

  return `${formatTime(event.start)} – ${formatTime(event.end)}`;
}

export function formatEventTooltip(event: CalendarEvent): string {
  const range =
    event.date === event.end_date
      ? ""
      : `${formatDateKey(event.date)} – ${formatDateKey(event.end_date)} · `;

  return `${event.title} · ${range}${formatEventTimeRange(event)}`;
}

export function toEventDraft(event: CalendarEvent): EventDraft {
  return {
    title: event.title,
    date: event.date,
    end_date: event.end_date,
    start: event.all_day ? null : event.start,
    end: event.all_day ? null : event.end,
    all_day: event.all_day,
    color: event.color,
    recurrence: event.recurrence,
    recurrence_until: event.recurrence_until,
    recurrence_exdates: event.recurrence_exdates,
    notes: event.notes ?? undefined,
  };
}

/** Move an event (and its end date) by a whole number of days. */
export function shiftEventByDays(event: CalendarEvent, deltaDays: number): EventSchedule {
  return {
    date: toDateKey(addDays(fromDateKey(event.date), deltaDays)),
    end_date: toDateKey(addDays(fromDateKey(event.end_date), deltaDays)),
    start: event.all_day ? null : event.start,
    end: event.all_day ? null : event.end,
  };
}

function utcCivilToInstant(dateKey: string, time: string): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return new Date(Date.UTC(year, month - 1, day, hour, minute));
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  if (deltaDays === 0) {
    return dateKey;
  }
  return toDateKey(addDays(fromDateKey(dateKey), deltaDays));
}

/** Render stored UTC event values as civil date/time in the profile zone. */
// shortcut: recurrence dates use the anchor's whole-day shift; a series crossing
// midnight during a DST change can still drift because each occurrence needs its own offset.
export function eventFromUtc(event: CalendarEvent, timeZone: string): CalendarEvent {
  if (event.all_day || !event.start || !event.end) {
    return event;
  }

  const start = utcCivilToInstant(event.date, event.start);
  const end = utcCivilToInstant(event.end_date, event.end);
  const date = zonedDateKey(start, timeZone);
  const delta = daysBetween(event.date, date);

  return {
    ...event,
    date,
    start: zonedTime(start, timeZone),
    end_date: zonedDateKey(end, timeZone),
    end: zonedTime(end, timeZone),
    recurrence_until: event.recurrence_until
      ? shiftDateKey(event.recurrence_until, delta)
      : null,
    recurrence_exdates: event.recurrence_exdates.map((key) =>
      shiftDateKey(key, delta),
    ),
  };
}

/** Convert a profile-zone draft back to the UTC payload the API stores. */
export function draftToPayload(
  draft: EventDraft,
  calendarId: string,
  timeZone: string,
): EventPayload {
  if (draft.all_day || !draft.start || !draft.end) {
    return { ...draft, calendar_id: calendarId, start: null, end: null };
  }

  const start = zonedCivilToInstant(draft.date, draft.start, timeZone);
  const end = zonedCivilToInstant(draft.end_date, draft.end, timeZone);
  const date = utcDateKey(start);
  const delta = daysBetween(draft.date, date);

  return {
    ...draft,
    calendar_id: calendarId,
    date,
    end_date: utcDateKey(end),
    start: utcTime(start),
    end: utcTime(end),
    recurrence_until: draft.recurrence_until
      ? shiftDateKey(draft.recurrence_until, delta)
      : null,
    recurrence_exdates: draft.recurrence_exdates.map((key) =>
      shiftDateKey(key, delta),
    ),
  };
}

export interface DaySegment {
  event: CalendarEvent;
  startMinutes: number;
  endMinutes: number;
  isStart: boolean;
  isEnd: boolean;
}

/**
 * Work out the portion of a timed event that falls on a given day.
 * Multi-day events are split into one segment per day.
 */
export function eventSegmentForDay(
  event: CalendarEvent,
  dateKey: string,
): DaySegment | null {
  if (event.all_day || !event.start || !event.end || !eventCoversDate(event, dateKey)) {
    return null;
  }

  const isStart = dateKey === event.date;
  const isEnd = dateKey === event.end_date;
  const startMinutes = isStart ? minutesFromTime(event.start) : 0;
  const endMinutes = isEnd ? minutesFromTime(event.end) : 24 * 60;

  if (endMinutes <= startMinutes) {
    return null;
  }

  return { event, startMinutes, endMinutes, isStart, isEnd };
}

/**
 * Expand a recurring event into one copy per occurrence that overlaps the given
 * date range. Non-recurring events are returned unchanged.
 */
export function expandRecurringEvents(
  events: CalendarEvent[],
  rangeStart: string,
  rangeEnd: string,
): CalendarEvent[] {
  return events.flatMap((event) => expandRecurringEvent(event, rangeStart, rangeEnd));
}

function expandRecurringEvent(
  event: CalendarEvent,
  rangeStart: string,
  rangeEnd: string,
): CalendarEvent[] {
  if (event.recurrence === "none") {
    return [event];
  }

  const durationDays = daysBetween(event.date, event.end_date);
  const limit =
    event.recurrence_until && event.recurrence_until < rangeEnd
      ? event.recurrence_until
      : rangeEnd;
  const seriesStart = fromDateKey(event.date);
  const excluded = new Set(event.recurrence_exdates);
  const occurrences: CalendarEvent[] = [];

  // shortcut: linear scan from the series start, capped at 10k occurrences;
  // compute the starting index if series ever begin decades in the past.
  for (let index = 0; index < 10_000; index += 1) {
    const start = recurrenceDate(seriesStart, event.recurrence, index);
    const startKey = toDateKey(start);

    if (startKey > limit) {
      break;
    }

    if (excluded.has(startKey)) {
      continue;
    }

    const endKey = toDateKey(addDays(start, durationDays));
    if (endKey >= rangeStart) {
      occurrences.push({
        ...event,
        id: `${event.id}::${startKey}`,
        series_id: event.id,
        occurrence_date: startKey,
        date: startKey,
        end_date: endKey,
      });
    }
  }

  return occurrences;
}

function recurrenceDate(start: Date, recurrence: EventRecurrence, index: number): Date {
  switch (recurrence) {
    case "daily":
      return addDays(start, index);
    case "weekly":
      return addDays(start, index * 7);
    case "monthly":
      return addMonths(start, index);
    case "yearly":
      return addMonths(start, index * 12);
    default:
      return start;
  }
}

function formatDateKey(key: string): string {
  return fromDateKey(key).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}
