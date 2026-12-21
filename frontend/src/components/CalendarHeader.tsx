import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";

import { formatRangeTitle } from "../lib/date";
import { NotificationsBell } from "./NotificationsBell";
import type { CalendarView } from "../types";

const TODAY_NAV_HOVER_MS = 600;

interface CalendarHeaderProps {
  cursor: Date;
  view: CalendarView;
  isDraggingEvent: boolean;
  onNavigate: (direction: -1 | 1) => void;
  onToday: () => void;
  onViewChange: (view: CalendarView) => void;
  onNew: () => void;
  onNewNote: () => void;
  onInvitationHandled: () => void;
  search: ReactNode;
}

const VIEWS: { id: CalendarView; label: string }[] = [
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
];

export function CalendarHeader({
  cursor,
  view,
  isDraggingEvent,
  onNavigate,
  onToday,
  onViewChange,
  onNew,
  onNewNote,
  onInvitationHandled,
  search,
}: CalendarHeaderProps) {
  const [isTodayHover, setIsTodayHover] = useState(false);
  const todayHoverRef = useRef(false);
  const todayNavTimerRef = useRef<number | null>(null);

  const clearTodayNavTimer = () => {
    if (todayNavTimerRef.current !== null) {
      window.clearTimeout(todayNavTimerRef.current);
      todayNavTimerRef.current = null;
    }
  };

  useEffect(
    () => () => {
      if (todayNavTimerRef.current !== null) {
        window.clearTimeout(todayNavTimerRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (isDraggingEvent) {
      return;
    }

    todayHoverRef.current = false;
    clearTodayNavTimer();
    setIsTodayHover(false);
  }, [isDraggingEvent]);

  const handleTodayDragOver = (dragEvent: DragEvent<HTMLButtonElement>) => {
    if (!isDraggingEvent) {
      return;
    }

    dragEvent.preventDefault();
    dragEvent.stopPropagation();
    dragEvent.dataTransfer.dropEffect = "move";

    if (todayHoverRef.current) {
      return;
    }

    todayHoverRef.current = true;
    setIsTodayHover(true);
    todayNavTimerRef.current = window.setTimeout(() => {
      todayNavTimerRef.current = null;
      onToday();
    }, TODAY_NAV_HOVER_MS);
  };

  const handleTodayDragLeave = (dragEvent: DragEvent<HTMLButtonElement>) => {
    if (
      dragEvent.currentTarget.contains(dragEvent.relatedTarget as Node | null)
    ) {
      return;
    }

    todayHoverRef.current = false;
    clearTodayNavTimer();
    setIsTodayHover(false);
  };

  const handleTodayDrop = (dragEvent: DragEvent<HTMLButtonElement>) => {
    if (!isDraggingEvent) {
      return;
    }

    dragEvent.preventDefault();
    dragEvent.stopPropagation();
    todayHoverRef.current = false;
    clearTodayNavTimer();
    setIsTodayHover(false);
    onToday();
  };

  return (
    <header className="app-header">
      <div className="header-left">
        <img
          className="calendar-brand-icon"
          src="/images/smallcat-calendar-icon.png"
          alt=""
        />
        <button
          type="button"
          className={`today-btn${isDraggingEvent ? " is-drag-target" : ""}${
            isTodayHover ? " is-drag-hover" : ""
          }`}
          title={
            isDraggingEvent
              ? "Drop or hover here to jump to today"
              : undefined
          }
          onClick={onToday}
          onDragOver={handleTodayDragOver}
          onDragLeave={handleTodayDragLeave}
          onDrop={handleTodayDrop}
        >
          Today
        </button>

        <div className="nav-arrows">
          <button
            type="button"
            className="icon-btn"
            aria-label={`Previous ${view}`}
            onClick={() => onNavigate(-1)}
          >
            <ChevronIcon direction="left" />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={`Next ${view}`}
            onClick={() => onNavigate(1)}
          >
            <ChevronIcon direction="right" />
          </button>
        </div>

        <h1 className="range-title">{formatRangeTitle(cursor, view)}</h1>
      </div>

      {search}

      <div className="header-right">
        <NotificationsBell onInvitationHandled={onInvitationHandled} />

        <div className="view-switcher" role="tablist" aria-label="Calendar view">
          {VIEWS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={view === item.id}
              className={view === item.id ? "is-active" : ""}
              onClick={() => onViewChange(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {view === "week" && (
          <button
            type="button"
            className="btn btn-ghost header-new-note"
            aria-label="New note"
            title="New note"
            onClick={onNewNote}
          >
            <NoteIcon />
            <span>New note</span>
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={onNew}>
          <PlusIcon />
          <span>New event</span>
        </button>
      </div>
    </header>
  );
}

function ChevronIcon({ direction }: { direction: "left" | "right" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={direction === "left" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"} />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function NoteIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 3.75h9l5 5v11.5H5z" />
      <path d="M14 4v5h5M8 13h8M8 16.5h6" />
    </svg>
  );
}
