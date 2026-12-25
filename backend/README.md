# Backend

FastAPI + SQLAlchemy 2 + PostgreSQL API for the Web Calendar. Python 3.12, dependencies
managed with uv, migrations with Alembic.

Run it from the repository root through Docker Compose. Stack and shared config live in
[`../docker-compose.yml`](../docker-compose.yml), [`../docker-compose.prod.yml`](../docker-compose.prod.yml),
[`../.env.example`](../.env.example), and [`../Makefile`](../Makefile).

```bash
docker compose up --build
```

- API: http://localhost:8000
- Docs: http://localhost:8000/docs
- Health: http://localhost:8000/api/health
- Metrics: `http://localhost:8000/metrics` (internal scrape)
- PostgreSQL: `localhost:5432`
- Prometheus: http://localhost:9090
- Grafana: http://localhost:3000 (`admin` / `admin` by default)

## Layout

```
backend/
├── app/
│   ├── main.py            # FastAPI app, CORS, lifespan, health endpoint
│   ├── config.py          # CALENDAR_* environment settings
│   ├── database.py        # Engine and session factory
│   ├── models.py          # User, session, calendar, event, note, attachment models
│   ├── schemas.py         # Request/response models
│   ├── security.py        # Password hashing and session tokens
│   ├── utils.py           # Email normalization and shared helpers
│   ├── metrics.py         # Prometheus request/process instrumentation
│   ├── storage.py         # FileStorage protocol + local/S3 backends
│   ├── cleanup.py         # Orphaned attachment and avatar cleanup
│   └── api/
│       ├── __init__.py    # Router assembly
│       ├── auth.py        # Register, login, logout, current user, password
│       ├── users.py       # Avatar upload, download, and removal
│       ├── calendars.py   # Calendar CRUD, members, invitations
│       ├── invitations.py # Accept or decline invitations
│       ├── events.py      # Calendar-scoped event CRUD
│       ├── notes.py       # Calendar- and week-scoped sticky notes
│       ├── attachments.py # Upload, download, delete files
│       ├── access.py      # Calendar/event role checks
│       ├── deps.py        # DB/storage/current-user dependencies
│       └── serializers.py # Calendar response helpers
├── migrations/            # Alembic environment + versioned migrations
├── tests/                 # Pytest suite
├── .python-version
├── alembic.ini
├── pyproject.toml         # Python dependencies (uv)
├── uv.lock
├── Dockerfile.dev         # Dev image with hot reload
└── Dockerfile.prod        # Multi-stage production image
```

## Authentication

Auth uses HttpOnly cookie sessions. Successful registration and login set the
`calendar_session` cookie by default (configurable); the frontend calls
`GET /api/auth/me` on page load to restore the session. Registration is currently
disabled and returns `403`. When enabled, it requires a unique `username`
(3–30 characters, ASCII letters, digits, `.`, `-`, `_`; case-insensitive) and
creates a default **My Calendar** owned by the new user. Login accepts the email
or username in the `login` field.

To add an account while registration is disabled, an operator with Docker access
can run this from the repository root. Enter your own details to create the
first account, or run it again for each additional user:

```bash
docker compose exec backend /opt/venv/bin/python -c '
from getpass import getpass
from sqlalchemy import select
from app.database import SessionLocal
from app.models import User
from app.schemas import UserRegister
from app.security import hash_password

payload = UserRegister(
    email=input("Email: "),
    username=input("Username: "),
    password=getpass("Password: "),
)
with SessionLocal() as db:
    exists = db.scalar(
        select(User.id).where(
            (User.email == payload.email) | (User.username == payload.username)
        )
    )
    if exists is not None:
        raise SystemExit("Email or username already exists")
    user = User(
        email=payload.email,
        username=payload.username,
        password_hash=hash_password(payload.password),
    )
    db.add(user)
    db.commit()
print("User created; My Calendar is created on first login.")
'
```

For production, use the same command body with
`docker compose -f docker-compose.prod.yml --env-file .env.prod exec backend`
instead. Use `/opt/venv/bin/python` because the application dependencies are in
that virtual environment, not the system Python.

The schema validates username/password rules and the password is hashed before
storage. New users get their default calendar on first login. This is host-level
provisioning; the app has no global admin role, and sharing roles are assigned
per calendar.

Calendar, event, user, and account endpoints require a session except for
registration, login, and logout. The service root, health check, metrics, and
OpenAPI docs are public.

Passwords must be 8–120 characters. `display_name` is optional. Each user has an
IANA `time_zone` (default `UTC`) that the profile form updates through
`PATCH /api/auth/me`. Login also ensures the account has at least one accessible
calendar: a user created directly in the database (for example with SQL) gets a
default **My Calendar** on first login. The same endpoint stores the calendar UI state:
`calendar_view` (`day`, `week`, or `month`; `null` until chosen) and
`visible_calendar_ids` (calendar ids the user chose to show). Both are returned by
`GET /api/auth/me`. `POST /api/auth/password` requires the current password and
invalidates every existing session before issuing a new one.

## API

### Authentication

| Method | Path                  | Description                                   |
| ------ | --------------------- | --------------------------------------------- |
| POST   | `/api/auth/register`  | Create a user and default calendar (currently returns 403, disabled) |
| POST   | `/api/auth/login`     | Log in (email or username) and set the cookie |
| POST   | `/api/auth/logout`    | Log out and clear the session cookie          |
| GET    | `/api/auth/me`        | Return the current user                       |
| PATCH  | `/api/auth/me`        | Update display name, time zone, calendar view, and visible calendars |
| POST   | `/api/auth/password`  | Change password and rotate the session cookie |

### Users

| Method | Path                            | Description                            |
| ------ | ------------------------------- | -------------------------------------- |
| POST   | `/api/users/me/avatar`          | Upload or replace the profile avatar   |
| GET    | `/api/users/{user_id}/avatar`   | Download a user's avatar               |
| DELETE | `/api/users/me/avatar`          | Remove the profile avatar              |

User responses include `avatar_url` (`null` when no avatar is set). Avatars accept
PNG, JPEG, GIF, WebP, or AVIF images and use the same upload size limit as attachments.

### Calendars and access

| Method | Path                                                | Description                                      |
| ------ | --------------------------------------------------- | ------------------------------------------------ |
| GET    | `/api/calendars`                                    | List owned and shared calendars (`?role=owner|editor|viewer`; empty = all) |
| POST   | `/api/calendars`                                    | Create a calendar                                |
| GET    | `/api/calendars/{calendar_id}`                      | Get a calendar                                   |
| PUT    | `/api/calendars/{calendar_id}`                      | Update a calendar (owner)                        |
| DELETE | `/api/calendars/{calendar_id}`                      | Delete a calendar and its events (owner)         |
| GET    | `/api/calendars/{calendar_id}/members`              | List members                                     |
| PUT    | `/api/calendars/{calendar_id}/members/{user_id}`    | Change a member's role (owner)                   |
| DELETE | `/api/calendars/{calendar_id}/members/{user_id}`    | Remove a member (owner)                          |
| GET    | `/api/calendars/{calendar_id}/invitations`          | List invitations (owner)                         |
| POST   | `/api/calendars/{calendar_id}/invitations`          | Create an invitation and return its token (owner) |
| DELETE | `/api/calendars/{calendar_id}/invitations/{invitation_id}` | Revoke a pending invitation (owner)       |
| POST   | `/api/invitations/{token_or_id}/accept`             | Accept an invitation (email token or invitation id) |
| POST   | `/api/invitations/{token_or_id}/decline`            | Decline an invitation (email token or invitation id) |
| GET    | `/api/invitations`                                  | List pending invitations for the current user's email |

Roles are `owner`, `editor`, and `viewer`. Owners manage the calendar, members, and
invitations; editors create and change events; viewers are read-only.

### Sticky notes

| Method | Path                               | Description |
| ------ | ---------------------------------- | ----------- |
| GET    | `/api/notes`                        | List notes; optional `week_start`, `start`/`end` week-overlap, and `calendar_id` filters |
| POST   | `/api/notes`                       | Create a note |
| PUT    | `/api/notes/{note_id}`             | Update its text, color, or calendar |
| PATCH  | `/api/notes/{note_id}/position`    | Save its position or size |
| PATCH  | `/api/notes/{note_id}/hidden`      | Hide or show the note on the week canvas |
| POST   | `/api/notes/{note_id}/attachments` | Upload an attachment |
| GET    | `/api/notes/{note_id}/attachments` | List attachments |
| DELETE | `/api/notes/{note_id}`             | Delete a note |

Notes belong to one calendar and one week, identified by `week_start` (Monday).
When listing notes, `week_start` selects a single Monday-starting week, while
`start` and `end` include notes whose week overlaps those dates; omitting both
returns notes from all weeks. `calendar_id` filters to one accessible calendar.
Their `x`, `y`, and `width` values are fractions of the week canvas; `height` is
in pixels. A hidden note stays in the note list but is omitted from the week
canvas; owners and editors can toggle it. Owners and editors can create or change
notes; viewers can read them.
Note attachments use the same upload limit, storage, download, and delete APIs as
event attachments.

### Events, attachments, and system

| Method | Path                                        | Description                                                  |
| ------ | ------------------------------------------- | ------------------------------------------------------------ |
| GET    | `/api/events`                               | List events; optional calendar and inclusive date filters |
| POST   | `/api/events`                               | Create an event (requires `calendar_id`)                     |
| GET    | `/api/events/{event_id}`                    | Get one event                                                |
| PUT    | `/api/events/{event_id}`                    | Replace an event (requires `calendar_id`)                    |
| DELETE | `/api/events/{event_id}`                    | Delete an event and its attachments                          |
| POST   | `/api/events/{event_id}/attachments`        | Upload a file (multipart `file`)                             |
| GET    | `/api/events/{event_id}/attachments`        | List an event's attachments                                  |
| GET    | `/api/attachments/{attachment_id}/download` | Download an attachment                                       |
| DELETE | `/api/attachments/{attachment_id}`          | Delete an attachment                                         |
| GET    | `/`                                         | API service status and links to docs and health              |
| GET    | `/api/health`                               | Health check (also pings the DB)                             |
| GET    | `/metrics`                                  | Prometheus metrics (internal scrape)                         |
| GET    | `/docs`                                     | Swagger UI                                                    |
| GET    | `/redoc`                                    | ReDoc UI                                                      |
| GET    | `/openapi.json`                             | OpenAPI schema                                                |

Event payload and response fields:

```json
{
  "calendar_id": "0b7a9c1e-...",
  "title": "Company offsite",
  "date": "2026-11-04",
  "end_date": "2026-11-06",
  "start": null,
  "end": null,
  "all_day": true,
  "color": "purple",
  "recurrence": "weekly",
  "recurrence_until": "2026-12-31",
  "recurrence_exdates": ["2026-11-20"],
  "notes": null
}
```

`calendar_id` identifies the owning calendar and is required on create and update. Event
reads also include `id`, `attachments`, `created_at`, `updated_at`, `created_by_id`, and
`created_by_email`.
Colors are `blue`, `teal`, `green`, `purple`, `orange`, or `red`. For timed events,
`date`, `start`, `end`, and `end_date` are stored in UTC; clients render them in the
signed-in user's profile time zone. All-day `date`/`end_date` are calendar dates with no
zone. Recurrence is `none`,
`daily`, `weekly`, `monthly`, or `yearly`; `recurrence_until` is an optional inclusive
last start date (`null` repeats indefinitely); `recurrence_exdates` lists occurrence
start dates that were detached from the series.

Dates use `YYYY-MM-DD`; timed events use `HH:MM` in UTC. For all-day events `start` and `end`
are `null` and `end_date` is inclusive. `end_date` must be on or after `date`; timed
events need `end` after `start` on the same day.

## Migrations

Migrations live in `migrations/versions/`. They run automatically when the backend
container starts and can be applied manually:

```bash
make migrate
# or: docker compose exec backend uv run alembic upgrade head
```

After changing a model, create a new migration:

```bash
make revision m="add event location"
# or: docker compose exec backend uv run alembic revision --autogenerate -m "add event location"
```

Review the generated file before committing. For multi-instance deployments, run
`alembic upgrade head` once as a release step instead of on every container start.

## Storage

Attachments and avatars use the `FileStorage` protocol in `app/storage.py`. Two backends:

- `local` (default): files under `CALENDAR_STORAGE_DIR` (default `/data/files`).
- `s3`: any S3-compatible store — AWS S3, MinIO, or GCS through its S3
  interoperability endpoint. Set `CALENDAR_STORAGE_BACKEND=s3`, `CALENDAR_S3_BUCKET`,
  and credentials; `CALENDAR_S3_ENDPOINT_URL` and `CALENDAR_S3_PREFIX` are optional.

For GCS, use `https://storage.googleapis.com` as the endpoint with HMAC keys, and set the
region GCS expects. The API and models are unchanged by the backend choice.

The backend automatically deletes stored files that are not referenced by an attachment or
avatar row every 24 hours while running. It keeps unreferenced files for 24 hours to avoid
racing active uploads.
You can run the same cleanup manually:

```bash
make cleanup-files
# or: docker compose exec backend uv run python -m app.cleanup
```

It does not delete attachment rows whose stored file is missing. Cleanup scans every object
under the storage root or configured bucket/prefix, so use a dedicated bucket or prefix.

To add a new entity: add a model in `models.py`, a schema in `schemas.py`, and a router
in `app/api/`, include it in `app/api/__init__.py`, then generate a migration.

## Configuration

All backend settings use the `CALENDAR_` prefix and are read from the environment.
Compose overrides some defaults for container networking and storage paths.

| Variable                           | Default                                       | Purpose                         |
| ---------------------------------- | --------------------------------------------- | ------------------------------- |
| `CALENDAR_APP_NAME`                | `Calendar API`                                | OpenAPI service name            |
| `CALENDAR_VERSION`                 | `0.4.0`                                       | API version                     |
| `CALENDAR_DATABASE_URL`            | `postgresql+psycopg://calendar:calendar@localhost:5432/calendar` | SQLAlchemy URL |
| `CALENDAR_STORAGE_BACKEND`         | `local`                                       | `local` or `s3`                 |
| `CALENDAR_STORAGE_DIR`             | `./data/files`                                | Local attachment directory (`/data/files` in Compose) |
| `CALENDAR_MAX_UPLOAD_BYTES`        | `10485760`                                    | Maximum attachment size (10 MB) |
| `CALENDAR_S3_BUCKET`               | empty                                         | S3 bucket name                  |
| `CALENDAR_S3_REGION`               | empty                                         | S3 region                       |
| `CALENDAR_S3_ENDPOINT_URL`         | empty                                         | Custom S3-compatible endpoint   |
| `CALENDAR_S3_ACCESS_KEY_ID`        | empty                                         | S3 access key                   |
| `CALENDAR_S3_SECRET_ACCESS_KEY`    | empty                                         | S3 secret key                   |
| `CALENDAR_S3_PREFIX`               | empty                                         | Key prefix inside the bucket    |
| `CALENDAR_SESSION_COOKIE_NAME`     | `calendar_session`                            | Session cookie name             |
| `CALENDAR_SESSION_TTL_DAYS`        | `14`                                          | Session lifetime in days        |
| `CALENDAR_SESSION_COOKIE_SECURE`   | `false`                                       | Send the cookie only over HTTPS |
| `CALENDAR_SESSION_COOKIE_SAMESITE` | `lax`                                         | Session cookie SameSite policy  |
| `CALENDAR_INVITATION_TTL_DAYS`     | `7`                                           | Invitation lifetime in days     |
| `CALENDAR_CORS_ORIGINS`            | `http://localhost:5173,http://localhost:8080` | Allowed browser origins         |

Compose builds `CALENDAR_DATABASE_URL` from the root `POSTGRES_*` values. Ports, database
credentials, Grafana login, and production settings are in
[`../.env.example`](../.env.example); the production stack reads them from `.env.prod`.

## Dependencies

Resolved inside the container. To add a package:

```bash
docker compose exec backend uv add <package>
docker compose restart backend
```

## Tests and linting

```bash
docker compose run --rm backend uv run pytest
docker compose run --rm backend uv run ruff check .
```

Tests use an in-memory SQLite database; no running Postgres is required.
