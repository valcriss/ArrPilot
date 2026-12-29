#!/usr/bin/env bash
# Parse only, no Docker daemon, secrets, registry reads or actual service starts.
set -euo pipefail
umask 077
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
: > "$scratch/empty.env"
runtime=sha256:$(printf 'a%.0s' {1..64})
initializer=sha256:$(printf 'b%.0s' {1..64})
key="$scratch/installation.key"
approval="$scratch/approval.json"
render() {
  local name=$1
  shift
  env -i HOME="$scratch" PATH="$PATH" DOCKER_HOST="unix://$scratch/no-daemon.sock" \
    ARRPILOT_RUNTIME_DIGEST="$runtime" ARRPILOT_INIT_DIGEST="$initializer" \
    ARRPILOT_PRIVATE_WEB_PORT=18080 ARRPILOT_PRIVATE_WEB_KEY_FILE="$key" \
    ARRPILOT_PRIVATE_WEB_APPROVAL_FILE="$approval" \
    docker compose --env-file "$scratch/empty.env" --profile private-web-service \
    -f "$root/docker/recette/compose.yaml" \
    -f "$root/docker/recette/private-web-service.compose.yaml" "$@" \
    config --format json > "$scratch/$name.json"
  env -i HOME="$scratch" PATH="$PATH" DOCKER_HOST="unix://$scratch/no-daemon.sock" \
    ARRPILOT_RUNTIME_DIGEST="$runtime" ARRPILOT_INIT_DIGEST="$initializer" \
    ARRPILOT_PRIVATE_WEB_PORT=18080 ARRPILOT_PRIVATE_WEB_KEY_FILE="$key" \
    ARRPILOT_PRIVATE_WEB_APPROVAL_FILE="$approval" \
    docker compose --env-file "$scratch/empty.env" --profile private-web-service \
    -f "$root/docker/recette/compose.yaml" \
    -f "$root/docker/recette/private-web-service.compose.yaml" "$@" \
    config --no-interpolate --no-normalize --no-path-resolution --format json > "$scratch/$name-raw.json"
}
render setup
python3 "$root/docker/recette/verify-private-web-compose.py" --raw-config "$scratch/setup-raw.json" "$scratch/setup.json" "$runtime" "$initializer" 18080 "$key"
render active -f "$root/docker/recette/private-web-active.compose.yaml"
python3 "$root/docker/recette/verify-private-web-compose.py" --raw-config "$scratch/active-raw.json" "$scratch/active.json" "$runtime" "$initializer" 18080 "$key" "$approval"
cat > "$scratch/unsafe.yaml" <<'YAML'
services:
  private-web-service:
    volumes:
      - type: bind
        source: "${ARRPILOT_PRIVATE_WEB_KEY_FILE}"
        target: /run/arrpilot/installation.key
        read_only: true
        bind:
          create_host_path: true
YAML
render unsafe -f "$scratch/unsafe.yaml"
result=0
python3 "$root/docker/recette/verify-private-web-compose.py" --raw-config "$scratch/unsafe-raw.json" "$scratch/unsafe.json" "$runtime" "$initializer" 18080 "$key" || result=$?
test "$result" = 3
test ! -e "$key" && test ! -e "$approval" && test ! -e "$scratch/no-daemon.sock"
