import { useEffect, useRef, useState } from "react";

import type { Calendar } from "../types";

interface CalendarSelectProps {
  calendars: Calendar[];
  value: string | null;
  onChange: (calendarId: string) => void;
  labelId?: string;
  disabled?: boolean;
  emptyLabel?: string;
}

export function CalendarSelect({
  calendars,
  value,
  onChange,
  labelId,
  disabled = false,
  emptyLabel = "No editable calendars",
}: CalendarSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const selectedCalendar = calendars.find((calendar) => calendar.id === value) ?? null;
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const matchingCalendars = normalizedQuery
    ? calendars.filter((calendar) =>
        calendar.name.toLocaleLowerCase().includes(normalizedQuery),
      )
    : calendars;

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }

    searchRef.current?.focus();

    const handlePointerDown = (pointerEvent: PointerEvent) => {
      if (
        pointerEvent.target instanceof Node &&
        rootRef.current?.contains(pointerEvent.target)
      ) {
        return;
      }
      setOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => document.removeEventListener("pointerdown", handlePointerDown, true);
  }, [open]);

  const close = () => {
    setOpen(false);
    setQuery("");
  };

  return (
    <div
      ref={rootRef}
      className="calendar-select"
      onKeyDown={(keyEvent) => {
        if (!open) {
          return;
        }
        if (keyEvent.key === "Escape") {
          keyEvent.stopPropagation();
          close();
        } else if (keyEvent.key === "Enter") {
          keyEvent.preventDefault();
        }
      }}
    >
      <button
        type="button"
        className="calendar-select-toggle"
        onClick={() => setOpen((current) => !current)}
        disabled={disabled || calendars.length === 0}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={labelId}
      >
        <span
          className={`calendar-dot event-${selectedCalendar?.color ?? "blue"}`}
          aria-hidden="true"
        />
        <span className="calendar-select-name">
          {selectedCalendar?.name ?? emptyLabel}
        </span>
        {selectedCalendar && (
          <span className="calendar-select-role">{selectedCalendar.role}</span>
        )}
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="calendar-select-menu calendar-select-menu-searchable">
          <div className="calendar-select-search">
            <input
              ref={searchRef}
              className="calendar-select-query"
              type="search"
              value={query}
              onChange={(changeEvent) => setQuery(changeEvent.target.value)}
              placeholder="Search calendars"
              aria-label="Search calendars"
              disabled={disabled}
            />
            {query && (
              <button
                type="button"
                className="calendar-select-search-clear"
                aria-label="Clear search"
                title="Clear search"
                onClick={() => {
                  setQuery("");
                  searchRef.current?.focus();
                }}
              >
                ×
              </button>
            )}
          </div>
          <div
            className="calendar-select-options"
            role="listbox"
            aria-labelledby={labelId}
          >
            {matchingCalendars.length > 0 ? (
              matchingCalendars.map((calendar) => (
                <button
                  key={calendar.id}
                  type="button"
                  role="option"
                  aria-selected={calendar.id === value}
                  className={`calendar-option${
                    calendar.id === value ? " is-selected" : ""
                  }`}
                  onClick={() => {
                    onChange(calendar.id);
                    close();
                  }}
                >
                  <span
                    className={`calendar-dot event-${calendar.color ?? "blue"}`}
                    aria-hidden="true"
                  />
                  <span className="calendar-select-name">{calendar.name}</span>
                  <span className="calendar-select-role">{calendar.role}</span>
                </button>
              ))
            ) : (
              <p className="calendar-select-empty">No calendars found.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
