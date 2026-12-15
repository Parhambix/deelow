#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
IMPORT="/root/deelow-import"
DUMP="$IMPORT/deelow.dump"
TLS="/etc/letsencrypt/live/deelow.ir"
WEBROOT="/var/www/deelow-acme"
PG="postgres:18.4-alpine"
COMPOSE=(docker compose --project-name deelow-production --env-file "$ROOT/.env" -f "$ROOT/docker-compose.production.yml")
volumes=(deelow-production_postgres_data deelow-production_redis_data deelow-production_media_data deelow-production_private_photos_data deelow-production_private_receipts_data)
phase=preflight
http_pid=""
cleanup() {
  result=$?
  if [[ -n "$http_pid" ]]; then kill "$http_pid" 2>/dev/null || true; wait "$http_pid" 2>/dev/null || true; fi
  if [[ "$result" != 0 ]]; then
    echo "Bootstrap stopped during $phase. Original import files were not changed." >&2
    echo "If Docker volumes were created, keep them for inspection; do not rerun or delete them blindly." >&2
  fi
}
trap cleanup EXIT
[[ "$(id -u)" == 0 ]] || { echo "Run as root" >&2; exit 1; }
for cmd in docker python3 openssl certbot ss; do command -v "$cmd" >/dev/null || { echo "Missing command: $cmd" >&2; exit 1; }; done
docker info >/dev/null
[[ -s "$DUMP" && -d "$IMPORT/media" && -d "$IMPORT/private-profile-photos" ]] || { echo "Import dump or media folders missing" >&2; exit 1; }
[[ ! -e "$ROOT/.env" ]] || { echo "Refusing to overwrite existing .env" >&2; exit 1; }
for volume in "${volumes[@]}"; do
  if docker volume inspect "$volume" >/dev/null 2>&1; then echo "Existing volume: $volume" >&2; exit 1; fi
done
[[ -z "$(docker ps -aq --filter label=com.docker.compose.project=deelow-production)" ]] || { echo "Existing production containers found" >&2; exit 1; }
for image in "$PG" redis:8.4-alpine nginx:1.29-alpine; do docker pull "$image"; done
revision="$(docker run --rm --network none --tmpfs /var/lib/postgresql \
  --mount "type=bind,source=$DUMP,target=/backup.dump,readonly" "$PG" \
  pg_restore --data-only --table=alembic_version --file=- /backup.dump)"
printf '%s\n' "$revision" | grep -Fxq 20261209_0008 || { echo "Expected backup revision 20261209_0008" >&2; exit 1; }
docker build --target runtime -t deelow-bootstrap-api "$ROOT/backend"
docker build --target runtime -t deelow-bootstrap-web "$ROOT/frontend"
[[ -r /dev/tty ]] || { echo "A terminal is required for the admin password" >&2; exit 1; }
IFS= read -r -s -p "New admin password (at least 12 characters): " password </dev/tty; echo >/dev/tty
IFS= read -r -s -p "Repeat admin password: " again </dev/tty; echo >/dev/tty
[[ ${#password} -ge 12 && "$password" == "$again" ]] || { echo "Password too short or mismatch" >&2; exit 1; }
admin_hash="$(printf '%s' "$password" | docker run --rm -i --network none deelow-bootstrap-api \
  python -c 'import sys; from argon2 import PasswordHasher; print(PasswordHasher().hash(sys.stdin.read()))')"
unset password again
phase=tls
install -d -m 755 "$WEBROOT"
if [[ ! -s "$TLS/fullchain.pem" || ! -s "$TLS/privkey.pem" ]]; then
  [[ -z "$(ss -H -ltn 'sport = :80')" ]] || { echo "Port 80 is already in use" >&2; exit 1; }
  python3 -m http.server 80 --bind 0.0.0.0 --directory "$WEBROOT" >/dev/null 2>&1 &
  http_pid=$!
  sleep 1
  kill -0 "$http_pid" || { echo "Could not start ACME webroot" >&2; exit 1; }
  certbot certonly --webroot --webroot-path "$WEBROOT" --cert-name deelow.ir -d deelow.ir
  kill "$http_pid"; wait "$http_pid" 2>/dev/null || true; http_pid=""
fi
openssl x509 -in "$TLS/fullchain.pem" -noout -checkend 86400 -checkhost deelow.ir >/dev/null
renewal=/etc/letsencrypt/renewal/deelow.ir.conf
[[ -f "$renewal" ]] && grep -Eq '^authenticator[[:space:]]*=[[:space:]]*webroot' "$renewal" || {
  echo "Existing certificate must use webroot renewal for $WEBROOT" >&2; exit 1;
}
phase=config
app_secret="$(openssl rand -hex 32)"
db_password="$(openssl rand -hex 32)"
redis_password="$(openssl rand -hex 32)"
{
  printf 'APP_ENV=production\nAPP_SECRET_KEY=%s\n' "$app_secret"
  printf 'PUBLIC_APP_URL=https://deelow.ir\nCORS_ORIGINS=https://deelow.ir\n'
  printf 'POSTGRES_DB=deelow\nPOSTGRES_USER=deelow\nPOSTGRES_PASSWORD=%s\n' "$db_password"
  printf 'DATABASE_URL=postgresql+asyncpg://deelow:%s@postgres:5432/deelow\n' "$db_password"
  printf 'REDIS_PASSWORD=%s\nREDIS_URL=redis://:%s@redis:6379/0\n' "$redis_password" "$redis_password"
  printf 'UPLOADS_DIRECTORY=/var/lib/deelow/media\nADMIN_COOKIE_SECURE=true\n'
  printf "ADMIN_PASSWORD_HASH='%s'\n" "$admin_hash"
} > "$ROOT/.env"
chmod 600 "$ROOT/.env"
unset app_secret db_password redis_password admin_hash
install -d -m 700 "$ROOT/infrastructure/certificates"
install -m 600 "$TLS/fullchain.pem" "$ROOT/infrastructure/certificates/fullchain.pem"
install -m 600 "$TLS/privkey.pem" "$ROOT/infrastructure/certificates/privkey.pem"
"${COMPOSE[@]}" config --quiet
"${COMPOSE[@]}" build api worker frontend
phase=restore
"${COMPOSE[@]}" up -d postgres redis
ready=0
for _ in $(seq 1 60); do
  if "${COMPOSE[@]}" exec -T postgres pg_isready -h 127.0.0.1 -U deelow -d deelow >/dev/null 2>&1; then ready=1; break; fi
  sleep 2
done
[[ "$ready" == 1 ]] || { echo "Postgres not ready" >&2; exit 1; }
# Restore only into the newly created database; never clean or overwrite a database.
tables="$("${COMPOSE[@]}" exec -T postgres psql -U deelow -d deelow -Atc "SELECT count(*) FROM pg_tables WHERE schemaname='public'")"
[[ "$tables" == 0 ]] || { echo "Database is not empty; restore aborted" >&2; exit 1; }
"${COMPOSE[@]}" exec -T postgres pg_restore -U deelow -d deelow \
  --no-owner --no-acl --exit-on-error --single-transaction < "$DUMP"
version="$("${COMPOSE[@]}" exec -T postgres psql -U deelow -d deelow -Atc 'SELECT version_num FROM alembic_version')"
[[ "$version" == 20261209_0008 ]] || { echo "Unexpected restored revision" >&2; exit 1; }
phase=media
mounts=(--volume "$IMPORT/media:/import/media:ro" --volume "$IMPORT/private-profile-photos:/import/photos:ro")
if [[ -d "$IMPORT/private-event-receipts" ]]; then mounts+=(--volume "$IMPORT/private-event-receipts:/import/receipts:ro"); fi
"${COMPOSE[@]}" run --rm --no-deps --user 0:0 "${mounts[@]}" --entrypoint python api -c '
from pathlib import Path
import os, shutil
root = Path("/var/lib/deelow")
pairs = [(Path("/import/media"), root/"media"), (Path("/import/photos"), root/"private-profile-photos"),
         (Path("/import/receipts"), root/"private-event-receipts")]
for src, dst in pairs:
    dst.mkdir(parents=True, exist_ok=True)
    if any(dst.iterdir()): raise SystemExit("Destination volume is not empty")
    if src.exists():
        if any(p.is_symlink() for p in src.rglob("*")): raise SystemExit("Import contains symlinks")
        shutil.copytree(src, dst, dirs_exist_ok=True)
    for p in [dst, *dst.rglob("*")]: os.chown(p, 10001, 10001)
    dst.chmod(0o755 if dst.name == "media" else 0o700)
'
"${COMPOSE[@]}" run --rm --no-deps --entrypoint python api -c '
import asyncio, os
from pathlib import Path
import asyncpg
async def main():
    conn = await asyncpg.connect(os.environ["DATABASE_URL"].replace("postgresql+asyncpg://", "postgresql://", 1))
    root = Path("/var/lib/deelow")
    checks = [
        (root/"private-profile-photos", await conn.fetch("SELECT file_name AS name FROM profile_photos")),
        (root/"private-event-receipts", await conn.fetch("SELECT receipt_file_name AS name FROM event_registrations WHERE receipt_file_name IS NOT NULL")),
        (root/"media"/"events", await conn.fetch("SELECT substring(cover_media_key from 15) AS name FROM events WHERE cover_media_key LIKE $1", "/media/events/%")),
    ]
    missing = 0
    for directory, rows in checks:
        for row in rows:
            name = row["name"]
            if not name or Path(name).name != name or not (directory/name).is_file(): missing += 1
    await conn.close()
    print("Missing referenced files:", missing)
    if missing: raise SystemExit("Media import incomplete")
asyncio.run(main())
'
phase=deploy
bash -n "$ROOT/infrastructure/production/deploy.sh"
bash "$ROOT/infrastructure/production/deploy.sh"
phase=renewal
hook=/etc/letsencrypt/renewal-hooks/deploy/deelow.sh
install -d -m 755 "$(dirname "$hook")"
[[ ! -e "$hook" && ! -L "$hook" ]] || { echo "Existing renewal hook; inspect it before replacing" >&2; exit 1; }
ln -s "$ROOT/infrastructure/production/renew-tls.sh" "$hook"
systemctl enable --now certbot.timer || echo "Check certbot renewal scheduling manually" >&2
echo "Deelow is live: https://deelow.ir"
