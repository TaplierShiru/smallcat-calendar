import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";

import { api } from "../lib/api";
import { notify } from "../lib/notifications";
import { EyeIcon } from "./NoteIcons";
import type {
  Attachment,
  Calendar,
  CalendarNote,
  CalendarNoteColor,
  CalendarNoteDraft,
} from "../types";

interface NoteModalProps {
  note?: CalendarNote;
  calendars: Calendar[];
  defaultCalendarId: string | null;
  onClose: () => void;
  onSave: (
    draft: CalendarNoteDraft,
    removedAttachmentIds: string[],
  ) => Promise<void>;
  onDelete: () => Promise<void>;
  onToggleHidden: () => void;
  onAttachmentsChange: (noteId: string, attachments: Attachment[]) => void;
}

const MAX_ATTACHMENT_MB = 10;
const MAX_ATTACHMENT_BYTES = MAX_ATTACHMENT_MB * 1024 * 1024;

const NOTE_COLORS: { id: CalendarNoteColor; label: string }[] = [
  { id: "green", label: "Green" },
  { id: "yellow", label: "Yellow" },
  { id: "blue", label: "Blue" },
  { id: "pink", label: "Pink" },
  { id: "purple", label: "Purple" },
];

export function NoteModal({
  note,
  calendars,
  defaultCalendarId,
  onClose,
  onSave,
  onDelete,
  onToggleHidden,
  onAttachmentsChange,
}: NoteModalProps) {
  const editableCalendars = calendars.filter((calendar) => calendar.role !== "viewer");
  const canEditNote = editableCalendars.some(
    (calendar) => calendar.id === note?.calendar_id,
  );
  const [calendarId, setCalendarId] = useState(
    note?.calendar_id ?? defaultCalendarId ?? "",
  );
  const [calendarOpen, setCalendarOpen] = useState(false);
  const selectedCalendar = editableCalendars.find(
    (calendar) => calendar.id === calendarId,
  );
  const [title, setTitle] = useState(note?.title ?? "");
  const [notes, setNotes] = useState(note?.notes ?? "");
  const [color, setColor] = useState<CalendarNoteColor>(note?.color ?? "green");
  const [attachments, setAttachments] = useState<Attachment[]>(
    note?.attachments ?? [],
  );
  const [removedAttachments, setRemovedAttachments] = useState<Attachment[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSaving && !isDeleting) {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isDeleting, isSaving, onClose]);

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || !note) {
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      notify.error(
        `“${file.name}” is ${formatFileSize(file.size)}. Maximum file size is ${MAX_ATTACHMENT_MB} MB.`,
      );
      return;
    }

    setIsUploading(true);
    try {
      const uploaded = await api.uploadNoteAttachment(note.id, file);
      const next = [...attachments, ...removedAttachments, uploaded];
      setAttachments([...attachments, uploaded]);
      onAttachmentsChange(note.id, next);
      notify.success(`Attached “${file.name}”.`);
    } catch (error) {
      notify.error(error instanceof Error ? error.message : "Could not upload the file.");
    } finally {
      setIsUploading(false);
    }
  };

  const handleAttachmentDelete = (attachment: Attachment) => {
    if (!note) {
      return;
    }
    setAttachments((current) =>
      current.filter((item) => item.id !== attachment.id),
    );
    setRemovedAttachments((current) => [...current, attachment]);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle || !selectedCalendar) {
      return;
    }

    setIsSaving(true);
    try {
      await onSave(
        {
          title: trimmedTitle,
          notes: notes.trim(),
          calendar_id: selectedCalendar.id,
          color,
        },
        removedAttachments.map((attachment) => attachment.id),
      );
    } catch (error) {
      notify.error(error instanceof Error ? error.message : "Could not save the note.");
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      await onDelete();
    } catch (error) {
      notify.error(error instanceof Error ? error.message : "Could not delete the note.");
      setIsDeleting(false);
    }
  };

  return (
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <form
        className="modal note-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="note-modal-title"
        onSubmit={handleSubmit}
      >
        <div className="modal-header">
          <div>
            <h2 className="modal-title" id="note-modal-title">
              {note ? "Edit note" : "New note"}
            </h2>
            <p className="note-modal-hint">Free-positioned on the Week calendar</p>
          </div>
          <button
            type="button"
            className="icon-btn modal-close"
            aria-label="Close note editor"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className="modal-body">
          <div className="field">
            <label htmlFor="note-title">Title</label>
            <input
              id="note-title"
              autoFocus
              maxLength={120}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Add a title"
            />
          </div>

          <div className="field">
            <span className="field-label" id="note-calendar-label">Calendar</span>
            <div className="calendar-select">
              <button
                type="button"
                className="calendar-select-toggle"
                onClick={() => setCalendarOpen((open) => !open)}
                disabled={editableCalendars.length === 0}
                aria-haspopup="listbox"
                aria-expanded={calendarOpen}
                aria-labelledby="note-calendar-label"
              >
                <span
                  className={`calendar-dot event-${selectedCalendar?.color ?? "blue"}`}
                  aria-hidden="true"
                />
                <span className="calendar-select-name">
                  {selectedCalendar?.name ?? "No editable calendars"}
                </span>
                {selectedCalendar && (
                  <span className="calendar-select-role">
                    {selectedCalendar.role}
                  </span>
                )}
                <span aria-hidden="true">▾</span>
              </button>
              {calendarOpen && (
                <div className="calendar-select-menu" role="listbox">
                  {editableCalendars.map((calendar) => (
                    <button
                      key={calendar.id}
                      type="button"
                      role="option"
                      aria-selected={calendar.id === calendarId}
                      className={`calendar-option${
                        calendar.id === calendarId ? " is-selected" : ""
                      }`}
                      onClick={() => {
                        setCalendarId(calendar.id);
                        setCalendarOpen(false);
                      }}
                    >
                      <span
                        className={`calendar-dot event-${calendar.color ?? "blue"}`}
                        aria-hidden="true"
                      />
                      <span className="calendar-select-name">{calendar.name}</span>
                      <span className="calendar-select-role">{calendar.role}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {editableCalendars.length === 0 && (
              <p className="field-hint">
                You need an owner or editor role on a calendar to save notes.
              </p>
            )}
          </div>

          <div className="field">
            <label htmlFor="note-content">Notes</label>
            <textarea
              id="note-content"
              rows={4}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Optional details"
            />
          </div>

          <div className="field">
            <span className="field-label" id="note-color-label">Color</span>
            <div
              className="note-color-picker"
              role="radiogroup"
              aria-labelledby="note-color-label"
            >
              {NOTE_COLORS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`note-color-option note-color-${item.id}${
                    color === item.id ? " is-selected" : ""
                  }`}
                  role="radio"
                  aria-checked={color === item.id}
                  aria-label={item.label}
                  title={item.label}
                  onClick={() => setColor(item.id)}
                />
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field-label">Attachments</span>
            {note ? (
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
                          disabled={isSaving || isDeleting}
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="field-hint">No files attached yet.</p>
                )}
                <p className="field-hint">Maximum file size: {MAX_ATTACHMENT_MB} MB.</p>
                <label className={`attach-button${isUploading ? " is-busy" : ""}`}>
                  <input
                    type="file"
                    onChange={(event) => void handleFileUpload(event)}
                    disabled={isUploading || isSaving || isDeleting}
                  />
                  {isUploading ? "Uploading…" : "Attach file"}
                </label>
                {removedAttachments.length > 0 && (
                  <p className="field-hint">Removed files will be deleted when you save.</p>
                )}
              </>
            ) : (
              <p className="field-hint">Save the note first to attach files.</p>
            )}
          </div>
        </div>
        <div className="modal-footer">
          {note && (
            <button
              type="button"
              className="btn btn-danger note-delete"
              onClick={() => {
                if (!isDeleting && window.confirm("Delete this note?")) {
                  void handleDelete();
                }
              }}
              disabled={isSaving || isDeleting}
            >
              {isDeleting ? "Deleting…" : "Delete"}
            </button>
          )}
          {note && (
            <button
              type="button"
              className={`btn btn-ghost note-hide-btn${note.hidden ? " is-hidden" : ""}`}
              disabled={!canEditNote || isSaving || isDeleting}
              onClick={onToggleHidden}
            >
              <EyeIcon hidden={note.hidden} />
              <span
                className="note-hide-label"
                key={note.hidden ? "show" : "hide"}
              >
                {note.hidden ? "Show" : "Hide"}
              </span>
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
            disabled={!title.trim() || !selectedCalendar || isSaving || isDeleting || isUploading}
          >
            {isSaving ? "Saving…" : "Save note"}
          </button>
        </div>
      </form>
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
