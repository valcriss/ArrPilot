#!/usr/bin/env bash
set -euo pipefail

export ARRPILOT_LOCAL_SERVER_IMAGE=${1:-arrpilot-local:smoke}
export ARRPILOT_LOCAL_INIT_IMAGE=${2:-arrpilot-local:init}
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$here/../.." && pwd)
if [[ -n "${DOCKER_CONTEXT:-}" ]]; then
  endpoint=$(docker context inspect "$DOCKER_CONTEXT" --format '{{.Endpoints.docker.Host}}')
elif [[ -n "${DOCKER_HOST:-}" ]]; then
  endpoint=$DOCKER_HOST
else
  endpoint=$(docker context inspect "$(docker context show)" --format '{{.Endpoints.docker.Host}}')
fi
case "$endpoint" in
  unix://*|npipe://*) ;;
  *) echo "This smoke test requires a local Docker daemon." >&2; exit 2 ;;
esac
docker compose version
docker image inspect "$ARRPILOT_LOCAL_SERVER_IMAGE" "$ARRPILOT_LOCAL_INIT_IMAGE" >/dev/null

scratch=$(mktemp -d)
remove_scratch() {
  rm -f -- "$scratch/base.json" "$scratch/overlay.json"
  rmdir -- "$scratch"
}
trap remove_scratch EXIT
suffix=$(basename "$scratch" | tr -cd 'A-Za-z0-9' | tr '[:upper:]' '[:lower:]')
project="arrpilot-compose-$suffix"
volume="${project}_fixture-data"
base=(docker compose --env-file /dev/null --project-name "$project" -f "$root/docker/compose.local.yaml")
compose=("${base[@]}" -f "$here/compose.smoke.override.yaml")

containers() {
  docker ps -aq --filter "label=com.docker.compose.project=$project" "$@"
}
volumes() {
  docker volume ls --filter "name=^$volume$" --format '{{.Name}}'
}
active_containers=$(containers)
active_volumes=$(volumes)
if [[ -n "$active_containers" || -n "$active_volumes" ]]; then
  echo "Refusing an existing smoke project or volume." >&2
  exit 2
fi

# Check the actual Compose renderer both with and without the CI overlay
# before a cleanup trap can act on anything described by these files.
"${base[@]}" --profile maintenance config --format json > "$scratch/base.json"
node "$here/compose-contract.mjs" "$project" base "$scratch/base.json"
"${compose[@]}" --profile maintenance config --format json > "$scratch/overlay.json"
node "$here/compose-contract.mjs" "$project" overlay "$scratch/overlay.json"
test "$("${base[@]}" config --services)" = server

cleanup() {
  local status=$?
  trap - EXIT
  if ! "${compose[@]}" --profile maintenance down --volumes --remove-orphans >/dev/null; then
    status=1
  fi
  local remaining_containers remaining_volumes
  if ! remaining_containers=$(containers) || ! remaining_volumes=$(volumes) ||
     [[ -n "$remaining_containers" || -n "$remaining_volumes" ]]; then
    echo "The Compose smoke project was not fully removed." >&2
    status=1
  fi
  remove_scratch
  exit "$status"
}
trap cleanup EXIT

start() {
  "${compose[@]}" up --detach --no-build --pull never --no-deps "$@" server >/dev/null
}
probe() {
  "${compose[@]}" exec -T --workdir /app/apps/server "$@" server \
    node --input-type=module < "$here/probe.mjs"
}
doctor() {
  "${compose[@]}" exec -T server node /app/apps/server/dist/local-admin.js doctor
}
stop() {
  "${compose[@]}" stop server >/dev/null
  test "$(docker inspect --format '{{.State.ExitCode}}:{{.State.OOMKilled}}' "$1")" = 0:false
}
server_id() {
  "${compose[@]}" ps -q server
}
runtime_isolated() {
  test "$(docker inspect --format '{{.HostConfig.NetworkMode}}:{{.HostConfig.ReadonlyRootfs}}:{{len .HostConfig.PortBindings}}:{{.HostConfig.Privileged}}' "$1")" = none:true:0:false
  test "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/arrpilot"}}{{.Name}}{{end}}{{end}}' "$1")" = "$volume"
  test -z "$(docker port "$1")"
}
init_db() {
  "${compose[@]}" --profile maintenance run --rm -T --no-deps --pull never first-run
}

# Up must not apply migrations on a new named volume.
start
first=$(server_id)
test -n "$first"
runtime_isolated "$first"
test -z "$(containers --filter label=com.docker.compose.service=first-run)"
probe --env ARRPILOT_SMOKE_EMPTY=1
test "$(doctor)" = '{"database":"missing","administrator":"unchecked","secondFactor":"unchecked","process":"responding","encryptionKey":"not-configured","readiness":"not-assessed"}'
stop "$first"

# Offline maintenance is an explicit one-off; a second run cannot erase data.
test "$(init_db)" = initialized
"${compose[@]}" run --rm -T --no-deps --pull never \
  --env ARRPILOT_SMOKE_SET_PREFERENCE=1 --workdir /app/apps/server \
  --entrypoint node server --input-type=module < "$here/probe.mjs"
test "$(init_db)" = already-initialized

start
test "$(server_id)" = "$first"
probe
test "$(doctor)" = '{"database":"busy","administrator":"unchecked","secondFactor":"unchecked","process":"responding","encryptionKey":"not-configured","readiness":"not-assessed"}'
stop "$first"

# Recreate rather than merely restart to verify the volume is the source of state.
start --force-recreate
recreated=$(server_id)
test -n "$recreated"
test "$recreated" != "$first"
runtime_isolated "$recreated"
probe
stop "$recreated"
echo "Local Compose plan, explicit initialization and volume persistence verified."
