import { useEffect, useMemo, useState } from "react";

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

interface MiniCalendarProps {
  cursor: Date;
  view: CalendarView;
  timeZone: string;
  onSelect: (date: Date) => void;
}

export function MiniCalendar({
  cursor,
  view,
  timeZone,
  onSelect,
}: MiniCalendarProps) {
  const [visibleMonth, setVisibleMonth] = useState(() => startOfMonth(cursor));

  useEffect(() => {
    setVisibleMonth(startOfMonth(cursor));
  }, [cursor]);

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
    <section className="mini-calendar" aria-label="Mini calendar">
      <div className="mini-head">
        <h2 className="mini-title">{monthLabel}</h2>
        <div className="mini-nav">
          <button
            type="button"
            className="mini-nav-btn"
            aria-label="Previous month"
            onClick={() => setVisibleMonth((month) => addMonths(month, -1))}
          >
            <ChevronIcon direction="left" />
          </button>
          <button
            type="button"
            className="mini-nav-btn"
            aria-label="Next month"
            onClick={() => setVisibleMonth((month) => addMonths(month, 1))}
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
