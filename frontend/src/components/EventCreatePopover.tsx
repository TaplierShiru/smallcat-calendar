import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { EVENT_COLORS } from "../lib/colors";
import { notify } from "../lib/notifications";
import { useAnchoredPopover } from "../lib/popover";
import { CalendarSelect } from "./CalendarSelect";
import type {
  Calendar,
  EventColor,
  EventCreateDraft,
  EventCreatePreview,
  EventDraft,
} from "../types";

interface EventCreatePopoverProps {
  draft: EventCreateDraft;
  preview: EventCreatePreview | null;
  calendars: Calendar[];
  isDragging: boolean;
  onClose: () => void;
  onCalendarChange: (calendarId: string) => void;
  onPreviewChange: (preview: EventCreatePreview) => void;
  onSave: (draft: EventDraft & { calendar_id: string }) => Promise<void>;
}

export function EventCreatePopover({
  draft,
  preview,
  calendars,
  isDragging,
  onClose,
  onCalendarChange,
  onPreviewChange,
  onSave,
}: EventCreatePopoverProps) {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(draft.date);
  const [start, setStart] = useState(draft.start);
  const [end, setEnd] = useState(draft.end);
  const [allDay, setAllDay] = useState(draft.all_day);
  const [color, setColor] = useState<EventColor>("green");
  const [notes, setNotes] = useState("");
  const [showNotes, setShowNotes] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showWarning, setShowWarning] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const initialCalendarId = useRef(draft.calendar_id);
  const editableCalendars = calendars.filter((calendar) => calendar.role !== "viewer");
  const selectedCalendar =
    editableCalendars.find((calendar) => calendar.id === draft.calendar_id) ?? null;

  const anchor = useMemo(
    () => ({
      getBoundingClientRect: () => {
        const draftElement = document.querySelector<HTMLElement>("[data-draft-event]");
        if (draftElement) {
          return draftElement.getBoundingClientRect();
        }
        return new DOMRect(draft.anchor_x, draft.anchor_y, 0, 0);
      },
    }),
    // Re-anchor after the parent renders the draft event at its updated spot.
    [
      draft.anchor_x,
      draft.anchor_y,
      preview?.title,
      preview?.date,
      preview?.start,
      preview?.end,
      preview?.all_day,
    ],
  );
  const { popoverRef, position, popoverStyle, arrowStyle } =
    useAnchoredPopover(anchor);

  const isDirty =
    title.length > 0 ||
    date !== draft.date ||
    start !== draft.start ||
    end !== draft.end ||
    allDay !== draft.all_day ||
    draft.calendar_id !== initialCalendarId.current ||
    color !== "green" ||
    notes.length > 0;

  const requestDismiss = useCallback(() => {
    if (isSaving) {
      return;
    }
    if (isDirty) {
      setShowWarning(true);
    } else {
      onClose();
    }
  }, [isDirty, isSaving, onClose]);

  useEffect(() => {
    onPreviewChange({ title, date, start, end, all_day: allDay, color });
  }, [allDay, color, date, end, onPreviewChange, start, title]);

  // Keep the form fields in sync when the draft event is dragged to a new slot.
  useEffect(() => {
    if (!preview) {
      return;
    }
    setDate(preview.date);
    setStart(preview.start);
    setEnd(preview.end);
    setAllDay(preview.all_day);
  }, [preview?.date, preview?.start, preview?.end, preview?.all_day]);

  // The layer lets pointer events reach the draft event; dismiss on outside clicks
  // and prevent them from creating another event or starting another drag.
  useEffect(() => {
    const isInsidePopoverOrDraft = (target: EventTarget | null) =>
      target instanceof Element &&
      (Boolean(popoverRef.current?.contains(target)) ||
        target.closest("[data-draft-event]") !== null);

    const handleClick = (clickEvent: MouseEvent) => {
      if (isInsidePopoverOrDraft(clickEvent.target)) {
        return;
      }
      clickEvent.preventDefault();
      clickEvent.stopPropagation();
      requestDismiss();
    };

    const handleDragStart = (dragEvent: DragEvent) => {
      if (isInsidePopoverOrDraft(dragEvent.target)) {
        return;
      }
      dragEvent.preventDefault();
      dragEvent.stopPropagation();
      requestDismiss();
    };

    document.addEventListener("click", handleClick, true);
    document.addEventListener("dragstart", handleDragStart, true);
    return () => {
      document.removeEventListener("click", handleClick, true);
      document.removeEventListener("dragstart", handleDragStart, true);
    };
  }, [popoverRef, requestDismiss]);

  useEffect(() => {
    if (!showWarning) {
      titleRef.current?.focus();
    }
  }, [showWarning]);

  useEffect(() => {
    if (showNotes) {
      notesRef.current?.focus();
    }
  }, [showNotes]);

  useEffect(() => {
    const handleKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== "Escape" || isSaving) {
        return;
      }

      if (showWarning) {
        setShowWarning(false);
        return;
      }

      if (isDirty) {
        setShowWarning(true);
      } else {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isDirty, isSaving, onClose, showWarning]);

  const handleSubmit = async (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();
    if (isSaving) {
      return;
    }

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      notify.error("Give your event a title.");
      titleRef.current?.focus();
      return;
    }

    if (!date) {
      notify.error("Choose a date.");
      return;
    }

    if (!allDay) {
      if (!start || !end) {
        notify.error("Add a start and end time.");
        return;
      }
      if (end <= start) {
        notify.error("The end time must be after the start time.");
        return;
      }
    }

    if (!selectedCalendar) {
      notify.error("Choose a calendar.");
      return;
    }

    setIsSaving(true);

    try {
      await onSave({
        calendar_id: selectedCalendar.id,
        title: trimmedTitle,
        date,
        end_date: date,
        start: allDay ? null : start,
        end: allDay ? null : end,
        all_day: allDay,
        color,
        recurrence: "none",
        recurrence_until: null,
        recurrence_exdates: [],
        notes: notes.trim() || undefined,
      });
    } catch (saveError) {
      notify.error(
        saveError instanceof Error ? saveError.message : "Could not create the event.",
      );
      setIsSaving(false);
    }
  };

  return (
    <div className="event-create-layer">
      <div
        ref={popoverRef}
        className={`event-popover${isDragging ? " is-dragging-draft" : ""}`}
        style={popoverStyle}
        data-placement={position?.placement ?? "right"}
        role="dialog"
        aria-modal="true"
        aria-label="Create event"
      >
        {position && (
          <span className="event-popover-arrow" style={arrowStyle} aria-hidden="true" />
        )}
        <div className="event-popover-card">
          {showWarning ? (
            <div className="event-create-warning" role="alert">
              <p className="event-create-warning-title">This event isn’t saved.</p>
              <p className="event-create-warning-text">
                You entered details for a new event. Continue editing it or delete it.
              </p>
              <div className="event-create-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setShowWarning(false)}
                >
                  Edit event
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={onClose}
                >
                  Delete
                </button>
              </div>
            </div>
          ) : (
            <form
              className="event-create-form"
              onSubmit={(submitEvent) => void handleSubmit(submitEvent)}
            >
              <div className="event-create-head">
                <input
                  ref={titleRef}
                  className="event-create-title"
                  type="text"
                  value={title}
                  onChange={(changeEvent) => setTitle(changeEvent.target.value)}
                  placeholder="Add title"
                  aria-label="Event title"
                  disabled={isSaving}
                />
                <button
                  type="button"
                  className="icon-btn modal-close event-create-close"
                  aria-label="Close"
                  title="Close"
                  disabled={isSaving}
                  onClick={requestDismiss}
                >
                  ×
                </button>
              </div>

              <div className="field">
                <span className="field-label" id="event-create-calendar-label">
                  Calendar
                </span>
                <CalendarSelect
                  calendars={editableCalendars}
                  value={draft.calendar_id}
                  onChange={onCalendarChange}
                  labelId="event-create-calendar-label"
                  disabled={isSaving}
                />
              </div>

              <label className="field">
                <span className="field-label">Date</span>
                <input
                  type="date"
                  value={date}
                  onChange={(changeEvent) => setDate(changeEvent.target.value)}
                  disabled={isSaving}
                />
              </label>

              <label className="checkbox-field event-create-allday">
                <input
                  type="checkbox"
                  checked={allDay}
                  onChange={(changeEvent) => setAllDay(changeEvent.target.checked)}
                  disabled={isSaving}
                />
                <span>All day</span>
              </label>

              {!allDay && (
                <div className="field-row">
                  <label className="field">
                    <span className="field-label">Start</span>
                    <input
                      type="time"
                      value={start}
                      onChange={(changeEvent) => setStart(changeEvent.target.value)}
                      disabled={isSaving}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">End</span>
                    <input
                      type="time"
                      value={end}
                      onChange={(changeEvent) => setEnd(changeEvent.target.value)}
                      disabled={isSaving}
                    />
                  </label>
                </div>
              )}

              <div className="field">
                <span className="field-label">Color</span>
                <div className="color-row" role="group" aria-label="Event color">
                  {EVENT_COLORS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`color-swatch${
                        color === option.value ? " is-selected" : ""
                      }`}
                      style={{ background: option.hex }}
                      aria-label={option.label}
                      aria-pressed={color === option.value}
                      disabled={isSaving}
                      onClick={() => setColor(option.value)}
                    />
                  ))}
                </div>
              </div>

              <div className="event-create-description-region">
                <div
                  className={`event-create-description-row${
                    showNotes ? " is-collapsed" : ""
                  }`}
                >
                  <div className="event-create-description-row-inner">
                    <button
                      type="button"
                      className="event-create-description-toggle"
                      disabled={isSaving}
                      onClick={() => setShowNotes(true)}
                    >
                      Add description
                    </button>
                  </div>
                </div>
                <div
                  className={`event-create-description-row${
                    showNotes ? "" : " is-collapsed"
                  }`}
                >
                  <div className="event-create-description-row-inner">
                    <label className="field">
                      <span className="field-label">Description</span>
                      <textarea
                        ref={notesRef}
                        rows={3}
                        value={notes}
                        onChange={(changeEvent) => setNotes(changeEvent.target.value)}
                        placeholder="Optional details"
                        disabled={isSaving}
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="event-create-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={isSaving}
                  onClick={requestDismiss}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={isSaving || !selectedCalendar}
                >
                  {isSaving ? "Saving…" : "Save"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
