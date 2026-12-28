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
  DRAFT_EVENT_ID,
  eventCoversDate,
  eventSegmentForDay,
  formatEventTooltip,
  shiftEventByDays,
  type DaySegment,
} from "../lib/events";
import { layoutIntervals } from "../lib/layout";
import { EyeIcon, TrashIcon } from "./NoteIcons";
import type {
  Calendar,
  CalendarEvent,
  CalendarNote,
  EventSchedule,
} from "../types";

// Keep in sync with --hour-height in index.css (grid lines are drawn in CSS).
const HOUR_HEIGHT = 48;
const HOURS_IN_DAY = 24;
const SNAP_MINUTES = 15;
const MIN_EVENT_HEIGHT = 22;
const LAST_START_MINUTES = 23 * 60 + 30;
const LAST_END_MINUTES = 23 * 60 + 59;
const WEEK_NAV_HOVER_MS = 1000;
const WEEK_NAV_WARN_MS = 2000;
const WEEK_NAV_REPEAT_MS = 500;

type WeekNavStage = "initial" | "warn" | "fast";

const weekNavDelay = (stage: WeekNavStage) => {
  if (stage === "warn") {
    return WEEK_NAV_WARN_MS;
  }
  return stage === "fast" ? WEEK_NAV_REPEAT_MS : WEEK_NAV_HOVER_MS;
};

interface TimeGridViewProps {
  days: Date[];
  events: CalendarEvent[];
  notes: CalendarNote[];
  calendarsById: Map<string, Calendar>;
  timeZone: string;
  onCreate: (
    date: Date,
    start: string,
    anchor: { x: number; y: number },
  ) => void;
  onCreateAllDay: (date: Date, anchor: { x: number; y: number }) => void;
  onEditNote: (note: CalendarNote) => void;
  onToggleNoteHidden: (note: CalendarNote) => void;
  onDeleteNote: (note: CalendarNote) => void;
  onMoveNote: (
    id: string,
    position: Pick<CalendarNote, "x" | "y">,
  ) => void;
  onResizeNote: (id: string, width: number, height: number) => void;
  onView: (event: CalendarEvent, anchor: HTMLElement) => void;
  onMoveEvent: (event: CalendarEvent, schedule: EventSchedule) => void;
  onEventDragChange: (event: CalendarEvent | null) => void;
  onNavigateWeek: (direction: -1 | 1) => void;
}

interface DragState {
  id: string;
  grabMinutes: number;
  kind: "timed" | "allday";
  sourceDateKey?: string;
  event: CalendarEvent;
}

interface EventDragOrigin {
  event: CalendarEvent;
  kind: "timed" | "allday";
  sourceDateKey: string;
  originDays: Date[];
}

interface NoteDragState {
  id: string;
  grabX: number;
  grabY: number;
}

interface NoteDragPreview {
  id: string;
  x: number;
  y: number;
}

export function TimeGridView({
  days,
  events,
  notes,
  calendarsById,
  timeZone,
  onCreate,
  onCreateAllDay,
  onEditNote,
  onToggleNoteHidden,
  onDeleteNote,
  onMoveNote,
  onResizeNote,
  onView,
  onMoveEvent,
  onEventDragChange,
  onNavigateWeek,
}: TimeGridViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const noteDragRef = useRef<NoteDragState | null>(null);
  const weekNavTimerRef = useRef<number | null>(null);
  const weekNavTimerDirectionRef = useRef<-1 | 1 | null>(null);
  const weekNavHoveredRef = useRef<-1 | 1 | null>(null);
  const weekNavStageRef = useRef<WeekNavStage>("initial");
  const [now, setNow] = useState(() => new Date());
  const [dragOrigin, setDragOrigin] = useState<EventDragOrigin | null>(null);
  const [weekNavHover, setWeekNavHover] = useState<-1 | 1 | null>(null);
  const [weekNavStage, setWeekNavStage] = useState<WeekNavStage>("initial");
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);
  const [noteDragPreview, setNoteDragPreview] = useState<NoteDragPreview | null>(null);
  const [dragOverDay, setDragOverDay] = useState<string | null>(null);
  const [dragOverAllDay, setDragOverAllDay] = useState<string | null>(null);
  const [dragPreview, setDragPreview] = useState<{
    dayKey: string;
    startMinutes: number;
    endMinutes: number;
  } | null>(null);
  const todayKey = zonedDateKey(now, timeZone);
  const firstDayKey = days[0] ? toDateKey(days[0]) : "";
  const draggingId = dragOrigin?.event.id ?? null;
  const draggedEvent = dragOrigin?.event ?? null;
  const hideOriginColumns =
    dragOrigin !== null &&
    !days.some((day) => toDateKey(day) === dragOrigin.sourceDateKey);
  const navEnabled = days.length === 1 || days.length === 7;
  const navUnit = days.length === 1 ? "day" : "week";
  const draggedNote = draggingNoteId
    ? (notes.find((note) => note.id === draggingNoteId) ?? null)
    : null;

  const clearWeekNavTimer = () => {
    if (weekNavTimerRef.current !== null) {
      window.clearTimeout(weekNavTimerRef.current);
      weekNavTimerRef.current = null;
    }
    weekNavTimerDirectionRef.current = null;
  };

  const resetWeekNav = () => {
    clearWeekNavTimer();
    weekNavHoveredRef.current = null;
    weekNavStageRef.current = "initial";
    setWeekNavStage("initial");
    setWeekNavHover(null);
  };

  const scheduleWeekNav = (direction: -1 | 1, stage: WeekNavStage) => {
    weekNavTimerDirectionRef.current = direction;
    weekNavTimerRef.current = window.setTimeout(() => {
      weekNavTimerRef.current = null;
      weekNavTimerDirectionRef.current = null;
      setDragOverDay(null);
      setDragOverAllDay(null);
      setDragPreview(null);
      const nextStage: WeekNavStage = stage === "initial" ? "warn" : "fast";
      weekNavStageRef.current = nextStage;
      setWeekNavStage(nextStage);
      onNavigateWeek(direction);
      if (weekNavHoveredRef.current === direction) {
        scheduleWeekNav(direction, nextStage);
      }
    }, weekNavDelay(stage));
  };

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(
    () => () => {
      if (weekNavTimerRef.current !== null) {
        window.clearTimeout(weekNavTimerRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    const container = scrollRef.current;
    if (container && !dragRef.current) {
      // Leave a little breathing room above the 8 AM line so its label is
      // not clipped by the scroll container.
      container.scrollTop = 8 * HOUR_HEIGHT - 16;
    }
  }, [firstDayKey]);

  const gridStyle: CSSProperties = {
    gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
  };

  const handleColumnClick = (clickEvent: MouseEvent<HTMLDivElement>, day: Date) => {
    if (
      (clickEvent.target as HTMLElement).closest(
        ".timegrid-event, .calendar-sticky-note",
      )
    ) {
      return;
    }

    const bounds = clickEvent.currentTarget.getBoundingClientRect();
    const offsetY = clickEvent.clientY - bounds.top;
    const rawMinutes = (offsetY / HOUR_HEIGHT) * 60;
    const snapped = Math.min(
      Math.floor(rawMinutes / SNAP_MINUTES) * SNAP_MINUTES,
      LAST_START_MINUTES,
    );

    onCreate(day, minutesToTime(snapped), {
      x: clickEvent.clientX,
      y: clickEvent.clientY,
    });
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
      sourceDateKey: segment.event.date,
      event: segment.event,
    };
    dragEvent.dataTransfer.setData("text/plain", segment.event.id);
    dragEvent.dataTransfer.effectAllowed = "move";
    setDragOrigin({
      event: segment.event,
      kind: "timed",
      sourceDateKey: segment.event.date,
      originDays: days,
    });
    setDragPreview(null);
    onEventDragChange(segment.event);
  };

  const handleNoteDragStart = (
    dragEvent: DragEvent<HTMLButtonElement>,
    note: CalendarNote,
  ) => {
    // shortcut: HTML drag is mouse-first; use pointer dragging if touch support is needed.
    const card = dragEvent.currentTarget.closest(".calendar-sticky-note");
    const bounds = card?.getBoundingClientRect();
    if (!bounds) {
      return;
    }

    noteDragRef.current = {
      id: note.id,
      grabX: dragEvent.clientX - bounds.left,
      grabY: dragEvent.clientY - bounds.top,
    };
    dragEvent.dataTransfer.setData("application/x-calendar-note", note.id);
    dragEvent.dataTransfer.effectAllowed = "move";
    setDraggingNoteId(note.id);
    setNoteDragPreview(null);
    setDragPreview(null);
  };

  const notePositionAt = (
    dragEvent: DragEvent<HTMLDivElement>,
    note: CalendarNote,
  ) => {
    const noteDrag = noteDragRef.current;
    const layer = dragEvent.currentTarget
      .closest(".timegrid-columns")
      ?.querySelector<HTMLDivElement>(".timegrid-note-layer");
    if (!noteDrag || !layer) {
      return null;
    }

    const bounds = layer.getBoundingClientRect();
    return {
      x: Math.max(
        0,
        Math.min(
          1 - note.width,
          (dragEvent.clientX - bounds.left - noteDrag.grabX) / bounds.width,
        ),
      ),
      y: Math.max(
        0,
        Math.min(
          1 - note.height / layer.clientHeight,
          (dragEvent.clientY - bounds.top - noteDrag.grabY) / bounds.height,
        ),
      ),
    };
  };

  const handleNoteDragOver = (dragEvent: DragEvent<HTMLDivElement>) => {
    const noteDrag = noteDragRef.current;
    if (!noteDrag) {
      return;
    }
    dragEvent.preventDefault();
    dragEvent.stopPropagation();
    dragEvent.dataTransfer.dropEffect = "move";

    const note = notes.find((item) => item.id === noteDrag.id);
    const position = note ? notePositionAt(dragEvent, note) : null;
    setNoteDragPreview(position ? { id: noteDrag.id, ...position } : null);
  };

  const handleNoteDragEnd = () => {
    noteDragRef.current = null;
    setDraggingNoteId(null);
    setNoteDragPreview(null);
    setDragOverDay(null);
  };

  const handleDragStartAllDay = (
    dragEvent: DragEvent<HTMLButtonElement>,
    event: CalendarEvent,
    sourceDateKey: string,
  ) => {
    dragRef.current = {
      id: event.id,
      grabMinutes: 0,
      kind: "allday",
      sourceDateKey,
      event,
    };
    dragEvent.dataTransfer.setData("text/plain", event.id);
    dragEvent.dataTransfer.effectAllowed = "move";
    setDragOrigin({ event, kind: "allday", sourceDateKey, originDays: days });
    setDragPreview(null);
    onEventDragChange(event);
  };

  const handleDragEnd = () => {
    dragRef.current = null;
    setDragOrigin(null);
    setDragOverDay(null);
    setDragOverAllDay(null);
    setDragPreview(null);
    resetWeekNav();
    onEventDragChange(null);
  };

  const handleWeekNavDragOver = (
    dragEvent: DragEvent<HTMLDivElement>,
    direction: -1 | 1,
  ) => {
    if (!dragRef.current || !navEnabled) {
      return;
    }

    dragEvent.preventDefault();
    dragEvent.stopPropagation();
    dragEvent.dataTransfer.dropEffect = "move";
    setDragOverDay(null);
    setDragOverAllDay(null);
    setDragPreview(null);
    weekNavHoveredRef.current = direction;
    setWeekNavHover(direction);

    if (weekNavTimerRef.current !== null) {
      if (weekNavTimerDirectionRef.current === direction) {
        return;
      }
      clearWeekNavTimer();
    }

    scheduleWeekNav(direction, weekNavStageRef.current);
  };

  const handleWeekNavDragLeave = (
    dragEvent: DragEvent<HTMLDivElement>,
    direction: -1 | 1,
  ) => {
    if (
      dragEvent.currentTarget.contains(
        dragEvent.relatedTarget as Node | null,
      )
    ) {
      return;
    }

    weekNavHoveredRef.current = null;
    if (weekNavTimerDirectionRef.current === direction) {
      clearWeekNavTimer();
    }
    weekNavStageRef.current = "initial";
    setWeekNavStage("initial");
    setWeekNavHover((current) => (current === direction ? null : current));
  };

  const handleWeekNavDrop = (dragEvent: DragEvent<HTMLDivElement>) => {
    dragEvent.preventDefault();
    dragEvent.stopPropagation();
    handleDragEnd();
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

  const handleNoteDrop = (dropEvent: DragEvent<HTMLDivElement>) => {
    const noteDrag = noteDragRef.current;
    if (!noteDrag) {
      return;
    }

    dropEvent.preventDefault();
    dropEvent.stopPropagation();
    const note = notes.find((item) => item.id === noteDrag.id);
    const position = note ? notePositionAt(dropEvent, note) : null;
    setDragOverDay(null);
    setDragPreview(null);
    noteDragRef.current = null;
    setDraggingNoteId(null);
    setNoteDragPreview(null);

    if (note && position) {
      onMoveNote(note.id, position);
    }
  };

  const handleTimeDrop = (dropEvent: DragEvent<HTMLDivElement>, day: Date) => {
    if (noteDragRef.current) {
      handleNoteDrop(dropEvent);
      return;
    }

    dropEvent.preventDefault();
    dropEvent.stopPropagation();
    setDragOverDay(null);
    setDragPreview(null);

    const drag = dragRef.current;
    dragRef.current = null;
    setDragOrigin(null);
    resetWeekNav();
    onEventDragChange(null);

    if (!drag || drag.kind !== "timed") {
      return;
    }

    const event = drag.event;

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
    setDragOrigin(null);
    resetWeekNav();
    onEventDragChange(null);

    if (!drag || drag.kind !== "allday") {
      return;
    }

    const event = drag.event;
    if (!event.all_day) {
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
          {[
            ...(hideOriginColumns && dragOrigin
              ? dragOrigin.originDays.map((day) => {
                  const dateKey = toDateKey(day);
                  return (
                    <div
                      key={dateKey}
                      className="timegrid-allday-col is-drag-origin"
                      aria-hidden="true"
                    >
                      {dateKey === dragOrigin.sourceDateKey && (
                        <button
                          key={dragOrigin.event.id}
                          type="button"
                          draggable
                          tabIndex={-1}
                          className={`allday-chip event-${dragOrigin.event.color} is-dragging`}
                          onDragEnd={handleDragEnd}
                        >
                          <span
                            className={`event-calendar-bar event-${
                              calendarsById.get(dragOrigin.event.calendar_id)?.color ??
                              "blue"
                            }`}
                            aria-hidden="true"
                          />
                          {dragOrigin.event.title ||
                            (dragOrigin.event.id === DRAFT_EVENT_ID ? "New event" : "")}
                        </button>
                      )}
                    </div>
                  );
                })
              : []),
            ...days.map((day) => {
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
                onClick={(clickEvent) =>
                  onCreateAllDay(day, {
                    x: clickEvent.clientX,
                    y: clickEvent.clientY,
                  })
                }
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
                {allDayEvents.map((event) => {
                  const isDraft = event.id === DRAFT_EVENT_ID;
                  return (
                    <button
                      key={event.id}
                      type="button"
                      draggable
                      data-draft-event={isDraft ? "true" : undefined}
                      className={`allday-chip event-${event.color}${
                        draggingId === event.id ? " is-dragging" : ""
                      }${isDraft ? " is-draft" : ""}`}
                      title={isDraft ? "New event" : formatEventTooltip(event)}
                      onDragStart={(dragEvent) =>
                        handleDragStartAllDay(dragEvent, event, dateKey)
                      }
                      onDragEnd={handleDragEnd}
                      onClick={(clickEvent) => {
                        clickEvent.stopPropagation();
                        if (!isDraft) {
                          onView(event, clickEvent.currentTarget);
                        }
                      }}
                    >
                      <span
                        className={`event-calendar-bar event-${
                          calendarsById.get(event.calendar_id)?.color ?? "blue"
                        }`}
                        aria-hidden="true"
                      />
                      {event.title || (isDraft ? "New event" : "")}
                    </button>
                  );
                })}

                {dragOverAllDay === dateKey && draggedEvent?.all_day && (
                  <div
                    className={`allday-chip allday-chip--ghost event-${draggedEvent.color}`}
                    aria-hidden="true"
                  >
                    {draggedEvent.title ||
                      (draggedEvent.id === DRAFT_EVENT_ID ? "New event" : "")}
                  </div>
                )}
              </div>
            );
            }),
          ]}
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

          <div
            className="timegrid-columns"
            style={gridStyle}
            onDragOver={handleNoteDragOver}
            onDrop={handleNoteDrop}
          >
            {[
              ...(hideOriginColumns && dragOrigin
                ? dragOrigin.originDays.map((day) => {
                    const dateKey = toDateKey(day);
                    return (
                      <div
                        key={dateKey}
                        className="timegrid-col is-drag-origin"
                        aria-hidden="true"
                      >
                        {dateKey === dragOrigin.sourceDateKey && (
                          <button
                            key={dragOrigin.event.id}
                            type="button"
                            draggable
                            tabIndex={-1}
                            className={`timegrid-event event-${dragOrigin.event.color} is-dragging`}
                            onDragEnd={handleDragEnd}
                          >
                            <span
                              className={`event-calendar-bar event-${
                                calendarsById.get(dragOrigin.event.calendar_id)?.color ??
                                "blue"
                              }`}
                              aria-hidden="true"
                            />
                            <span className="timegrid-event-title">
                              {dragOrigin.event.title ||
                                (dragOrigin.event.id === DRAFT_EVENT_ID ? "New event" : "")}
                            </span>
                          </button>
                        )}
                      </div>
                    );
                  })
                : []),
              ...days.map((day, dayIndex) => {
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
                    if (noteDragRef.current) {
                      handleNoteDragOver(dragEvent);
                      return;
                    }

                    const drag = dragRef.current;
                    if (drag?.kind !== "timed") {
                      return;
                    }

                    dragEvent.preventDefault();
                    dragEvent.dataTransfer.dropEffect = "move";
                    setDragOverDay(dateKey);

                    const event = drag.event;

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
                  {navEnabled &&
                    dragOrigin &&
                    dayIndex === 0 && (
                      <div
                        className={`calendar-nav-zone calendar-nav-zone--prev${
                          navUnit === "day" ? " calendar-nav-zone--day" : ""
                        }${
                          weekNavHover === -1 ? " is-active" : ""
                        }${weekNavStage === "warn" && weekNavHover === -1 ? " is-warn" : ""}${
                          weekNavStage === "fast" && weekNavHover === -1 ? " is-fast" : ""
                        }`}
                        title={`Hover to go to the previous ${navUnit}`}
                        aria-hidden="true"
                        onDragOver={(dragEvent) =>
                          handleWeekNavDragOver(dragEvent, -1)
                        }
                        onDragLeave={(dragEvent) =>
                          handleWeekNavDragLeave(dragEvent, -1)
                        }
                        onDrop={handleWeekNavDrop}
                      >
                        <span className="calendar-nav-label">
                          <span className="calendar-nav-arrow" aria-hidden="true">
                            ←
                          </span>
                          Previous {navUnit}
                          {weekNavStage === "warn" && weekNavHover === -1 && (
                            <span className="calendar-nav-hint">
                              <span className="calendar-nav-warn-icon" aria-hidden="true">
                                {"\u26A0\uFE0E"}
                              </span>
                              <span className="calendar-nav-hint-text">
                                Keep hovering to speed up
                              </span>
                            </span>
                          )}
                        </span>
                      </div>
                    )}

                  {navEnabled &&
                    dragOrigin &&
                    dayIndex === days.length - 1 && (
                      <div
                        className={`calendar-nav-zone calendar-nav-zone--next${
                          navUnit === "day" ? " calendar-nav-zone--day" : ""
                        }${
                          weekNavHover === 1 ? " is-active" : ""
                        }${weekNavStage === "warn" && weekNavHover === 1 ? " is-warn" : ""}${
                          weekNavStage === "fast" && weekNavHover === 1 ? " is-fast" : ""
                        }`}
                        title={`Hover to go to the next ${navUnit}`}
                        aria-hidden="true"
                        onDragOver={(dragEvent) =>
                          handleWeekNavDragOver(dragEvent, 1)
                        }
                        onDragLeave={(dragEvent) =>
                          handleWeekNavDragLeave(dragEvent, 1)
                        }
                        onDrop={handleWeekNavDrop}
                      >
                        <span className="calendar-nav-label">
                          <span className="calendar-nav-arrow" aria-hidden="true">
                            →
                          </span>
                          Next {navUnit}
                          {weekNavStage === "warn" && weekNavHover === 1 && (
                            <span className="calendar-nav-hint">
                              <span className="calendar-nav-warn-icon" aria-hidden="true">
                                {"\u26A0\uFE0E"}
                              </span>
                              <span className="calendar-nav-hint-text">
                                Keep hovering to speed up
                              </span>
                            </span>
                          )}
                        </span>
                      </div>
                    )}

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
                        {draggedEvent.title ||
                          (draggedEvent.id === DRAFT_EVENT_ID ? "New event" : "")}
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
                    const isDraft = segment.event.id === DRAFT_EVENT_ID;
                    const canDrag = segment.event.date === segment.event.end_date;
                    const timeLabel = segmentTimeLabel(segment);

                    return (
                      <button
                        key={segment.event.id}
                        type="button"
                        draggable={canDrag}
                        data-draft-event={isDraft ? "true" : undefined}
                        className={`timegrid-event event-${segment.event.color}${
                          compact ? " is-compact" : ""
                        }${draggingId === segment.event.id ? " is-dragging" : ""}${
                          isDraft ? " is-draft" : ""
                        }`}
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
                          if (!isDraft) {
                            onView(segment.event, clickEvent.currentTarget);
                          }
                        }}
                        title={
                          isDraft ? "New event" : formatEventTooltip(segment.event)
                        }
                      >
                        <span
                          className={`event-calendar-bar event-${
                            calendarsById.get(segment.event.calendar_id)?.color ??
                            "blue"
                          }`}
                          aria-hidden="true"
                        />
                        <span className="timegrid-event-title">
                          {segment.event.title || (isDraft ? "New event" : "")}
                        </span>
                        {!compact && timeLabel && (
                          <span className="timegrid-event-time">{timeLabel}</span>
                        )}
                      </button>
                    );
                  })}

                </div>
              );
              }),
            ]}

            {days.length === 7 && (
              <div className="timegrid-note-layer" aria-label="Sticky notes">
                {notes.map((note) => {
                  const calendar = calendarsById.get(note.calendar_id);
                  return (
                    <div
                      key={note.id}
                      className={`calendar-sticky-note note-color-${note.color}${
                        draggingNoteId === note.id ? " is-dragging" : ""
                      }`}
                      style={{
                        top: `${note.y * 100}%`,
                        left: `${note.x * 100}%`,
                        width: `${note.width * 100}%`,
                        maxWidth: `${(1 - note.x) * 100}%`,
                        height: note.height,
                      }}
                      role="group"
                      aria-label={`Note: ${note.title}`}
                      onPointerUp={(pointerEvent) => {
                        const bounds = pointerEvent.currentTarget.getBoundingClientRect();
                        const layer = pointerEvent.currentTarget.parentElement;
                        if (!layer) {
                          return;
                        }
                        const width = Math.min(
                          1 - note.x,
                          Math.max(0.08, bounds.width / layer.clientWidth),
                        );
                        const height = Math.min(
                          layer.clientHeight * (1 - note.y),
                          Math.max(72, bounds.height),
                        );
                        if (
                          Math.abs(width - note.width) > 0.01 ||
                          Math.abs(height - note.height) > 1
                        ) {
                          onResizeNote(note.id, width, height);
                        }
                      }}
                    >
                      <div className="calendar-sticky-note-header">
                        <button
                          type="button"
                          className="calendar-sticky-note-grip"
                          draggable
                          title="Drag to move; resize from the bottom-right corner"
                          aria-label="Move note. Use arrow keys to reposition."
                          onDragStart={(dragEvent) =>
                            handleNoteDragStart(dragEvent, note)
                          }
                          onDragEnd={handleNoteDragEnd}
                          onKeyDown={(keyEvent) => {
                            const horizontalStep = 0.025;
                            const verticalStep = 24 / (HOURS_IN_DAY * HOUR_HEIGHT);
                            let x = note.x;
                            let y = note.y;
                            if (keyEvent.key === "ArrowLeft") {
                              x = Math.max(0, note.x - horizontalStep);
                            } else if (keyEvent.key === "ArrowRight") {
                              x = Math.min(
                                1 - note.width,
                                note.x + horizontalStep,
                              );
                            } else if (keyEvent.key === "ArrowUp") {
                              y = Math.max(0, note.y - verticalStep);
                            } else if (keyEvent.key === "ArrowDown") {
                              y = Math.min(
                                1 - note.height / (HOURS_IN_DAY * HOUR_HEIGHT),
                                note.y + verticalStep,
                              );
                            } else {
                              return;
                            }
                            keyEvent.preventDefault();
                            onMoveNote(note.id, { x, y });
                          }}
                        >
                          ⠿
                        </button>
                        <button
                          type="button"
                          className="calendar-sticky-note-heading"
                          aria-label={`Edit note: ${note.title}`}
                          title="Edit note"
                          onClick={() => onEditNote(note)}
                        >
                          <strong className="calendar-sticky-note-title">
                            {note.title}
                          </strong>
                          <span className="calendar-sticky-note-calendar">
                            <span
                              className={`calendar-dot event-${calendar?.color ?? "blue"}`}
                              aria-hidden="true"
                            />
                            {calendar?.name ?? "Calendar unavailable"}
                          </span>
                        </button>
                        {note.attachments.length > 0 && (
                          <span
                            className="calendar-sticky-note-attachments"
                            aria-label={`${note.attachments.length} attachments`}
                            title={`${note.attachments.length} attachments`}
                          >
                            📎 {note.attachments.length}
                          </span>
                        )}
                        <div className="calendar-sticky-note-actions">
                          <button
                            type="button"
                            className="note-icon-btn"
                            aria-label={`Hide note: ${note.title}`}
                            title="Hide from week view"
                            disabled={calendar?.role === "viewer"}
                            onClick={() => onToggleNoteHidden(note)}
                          >
                            <EyeIcon hidden={false} />
                          </button>
                          <button
                            type="button"
                            className="note-icon-btn is-danger"
                            aria-label={`Delete note: ${note.title}`}
                            title="Delete note"
                            disabled={calendar?.role === "viewer"}
                            onClick={() => onDeleteNote(note)}
                          >
                            <TrashIcon />
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="calendar-sticky-note-content"
                        aria-label={`Edit notes for ${note.title}`}
                        title="Edit note"
                        onClick={() => onEditNote(note)}
                      >
                        {note.notes}
                      </button>
                    </div>
                  );
                })}
                {draggedNote && noteDragPreview && (
                  <div
                    className={`calendar-sticky-note calendar-sticky-note--ghost note-color-${draggedNote.color}`}
                    style={{
                      top: `${noteDragPreview.y * 100}%`,
                      left: `${noteDragPreview.x * 100}%`,
                      width: `${draggedNote.width * 100}%`,
                      maxWidth: `${(1 - noteDragPreview.x) * 100}%`,
                      height: draggedNote.height,
                    }}
                    aria-hidden="true"
                  >
                    <strong className="calendar-sticky-note-title">
                      {draggedNote.title}
                    </strong>
                  </div>
                )}
              </div>
            )}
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
