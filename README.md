# Deelow

Deelow is an invite-only, event-based dating platform for adults. Its promise is **مچ شدن در دنیای واقعی**: discovery begins at real-world events, then people choose whether to connect.

This repository is being rebuilt as a modular monolith. The former Flask/SQLite MVP is removed from the active tree; its source snapshot and local database are retained in `.codex-backups/pre-rebuild-20261130.zip`, and Git history remains available. The Brand Book is retained at `Deelow-Brand-Book-FA.pdf`.

## Stack

- `frontend/`: React + strict TypeScript + Vite + Tailwind CSS, Persian RTL PWA.
- `backend/`: FastAPI + Pydantic + async SQLAlchemy + Alembic.
- PostgreSQL: authoritative persistent application data.
- Redis: bounded cache, ephemeral coordination, rate limits, and worker broker; never the only copy of critical data.
- Docker Compose: local service orchestration; production configuration is separate.

## Start locally on Windows (without Docker)

The local PostgreSQL data directory is `.local-run/pgdata` on port `15432`. It is persistent: app restarts stop neither its data nor its database. Keep this directory. The startup script connects the API to this exact cluster and refuses to create a new cluster/database if the existing data is missing. Install backend and frontend dependencies once, configure `backend/.env` from `.env.example`, and apply migrations with `backend/.venv/Scripts/alembic.exe upgrade head` from the `backend` directory. Run `infrastructure/windows/start-local.ps1` in PowerShell to start PostgreSQL, FastAPI, and Vite. Run `infrastructure/windows/stop-local.ps1` to stop the API and frontend; PostgreSQL data remains on disk.

Open the frontend at `http://localhost:4173`, the admin panel at `http://localhost:4173/admin`, and API docs at `http://localhost:8000/docs`. Readiness at `http://localhost:8000/api/v1/health/ready` requires PostgreSQL and Redis. Production Compose uses fixed named volumes; deploy through `bash infrastructure/production/deploy.sh`, which takes a database backup before migrations and app replacement. Never run `docker compose down -v` or prune the production volumes.

## Brand asset status

The supplied Brand Book is authoritative. The approved logo is represented in it, but no standalone master SVG or licensed Peyda WOFF2 files were present in the old repository. The app uses a provisional SVG reconstruction of the connected `e` mark; it is explicitly not treated as the approved final logo master. Until licensed font files are supplied, the interface uses a local system Persian sans-serif fallback. The first draft event uses a generic Unsplash rooftop social image as its cover; source and license details are in `docs/media-credits.md`.

## Documentation

- [Implementation status](docs/implementation-status.md)
- [Architecture](docs/architecture.md)
- [Design system](docs/design-system.md)
- [Security and privacy](docs/security.md)
- [PWA and media](docs/pwa-media.md)
- [Operations, backup, and restore](docs/operations.md)

## Current scope

The current executable slice includes event-led discovery, invite-only account registration/login/onboarding, and a local admin for event create/edit/status/cover management and one-use invitation issuance. Email verification/reset delivery, bookings, payments, check-in, likes, matches, chat, moderation, admin roles, and push delivery are not implemented yet.
