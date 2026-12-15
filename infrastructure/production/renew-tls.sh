#!/usr/bin/env bash
set -Eeuo pipefail
[[ "${RENEWED_LINEAGE:-}" == /etc/letsencrypt/live/deelow.ir ]] || exit 0
ROOT="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/../.." && pwd)"
install -m 600 "$RENEWED_LINEAGE/fullchain.pem" "$ROOT/infrastructure/certificates/fullchain.pem"
install -m 600 "$RENEWED_LINEAGE/privkey.pem" "$ROOT/infrastructure/certificates/privkey.pem"
if [[ -n "$(docker ps -q --filter label=com.docker.compose.project=deelow-production --filter label=com.docker.compose.service=proxy)" ]]; then
  docker compose --project-name deelow-production --env-file "$ROOT/.env" -f "$ROOT/docker-compose.production.yml" exec -T proxy nginx -s reload
fi
