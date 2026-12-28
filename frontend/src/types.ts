export type CalendarView = "day" | "week" | "month";

export type EventColor = "blue" | "teal" | "green" | "purple" | "orange" | "red";

export type EventRecurrence = "none" | "daily" | "weekly" | "monthly" | "yearly";

export type CalendarRole = "owner" | "editor" | "viewer";

export type MemberRole = "editor" | "viewer";

export type InvitationStatus = "pending" | "accepted" | "declined" | "revoked";

export interface LoginRequest {
  /** Email or username. */
  login: string;
  password: string;
}

export interface RegisterRequest {
  username: string;
  email: string;
  password: string;
}

export interface User {
  id: string;
  email: string;
  username: string | null;
  display_name: string | null;
  /** IANA time zone shown next to event times. */
  time_zone: string;
  /** Last day/week/month view the user chose; null until one is saved. */
  calendar_view: CalendarView | null;
  /** Calendars the user chose to show; empty means none chosen yet. */
  visible_calendar_ids: string[];
  avatar_url: string | null;
  is_active: boolean;
  created_at: string;
}

export interface Calendar {
  id: string;
  owner_id: string;
  name: string;
  color: string | null;
  role: CalendarRole;
  created_at: string;
  updated_at: string;
}

export interface CalendarPayload {
  name: string;
  color: string | null;
}

export interface CalendarMember {
  user: User;
  role: MemberRole;
  created_at: string;
}

export interface CalendarInvitation {
  id: string;
  calendar_id: string;
  email: string;
  role: MemberRole;
  status: InvitationStatus;
  expires_at: string;
  created_at: string;
  responded_at: string | null;
  invited_by: User;
}

export interface CalendarInvitationCreated {
  token: string;
}

/** Pending invitation addressed to the signed-in user (notification list). */
export interface InvitationNotice {
  id: string;
  calendar_name: string;
  role: MemberRole;
  expires_at: string;
  invited_by: User;
}

export interface Attachment {
  id: string;
  filename: string;
  content_type: string;
  size: number;
  created_at: string;
}

export interface CalendarEvent {
  id: string;
  calendar_id: string;
  title: string;
  /** Inclusive start date in YYYY-MM-DD format. */
  date: string;
  /** Inclusive end date in YYYY-MM-DD format. */
  end_date: string;
  /** Start time in HH:MM; null for all-day events. */
  start: string | null;
  /** End time in HH:MM; null for all-day events. */
  end: string | null;
  all_day: boolean;
  color: EventColor;
  recurrence: EventRecurrence;
  /** Last date an occurrence may start; null repeats indefinitely. */
  recurrence_until: string | null;
  /** Occurrence start dates that were detached from the series. */
  recurrence_exdates: string[];
  notes: string | null;
  attachments: Attachment[];
  created_by_email: string | null;
  /** Original event id for an expanded occurrence. */
  series_id?: string;
  /** Start date of an expanded occurrence. */
  occurrence_date?: string;
}

/** A note saved on one calendar's Monday-first week canvas. */
export interface CalendarNote {
  id: string;
  calendar_id: string;
  week_start: string;
  title: string;
  notes: string;
  color: CalendarNoteColor;
  x: number;
  y: number;
  width: number;
  height: number;
  hidden: boolean;
  attachments: Attachment[];
  created_at: string;
}

export type CalendarNoteColor = "yellow" | "blue" | "green" | "pink" | "purple";

export type CalendarNoteRecord = CalendarNote;

export type CalendarNotePayload = Omit<
  CalendarNoteRecord,
  "id" | "attachments" | "created_at" | "hidden"
>;

export type CalendarNoteUpdatePayload = Pick<
  CalendarNoteRecord,
  "title" | "notes" | "calendar_id" | "color"
>;

export type CalendarNotePosition = Pick<
  CalendarNoteRecord,
  "x" | "y" | "width" | "height"
>;

export type CalendarNoteVisibility = Pick<CalendarNoteRecord, "hidden">;

export type CalendarNoteDraft = Pick<
  CalendarNote,
  "title" | "notes" | "calendar_id" | "color"
>;

/** Fields the client sends when creating or updating an event. */
export interface EventDraft {
  title: string;
  date: string;
  end_date: string;
  start: string | null;
  end: string | null;
  all_day: boolean;
  color: EventColor;
  recurrence: EventRecurrence;
  recurrence_until: string | null;
  recurrence_exdates: string[];
  notes?: string;
}

/** Fields sent to the API when writing an event. */
export interface EventPayload extends EventDraft {
  calendar_id: string;
}

/** The subset of an event that changes when it is rescheduled. */
export interface EventSchedule {
  date: string;
  end_date: string;
  start: string | null;
  end: string | null;
}

export type DeleteScope = "all" | "future" | "single";

export type EditorState =
  | { mode: "create"; date: string; start: string; end: string; allDay?: boolean }
  | { mode: "edit"; event: CalendarEvent; occurrenceDate?: string };

/** Initial state for the quick-create popover opened by clicking a calendar slot. */
export interface EventCreateDraft {
  calendar_id: string;
  date: string;
  start: string;
  end: string;
  all_day: boolean;
  anchor_x: number;
  anchor_y: number;
}

/** Live values of the quick-create form, used to preview the draft event on the grid. */
export interface EventCreatePreview {
  title: string;
  date: string;
  start: string;
  end: string;
  all_day: boolean;
  color: EventColor;
}
