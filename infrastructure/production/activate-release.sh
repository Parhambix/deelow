#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
for script in deploy.sh renew-tls.sh active-tls-hook.sh; do
  bash -n "$root/infrastructure/production/$script"
done
[[ "$(id -u)" == 0 ]] || { echo "Run as root" >&2; exit 1; }
[[ ! -e "$root/.env" ]] || { echo "Release already configured; inspect it before running deploy.sh" >&2; exit 1; }
mapfile -t proxies < <(docker ps -q --filter label=com.docker.compose.project=deelow-production --filter label=com.docker.compose.service=proxy)
[[ ${#proxies[@]} == 1 ]] || { echo "Expected one running production proxy" >&2; exit 1; }
live="$(docker inspect --format '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}' "${proxies[0]}")"
[[ "$live" == /opt/deelow* && "$live" != "$root" && -s "$live/.env" ]] || {
  echo "Cannot identify the active release" >&2; exit 1;
}
for cert in fullchain.pem privkey.pem; do
  [[ -s "$live/infrastructure/certificates/$cert" ]] || { echo "Missing active TLS file" >&2; exit 1; }
done
hook=/etc/letsencrypt/renewal-hooks/deploy/deelow-active.sh
if [[ -e "$hook" ]] && ! cmp -s "$hook" "$root/infrastructure/production/active-tls-hook.sh"; then
  echo "Existing TLS hook differs; inspect it before proceeding" >&2; exit 1
fi
install -m 600 "$live/.env" "$root/.env"
install -d -m 700 "$root/infrastructure/certificates"
for cert in fullchain.pem privkey.pem; do
  install -m 600 "$live/infrastructure/certificates/$cert" "$root/infrastructure/certificates/$cert"
done
bash "$root/infrastructure/production/deploy.sh"
install -d -m 755 /etc/letsencrypt/renewal-hooks/deploy
install -m 755 "$root/infrastructure/production/active-tls-hook.sh" "$hook"
echo "Active release configured for TLS renewal."
