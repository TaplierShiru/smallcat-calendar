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
