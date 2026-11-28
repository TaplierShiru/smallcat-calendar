import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
} from "react";

import {
  daysBetween,
  formatHour,
  formatTime,
  formatTimeZoneName,
  formatWeekdayShort,
  minutesFromTime,
  minutesToTime,
  toDateKey,
  zonedDateKey,
  zonedMinutes,
} from "../lib/date";
import {
  eventCoversDate,
  eventSegmentForDay,
  formatEventTooltip,
  shiftEventByDays,
  type DaySegment,
} from "../lib/events";
import { layoutIntervals } from "../lib/layout";
import type { Calendar, CalendarEvent, EventSchedule } from "../types";

// Keep in sync with --hour-height in index.css (grid lines are drawn in CSS).
const HOUR_HEIGHT = 48;
const HOURS_IN_DAY = 24;
const SNAP_MINUTES = 15;
const MIN_EVENT_HEIGHT = 22;
const LAST_START_MINUTES = 23 * 60 + 30;
const LAST_END_MINUTES = 23 * 60 + 59;

interface TimeGridViewProps {
  days: Date[];
  events: CalendarEvent[];
  calendarsById: Map<string, Calendar>;
  timeZone: string;
  onCreate: (date: Date, start?: string) => void;
  onCreateAllDay: (date: Date) => void;
  onEdit: (event: CalendarEvent) => void;
  onMoveEvent: (event: CalendarEvent, schedule: EventSchedule) => void;
}

interface DragState {
  id: string;
  grabMinutes: number;
  kind: "timed" | "allday";
  sourceDateKey?: string;
}

export function TimeGridView({
  days,
  events,
  calendarsById,
  timeZone,
  onCreate,
  onCreateAllDay,
  onEdit,
  onMoveEvent,
}: TimeGridViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverDay, setDragOverDay] = useState<string | null>(null);
  const [dragOverAllDay, setDragOverAllDay] = useState<string | null>(null);
  const [dragPreview, setDragPreview] = useState<{
    dayKey: string;
    startMinutes: number;
    endMinutes: number;
  } | null>(null);
  const todayKey = zonedDateKey(now, timeZone);
  const firstDayKey = days[0] ? toDateKey(days[0]) : "";
  const draggedEvent = draggingId
    ? (events.find((event) => event.id === draggingId) ?? null)
    : null;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const container = scrollRef.current;
    if (container) {
      // Leave a little breathing room above the 8 AM line so its label is
      // not clipped by the scroll container.
      container.scrollTop = 8 * HOUR_HEIGHT - 16;
    }
  }, [firstDayKey]);

  const gridStyle: CSSProperties = {
    gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
  };

  const handleColumnClick = (clickEvent: MouseEvent<HTMLDivElement>, day: Date) => {
    if ((clickEvent.target as HTMLElement).closest(".timegrid-event")) {
      return;
    }

    const bounds = clickEvent.currentTarget.getBoundingClientRect();
    const offsetY = clickEvent.clientY - bounds.top;
    const rawMinutes = (offsetY / HOUR_HEIGHT) * 60;
    const snapped = Math.min(
      Math.floor(rawMinutes / SNAP_MINUTES) * SNAP_MINUTES,
      LAST_START_MINUTES,
    );

    onCreate(day, minutesToTime(snapped));
  };

  const handleDragStartTimed = (
    dragEvent: DragEvent<HTMLButtonElement>,
    segment: DaySegment,
  ) => {
    const bounds = dragEvent.currentTarget.getBoundingClientRect();
    const offsetY = Math.max(0, Math.min(dragEvent.clientY - bounds.top, bounds.height));
    const duration = segment.endMinutes - segment.startMinutes;

    dragRef.current = {
      id: segment.event.id,
      grabMinutes: Math.min((offsetY / HOUR_HEIGHT) * 60, duration),
      kind: "timed",
    };
    dragEvent.dataTransfer.setData("text/plain", segment.event.id);
    dragEvent.dataTransfer.effectAllowed = "move";
    setDraggingId(segment.event.id);
    setDragPreview(null);
  };

  const handleDragStartAllDay = (
    dragEvent: DragEvent<HTMLButtonElement>,
    event: CalendarEvent,
    sourceDateKey: string,
  ) => {
    dragRef.current = { id: event.id, grabMinutes: 0, kind: "allday", sourceDateKey };
    dragEvent.dataTransfer.setData("text/plain", event.id);
    dragEvent.dataTransfer.effectAllowed = "move";
    setDraggingId(event.id);
    setDragPreview(null);
  };

  const handleDragEnd = () => {
    dragRef.current = null;
    setDraggingId(null);
    setDragOverDay(null);
    setDragOverAllDay(null);
    setDragPreview(null);
  };

  const timedDropWindow = (
    event: CalendarEvent,
    grabMinutes: number,
    clientY: number,
    bounds: DOMRect,
  ): { startMinutes: number; endMinutes: number } | null => {
    if (
      event.all_day ||
      event.date !== event.end_date ||
      !event.start ||
      !event.end
    ) {
      return null;
    }

    const dropMinutes = ((clientY - bounds.top) / HOUR_HEIGHT) * 60;
    const duration = minutesFromTime(event.end) - minutesFromTime(event.start);
    if (duration <= 0) {
      return null;
    }

    const maxStart =
      Math.floor((LAST_END_MINUTES - duration) / SNAP_MINUTES) * SNAP_MINUTES;
    const rawStart = dropMinutes - grabMinutes;
    const snappedStart = Math.round(rawStart / SNAP_MINUTES) * SNAP_MINUTES;
    const startMinutes = Math.max(0, Math.min(snappedStart, maxStart));

    return { startMinutes, endMinutes: startMinutes + duration };
  };

  const handleTimeDrop = (dropEvent: DragEvent<HTMLDivElement>, day: Date) => {
    dropEvent.preventDefault();
    dropEvent.stopPropagation();
    setDragOverDay(null);
    setDragPreview(null);

    const drag = dragRef.current;
    dragRef.current = null;
    setDraggingId(null);

    if (!drag || drag.kind !== "timed") {
      return;
    }

    const event = events.find((item) => item.id === drag.id);
    if (!event) {
      return;
    }

    const window = timedDropWindow(
      event,
      drag.grabMinutes,
      dropEvent.clientY,
      dropEvent.currentTarget.getBoundingClientRect(),
    );
    if (!window) {
      return;
    }

    const targetKey = toDateKey(day);
    const schedule: EventSchedule = {
      date: targetKey,
      end_date: targetKey,
      start: minutesToTime(window.startMinutes),
      end: minutesToTime(window.endMinutes),
    };

    if (
      event.date === schedule.date &&
      event.start === schedule.start &&
      event.end === schedule.end
    ) {
      return;
    }

    onMoveEvent(event, schedule);
  };

  const handleAllDayDrop = (dropEvent: DragEvent<HTMLDivElement>, day: Date) => {
    dropEvent.preventDefault();
    dropEvent.stopPropagation();
    setDragOverAllDay(null);
    setDragPreview(null);

    const drag = dragRef.current;
    dragRef.current = null;
    setDraggingId(null);

    if (!drag || drag.kind !== "allday") {
      return;
    }

    const event = events.find((item) => item.id === drag.id);
    if (!event || !event.all_day) {
      return;
    }

    const targetKey = toDateKey(day);
    if (event.date === targetKey || eventCoversDate(event, targetKey)) {
      return;
    }

    const delta = daysBetween(drag.sourceDateKey ?? event.date, targetKey);
    onMoveEvent(event, shiftEventByDays(event, delta));
  };

  return (
    <section
      className={`timegrid${days.length === 1 ? " timegrid--day" : ""}`}
      aria-label={days.length === 1 ? "Day view" : "Week view"}
    >
      <div className="timegrid-head">
        <div className="timegrid-gutter-head" title={timeZone}>
          <span className="timegrid-zone">{formatTimeZoneName(timeZone)}</span>
        </div>
        <div className="timegrid-day-heads" style={gridStyle}>
          {days.map((day) => {
            const dateKey = toDateKey(day);
            const isToday = dateKey === todayKey;

            return (
              <div
                className={`timegrid-day-head${isToday ? " is-today" : ""}`}
                key={dateKey}
              >
                <span className="timegrid-weekday">{formatWeekdayShort(day)}</span>
                <span className="timegrid-date">{day.getDate()}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="timegrid-allday">
        <div className="timegrid-allday-label">All day</div>
        <div className="timegrid-allday-days" style={gridStyle}>
          {days.map((day) => {
            const dateKey = toDateKey(day);
            const allDayEvents = events.filter(
              (event) => event.all_day && eventCoversDate(event, dateKey),
            );

            return (
              <div
                key={dateKey}
                className={`timegrid-allday-col${
                  dragOverAllDay === dateKey ? " is-drop-target" : ""
                }${
                  dragOverAllDay === dateKey && draggedEvent
                    ? ` event-${draggedEvent.color}`
                    : ""
                }`}
                onClick={() => onCreateAllDay(day)}
                onDragOver={(dragEvent) => {
                  if (dragRef.current?.kind === "allday") {
                    dragEvent.preventDefault();
                    dragEvent.dataTransfer.dropEffect = "move";
                    setDragOverAllDay(dateKey);
                  }
                }}
                onDragLeave={(dragEvent) => {
                  if (
                    !dragEvent.currentTarget.contains(
                      dragEvent.relatedTarget as Node | null,
                    )
                  ) {
                    setDragOverAllDay(null);
                  }
                }}
                onDrop={(dropEvent) => handleAllDayDrop(dropEvent, day)}
                title={`Create all-day event on ${day.toLocaleDateString()}`}
              >
                {allDayEvents.map((event) => (
                  <button
                    key={event.id}
                    type="button"
                    draggable
                    className={`allday-chip event-${event.color}${
                      draggingId === event.id ? " is-dragging" : ""
                    }`}
                    title={formatEventTooltip(event)}
                    onDragStart={(dragEvent) =>
                      handleDragStartAllDay(dragEvent, event, dateKey)
                    }
                    onDragEnd={handleDragEnd}
                    onClick={(clickEvent) => {
                      clickEvent.stopPropagation();
                      onEdit(event);
                    }}
                  >
                    <span
                      className={`event-calendar-bar event-${
                        calendarsById.get(event.calendar_id)?.color ?? "blue"
                      }`}
                      aria-hidden="true"
                    />
                    {event.title}
                  </button>
                ))}

                {dragOverAllDay === dateKey && draggedEvent?.all_day && (
                  <div
                    className={`allday-chip allday-chip--ghost event-${draggedEvent.color}`}
                    aria-hidden="true"
                  >
                    {draggedEvent.title}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="timegrid-scroll" ref={scrollRef}>
        <div className="timegrid-body" style={{ height: HOURS_IN_DAY * HOUR_HEIGHT }}>
          <div className="timegrid-gutter" aria-hidden="true">
            {Array.from({ length: HOURS_IN_DAY - 1 }, (_, index) => index + 1).map((hour) => (
              <span className="timegrid-hour" key={hour} style={{ top: hour * HOUR_HEIGHT }}>
                {formatHour(hour)}
              </span>
            ))}
          </div>

          <div className="timegrid-columns" style={gridStyle}>
            {days.map((day) => {
              const dateKey = toDateKey(day);
              const isToday = dateKey === todayKey;
              const segments = events
                .map((event) => eventSegmentForDay(event, dateKey))
                .filter((segment): segment is DaySegment => segment !== null);
              const positioned = layoutIntervals(
                segments.map((segment) => ({
                  id: segment.event.id,
                  start: segment.startMinutes,
                  end: segment.endMinutes,
                })),
              );
              const positionById = new Map(
                positioned.map((position) => [position.id, position]),
              );
              const nowTop = (zonedMinutes(now, timeZone) / 60) * HOUR_HEIGHT;

              return (
                <div
                  key={dateKey}
                  className={`timegrid-col${isToday ? " is-today" : ""}${
                    dragOverDay === dateKey ? " is-drop-target" : ""
                  }${
                    dragOverDay === dateKey && draggedEvent
                      ? ` event-${draggedEvent.color}`
                      : ""
                  }`}
                  onClick={(clickEvent) => handleColumnClick(clickEvent, day)}
                  onDragOver={(dragEvent) => {
                    const drag = dragRef.current;
                    if (drag?.kind !== "timed") {
                      return;
                    }

                    dragEvent.preventDefault();
                    dragEvent.dataTransfer.dropEffect = "move";
                    setDragOverDay(dateKey);

                    const event = events.find((item) => item.id === drag.id);
                    if (!event) {
                      setDragPreview(null);
                      return;
                    }

                    const window = timedDropWindow(
                      event,
                      drag.grabMinutes,
                      dragEvent.clientY,
                      dragEvent.currentTarget.getBoundingClientRect(),
                    );
                    setDragPreview(
                      window ? { dayKey: dateKey, ...window } : null,
                    );
                  }}
                  onDragLeave={(dragEvent) => {
                    if (
                      !dragEvent.currentTarget.contains(
                        dragEvent.relatedTarget as Node | null,
                      )
                    ) {
                      setDragOverDay(null);
                      setDragPreview(null);
                    }
                  }}
                  onDrop={(dropEvent) => handleTimeDrop(dropEvent, day)}
                >
                  {isToday && (
                    <div className="timegrid-now" style={{ top: nowTop }} aria-hidden="true" />
                  )}

                  {dragPreview?.dayKey === dateKey && draggedEvent && (
                    <div
                      className={`timegrid-event timegrid-event--ghost event-${draggedEvent.color}`}
                      style={{
                        top: (dragPreview.startMinutes / 60) * HOUR_HEIGHT,
                        height: Math.max(
                          ((dragPreview.endMinutes - dragPreview.startMinutes) / 60) *
                            HOUR_HEIGHT,
                          MIN_EVENT_HEIGHT,
                        ),
                        left: "3px",
                        width: "calc(100% - 6px)",
                      }}
                      aria-hidden="true"
                    >
                      <span className="timegrid-event-title">
                        {draggedEvent.title}
                      </span>
                      <span className="timegrid-event-time">
                        {formatTime(minutesToTime(dragPreview.startMinutes))} –{" "}
                        {formatTime(minutesToTime(dragPreview.endMinutes))}
                      </span>
                    </div>
                  )}

                  {segments.map((segment) => {
                    const position = positionById.get(segment.event.id) ?? {
                      id: segment.event.id,
                      column: 0,
                      columns: 1,
                    };
                    const duration = segment.endMinutes - segment.startMinutes;
                    const top = (segment.startMinutes / 60) * HOUR_HEIGHT;
                    const height = Math.max(
                      (duration / 60) * HOUR_HEIGHT,
                      MIN_EVENT_HEIGHT,
                    );
                    const width = 100 / position.columns;
                    const left = position.column * width;
                    const compact = height < 44;
                    const canDrag = segment.event.date === segment.event.end_date;
                    const timeLabel = segmentTimeLabel(segment);

                    return (
                      <button
                        key={segment.event.id}
                        type="button"
                        draggable={canDrag}
                        className={`timegrid-event event-${segment.event.color}${
                          compact ? " is-compact" : ""
                        }${draggingId === segment.event.id ? " is-dragging" : ""}`}
                        style={{
                          top,
                          height,
                          left: `calc(${left}% + 3px)`,
                          width: `calc(${width}% - 6px)`,
                        }}
                        onDragStart={
                          canDrag
                            ? (dragEvent) => handleDragStartTimed(dragEvent, segment)
                            : undefined
                        }
                        onDragEnd={canDrag ? handleDragEnd : undefined}
                        onClick={(clickEvent) => {
                          clickEvent.stopPropagation();
                          onEdit(segment.event);
                        }}
                        title={formatEventTooltip(segment.event)}
                      >
                        <span
                          className={`event-calendar-bar event-${
                            calendarsById.get(segment.event.calendar_id)?.color ??
                            "blue"
                          }`}
                          aria-hidden="true"
                        />
                        <span className="timegrid-event-title">{segment.event.title}</span>
                        {!compact && timeLabel && (
                          <span className="timegrid-event-time">{timeLabel}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

function segmentTimeLabel(segment: DaySegment): string {
  const { event, isStart, isEnd } = segment;
  if (!event.start || !event.end) {
    return "";
  }

  if (event.date === event.end_date || isStart) {
    return `${formatTime(event.start)} – ${formatTime(event.end)}`;
  }

  if (isEnd) {
    return `Ends ${formatTime(event.end)}`;
  }

  return "Continues";
}
