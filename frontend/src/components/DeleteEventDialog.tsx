import { useState } from "react";

import { fromDateKey } from "../lib/date";
import { RECURRENCE_LABELS } from "../lib/events";
import type { CalendarEvent, DeleteScope } from "../types";

interface DeleteEventDialogProps {
  event: CalendarEvent;
  /** Start date of the occurrence being deleted, for recurring events. */
  occurrenceDate?: string;
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: (scope: DeleteScope) => void;
}

export function DeleteEventDialog({
  event,
  occurrenceDate,
  isDeleting,
  onCancel,
  onConfirm,
}: DeleteEventDialogProps) {
  const [deleteScope, setDeleteScope] = useState<DeleteScope>("all");

  return (
    <div
      className="modal-overlay"
      onMouseDown={(mouseEvent) => {
        if (!isDeleting && mouseEvent.target === mouseEvent.currentTarget) {
          onCancel();
        }
      }}
    >
      <div
        className="modal confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-modal-title"
      >
        <div className="confirm-dialog-head">
          <span className="confirm-dialog-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
              <path d="M9 3h6l1 2h4v2H4V5h4l1-2ZM6 9h12l-1 12H7L6 9Zm4 2v8h2v-8h-2Zm3 0v8h2v-8h-2Z" />
            </svg>
          </span>
          <div>
            <h2 className="modal-title" id="delete-modal-title">
              {event.recurrence === "none"
                ? "Delete this event?"
                : "Delete recurring event?"}
            </h2>
            <p className="confirm-dialog-subtitle">
              <span
                className={`confirm-event-dot event-${event.color}`}
                aria-hidden="true"
              />
              <span>{event.title}</span>
              {event.recurrence !== "none" && (
                <span>· {RECURRENCE_LABELS[event.recurrence]}</span>
              )}
              {occurrenceDate && (
                <span>· {formatDateKey(occurrenceDate)}</span>
              )}
            </p>
          </div>
        </div>

        <div className="confirm-dialog-body">
          <p className="confirm-message">
            <strong>This can’t be undone.</strong>{" "}
            {event.recurrence === "none"
              ? "The event and its attachments will be permanently removed."
              : "Choose which occurrences to remove. Attachments on deleted events are gone for good."}
          </p>

          {event.recurrence !== "none" && (
            <div
              className="confirm-options"
              role="radiogroup"
              aria-label="Delete scope"
            >
              <label
                className={`confirm-option${
                  deleteScope === "all" ? " is-selected" : ""
                }`}
              >
                <input
                  type="radio"
                  name="delete-scope"
                  value="all"
                  checked={deleteScope === "all"}
                  onChange={() => setDeleteScope("all")}
                />
                <span>
                  <span className="confirm-option-title">All occurrences</span>
                  <span className="confirm-option-hint">Remove the entire series.</span>
                </span>
              </label>

              <label
                className={`confirm-option${
                  deleteScope === "future" ? " is-selected" : ""
                }`}
              >
                <input
                  type="radio"
                  name="delete-scope"
                  value="future"
                  checked={deleteScope === "future"}
                  onChange={() => setDeleteScope("future")}
                />
                <span>
                  <span className="confirm-option-title">
                    This and later occurrences
                  </span>
                  <span className="confirm-option-hint">
                    Keep earlier occurrences.
                  </span>
                </span>
              </label>

              <label
                className={`confirm-option${
                  deleteScope === "single" ? " is-selected" : ""
                }`}
              >
                <input
                  type="radio"
                  name="delete-scope"
                  value="single"
                  checked={deleteScope === "single"}
                  onChange={() => setDeleteScope("single")}
                />
                <span>
                  <span className="confirm-option-title">Only this occurrence</span>
                  <span className="confirm-option-hint">
                    Keep the rest of the series.
                  </span>
                </span>
              </label>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={isDeleting}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={isDeleting}
            onClick={() => onConfirm(deleteScope)}
          >
            {isDeleting ? "Deleting…" : "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}

function formatDateKey(key: string): string {
  return fromDateKey(key).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}
