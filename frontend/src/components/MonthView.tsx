import { useEffect, useRef, useState, type DragEvent } from "react";

import { daysBetween, getMonthGrid, getWeekdayLabels, toDateKey, zonedDateKey } from "../lib/date";
import {
  DRAFT_EVENT_ID,
  eventCoversDate,
  formatEventTooltip,
  shiftEventByDays,
} from "../lib/events";
import type { Calendar, CalendarEvent, EventSchedule } from "../types";

interface MonthViewProps {
  cursor: Date;
  events: CalendarEvent[];
  calendarsById: Map<string, Calendar>;
  timeZone: string;
  onCreate: (date: Date, anchor: { x: number; y: number }) => void;
  onView: (event: CalendarEvent, anchor: HTMLElement) => void;
  onShowDay: (date: Date) => void;
  onMoveEvent: (event: CalendarEvent, schedule: EventSchedule) => void;
  onEventDragChange: (event: CalendarEvent | null) => void;
  onNavigateMonth: (direction: -1 | 1) => void;
}

const MAX_VISIBLE_EVENTS = 3;
const MONTH_NAV_HOVER_MS = 1000;
const MONTH_NAV_WARN_MS = 2000;
const MONTH_NAV_REPEAT_MS = 500;

type MonthNavStage = "initial" | "warn" | "fast";

const monthNavDelay = (stage: MonthNavStage) => {
  if (stage === "warn") {
    return MONTH_NAV_WARN_MS;
  }
  return stage === "fast" ? MONTH_NAV_REPEAT_MS : MONTH_NAV_HOVER_MS;
};

interface MonthDragOrigin {
  event: CalendarEvent;
  sourceKey: string;
}

export function MonthView({
  cursor,
  events,
  calendarsById,
  timeZone,
  onCreate,
  onView,
  onShowDay,
  onMoveEvent,
  onEventDragChange,
  onNavigateMonth,
}: MonthViewProps) {
  const days = getMonthGrid(cursor);
  const todayKey = zonedDateKey(new Date(), timeZone);
  const displayedMonth = cursor.getMonth();
  const gridKey = toDateKey(days[0]);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOrigin, setDragOrigin] = useState<MonthDragOrigin | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [monthNavHover, setMonthNavHover] = useState<-1 | 1 | null>(null);
  const [monthNavStage, setMonthNavStage] = useState<MonthNavStage>("initial");
  const dragSourceRef = useRef<{ event: CalendarEvent; sourceKey: string } | null>(null);
  const monthNavTimerRef = useRef<number | null>(null);
  const monthNavTimerDirectionRef = useRef<-1 | 1 | null>(null);
  const monthNavHoveredRef = useRef<-1 | 1 | null>(null);
  const monthNavStageRef = useRef<MonthNavStage>("initial");
  const draggedEvent = dragOrigin?.event ?? null;
  const hideOriginCell =
    dragOrigin !== null &&
    !days.some((day) => toDateKey(day) === dragOrigin.sourceKey);

  const clearMonthNavTimer = () => {
    if (monthNavTimerRef.current !== null) {
      window.clearTimeout(monthNavTimerRef.current);
      monthNavTimerRef.current = null;
    }
    monthNavTimerDirectionRef.current = null;
  };

  const resetMonthNav = () => {
    clearMonthNavTimer();
    monthNavHoveredRef.current = null;
    monthNavStageRef.current = "initial";
    setMonthNavStage("initial");
    setMonthNavHover(null);
  };

  const scheduleMonthNav = (direction: -1 | 1, stage: MonthNavStage) => {
    monthNavTimerDirectionRef.current = direction;
    monthNavTimerRef.current = window.setTimeout(() => {
      monthNavTimerRef.current = null;
      monthNavTimerDirectionRef.current = null;
      setDragOverKey(null);
      const nextStage: MonthNavStage = stage === "initial" ? "warn" : "fast";
      monthNavStageRef.current = nextStage;
      setMonthNavStage(nextStage);
      onNavigateMonth(direction);
      if (monthNavHoveredRef.current === direction) {
        scheduleMonthNav(direction, nextStage);
      }
    }, monthNavDelay(stage));
  };

  useEffect(
    () => () => {
      if (monthNavTimerRef.current !== null) {
        window.clearTimeout(monthNavTimerRef.current);
      }
    },
    [],
  );

  const handleDragStart = (
    dragEvent: DragEvent<HTMLButtonElement>,
    event: CalendarEvent,
    sourceKey: string,
  ) => {
    dragEvent.dataTransfer.setData("text/plain", event.id);
    dragEvent.dataTransfer.effectAllowed = "move";
    dragSourceRef.current = { event, sourceKey };
    setDragOrigin({ event, sourceKey });
    setDraggingId(event.id);
    onEventDragChange(event);
  };

  const handleDragEnd = () => {
    dragSourceRef.current = null;
    setDraggingId(null);
    setDragOrigin(null);
    setDragOverKey(null);
    resetMonthNav();
    onEventDragChange(null);
  };

  const handleDrop = (dropEvent: DragEvent<HTMLDivElement>, dateKey: string) => {
    dropEvent.preventDefault();
    dropEvent.stopPropagation();
    setDragOverKey(null);
    setDraggingId(null);
    setDragOrigin(null);
    resetMonthNav();
    onEventDragChange(null);

    const source = dragSourceRef.current;
    dragSourceRef.current = null;
    if (!source) {
      return;
    }

    const event = source.event;
    const delta = daysBetween(source.sourceKey, dateKey);
    if (delta !== 0) {
      onMoveEvent(event, shiftEventByDays(event, delta));
    }
  };

  const handleMonthNavDragOver = (
    dragEvent: DragEvent<HTMLDivElement>,
    direction: -1 | 1,
  ) => {
    if (!dragSourceRef.current) {
      return;
    }

    dragEvent.preventDefault();
    dragEvent.stopPropagation();
    dragEvent.dataTransfer.dropEffect = "move";
    setDragOverKey(null);
    monthNavHoveredRef.current = direction;
    setMonthNavHover(direction);

    if (monthNavTimerRef.current !== null) {
      if (monthNavTimerDirectionRef.current === direction) {
        return;
      }
      clearMonthNavTimer();
    }

    scheduleMonthNav(direction, monthNavStageRef.current);
  };

  const handleMonthNavDragLeave = (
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

    monthNavHoveredRef.current = null;
    if (monthNavTimerDirectionRef.current === direction) {
      clearMonthNavTimer();
    }
    monthNavStageRef.current = "initial";
    setMonthNavStage("initial");
    setMonthNavHover((current) => (current === direction ? null : current));
  };

  const handleMonthNavDrop = (dragEvent: DragEvent<HTMLDivElement>) => {
    dragEvent.preventDefault();
    dragEvent.stopPropagation();
    handleDragEnd();
  };

  return (
    <section className="month-view" aria-label="Month view">
      <div className="month-weekdays" aria-hidden="true">
        {getWeekdayLabels().map((label, index) => (
          <div className="month-weekday" key={`${label}-${index}`}>
            {label}
          </div>
        ))}
      </div>

      <div className="month-scroll">
        <div className="month-grid">
          {[
            ...days.map((day, index) => {
            const dateKey = toDateKey(day);
            const dayEvents = events
              .filter((event) => eventCoversDate(event, dateKey))
              .sort((a, b) => {
                if (a.id === DRAFT_EVENT_ID) {
                  return -1;
                }
                if (b.id === DRAFT_EVENT_ID) {
                  return 1;
                }
                if (a.all_day !== b.all_day) {
                  return a.all_day ? -1 : 1;
                }
                return (a.start ?? "00:00").localeCompare(b.start ?? "00:00");
              });
            const visibleEvents = dayEvents.slice(0, MAX_VISIBLE_EVENTS);
            const hiddenCount = dayEvents.length - visibleEvents.length;

            const cellClasses = ["month-cell"];
            if (day.getMonth() !== displayedMonth) {
              cellClasses.push("is-outside");
            }
            if (dateKey === todayKey) {
              cellClasses.push("is-today");
            }
            if (index % 7 === 6) {
              cellClasses.push("is-sunday");
            }
            if (dragOverKey === dateKey) {
              cellClasses.push("is-drop-target");
              if (draggedEvent) {
                cellClasses.push(`event-${draggedEvent.color}`);
              }
            }

            return (
              <div
                key={dateKey}
                className={cellClasses.join(" ")}
                onClick={(clickEvent) =>
                  onCreate(day, { x: clickEvent.clientX, y: clickEvent.clientY })
                }
                onDragOver={(dragEvent) => {
                  if (dragEvent.dataTransfer.types.includes("text/plain")) {
                    dragEvent.preventDefault();
                    dragEvent.dataTransfer.dropEffect = "move";
                    setDragOverKey(dateKey);
                  }
                }}
                onDragLeave={(dragEvent) => {
                  if (!dragEvent.currentTarget.contains(dragEvent.relatedTarget as Node | null)) {
                    setDragOverKey(null);
                  }
                }}
                onDrop={(dropEvent) => handleDrop(dropEvent, dateKey)}
                title={`Create event on ${day.toLocaleDateString()}`}
              >
                <div className="month-day">
                  <span className="month-day-number">{day.getDate()}</span>
                </div>

                <div className="month-events">
                  {visibleEvents.map((event) => {
                    const isDraft = event.id === DRAFT_EVENT_ID;
                    return (
                      <button
                        key={event.id}
                        type="button"
                        draggable
                        data-draft-event={isDraft ? "true" : undefined}
                        className={`month-event event-${event.color}${
                          draggingId === event.id ? " is-dragging" : ""
                        }${isDraft ? " is-draft" : ""}`}
                        title={isDraft ? "New event" : formatEventTooltip(event)}
                        onDragStart={(dragEvent) =>
                          handleDragStart(dragEvent, event, dateKey)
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
                        <span className="month-event-title">
                          {event.title || (isDraft ? "New event" : "")}
                        </span>
                      </button>
                    );
                  })}

                  {dragOverKey === dateKey && draggedEvent && (
                    <div
                      className={`month-event month-event--ghost event-${draggedEvent.color}`}
                      aria-hidden="true"
                    >
                      <span className="month-event-title">
                        {draggedEvent.title ||
                          (draggedEvent.id === DRAFT_EVENT_ID ? "New event" : "")}
                      </span>
                    </div>
                  )}

                  {hiddenCount > 0 && (
                    <button
                      type="button"
                      className="month-more"
                      onClick={(clickEvent) => {
                        clickEvent.stopPropagation();
                        onShowDay(day);
                      }}
                    >
                      +{hiddenCount} more
                    </button>
                  )}
                </div>
              </div>
            );
            }),
            ...(hideOriginCell && dragOrigin
              ? [
                  <div
                    key={dragOrigin.sourceKey}
                    className="month-cell is-drag-origin"
                    aria-hidden="true"
                  >
                    <div className="month-day" />
                    <div className="month-events">
                      <button
                        key={dragOrigin.event.id}
                        type="button"
                        draggable
                        tabIndex={-1}
                        className={`month-event event-${dragOrigin.event.color} is-dragging`}
                        onDragEnd={handleDragEnd}
                      >
                        <span
                          className={`event-calendar-bar event-${
                            calendarsById.get(dragOrigin.event.calendar_id)?.color ??
                            "blue"
                          }`}
                          aria-hidden="true"
                        />
                        <span className="month-event-title">
                          {dragOrigin.event.title ||
                            (dragOrigin.event.id === DRAFT_EVENT_ID ? "New event" : "")}
                        </span>
                      </button>
                    </div>
                  </div>,
                ]
              : []),
          ]}

          {dragOrigin && (
            <>
              <div
                key={`${gridKey}-prev`}
                className={`calendar-nav-zone calendar-nav-zone--prev month-nav-zone${
                  monthNavHover === -1 ? " is-active" : ""
                }${monthNavStage === "warn" && monthNavHover === -1 ? " is-warn" : ""}${
                  monthNavStage === "fast" && monthNavHover === -1 ? " is-fast" : ""
                }`}
                title="Hover to go to the previous month"
                aria-hidden="true"
                onDragOver={(dragEvent) => handleMonthNavDragOver(dragEvent, -1)}
                onDragLeave={(dragEvent) => handleMonthNavDragLeave(dragEvent, -1)}
                onDrop={handleMonthNavDrop}
              >
                <span className="calendar-nav-label">
                  <span className="calendar-nav-arrow" aria-hidden="true">
                    ←
                  </span>
                  Previous month
                  {monthNavStage === "warn" && monthNavHover === -1 && (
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

              <div
                key={`${gridKey}-next`}
                className={`calendar-nav-zone calendar-nav-zone--next month-nav-zone${
                  monthNavHover === 1 ? " is-active" : ""
                }${monthNavStage === "warn" && monthNavHover === 1 ? " is-warn" : ""}${
                  monthNavStage === "fast" && monthNavHover === 1 ? " is-fast" : ""
                }`}
                title="Hover to go to the next month"
                aria-hidden="true"
                onDragOver={(dragEvent) => handleMonthNavDragOver(dragEvent, 1)}
                onDragLeave={(dragEvent) => handleMonthNavDragLeave(dragEvent, 1)}
                onDrop={handleMonthNavDrop}
              >
                <span className="calendar-nav-label">
                  <span className="calendar-nav-arrow" aria-hidden="true">
                    →
                  </span>
                  Next month
                  {monthNavStage === "warn" && monthNavHover === 1 && (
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
            </>
          )}
        </div>
      </div>
    </section>
  );
}
