<div align="center" style="background-color: #fbfcfd">
  <h1><img src="images/service%20name.png" alt="Smallcat Calendar" width="420"></h1>
  <img src="images/icon%20calendar.png" alt="Calendar icon" width="100">
  <img src="images/mascot.png" alt="Smallcat mascot" width="100">
</div>

A multi-user calendar application. The frontend is a React + TypeScript SPA; the
backend is a FastAPI API backed by PostgreSQL. Docker Compose runs the application
and its monitoring stack.

## System overview

- The browser uses the same-origin `/api` path. Vite proxies it in development;
  nginx proxies it in production.
- The backend uses SQLAlchemy and Alembic. Sessions are authenticated with an
  HttpOnly cookie.
- Avatars and event attachments use local storage by default, with an
  S3-compatible storage option.
- Prometheus scrapes backend metrics; Grafana provides dashboards.

## Repository

```text
.
├── backend/       # FastAPI application, migrations, tests
├── frontend/      # React application
├── monitoring/    # Prometheus and Grafana configuration
├── nginx/         # Host reverse-proxy template
├── AGENTS.md      # Instructions for coding agents
├── .env.example
├── docker-compose.yml
├── docker-compose.prod.yml
└── Makefile
```

See [frontend/README.md](frontend/README.md) for the UI structure and
[backend/README.md](backend/README.md) for the backend structure and API reference.

## Working with agents

This repository is developed with the assistance of several AI coding agents.
A large part of the implementation, documentation, and tests was produced by
these agents and reviewed by a human maintainer.

[AGENTS.md](AGENTS.md) is the repository-level instruction file for coding agents.
It describes the layout, the Make targets and validation steps, the backend and
frontend conventions, and the operational rules of the project. Agents read it
before starting work; human contributors can use it as a condensed map of the
repository. The frontend and backend READMEs remain the detailed references for
their respective parts.

## Development

```bash
make dev
# or: docker compose up --build
```

- Frontend: http://localhost:5173
- Backend API and OpenAPI docs: http://localhost:8000 and http://localhost:8000/docs
- Prometheus and Grafana: ports `9090` and `3000`

Stop with `make down`. Run backend tests with `make test`.

## Production

Production Compose reads `.env.prod`. On a fresh checkout:

```bash
cp .env.example .env.prod
# Set unique database and Grafana passwords, and review production settings.
make prod
```

The production frontend is published on port `8080` by default; the backend is
available to other Compose services but is not published to the host. The
host-specific TLS reverse-proxy template is
[`nginx/calendar.conf.example`](nginx/calendar.conf.example); edit its domain and
certificate paths before installing it. The template listens on loopback port
`8443` and proxies to the frontend on `8080`. Keep `.env.prod` and the local
Nginx configuration on the server, not in version control.

Stop with `make down-prod`; follow logs with `make logs-prod`.

## Database maintenance

Backend containers apply pending migrations at startup. For manual operations:

```bash
make migrate
make revision m="add event location"
make cleanup-files
```

For multi-instance deployments, apply migrations once as a release step instead
of having every instance start them. Other commands are in the [Makefile](Makefile).
Environment settings are documented in [.env.example](.env.example) and the
backend README.

## TODO

- [ ] Per-calendar and per-event reminder settings
- [ ] Email or push reminders when the app is closed
- [ ] Event search
- [ ] Touch-friendly drag-and-drop for mobile
- [ ] Email delivery of invitations (in-app acceptance exists via the notifications bell)
- [ ] Run migrations as a dedicated release job for multi-instance deployments
- [ ] Grafana alerting for error-rate and latency thresholds
