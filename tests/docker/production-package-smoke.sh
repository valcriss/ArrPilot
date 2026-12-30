#!/usr/bin/env bash
# Render only, using a nonexistent daemon and completely fictional settings.
set -euo pipefail
umask 077
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
runtime="ghcr.io/valcriss/arrpilot-candidate@sha256:$(printf 'a%.0s' {1..64})"
initializer="ghcr.io/valcriss/arrpilot-initializer-candidate@sha256:$(printf 'b%.0s' {1..64})"
: > "$scratch/empty.env"
base=(docker compose --env-file "$scratch/empty.env" --project-directory "$scratch" -p arrpilot-qualification -f "$root/docker-compose.yml")
render() {
  env -i HOME="$scratch" PATH="$PATH" DOCKER_HOST="unix://$scratch/no-daemon.sock" \
    ARRPILOT_IMAGE="$runtime" ARRPILOT_INIT_IMAGE="$initializer" \
    ARRPILOT_PUBLIC_URL=https://arrpilot.example.com ARRPILOT_TRUST_PROXY=192.0.2.10 \
    ARRPILOT_PORT=18080 ARRPILOT_DOMAIN=arrpilot.example.com TRAEFIK_NETWORK=private-arrpilot-proxy ARRPILOT_ARR_NETWORK=private-arr-fixture \
    ARRPILOT_DATA_PATH="$scratch/data" ARRPILOT_BACKUP_PATH="$scratch/backups" \
    ARRPILOT_ENCRYPTION_KEY_PATH="$scratch/secrets/encryption_key" ARRPILOT_SESSION_SECRET_PATH="$scratch/secrets/session_secret" \
    "${base[@]}" "$@" config --format json
}
verify() {
  python3 "$root/docker/production/verify-compose.py" "$scratch/$1.json" "$runtime" "$1" --initializer "$initializer"
}
render > "$scratch/base.json"
verify base
render -f "$root/docker/secrets/docker-compose.secrets.yml" > "$scratch/secrets.json"
verify secrets
render -f "$root/docker/secrets/docker-compose.secrets.yml" -f "$root/docker/traefik/docker-compose.traefik.yml" > "$scratch/traefik.json"
verify traefik
render -f "$root/docker/secrets/docker-compose.secrets.yml" -f "$root/docker/traefik/docker-compose.traefik.yml" \
  -f "$root/docker/production/docker-compose.arr-network.yml" > "$scratch/traefik-arr.json"
verify traefik-arr
if [[ -n "${ARRPILOT_PROXY_RENDER_OUTPUT:-}" ]]; then
  # This is the fictional reviewed model, not an operator configuration.
  (set -o noclobber; cat "$scratch/traefik.json" > "$ARRPILOT_PROXY_RENDER_OUTPUT")
fi
render -f "$root/docker/production/operator.compose.yaml" --profile maintenance --profile operator > "$scratch/maintenance.json"
verify maintenance
# The sample must refuse to render until its exact image, URL and proxy exist.
if env -i HOME="$scratch" PATH="$PATH" DOCKER_HOST="unix://$scratch/no-daemon.sock" \
  docker compose --env-file "$root/.env.example" -f "$root/docker-compose.yml" config --quiet >/dev/null 2>&1; then
  echo "Empty production sample unexpectedly rendered." >&2
  exit 1
fi
test ! -e "$scratch/data"
test ! -e "$scratch/backups"
test ! -e "$scratch/secrets"
