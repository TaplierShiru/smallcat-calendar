import { useRef, useState, type DragEvent } from "react";

import { daysBetween, getMonthGrid, getWeekdayLabels, toDateKey, zonedDateKey } from "../lib/date";
import {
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
  onCreate: (date: Date) => void;
  onEdit: (event: CalendarEvent) => void;
  onShowDay: (date: Date) => void;
  onMoveEvent: (event: CalendarEvent, schedule: EventSchedule) => void;
}

const MAX_VISIBLE_EVENTS = 3;

export function MonthView({
  cursor,
  events,
  calendarsById,
  timeZone,
  onCreate,
  onEdit,
  onShowDay,
  onMoveEvent,
}: MonthViewProps) {
  const days = getMonthGrid(cursor);
  const todayKey = zonedDateKey(new Date(), timeZone);
  const displayedMonth = cursor.getMonth();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const dragSourceRef = useRef<{ eventId: string; sourceKey: string } | null>(null);
  const draggedEvent = draggingId
    ? (events.find((event) => event.id === draggingId) ?? null)
    : null;

  const handleDragStart = (
    dragEvent: DragEvent<HTMLButtonElement>,
    event: CalendarEvent,
    sourceKey: string,
  ) => {
    dragEvent.dataTransfer.setData("text/plain", event.id);
    dragEvent.dataTransfer.effectAllowed = "move";
    dragSourceRef.current = { eventId: event.id, sourceKey };
    setDraggingId(event.id);
  };

  const handleDragEnd = () => {
    dragSourceRef.current = null;
    setDraggingId(null);
    setDragOverKey(null);
  };

  const handleDrop = (dropEvent: DragEvent<HTMLDivElement>, dateKey: string) => {
    dropEvent.preventDefault();
    dropEvent.stopPropagation();
    setDragOverKey(null);
    setDraggingId(null);

    const source = dragSourceRef.current;
    dragSourceRef.current = null;

    const eventId = dropEvent.dataTransfer.getData("text/plain");
    const event = events.find((item) => item.id === eventId);
    if (!event) {
      return;
    }

    const delta = daysBetween(source?.sourceKey ?? event.date, dateKey);
    if (delta !== 0) {
      onMoveEvent(event, shiftEventByDays(event, delta));
    }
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
          {days.map((day) => {
            const dateKey = toDateKey(day);
            const dayEvents = events
              .filter((event) => eventCoversDate(event, dateKey))
              .sort((a, b) => {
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
                onClick={() => onCreate(day)}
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
                  {visibleEvents.map((event) => (
                    <button
                      key={event.id}
                      type="button"
                      draggable
                      className={`month-event event-${event.color}${
                        draggingId === event.id ? " is-dragging" : ""
                      }`}
                      title={formatEventTooltip(event)}
                      onDragStart={(dragEvent) =>
                        handleDragStart(dragEvent, event, dateKey)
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
                      <span className="month-event-title">{event.title}</span>
                    </button>
                  ))}

                  {dragOverKey === dateKey && draggedEvent && (
                    <div
                      className={`month-event month-event--ghost event-${draggedEvent.color}`}
                      aria-hidden="true"
                    >
                      <span className="month-event-title">{draggedEvent.title}</span>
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
          })}
        </div>
      </div>
    </section>
  );
}
