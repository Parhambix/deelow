# Local operations and backups

## Local development

For native Windows development, the single local PostgreSQL cluster lives at `.local-run/pgdata` and listens on port `15432`. `infrastructure/windows/start-local.ps1` starts PostgreSQL from that exact data directory, verifies the existing `deelow` database, and points the API at it. It deliberately refuses to initialize a cluster or create a missing database. Do not delete `.local-run/pgdata`; stopping or restarting the app does not remove its data. `infrastructure/windows/stop-local.ps1` stops only the API and frontend. PostgreSQL data stays on disk.

Apply schema changes with `backend/.venv/Scripts/alembic.exe upgrade head` from the backend directory. Migrations run forward and are additive; never run `alembic downgrade` against data you want to keep.

Docker Compose uses fixed, named data volumes so rebuilds and restarts reuse the same database, Redis state, and uploaded media. On the server, deploy with `bash infrastructure/production/deploy.sh`. It starts the stateful services, saves a PostgreSQL backup, aborts if the backup fails, applies forward migrations, and then updates the app. Backups go to `/var/backups/deelow` by default; set `DEELOW_BACKUP_DIR` to another protected path if needed, and copy backups off-server. Do not use `down -v`, `volume prune`, or remove the named volumes. Production database/media volumes are `deelow-production_postgres_data` and `deelow-production_media_data`; development uses separate volumes.

## Database migration

Migrations are explicit; the API never creates or drops production tables automatically. Before each production migration or deployment, create a database backup. Use `alembic upgrade head` inside the backend virtual environment for native development, or `docker compose -f docker-compose.production.yml run --rm api alembic upgrade head` when using Compose. Keep production migrations forward-only; review any migration containing a drop or destructive data rewrite before applying it.

## Backup/restore

The deploy script creates a timestamped PostgreSQL custom-format backup before migrations or application replacement and stops if that backup is missing or empty. Store encrypted backups off-server and retain multiple generations. Back up private media consistently with its database metadata. Restore drills must target a separate verified database, never the only live volume. Scheduled off-server backup copying and retention still need to be configured before production use.

The dated pre-rebuild archive at `.codex-backups/pre-rebuild-20261130.zip` is a local source/data recovery artifact; keep it private because it contains the old SQLite database and its user records.
