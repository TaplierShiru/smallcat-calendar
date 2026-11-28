# Frontend

React 19 + TypeScript single-page app built with Vite. Talks to the FastAPI backend
through `/api`; in development Vite proxies to the backend container, in production
nginx does.

Run it from the repository root through Docker Compose. Stack and shared config live in
[`../docker-compose.yml`](../docker-compose.yml), [`../docker-compose.prod.yml`](../docker-compose.prod.yml),
[`../.env.example`](../.env.example), and [`../Makefile`](../Makefile).

```bash
docker compose up --build
```

- App: http://localhost:5173
- Vite hot reload is enabled; source edits apply immediately.

## Layout

```
frontend/
├── src/App.tsx            # Auth gate: session check, login, base shell
├── src/components/
│   ├── AppShell.tsx       # App frame; passes user and logout to the calendar
│   ├── LoginPage.tsx      # Login and registration forms
│   ├── CalendarPage.tsx   # Calendar state, API loading, CRUD orchestration
│   ├── CalendarHeader.tsx # View switching and date navigation
│   ├── MiniCalendar.tsx   # Month picker, today and browsed-range highlights
│   ├── SettingsModal.tsx  # Profile, preferences, and calendar management tabs
│   ├── CalendarManager.tsx # Calendar, member, and invitation management
│   ├── MonthView.tsx      # Month grid and chips
│   ├── TimeGridView.tsx   # Week/day grid, timed blocks, all-day row
│   └── EventModal.tsx     # Create/edit event form and attachments
├── src/lib/api.ts         # Typed API client with cookie credentials
├── src/lib/events.ts      # Date coverage, segments, rescheduling helpers
├── src/lib/               # Date, layout, and color helpers
├── src/types.ts           # User, calendar, event, and view types
├── src/index.css          # Application styles
├── vite.config.ts         # Dev server + /api proxy
├── nginx.conf             # Production static server + API proxy
├── Dockerfile.dev         # Vite dev server
└── Dockerfile.prod        # Build + nginx image
```

## Behavior

- **Login and session restore** via `GET /api/auth/me` with HttpOnly cookies. The login
  form accepts email or username. The sign-up form is still shown, but the backend rejects
  registration while sign-ups are disabled (see the backend README).
- **Month, week, and day views**, Monday-first weeks, previous/next/today navigation.
  The last used view is saved on the user account and restored on the next visit.
- **Calendar visibility**: toggling calendars in the left column chooses which events
  are shown. The selection is saved on the user account, so it is still applied after
  signing out, reloading, or using another browser. It falls back to the first editable
  calendar until the user has picked one. The grid stays visible even with no events or
  no selected calendar; it shows the normal empty-state hint instead of disappearing.
- **Mini calendar** in the left column with independent month navigation, today and
  browsed-range highlights, and the active calendar name below it.
- **Events**: create, edit, delete; all-day and multi-day events; colors, notes, and
  attachments (10 MB limit by default). Removing an attachment only deletes it after
  Save changes.
- **Event search** in the calendar header, across all accessible calendars by default;
  expandable filters choose selected or individual calendars and an optional date range.
  Results show the event creator's email, remain below the search field, and refresh every
  two seconds while the search is active.
- **Recurring events**: daily, weekly, monthly, or yearly, with an optional end date.
  Occurrences are expanded in the visible range. Dragging or deleting one asks whether to
  affect all occurrences, this and later, or only that occurrence.
- **Browser reminders** 30 minutes before timed events (all-day events at 08:30)
  while the app is open. Notification permission is requested on first load.
- **Drag-and-drop rescheduling** with native HTML5 drag events and a dashed preview of
  the landing day or time slot; multi-day events keep their duration. Editing an event
  from the modal still applies to the whole series.
- **Profile, preferences, and calendar management** from the panel opened by clicking the
  user chip:
  - profile display name, time zone, and account info; the time-zone picker is
    searchable by city, region, or GMT offset, groups fixed GMT offsets above regions,
    and shows each zone's current shift,
  - profile avatar upload, replacement, and removal (PNG, JPEG, GIF, WebP, or AVIF up
    to 10 MB); the avatar also appears in the user chip,
  - password change with current-password verification; other sessions are signed out,
  - default view (also saved on the account) and browser-notification status/test,
  - calendar switching, create/rename/delete, members, and invitations.
- Until the user picks calendars, the calendar uses the first editable calendar for the
  signed-in user.
- **Profile time zone** drives the calendar. Timed events are stored in UTC by the
  backend and converted to the profile zone for month, week, and day views, the today
  and now markers, range navigation, and browser reminders. The zone label appears at
  the end of the time gutter.
- **Action feedback** appears as dismissible toasts above the app: green success
  notifications for completed actions and red errors for failures.
- **Notifications bell** in the calendar header collects pending calendar
  invitations addressed to the signed-in user's email. The bell is grayed out
  with a "No notifications" empty state when there is nothing pending; opening
  it lists invitations with Accept/Decline buttons and a "Clear all" action
  (declines every pending invitation). Accepting reloads the calendar list so
  the shared calendar appears immediately. The list refreshes on page load and
  after each action, not live.
- **Background refresh**: calendars and events re-fetch silently every 5
  seconds, so changes made by other users (event times and dates, calendar
  names, colors, and your role or membership) appear without reloading the
  page. Selected calendars, the active calendar, and the current view are
  preserved, no loading spinner or reordering animation runs, and a hidden tab
  skips polling until it is visible again.

Not implemented yet: email delivery of invitations (acceptance happens in-app
through the notifications bell), touch dragging, email/push reminders, and
reminder settings.

## API proxy

Vite proxies `/api/*` to `http://backend:8000` (`VITE_API_PROXY_TARGET`), so the browser
only talks to port 5173. Requests stay same-origin and the session cookie flows without
CORS. The production nginx image proxies `/api` the same way and serves the built SPA.

`VITE_API_BASE_URL` can be set at build time when the API lives on another origin. It is
empty by default, which uses the same origin and the `/api` proxy.

## Commands

```bash
# Type-check + production build
docker compose run --rm frontend npm run build

# Add a dependency, then restart the dev server
docker compose exec frontend npm install <package>
docker compose restart frontend
```

Compose runs the dev container as your host user (`DEV_UID` / `DEV_GID`), so
`package-lock.json` and `node_modules` stay yours.
