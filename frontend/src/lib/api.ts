import type {
  Attachment,
  Calendar,
  CalendarEvent,
  CalendarInvitation,
  CalendarInvitationCreated,
  CalendarMember,
  CalendarNotePayload,
  CalendarNotePosition,
  CalendarNoteRecord,
  CalendarNoteUpdatePayload,
  CalendarNoteVisibility,
  CalendarPayload,
  CalendarRole,
  CalendarView,
  EventPayload,
  InvitationNotice,
  LoginRequest,
  MemberRole,
  RegisterRequest,
  User,
} from "../types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    credentials: "include",
    ...init,
  });

  if (!response.ok) {
    throw new ApiError(await readErrorMessage(response), response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();

    if (body && typeof body === "object" && "detail" in body) {
      const detail = (body as { detail: unknown }).detail;

      if (typeof detail === "string") {
        return detail;
      }

      if (Array.isArray(detail)) {
        const messages = detail
          .map((item) =>
            item && typeof item === "object" && "msg" in item ? String(item.msg) : "",
          )
          .filter(Boolean);

        if (messages.length > 0) {
          return messages.join("; ");
        }
      }
    }
  } catch {
    // The server may return an empty or non-JSON body.
  }

  return `Request failed (${response.status})`;
}

function jsonRequest(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export const api = {
  listCalendars: (role?: CalendarRole) =>
    request<Calendar[]>(
      role ? `/api/calendars?role=${encodeURIComponent(role)}` : "/api/calendars",
    ),

  createCalendar: (payload: CalendarPayload) =>
    request<Calendar>("/api/calendars", jsonRequest("POST", payload)),

  updateCalendar: (id: string, payload: CalendarPayload) =>
    request<Calendar>(`/api/calendars/${id}`, jsonRequest("PUT", payload)),

  deleteCalendar: (id: string) =>
    request<void>(`/api/calendars/${id}`, { method: "DELETE" }),

  listMembers: (calendarId: string) =>
    request<CalendarMember[]>(`/api/calendars/${calendarId}/members`),

  updateMember: (calendarId: string, userId: string, role: MemberRole) =>
    request<CalendarMember>(
      `/api/calendars/${calendarId}/members/${userId}`,
      jsonRequest("PUT", { role }),
    ),

  removeMember: (calendarId: string, userId: string) =>
    request<void>(`/api/calendars/${calendarId}/members/${userId}`, {
      method: "DELETE",
    }),

  listInvitations: (calendarId: string) =>
    request<CalendarInvitation[]>(`/api/calendars/${calendarId}/invitations`),

  createInvitation: (
    calendarId: string,
    payload: { email: string; role: MemberRole },
  ) =>
    request<CalendarInvitationCreated>(
      `/api/calendars/${calendarId}/invitations`,
      jsonRequest("POST", payload),
    ),

  revokeInvitation: (calendarId: string, invitationId: string) =>
    request<void>(`/api/calendars/${calendarId}/invitations/${invitationId}`, {
      method: "DELETE",
    }),

  listMyInvitations: () => request<InvitationNotice[]>("/api/invitations"),

  acceptInvitation: (id: string) =>
    request<Calendar>(`/api/invitations/${id}/accept`, { method: "POST" }),

  declineInvitation: (id: string) =>
    request<void>(`/api/invitations/${id}/decline`, { method: "POST" }),

  listEvents: (calendarId?: string) =>
    request<CalendarEvent[]>(
      calendarId
        ? `/api/events?calendar_id=${encodeURIComponent(calendarId)}`
        : "/api/events",
    ),

  listNotes: (
    weekStart?: string,
    filters?: { start?: string; end?: string },
  ) => {
    const params = new URLSearchParams();
    if (weekStart) {
      params.set("week_start", weekStart);
    }
    if (filters?.start) {
      params.set("start", filters.start);
    }
    if (filters?.end) {
      params.set("end", filters.end);
    }
    const query = params.toString();
    return request<CalendarNoteRecord[]>(`/api/notes${query ? `?${query}` : ""}`);
  },

  createNote: (payload: CalendarNotePayload) =>
    request<CalendarNoteRecord>("/api/notes", jsonRequest("POST", payload)),

  updateNote: (id: string, payload: CalendarNoteUpdatePayload) =>
    request<CalendarNoteRecord>(`/api/notes/${id}`, jsonRequest("PUT", payload)),

  updateNotePosition: (id: string, payload: Partial<CalendarNotePosition>) =>
    request<CalendarNoteRecord>(
      `/api/notes/${id}/position`,
      jsonRequest("PATCH", payload),
    ),

  setNoteHidden: (id: string, payload: CalendarNoteVisibility) =>
    request<CalendarNoteRecord>(
      `/api/notes/${id}/hidden`,
      jsonRequest("PATCH", payload),
    ),

  uploadNoteAttachment: (noteId: string, file: File) => {
    const body = new FormData();
    body.append("file", file);

    return request<Attachment>(`/api/notes/${noteId}/attachments`, {
      method: "POST",
      body,
    });
  },

  deleteNote: (id: string) =>
    request<void>(`/api/notes/${id}`, { method: "DELETE" }),

  createEvent: (payload: EventPayload) =>
    request<CalendarEvent>("/api/events", jsonRequest("POST", payload)),

  updateEvent: (id: string, payload: EventPayload) =>
    request<CalendarEvent>(`/api/events/${id}`, jsonRequest("PUT", payload)),

  deleteEvent: (id: string) => request<void>(`/api/events/${id}`, { method: "DELETE" }),

  uploadAttachment: (eventId: string, file: File) => {
    const body = new FormData();
    body.append("file", file);

    return request<Attachment>(`/api/events/${eventId}/attachments`, {
      method: "POST",
      body,
    });
  },

  deleteAttachment: (id: string) =>
    request<void>(`/api/attachments/${id}`, { method: "DELETE" }),

  attachmentUrl: (id: string) => `${API_BASE}/api/attachments/${id}/download`,

  avatarUrl: (path: string) => `${API_BASE}${path}`,
};


export async function login(payload: LoginRequest): Promise<User> {
  return request<User>("/api/auth/login", jsonRequest("POST", payload));
}

export async function register(payload: RegisterRequest): Promise<User> {
  return request<User>("/api/auth/register", jsonRequest("POST", payload));
}

export async function getMe(): Promise<User> {
  return request<User>("/api/auth/me");
}

export async function updateMe(
  displayName: string | null,
  timeZone: string,
): Promise<User> {
  return request<User>(
    "/api/auth/me",
    jsonRequest("PATCH", { display_name: displayName, time_zone: timeZone }),
  );
}

/** Persist the calendar view and/or the visible calendars on the user account. */
export async function updateCalendarPreferences(payload: {
  calendar_view?: CalendarView;
  visible_calendar_ids?: string[];
}): Promise<User> {
  return request<User>("/api/auth/me", jsonRequest("PATCH", payload));
}

export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  return request<void>(
    "/api/auth/password",
    jsonRequest("POST", {
      current_password: currentPassword,
      new_password: newPassword,
    }),
  );
}

export async function uploadAvatar(file: File): Promise<User> {
  const body = new FormData();
  body.append("file", file);

  return request<User>("/api/users/me/avatar", { method: "POST", body });
}

export async function deleteAvatar(): Promise<void> {
  return request<void>("/api/users/me/avatar", { method: "DELETE" });
}

export async function logout(): Promise<void> {
  return request<void>("/api/auth/logout", { method: "POST" });
}
