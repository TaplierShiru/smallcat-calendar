import type { CalendarView } from "../types";

/** Monday-first week. Change to 0 for a Sunday-first calendar. */
const WEEK_STARTS_ON = 1;

const weekdayShortFormatter = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const timeFormatter = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const hourFormatter = new Intl.DateTimeFormat(undefined, { hour: "numeric" });
const dayLongFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
});
const monthLongFormatter = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
const monthShortFormatter = new Intl.DateTimeFormat(undefined, { month: "short" });

export function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function fromDateKey(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, amount: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return startOfDay(next);
}

export function addMonths(date: Date, amount: number): Date {
  const targetMonth = new Date(date.getFullYear(), date.getMonth() + amount, 1);
  const lastDay = new Date(targetMonth.getFullYear(), targetMonth.getMonth() + 1, 0).getDate();
  targetMonth.setDate(Math.min(date.getDate(), lastDay));
  return targetMonth;
}

/** Whole-day distance between two YYYY-MM-DD keys (DST-safe). */
export function daysBetween(fromKey: string, toKey: string): number {
  const from = fromDateKey(fromKey);
  const to = fromDateKey(toKey);
  const fromUtc = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const toUtc = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

export function startOfWeek(date: Date): Date {
  const day = date.getDay();
  const diff = (day - WEEK_STARTS_ON + 7) % 7;
  return addDays(date, -diff);
}

export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function getWeekDays(date: Date): Date[] {
  const start = startOfWeek(date);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

/** Six-week grid (42 days) covering the month of `date`. */
export function getMonthGrid(date: Date): Date[] {
  const start = startOfWeek(startOfMonth(date));
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

export function getWeekdayLabels(): string[] {
  const start = startOfWeek(new Date());
  return Array.from({ length: 7 }, (_, index) =>
    weekdayShortFormatter.format(addDays(start, index)),
  );
}

export function formatWeekdayShort(date: Date): string {
  return weekdayShortFormatter.format(date);
}

export function formatTime(time: string): string {
  const [hour, minute] = time.split(":").map(Number);
  return timeFormatter.format(new Date(2000, 0, 1, hour, minute));
}

export function formatHour(hour: number): string {
  return hourFormatter.format(new Date(2000, 0, 1, hour, 0));
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const zonedFormatters = new Map<string, Intl.DateTimeFormat>();

function zonedFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = zonedFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    zonedFormatters.set(timeZone, formatter);
  }
  return formatter;
}

function zonedParts(instant: Date, timeZone: string): ZonedParts {
  const parts = zonedFormatter(timeZone).formatToParts(instant);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour"),
    minute: read("minute"),
  };
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Calendar date key (YYYY-MM-DD) for an instant in the given zone. */
export function zonedDateKey(instant: Date, timeZone: string): string {
  const parts = zonedParts(instant, timeZone);
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

/** Clock time (HH:MM) for an instant in the given zone. */
export function zonedTime(instant: Date, timeZone: string): string {
  const parts = zonedParts(instant, timeZone);
  return `${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

/** Minutes since midnight for an instant in the given zone. */
export function zonedMinutes(instant: Date, timeZone: string): number {
  const parts = zonedParts(instant, timeZone);
  return parts.hour * 60 + parts.minute;
}

/** Turn a civil date/time in a zone into the corresponding UTC instant. */
export function zonedCivilToInstant(
  dateKey: string,
  time: string,
  timeZone: string,
): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const targetWall = Date.UTC(year, month - 1, day, hour, minute);
  let instant = targetWall;

  // Two passes resolve the zone offset, including DST transitions.
  for (let pass = 0; pass < 2; pass += 1) {
    const parts = zonedParts(new Date(instant), timeZone);
    const wall = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
    );
    instant = targetWall - (wall - instant);
  }

  return new Date(instant);
}

export function utcDateKey(instant: Date): string {
  return `${instant.getUTCFullYear()}-${pad2(instant.getUTCMonth() + 1)}-${pad2(
    instant.getUTCDate(),
  )}`;
}

export function utcTime(instant: Date): string {
  return `${pad2(instant.getUTCHours())}:${pad2(instant.getUTCMinutes())}`;
}


/** Short zone label such as "GMT+2", falling back to the raw IANA name. */
// shortcut: event times stay wall-clock and are merely labelled with the profile
// zone; converting stored times between zones would need zone-aware event data.
export function formatTimeZoneName(timeZone: string, date: Date = new Date()): string {
  try {
    return (
      new Intl.DateTimeFormat(undefined, { timeZone, timeZoneName: "short" })
        .formatToParts(date)
        .find((part) => part.type === "timeZoneName")?.value ?? timeZone
    );
  } catch {
    return timeZone;
  }
}

export function formatRangeTitle(cursor: Date, view: CalendarView): string {
  if (view === "day") {
    return dayLongFormatter.format(cursor);
  }

  if (view === "month") {
    return monthLongFormatter.format(cursor);
  }

  const start = startOfWeek(cursor);
  const end = addDays(start, 6);

  if (start.getMonth() === end.getMonth()) {
    return `${monthShortFormatter.format(start)} ${start.getDate()} – ${end.getDate()}, ${end.getFullYear()}`;
  }

  const startLabel = `${monthShortFormatter.format(start)} ${start.getDate()}`;
  const endLabel = `${monthShortFormatter.format(end)} ${end.getDate()}, ${end.getFullYear()}`;
  return `${startLabel} – ${endLabel}`;
}

export function minutesFromTime(time: string): number {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

export function minutesToTime(minutes: number): string {
  const clamped = Math.max(0, Math.min(minutes, 23 * 60 + 59));
  const hour = Math.floor(clamped / 60);
  const minute = clamped % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
