import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";

import { api } from "../lib/api";
import { EVENT_COLORS } from "../lib/colors";
import { notify } from "../lib/notifications";
import type {
  Attachment,
  Calendar,
  DeleteScope,
  EditorState,
  EventColor,
  EventDraft,
  EventRecurrence,
} from "../types";
import { CalendarSelect } from "./CalendarSelect";
import { DeleteEventDialog } from "./DeleteEventDialog";

interface EventModalProps {
  editor: EditorState;
  calendars: Calendar[];
  defaultCalendarId: string | null;
  onClose: () => void;
  onSave: (
    draft: EventDraft & { calendar_id: string },
    removedAttachmentIds: string[],
  ) => Promise<void>;
  onDelete: (id: string, scope?: DeleteScope, occurrenceDate?: string) => Promise<void>;
  onAttachmentsChange: (eventId: string, attachments: Attachment[]) => void;
}

/** Matches the backend's default CALENDAR_MAX_UPLOAD_BYTES. */
const MAX_ATTACHMENT_MB = 10;
const MAX_ATTACHMENT_BYTES = MAX_ATTACHMENT_MB * 1024 * 1024;

export function EventModal({
  editor,
  calendars,
  defaultCalendarId,
  onClose,
  onSave,
  onDelete,
  onAttachmentsChange,
}: EventModalProps) {
  const existing = editor.mode === "edit" ? editor.event : null;
  const defaults = editor.mode === "create" ? editor : null;
  const occurrenceDate = editor.mode === "edit" ? editor.occurrenceDate : undefined;

  // Only owner/editor calendars accept new or edited events.
  const editableCalendars = calendars.filter((calendar) => calendar.role !== "viewer");
  const [calendarId, setCalendarId] = useState<string | null>(
    defaultCalendarId,
  );
  const canSaveEvent = calendarId !== null;

  const [title, setTitle] = useState(existing?.title ?? "");
  const [date, setDate] = useState(existing?.date ?? defaults?.date ?? "");
  const [endDate, setEndDate] = useState(
    existing?.end_date ?? defaults?.date ?? "",
  );
  const [start, setStart] = useState(existing?.start ?? defaults?.start ?? "09:00");
  const [end, setEnd] = useState(existing?.end ?? defaults?.end ?? "10:00");
  const [allDay, setAllDay] = useState(
    existing?.all_day ?? defaults?.allDay ?? false,
  );
  const [color, setColor] = useState<EventColor>(existing?.color ?? "green");
  const [recurrence, setRecurrence] = useState<EventRecurrence>(
    existing?.recurrence ?? "none",
  );
  const [recurrenceUntil, setRecurrenceUntil] = useState(
    existing?.recurrence_until ?? "",
  );
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [attachments, setAttachments] = useState<Attachment[]>(existing?.attachments ?? []);

  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteScopesOpen, setDeleteScopesOpen] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [removedAttachments, setRemovedAttachments] = useState<Attachment[]>([]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isDeleting) {
        return;
      }

      if (deleteScopesOpen) {
        setDeleteScopesOpen(false);
      } else {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [deleteScopesOpen, isDeleting, onClose]);

  const handleSubmit = async (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      notify.error("Give your event a title.");
      return;
    }

    if (endDate < date) {
      notify.error("The end date can’t be before the start date.");
      return;
    }

    if (!allDay && endDate === date && end <= start) {
      notify.error("The end time must be after the start time.");
      return;
    }

    if (recurrenceUntil && recurrenceUntil < date) {
      notify.error("The repeat end date can’t be before the start date.");
      return;
    }

    if (!calendarId) {
      notify.error("You cannot edit events in any of your calendars.");
      return;
    }

    setIsSaving(true);

    try {
      await onSave({
        calendar_id: calendarId,
        title: trimmedTitle,
        date,
        end_date: endDate,
        start: allDay ? null : start,
        end: allDay ? null : end,
        all_day: allDay,
        color,
        recurrence,
        recurrence_until: recurrence !== "none" && recurrenceUntil ? recurrenceUntil : null,
        recurrence_exdates: existing?.recurrence_exdates ?? [],
        notes: notes.trim() || undefined,
      }, removedAttachments.map((attachment) => attachment.id));
    } catch (saveError) {
      notify.error(
        saveError instanceof Error ? saveError.message : "Could not save the event.",
      );
      setIsSaving(false);
    }
  };

  const handleDelete = async (scope: DeleteScope) => {
    if (!existing) {
      return;
    }

    setIsDeleting(true);

    try {
      await onDelete(
        existing.id,
        existing.recurrence === "none" ? "all" : scope,
        occurrenceDate,
      );
    } catch (deleteError) {
      setDeleteScopesOpen(false);
      notify.error(
        deleteError instanceof Error ? deleteError.message : "Could not delete the event.",
      );
      setIsDeleting(false);
    }
  };

  const openDeleteDialog = () => {
    setDeleteScopesOpen(true);
  };

  const handleFileUpload = async (changeEvent: ChangeEvent<HTMLInputElement>) => {
    const file = changeEvent.target.files?.[0];
    changeEvent.target.value = "";

    if (!file || !existing) {
      return;
    }

    if (file.size > MAX_ATTACHMENT_BYTES) {
      notify.error(
        `“${file.name}” is ${formatFileSize(file.size)}. Maximum size is ${MAX_ATTACHMENT_MB} MB.`,
      );
      return;
    }

    setIsUploading(true);

    try {
      const uploaded = await api.uploadAttachment(existing.id, file);
      const next = [...attachments, ...removedAttachments, uploaded];
      setAttachments([...attachments, uploaded]);
      onAttachmentsChange(existing.id, next);
      notify.success(`Attached “${file.name}”.`);
    } catch (uploadError) {
      notify.error(
        uploadError instanceof Error ? uploadError.message : "Could not upload the file.",
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleAttachmentDelete = (attachment: Attachment) => {
    if (!existing) {
      return;
    }

    setAttachments((current) => current.filter((item) => item.id !== attachment.id));
    setRemovedAttachments((current) => [...current, attachment]);
  };

  return (
    <div
      className="modal-overlay"
      onMouseDown={(mouseEvent) => {
        if (mouseEvent.target === mouseEvent.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-modal-title"
      >
        <div className="modal-header">
          <h2 className="modal-title" id="event-modal-title">
            {existing ? "Edit event" : "New event"}
          </h2>
          <button type="button" className="icon-btn modal-close" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="field">
              <label htmlFor="event-title">Title</label>
              <input
                id="event-title"
                value={title}
                onChange={(changeEvent) => setTitle(changeEvent.target.value)}
                placeholder="Add a title"
                maxLength={120}
                autoFocus
              />
            </div>

            <div className="field">
              <span className="field-label" id="event-calendar-label">
                Calendar
              </span>
              <CalendarSelect
                calendars={editableCalendars}
                value={calendarId}
                onChange={setCalendarId}
                labelId="event-calendar-label"
              />
              {editableCalendars.length === 0 && (
                <p className="field-hint">
                  You need an owner or editor role on a calendar to save events.
                </p>
              )}
            </div>

            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={allDay}
                onChange={(changeEvent) => setAllDay(changeEvent.target.checked)}
              />
              <span>All-day event</span>
            </label>

            <div className="field-row">
              <div className="field">
                <label htmlFor="event-date">Starts</label>
                <input
                  id="event-date"
                  type="date"
                  value={date}
                  onChange={(changeEvent) => {
                    const nextDate = changeEvent.target.value;
                    setDate(nextDate);
                    if (endDate < nextDate) {
                      setEndDate(nextDate);
                    }
                    if (recurrenceUntil && recurrenceUntil < nextDate) {
                      setRecurrenceUntil(nextDate);
                    }
                  }}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="event-end-date">Ends</label>
                <input
                  id="event-end-date"
                  type="date"
                  min={date}
                  value={endDate}
                  onChange={(changeEvent) => setEndDate(changeEvent.target.value)}
                  required
                />
              </div>
            </div>

            {!allDay && (
              <div className="field-row">
                <div className="field">
                  <label htmlFor="event-start">Start time</label>
                  <input
                    id="event-start"
                    type="time"
                    value={start}
                    onChange={(changeEvent) => setStart(changeEvent.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="event-end">End time</label>
                  <input
                    id="event-end"
                    type="time"
                    value={end}
                    onChange={(changeEvent) => setEnd(changeEvent.target.value)}
                    required
                  />
                </div>
              </div>
            )}

            <div className="field-row">
              <div className="field">
                <label htmlFor="event-recurrence">Repeats</label>
                <select
                  id="event-recurrence"
                  value={recurrence}
                  onChange={(changeEvent) =>
                    setRecurrence(changeEvent.target.value as EventRecurrence)
                  }
                >
                  <option value="none">Does not repeat</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="event-recurrence-until">Repeat until</label>
                <input
                  id="event-recurrence-until"
                  type="date"
                  min={date}
                  value={recurrenceUntil}
                  onChange={(changeEvent) => setRecurrenceUntil(changeEvent.target.value)}
                  disabled={recurrence === "none"}
                />
              </div>
            </div>

            {recurrence !== "none" && (
              <p className="field-hint">
                Leave “Repeat until” empty to repeat indefinitely. Changes apply to every
                occurrence.
              </p>
            )}

            <div className="field">
              <span className="field-label">Color</span>
              <div className="color-row" role="group" aria-label="Event color">
                {EVENT_COLORS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`color-swatch${color === option.value ? " is-selected" : ""}`}
                    style={{ background: option.hex }}
                    aria-label={option.label}
                    aria-pressed={color === option.value}
                    onClick={() => setColor(option.value)}
                  />
                ))}
              </div>
            </div>

            <div className="field">
              <label htmlFor="event-notes">Notes</label>
              <textarea
                id="event-notes"
                rows={3}
                value={notes}
                onChange={(changeEvent) => setNotes(changeEvent.target.value)}
                placeholder="Optional details"
              />
            </div>

            <div className="field">
              <span className="field-label">Attachments</span>

              {existing ? (
                <>
                  {attachments.length > 0 ? (
                    <ul className="attachment-list">
                      {attachments.map((attachment) => (
                        <li className="attachment-item" key={attachment.id}>
                          <a
                            className="attachment-name"
                            href={api.attachmentUrl(attachment.id)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {attachment.filename}
                          </a>
                          <span className="attachment-size">
                            {formatFileSize(attachment.size)}
                          </span>
                          <button
                            type="button"
                            className="attachment-remove"
                            aria-label={`Remove ${attachment.filename}`}
                            onClick={() => handleAttachmentDelete(attachment)}
                          >
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="field-hint">No files attached yet.</p>
                  )}

                  <p className="field-hint">
                    Maximum file size: {MAX_ATTACHMENT_MB} MB.
                  </p>

                  <label className={`attach-button${isUploading ? " is-busy" : ""}`}>
                    <input
                      type="file"
                      onChange={(changeEvent) => void handleFileUpload(changeEvent)}
                      disabled={isUploading}
                    />
                    {isUploading ? "Uploading…" : "Attach file"}
                  </label>

                  {removedAttachments.length > 0 && (
                    <p className="field-hint">
                      Removed files will be deleted when you save.
                    </p>
                  )}
                </>
              ) : (
                <p className="field-hint">Save the event first to attach files.</p>
              )}
            </div>
          </div>

          <div className="modal-footer">
            {existing && (
              <button
                type="button"
                className="btn btn-delete"
                onClick={openDeleteDialog}
                disabled={isSaving || isDeleting}
              >
                {isDeleting ? "Deleting…" : "Delete"}
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onClose}
              disabled={isSaving || isDeleting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!canSaveEvent || isSaving || isDeleting}
            >
              {isSaving ? "Saving…" : existing ? "Save changes" : "Create event"}
            </button>
          </div>
        </form>
      </div>

      {deleteScopesOpen && existing && (
        <DeleteEventDialog
          event={existing}
          occurrenceDate={occurrenceDate}
          isDeleting={isDeleting}
          onCancel={() => setDeleteScopesOpen(false)}
          onConfirm={(scope) => void handleDelete(scope)}
        />
      )}
    </div>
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
