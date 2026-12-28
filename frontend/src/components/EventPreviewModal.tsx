import { useEffect, useState } from "react";

import { api } from "../lib/api";
import { fromDateKey } from "../lib/date";
import { formatEventTimeRange } from "../lib/events";
import { notify } from "../lib/notifications";
import { useAnchoredPopover } from "../lib/popover";
import type { Calendar, CalendarEvent, DeleteScope } from "../types";
import { DeleteEventDialog } from "./DeleteEventDialog";
import { DuplicateIcon, PencilIcon, TrashIcon } from "./NoteIcons";

interface EventPreviewModalProps {
  /** The occurrence that was clicked; for recurring events this carries series_id. */
  event: CalendarEvent;
  /** The event element the popover should point at. */
  anchor: HTMLElement;
  calendar: Calendar | undefined;
  onClose: () => void;
  onEdit: () => void;
  onDuplicate: () => Promise<void>;
  onDelete: (scope: DeleteScope) => Promise<void>;
}

export function EventPreviewModal({
  event,
  anchor,
  calendar,
  onClose,
  onEdit,
  onDuplicate,
  onDelete,
}: EventPreviewModalProps) {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isDuplicating, setIsDuplicating] = useState(false);
  const { popoverRef, position, popoverStyle, arrowStyle } =
    useAnchoredPopover(anchor);
  const isReadOnly = calendar?.role === "viewer";
  const timeLabel = formatEventTimeRange(event);

  useEffect(() => {
    const handleKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== "Escape" || isDeleting || isDuplicating) {
        return;
      }

      if (deleteOpen) {
        setDeleteOpen(false);
      } else {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [deleteOpen, isDeleting, isDuplicating, onClose]);

  useEffect(() => {
    if (deleteOpen) {
      return;
    }

    const handlePointerDown = (pointerEvent: PointerEvent) => {
      const target = pointerEvent.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (popoverRef.current?.contains(target) || anchor.contains(target)) {
        return;
      }
      onClose();
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [anchor, deleteOpen, onClose]);

  useEffect(() => {
    const handleDragStart = (dragEvent: DragEvent) => {
      const target = dragEvent.target;
      if (target instanceof Node && anchor.contains(target)) {
        onClose();
      }
    };

    document.addEventListener("dragstart", handleDragStart);
    return () => document.removeEventListener("dragstart", handleDragStart);
  }, [anchor, onClose]);

  const handleDuplicate = async () => {
    setIsDuplicating(true);

    try {
      await onDuplicate();
    } catch (duplicateError) {
      notify.error(
        duplicateError instanceof Error
          ? duplicateError.message
          : "Could not duplicate the event.",
      );
      setIsDuplicating(false);
    }
  };

  const handleDelete = async (scope: DeleteScope) => {
    setIsDeleting(true);

    try {
      await onDelete(scope);
    } catch (deleteError) {
      setDeleteOpen(false);
      notify.error(
        deleteError instanceof Error ? deleteError.message : "Could not delete the event.",
      );
      setIsDeleting(false);
    }
  };


  return (
    <>
      <div
        ref={popoverRef}
        className="event-popover"
        style={popoverStyle}
        data-placement={position?.placement ?? "right"}
        role="dialog"
        aria-labelledby="event-preview-title"
      >
        {position && (
          <span className="event-popover-arrow" style={arrowStyle} aria-hidden="true" />
        )}
        <div className="event-preview event-popover-card">
          <div className="event-preview-head">
            <div className="event-preview-main">
              <h2 className="event-preview-title" id="event-preview-title">
                {event.title}
              </h2>
              <p className="event-preview-meta">
                <span>{formatPreviewDate(event)}</span>
                {timeLabel && <span>· {timeLabel}</span>}
              </p>
              <p className="event-preview-meta">
                <span
                  className={`calendar-dot event-${calendar?.color ?? "blue"}`}
                  aria-hidden="true"
                />
                <span>{calendar?.name}</span>
              </p>
            </div>

            <div className="event-preview-actions">
              <button
                type="button"
                className="icon-btn"
                aria-label="Edit event"
                title={isReadOnly ? "Read-only calendar" : "Edit event"}
                disabled={isReadOnly || isDeleting || isDuplicating}
                onClick={onEdit}
              >
                <PencilIcon />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="Duplicate event"
                title={isReadOnly ? "Read-only calendar" : "Duplicate event"}
                disabled={isReadOnly || isDeleting || isDuplicating}
                onClick={() => void handleDuplicate()}
              >
                <DuplicateIcon />
              </button>
              <button
                type="button"
                className="icon-btn is-danger"
                aria-label="Delete event"
                title={isReadOnly ? "Read-only calendar" : "Delete event"}
                disabled={isReadOnly || isDeleting || isDuplicating}
                onClick={() => setDeleteOpen(true)}
              >
                <TrashIcon />
              </button>
              <button
                type="button"
                className="icon-btn modal-close"
                aria-label="Close"
                title="Close"
                onClick={onClose}
              >
                ×
              </button>
            </div>
          </div>

          {event.attachments.length > 0 && (
            <div className="event-preview-attachments">
              <span className="event-preview-attachments-label">Attachments</span>
              <ul className="attachment-list">
                {event.attachments.map((attachment) => (
                  <li className="attachment-item" key={attachment.id}>
                    <a
                      className="attachment-name"
                      href={api.attachmentUrl(attachment.id)}
                      target="_blank"
                      rel="noreferrer"
                      title={attachment.filename}
                    >
                      {attachment.filename}
                    </a>
                    <span className="attachment-size">
                      {formatFileSize(attachment.size)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {deleteOpen && (
        <DeleteEventDialog
          event={event}
          occurrenceDate={event.series_id ? event.date : undefined}
          isDeleting={isDeleting}
          onCancel={() => setDeleteOpen(false)}
          onConfirm={(scope) => void handleDelete(scope)}
        />
      )}
    </>
  );
}


function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatPreviewDate(event: CalendarEvent): string {
  const start = formatFullDate(event.date);
  return event.end_date === event.date
    ? start
    : `${start} – ${formatFullDate(event.end_date)}`;
}

function formatFullDate(key: string): string {
  return fromDateKey(key).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
