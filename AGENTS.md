# AGENTS.md

Repository-specific guidance for agents working on Smallcat Calendar.

## Project overview

Smallcat Calendar is a multi-user calendar web app with shared calendars, events, and week-scoped sticky notes. The frontend is a React 19 + TypeScript SPA built with Vite. The backend is a FastAPI API using SQLAlchemy 2, PostgreSQL, and Alembic (Python 3.12; dependencies managed with `uv`). Docker Compose runs the application and its monitoring stack (Prometheus and Grafana).

Refer to the root `README.md` for overall setup, `backend/README.md` for backend architecture and the API reference, and `frontend/README.md` for the UI structure and behavior.

## Repository layout

```text
.
├── backend/       # FastAPI app, Alembic migrations, pytest suite
├── frontend/      # React + TypeScript SPA
├── monitoring/    # Prometheus and Grafana configuration
├── nginx/         # Host reverse-proxy template
├── .env.example   # Development and production environment settings
├── docker-compose.yml
├── docker-compose.prod.yml
└── Makefile
```

## Documentation

- Documentation updates are required in the same change that adds or modifies an endpoint, function, or component. Update `backend/README.md` (API table and layout) and/or `frontend/README.md` (layout and behavior). Modify the root `README.md` only for setup, system, or production-process changes.

## Development and validation

Docker Compose through the root Makefile is the default method to start, test, lint, and build the application. Make commands are run from the repository root; host-installed Python or Node dependencies must not be relied upon.

- `make dev` — start the development stack with hot reload (foreground).
- `make down` — stop the development stack.
- `make logs` — follow development stack logs.
- `make build` — build Compose images; this is distinct from the frontend application build.
- `make test` — run backend pytest tests in the backend container.
- `make lint` — run backend Ruff checks in the backend container.
- `make frontend-build` — run the frontend TypeScript and Vite production build in its container.
- `make migrate` — apply pending Alembic migrations to the running development backend.
- `make revision m="add event location"` — autogenerate a migration; inspect and correct it before use.
- `make cleanup-files` — delete stored files unreferenced for at least 24 hours.
- `make prod`, `make down-prod`, and `make logs-prod` — operate the production Compose stack; these require `.env.prod`.

Development ports: frontend `5173`, API `8000` (`/docs` for Swagger), PostgreSQL `5432`, Prometheus `9090`, and Grafana `3000`.

The frontend has no separate test runner configured; `make frontend-build` serves as its TypeScript and build check. Backend tests use an in-memory SQLite database and do not require a running PostgreSQL instance.

## Backend conventions

- When adding an entity, define its model in `backend/app/models.py`, its schema in `backend/app/schemas.py`, and its router under `backend/app/api/`; register the router in `backend/app/api/__init__.py` and create a migration.
- Migrations live in `backend/migrations/versions/` and run automatically at backend container startup. For multi-instance deployments, apply migrations once as a release step instead.
- Backend settings use the `CALENDAR_` prefix and are read from the environment.
- Attachments and avatars use the `FileStorage` protocol in `backend/app/storage.py`, with local storage as the default and an S3-compatible option. Note attachments reuse the event attachment paths.
- Access is per calendar with `owner`, `editor`, and `viewer` roles. Calendar-scoped routers resolve rights through `backend/app/api/access.py`; membership checks must not be duplicated in routers.
- Sticky notes belong to one calendar and one Monday-based week (`week_start`). Their `x`, `y`, and `width` are fractions of the week canvas; `height` is in pixels.
- Each router in `backend/app/api/` has a matching `backend/tests/test_<name>_api.py`; that file is extended as part of the change.
- The service root, `/api/health`, `/metrics`, and OpenAPI docs are public; every other route needs the session cookie.

## Frontend conventions

- Keep API calls in the typed client at `frontend/src/lib/api.ts`; it handles cookie credentials and API error mapping. Requests use the same-origin `/api` path.
- Vite proxies `/api` in development; nginx proxies it in production.
- Timed events are stored in UTC and displayed in the user's profile time zone. All-day events use plain dates. Recurrence is expanded client-side for the visible range.
- Sticky note positions are stored as the canvas fractions described above, so the layout is preserved when the window is resized. Notes are rendered and dragged inside `TimeGridView.tsx`; editing is handled in `NoteModal.tsx`.

## Important behavior and operational notes

- Registration is intentionally disabled: `POST /api/auth/register` returns `403`. Create accounts using the Docker-based operator procedure in `backend/README.md`.
- Authentication uses the HttpOnly `calendar_session` cookie. The frontend restores the session with `GET /api/auth/me`.
- Browser reminders run only while the app is open.
- Keep `.env.prod` and machine-specific Nginx configuration on the server; they must not be committed. Use `.env.example` as the configuration reference.
