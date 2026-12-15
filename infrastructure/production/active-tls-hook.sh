#!/usr/bin/env bash
set -Eeuo pipefail
[[ "${RENEWED_LINEAGE:-}" == /etc/letsencrypt/live/deelow.ir ]] || exit 0
mapfile -t proxies < <(docker ps -q --filter label=com.docker.compose.project=deelow-production --filter label=com.docker.compose.service=proxy)
[[ ${#proxies[@]} == 1 ]] || { echo "Expected one running production proxy" >&2; exit 1; }
live="$(docker inspect --format '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}' "${proxies[0]}")"
[[ "$live" == /opt/deelow* && -f "$live/infrastructure/production/renew-tls.sh" ]] || exit 1
bash "$live/infrastructure/production/renew-tls.sh"
