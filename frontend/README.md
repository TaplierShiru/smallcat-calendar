# Frontend

React 19 + TypeScript single-page app built with Vite. It calls the FastAPI
backend through `/api`; Vite proxies this path in development and nginx does so
in production.

Run the development stack from the repository root with `make dev` (or
`docker compose up --build`). The app is at http://localhost:5173.

## Layout

```text
frontend/
├── src/
│   ├── App.tsx                 # Session check and app entry
│   ├── main.tsx                # React bootstrap
│   ├── index.css
│   ├── types.ts                # API and UI types
│   ├── vite-env.d.ts
│   ├── components/
│   │   ├── AppShell.tsx
│   │   ├── CalendarHeader.tsx
│   │   ├── CalendarManager.tsx
│   │   ├── CalendarPage.tsx    # Calendar state and API orchestration
│   │   ├── EventModal.tsx
│   │   ├── LoginPage.tsx
│   │   ├── MiniCalendar.tsx
│   │   ├── MonthView.tsx
│   │   ├── NoteIcons.tsx          # Eye and trash icons for note actions
│   │   ├── NoteModal.tsx
│   │   ├── NotificationsBell.tsx
│   │   ├── NotificationStack.tsx
│   │   ├── SettingsModal.tsx
│   │   ├── TimeGridView.tsx
│   │   └── TimeZonePicker.tsx
│   ├── lib/
│   │   ├── api.ts              # Typed API client
│   │   ├── colors.ts
│   │   ├── date.ts
│   │   ├── events.ts
│   │   ├── layout.ts
│   │   ├── notifications.ts
│   │   └── reminders.ts
├── index.html
├── package.json
├── package-lock.json
├── tsconfig*.json
├── vite.config.ts              # Development server and /api proxy
├── nginx.conf                  # Production SPA server and API proxy
├── Dockerfile.dev
└── Dockerfile.prod
```

## Runtime behavior

- `src/lib/api.ts` sends cookie credentials and maps API errors for the UI.
  Login state is restored with `GET /api/auth/me`; registration currently
  returns `403` because it is disabled by the backend.
- Calendar view, visible calendars, and profile time zone are stored on the
  user account. Timed event values are stored in UTC and displayed in the
  profile time zone; all-day events use date values without a time zone.
- Recurrence is expanded for the visible range in the client. Browser reminders
  run only while the app is open.
- Calendar and event data refresh in the background every five seconds while
  the page is visible.
- Sticky notes are saved per calendar and Monday-starting week, including their
  free position and size. Their attachments use the same storage and upload limit
  as event attachments.
- The sidebar's "All calendars" list has a search box with a clear (×) button
  that filters calendars by name without changing which calendars are visible on
  the grid.
- The sidebar's "Notes in view" list shows notes from visible calendars whose
  week overlaps the current day, week, or month range, newest first (by creation
  time), using each note's color and calendar. A search box below the heading
  filters the listed notes by title, body, or calendar name and has a clear (×)
  button; the count reflects the filtered rows. Selecting a row opens the note editor, switching to week
  view if the note is from another week. Hidden notes remain in the list (dimmed)
  but are omitted from the week grid; the eye icon on a sticky note or a list
  row, or the Hide/Show button in the note form, toggles that visibility, and the
  trash icon deletes the note after confirmation. Both actions require owner or
  editor access.
- The header search finds both events and notes across all dates and weeks.
  Entering characters starts a search automatically after a one-second pause;
  pressing Enter starts it immediately. Clicking the search input closes the
  search options menu. Search options can limit results to Events, Notes, or
  both (unchecked types mean both, with an animated hint shown only when none
  is selected), as well as calendar scope and an inclusive From/To date range.
  A "Use date range from current view" button fills From/To with the currently
  displayed day, week, or month range. Selecting a note result jumps to its week
  in week view and opens the note editor.
- In day, week, and month views, dragging an event onto the previous/next
  navigation zone along the left or right edge of the grid navigates to the
  previous or next day, week, or month after a one-second hover, keeping the
  drag active so the event can be dropped in the new range. Continuing to hover
  shows a "Keep hovering to speed up" hint and advances the range again after
  two seconds, then advances every half second.
- While dragging an event, hovering over the Today button navigates to today in
  the current view, hovering over a day in the mini-calendar navigates to that
  date after a short delay, and hovering over the mini-calendar previous/next
  arrows changes the displayed month (repeatedly while held); dropping on any
  of those targets performs the same navigation. The Today button, mini-calendar
  days, and month arrows are highlighted during the drag, and a hint explaining
  these shortcuts appears below the mini-calendar with an entrance and exit
  animation.

The backend README contains the full API reference and payload details.

## API proxy

The development proxy target is `http://backend:8000` in Compose and
`http://localhost:8000` when Vite runs directly on the host. Override it with
`VITE_API_PROXY_TARGET`. In production, the nginx image serves the built SPA and
proxies `/api` to the backend.

`VITE_API_BASE_URL` is empty by default, so API requests use the same origin.
Set it at build time only when the API is hosted at another origin; configure
the backend CORS and cookie settings to match.

## Build

```bash
docker compose run --rm frontend npm run build
```

This runs the TypeScript project build followed by the Vite production build.
