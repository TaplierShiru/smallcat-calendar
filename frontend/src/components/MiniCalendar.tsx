import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";

import {
  addDays,
  addMonths,
  getMonthGrid,
  getWeekDays,
  getWeekdayLabels,
  startOfMonth,
  toDateKey,
  zonedDateKey,
} from "../lib/date";
import type { CalendarView } from "../types";

const MINI_DAY_NAV_HOVER_MS = 600;
const MINI_NAV_HOVER_MS = 500;
const MINI_NAV_REPEAT_MS = 450;

interface MiniCalendarProps {
  cursor: Date;
  view: CalendarView;
  timeZone: string;
  isDraggingEvent: boolean;
  onSelect: (date: Date) => void;
}

export function MiniCalendar({
  cursor,
  view,
  timeZone,
  isDraggingEvent,
  onSelect,
}: MiniCalendarProps) {
  const [visibleMonth, setVisibleMonth] = useState(() => startOfMonth(cursor));
  const [dragHoverKey, setDragHoverKey] = useState<string | null>(null);
  const [dragNavHover, setDragNavHover] = useState<-1 | 1 | null>(null);
  const dragHoverRef = useRef<string | null>(null);
  const dragNavTimerRef = useRef<number | null>(null);
  const navHoverRef = useRef<-1 | 1 | null>(null);
  const navTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setVisibleMonth(startOfMonth(cursor));
  }, [cursor]);

  const clearDragNavTimer = () => {
    if (dragNavTimerRef.current !== null) {
      window.clearTimeout(dragNavTimerRef.current);
      dragNavTimerRef.current = null;
    }
  };

  const clearNavTimer = () => {
    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current);
      navTimerRef.current = null;
    }
  };

  const resetNavHover = () => {
    clearNavTimer();
    navHoverRef.current = null;
    setDragNavHover(null);
  };

  const scheduleNav = (direction: -1 | 1, delay: number) => {
    navHoverRef.current = direction;
    setDragNavHover(direction);
    navTimerRef.current = window.setTimeout(() => {
      navTimerRef.current = null;
      setVisibleMonth((month) => addMonths(month, direction));
      if (navHoverRef.current === direction) {
        scheduleNav(direction, MINI_NAV_REPEAT_MS);
      }
    }, delay);
  };

  useEffect(
    () => () => {
      if (dragNavTimerRef.current !== null) {
        window.clearTimeout(dragNavTimerRef.current);
      }
      if (navTimerRef.current !== null) {
        window.clearTimeout(navTimerRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (isDraggingEvent) {
      return;
    }

    clearDragNavTimer();
    dragHoverRef.current = null;
    setDragHoverKey(null);
    resetNavHover();
  }, [isDraggingEvent]);

  const handleDayDragOver = (
    dragEvent: DragEvent<HTMLButtonElement>,
    day: Date,
  ) => {
    if (!isDraggingEvent) {
      return;
    }

    dragEvent.preventDefault();
    dragEvent.stopPropagation();
    dragEvent.dataTransfer.dropEffect = "move";

    if (navHoverRef.current !== null) {
      resetNavHover();
    }

    const dateKey = toDateKey(day);
    if (dragHoverRef.current === dateKey) {
      return;
    }

    clearDragNavTimer();
    dragHoverRef.current = dateKey;
    setDragHoverKey(dateKey);
    dragNavTimerRef.current = window.setTimeout(() => {
      dragNavTimerRef.current = null;
      onSelect(day);
    }, MINI_DAY_NAV_HOVER_MS);
  };

  const handleDayDragLeave = (
    dragEvent: DragEvent<HTMLButtonElement>,
    dateKey: string,
  ) => {
    if (
      dragEvent.currentTarget.contains(dragEvent.relatedTarget as Node | null)
    ) {
      return;
    }
    if (dragHoverRef.current !== dateKey) {
      return;
    }

    clearDragNavTimer();
    dragHoverRef.current = null;
    setDragHoverKey(null);
  };

  const handleDayDrop = (
    dragEvent: DragEvent<HTMLButtonElement>,
    day: Date,
  ) => {
    if (!isDraggingEvent) {
      return;
    }

    dragEvent.preventDefault();
    dragEvent.stopPropagation();
    clearDragNavTimer();
    dragHoverRef.current = null;
    setDragHoverKey(null);
    resetNavHover();
    onSelect(day);
  };

  const handleNavDragOver = (
    dragEvent: DragEvent<HTMLButtonElement>,
    direction: -1 | 1,
  ) => {
    if (!isDraggingEvent) {
      return;
    }

    dragEvent.preventDefault();
    dragEvent.stopPropagation();
    dragEvent.dataTransfer.dropEffect = "move";

    if (navHoverRef.current === direction) {
      return;
    }

    clearDragNavTimer();
    dragHoverRef.current = null;
    setDragHoverKey(null);
    clearNavTimer();
    scheduleNav(direction, MINI_NAV_HOVER_MS);
  };

  const handleNavDragLeave = (
    dragEvent: DragEvent<HTMLButtonElement>,
    direction: -1 | 1,
  ) => {
    if (
      dragEvent.currentTarget.contains(dragEvent.relatedTarget as Node | null)
    ) {
      return;
    }
    if (navHoverRef.current !== direction) {
      return;
    }

    resetNavHover();
  };

  const handleNavDrop = (
    dragEvent: DragEvent<HTMLButtonElement>,
    direction: -1 | 1,
  ) => {
    if (!isDraggingEvent) {
      return;
    }

    dragEvent.preventDefault();
    dragEvent.stopPropagation();
    resetNavHover();
    setVisibleMonth((month) => addMonths(month, direction));
  };

  const days = useMemo(() => getMonthGrid(visibleMonth), [visibleMonth]);
  const todayKey = zonedDateKey(new Date(), timeZone);
  const displayedMonth = visibleMonth.getMonth();

  const browsedKeys = useMemo(() => {
    if (view === "day") {
      return new Set([toDateKey(cursor)]);
    }

    if (view === "week") {
      return new Set(getWeekDays(cursor).map(toDateKey));
    }

    const keys = new Set<string>();
    const lastDay = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
    for (let day = startOfMonth(cursor); day <= lastDay; day = addDays(day, 1)) {
      keys.add(toDateKey(day));
    }
    return keys;
  }, [cursor, view]);

  const monthLabel = visibleMonth.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

  return (
    <section
      className={`mini-calendar${isDraggingEvent ? " is-drag-active" : ""}`}
      aria-label="Mini calendar"
    >
      <div className="mini-head">
        <h2 className="mini-title">{monthLabel}</h2>
        <div className="mini-nav">
          <button
            type="button"
            className={`mini-nav-btn${isDraggingEvent ? " is-drag-target" : ""}${
              dragNavHover === -1 ? " is-drag-hover" : ""
            }`}
            aria-label="Previous month"
            title={
              isDraggingEvent
                ? "Drop or hover here to go to the previous month"
                : undefined
            }
            onClick={() => setVisibleMonth((month) => addMonths(month, -1))}
            onDragOver={(dragEvent) => handleNavDragOver(dragEvent, -1)}
            onDragLeave={(dragEvent) => handleNavDragLeave(dragEvent, -1)}
            onDrop={(dragEvent) => handleNavDrop(dragEvent, -1)}
          >
            <ChevronIcon direction="left" />
          </button>
          <button
            type="button"
            className={`mini-nav-btn${isDraggingEvent ? " is-drag-target" : ""}${
              dragNavHover === 1 ? " is-drag-hover" : ""
            }`}
            aria-label="Next month"
            title={
              isDraggingEvent
                ? "Drop or hover here to go to the next month"
                : undefined
            }
            onClick={() => setVisibleMonth((month) => addMonths(month, 1))}
            onDragOver={(dragEvent) => handleNavDragOver(dragEvent, 1)}
            onDragLeave={(dragEvent) => handleNavDragLeave(dragEvent, 1)}
            onDrop={(dragEvent) => handleNavDrop(dragEvent, 1)}
          >
            <ChevronIcon direction="right" />
          </button>
        </div>
      </div>

      <div className="mini-weekdays" aria-hidden="true">
        {getWeekdayLabels().map((label, index) => (
          <span key={`${label}-${index}`}>{label}</span>
        ))}
      </div>

      <div className="mini-grid">
        {days.map((day) => {
          const dateKey = toDateKey(day);
          const classes = ["mini-day"];

          if (day.getMonth() !== displayedMonth) {
            classes.push("is-outside");
          }
          if (browsedKeys.has(dateKey)) {
            classes.push("is-browsed");
          }
          if (dateKey === todayKey) {
            classes.push("is-today");
          }
          if (dragHoverKey === dateKey) {
            classes.push("is-drag-hover");
          }

          return (
            <button
              key={dateKey}
              type="button"
              className={classes.join(" ")}
              aria-current={dateKey === todayKey ? "date" : undefined}
              aria-label={day.toLocaleDateString(undefined, {
                weekday: "long",
                month: "long",
                day: "numeric",
                year: "numeric",
              })}
              onClick={() => onSelect(day)}
              onDragOver={(dragEvent) => handleDayDragOver(dragEvent, day)}
              onDragLeave={(dragEvent) => handleDayDragLeave(dragEvent, dateKey)}
              onDrop={(dragEvent) => handleDayDrop(dragEvent, day)}
            >
              <span>{day.getDate()}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function ChevronIcon({ direction }: { direction: "left" | "right" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={direction === "left" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"} />
    </svg>
  );
}
