#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
COMPOSE_FILE="$ROOT_DIR/docker-compose.production.yml"
ENV_FILE="$ROOT_DIR/.env"
BACKUP_DIR="${DEELOW_BACKUP_DIR:-/var/backups/deelow}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)-$$"
compose=(docker compose --project-name deelow-production --env-file "$ENV_FILE" -f "$COMPOSE_FILE")

[[ -s "$ENV_FILE" ]] || { echo "Missing production .env" >&2; exit 1; }
for cert in fullchain.pem privkey.pem; do
  [[ -s "$ROOT_DIR/infrastructure/certificates/$cert" ]] || { echo "Missing TLS file: $cert" >&2; exit 1; }
done
command -v flock >/dev/null || { echo "flock is required" >&2; exit 1; }
mkdir -p -m 700 "$BACKUP_DIR"
BACKUP_DIR="$(cd "$BACKUP_DIR" && pwd)"
[[ "$BACKUP_DIR" != / && "$BACKUP_DIR" != "$ROOT_DIR" ]] || { echo "Use a dedicated backup directory" >&2; exit 1; }
[[ "$(stat -c %a "$BACKUP_DIR")" == 700 ]] || { echo "Backup directory must have mode 700" >&2; exit 1; }
exec 9>"$BACKUP_DIR/deploy.lock"
flock -n 9 || { echo "Another deployment is running" >&2; exit 1; }
"${compose[@]}" config --quiet
docker info >/dev/null
# Never initialize missing production data volumes.
volumes=(deelow-production_postgres_data deelow-production_redis_data deelow-production_media_data deelow-production_private_photos_data deelow-production_private_receipts_data)
for volume in "${volumes[@]}"; do
  docker volume inspect "$volume" >/dev/null || { echo "Missing existing volume: $volume" >&2; exit 1; }
done

# Require the existing production services; do not start a second database
# process against a volume belonging to another Compose project.
for service in postgres redis; do
  [[ -n "$("${compose[@]}" ps --status running -q "$service")" ]] || {
    echo "Existing $service service is not running in this Compose project" >&2
    exit 1
  }
done
postgres_id="$("${compose[@]}" ps --status running -q postgres)"
PG_IMAGE="$(docker inspect --format '{{.Image}}' "$postgres_id")"
docker image inspect "$PG_IMAGE" >/dev/null
revision="$("${compose[@]}" exec -T postgres sh -lc 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT version_num FROM alembic_version"')"
case "$revision" in
  20261209_0009|20261215_0010) ;;
  *) echo "Unexpected database revision; refusing to run historical migrations" >&2; exit 1 ;;
esac
# Run checks in disposable containers without access to production services.
docker build --target test -t deelow-release-check-api "$ROOT_DIR/backend"
docker run --rm --network none --read-only --tmpfs /tmp \
  -e APP_SECRET_KEY=temporary-check-secret-at-least-32-characters \
  -e PYTHONPYCACHEPREFIX=/tmp/deelow-pycache \
  deelow-release-check-api sh -ec 'ruff check --no-cache app migrations tests; python -m compileall -q app; pytest -q -p no:cacheprovider; alembic upgrade head --sql > /dev/null'
docker build --target development -t deelow-release-check-web "$ROOT_DIR/frontend"
docker run --rm --network none deelow-release-check-web sh -ec 'npm run typecheck; npm run test -- --maxWorkers=1'
# Build before stopping the application.
"${compose[@]}" build api worker frontend
"${compose[@]}" run --rm --no-deps api python -c '
import os
from urllib.parse import urlsplit, unquote
from app.core.settings import settings
db = urlsplit(settings.database_url)
assert settings.app_env == "production" and settings.public_app_url.startswith("https://")
assert db.scheme == "postgresql+asyncpg" and db.hostname == "postgres" and (db.port or 5432) == 5432
assert db.path == "/" + os.environ["POSTGRES_DB"] and unquote(db.username or "") == os.environ["POSTGRES_USER"]
assert unquote(db.password or "") == os.environ["POSTGRES_PASSWORD"]
assert not settings.app_secret_key.startswith("replace-")
'
ready=0
for _ in $(seq 1 60); do
  if "${compose[@]}" exec -T postgres sh -lc 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"' >/dev/null 2>&1; then ready=1; break; fi
  sleep 2
done
[[ "$ready" == 1 ]] || { echo "PostgreSQL is not ready" >&2; exit 1; }

restore_container=""
resume_old=0
old_services=()
for service in api worker; do
  if [[ -n "$("${compose[@]}" ps --status running -q "$service")" ]]; then old_services+=("$service"); fi
done
cleanup() {
  result=$?
  if [[ -n "$restore_container" ]]; then docker stop "$restore_container" >/dev/null 2>&1 || true; fi
  if [[ "$result" != 0 && "$resume_old" == 1 && "${#old_services[@]}" -gt 0 ]]; then
    "${compose[@]}" start "${old_services[@]}" || true
  fi
}
trap cleanup EXIT
# Quiesce writes while taking the database and media snapshots.
resume_old=1
"${compose[@]}" stop api worker
dump="$BACKUP_DIR/deelow-$STAMP.dump"
"${compose[@]}" exec -T postgres sh -lc 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$dump"
[[ -s "$dump" ]] || { echo "Empty database backup" >&2; exit 1; }

for volume in "${volumes[@]:2}"; do
  docker run --rm --network none --tmpfs /var/lib/postgresql \
    --mount "type=volume,source=$volume,target=/source,readonly" \
    --mount "type=bind,source=$BACKUP_DIR,target=/backup" \
    "$PG_IMAGE" sh -ec 'umask 077; tar -czf "/backup/$1" -C /source .' sh "$volume-$STAMP.tar.gz"
done

# Restore into a separate container with no network. Keep its data directory
# private for inspection; it is never the production volume.
restore_dir="$(mktemp -d "$BACKUP_DIR/restore-$STAMP-XXXXXX")"
restore_container="$(docker run --rm -d --network none \
  --mount "type=bind,source=$restore_dir,target=/var/lib/postgresql" \
  -e POSTGRES_PASSWORD=temporary-restore-check "$PG_IMAGE")"
ready=0
for _ in $(seq 1 60); do
  if docker exec "$restore_container" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then ready=1; break; fi
  sleep 2
done
[[ "$ready" == 1 ]] || { echo "Restore database did not start" >&2; exit 1; }
docker cp "$dump" "$restore_container:/tmp/restore.dump"
docker exec "$restore_container" pg_restore -U postgres -d postgres --no-owner --no-acl --exit-on-error /tmp/restore.dump
# Test the forward migration against the restored copy, never the live database.
docker run --rm --network "container:$restore_container" \
  -e APP_SECRET_KEY=temporary-check-secret-at-least-32-characters \
  -e DATABASE_URL=postgresql+asyncpg://postgres:temporary-restore-check@127.0.0.1:5432/postgres \
  deelow-production-api alembic upgrade head
docker run --rm --network "container:$restore_container" \
  -e APP_SECRET_KEY=temporary-check-secret-at-least-32-characters \
  -e DATABASE_URL=postgresql+asyncpg://postgres:temporary-restore-check@127.0.0.1:5432/postgres \
  -e DEELOW_ISOLATED_DB=1 deelow-release-check-api \
  pytest -q -p no:cacheprovider tests/test_release_integration.py
docker stop "$restore_container" >/dev/null
restore_container=""

# Verify each media archive can be extracted in an isolated container.
for volume in "${volumes[@]:2}"; do
  docker run --rm --network none --tmpfs /var/lib/postgresql \
    --mount "type=bind,source=$BACKUP_DIR,target=/backup,readonly" \
    "$PG_IMAGE" sh -ec 'mkdir /tmp/media-check; tar -xzf "/backup/$1" -C /tmp/media-check' sh "$volume-$STAMP.tar.gz"
done
sha256sum "$dump" "$BACKUP_DIR"/*-"$STAMP".tar.gz > "$BACKUP_DIR/checksums-$STAMP.sha256"
echo "Verified backups: $BACKUP_DIR (restore check: $restore_dir)"

"${compose[@]}" run --rm --no-deps api alembic upgrade head
# After replacement starts, do not automatically restart old containers.
resume_old=0
"${compose[@]}" up -d --no-build --no-deps api worker frontend
ready=0
for _ in $(seq 1 60); do
  if "${compose[@]}" exec -T api python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health/ready', timeout=3)" >/dev/null 2>&1; then ready=1; break; fi
  sleep 2
done
[[ "$ready" == 1 ]] || { echo "API readiness failed; inspect compose logs and backups" >&2; exit 1; }
"${compose[@]}" up -d --no-build --no-deps proxy
"${compose[@]}" exec -T proxy nginx -t
"${compose[@]}" exec -T proxy nginx -s reload
echo "Deelow deployment completed. Persistent volumes retained."
