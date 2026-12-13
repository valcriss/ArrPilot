#!/usr/bin/env bash
set -euo pipefail

export ARRPILOT_LOCAL_SERVER_IMAGE=${1:-arrpilot-local:smoke}
export ARRPILOT_LOCAL_INIT_IMAGE=${2:-arrpilot-local:init}
prepared_env=${3:-}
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

validate_fixture_image() {
  local ref=$1
  # The smoke accepts only simple explicit fixture aliases to serialize safely.
  [[ "$ref" =~ ^[a-z0-9][a-z0-9_./-]*:[a-zA-Z0-9_][a-zA-Z0-9_.-]*$ && "${ref##*:}" != latest ]]
}
validate_fixture_image "$ARRPILOT_LOCAL_SERVER_IMAGE"
validate_fixture_image "$ARRPILOT_LOCAL_INIT_IMAGE"
server_image=$(docker image inspect --format '{{.Id}}' "$ARRPILOT_LOCAL_SERVER_IMAGE")
init_image=$(docker image inspect --format '{{.Id}}' "$ARRPILOT_LOCAL_INIT_IMAGE")
test "$server_image" != "$init_image"

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
suffix=$(basename "$scratch" | tr -cd 'A-Za-z0-9' | tr '[:upper:]' '[:lower:]')
project="arrpilot-offline-kit-$suffix"
volume="${project}_fixture-data"
resources() {
  docker ps -aq --filter "label=com.docker.compose.project=$project" || return
  docker volume ls --filter "name=^$volume$" --format '{{.Name}}'
}
existing=$(resources)
test -z "$existing"

# Only these three files cross from the repository to the empty location.
tar -C "$root/docker/test-kit" -cf "$scratch/kit.tar" README.md compose.yaml images.env.example
mkdir "$scratch/standalone"
cd "$scratch/standalone"
tar -xf "$scratch/kit.tar"
test "$(find . -type f | LC_ALL=C sort)" = $'./README.md\n./compose.yaml\n./images.env.example'
test ! -e .git && test ! -e Dockerfile
if [[ -n "$prepared_env" ]]; then
  cp -- "$prepared_env" images.env
else
  printf 'ARRPILOT_KIT_SERVER_REPOSITORY=%s\nARRPILOT_KIT_SERVER_TAG=%s\nARRPILOT_KIT_INIT_REPOSITORY=%s\nARRPILOT_KIT_INIT_TAG=%s\n' \
    "${ARRPILOT_LOCAL_SERVER_IMAGE%:*}" "${ARRPILOT_LOCAL_SERVER_IMAGE##*:}" \
    "${ARRPILOT_LOCAL_INIT_IMAGE%:*}" "${ARRPILOT_LOCAL_INIT_IMAGE##*:}" > images.env
fi
compose_clean=(env -u ARRPILOT_KIT_SERVER_REPOSITORY -u ARRPILOT_KIT_SERVER_TAG \
  -u ARRPILOT_KIT_INIT_REPOSITORY -u ARRPILOT_KIT_INIT_TAG \
  -u COMPOSE_FILE -u COMPOSE_PROFILES -u COMPOSE_ENV_FILES -u COMPOSE_PROJECT_NAME \
  docker compose -p "$project" --file compose.yaml)
compose=("${compose_clean[@]}" --env-file images.env)
# The model must reject missing explicit tags. This does not start anything.
if "${compose_clean[@]}" --env-file /dev/null --profile maintenance --profile operator config >/dev/null 2>&1; then
  echo "The kit silently resolved a missing image selection." >&2
  exit 2
fi
"${compose[@]}" --profile maintenance --profile operator config --format json > "$scratch/kit.json"
node "$here/compose-contract.mjs" "$project" kit "$scratch/kit.json"
test "$("${compose[@]}" config --services)" = server
existing=$(resources)
test -z "$existing"

cleanup() {
  local status=$?
  trap - EXIT
  if ! "${compose[@]}" --profile maintenance --profile operator down --volumes --remove-orphans >/dev/null; then
    status=1
  fi
  local remaining
  if ! remaining=$(resources) || [[ -n "$remaining" ]]; then status=1; fi
  cd /
  rm -rf -- "$scratch"
  exit "$status"
}
trap cleanup EXIT

init() {
  "${compose[@]}" --profile maintenance run --rm -T --no-deps --pull never first-run
}
start() {
  "${compose[@]}" up -d --no-build --pull never --no-deps "$@" server >/dev/null
}
probe() {
  "${compose[@]}" exec -T --workdir /app/apps/server "$@" server \
    node --input-type=module < "$here/probe.mjs"
}
admin_journey() {
  # Test client via stdin, not an installed kit service or exposed route.
  "${compose[@]}" run --rm -T --no-deps --pull never \
    --env "ARRPILOT_SMOKE_ADMIN_PHASE=$1" --env ARRPILOT_SMOKE_TERMINAL_OPERATOR=1 \
    --workdir /app/apps/server \
    --entrypoint node server --input-type=module < "$here/admin-journey.mjs"
}
stop() {
  "${compose[@]}" stop server >/dev/null
  test "$(docker inspect --format '{{.State.ExitCode}}:{{.State.OOMKilled}}' "$1")" = 0:false
}
server_id() { "${compose[@]}" ps -q server; }
isolate() {
  local id=$1
  test "$(docker inspect --format '{{.Image}}' "$id")" = "$server_image"
  test "$(docker inspect --format '{{.HostConfig.NetworkMode}}:{{.HostConfig.ReadonlyRootfs}}:{{len .HostConfig.PortBindings}}:{{.HostConfig.Privileged}}' "$id")" = none:true:0:false
  test "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/arrpilot"}}{{.Type}}:{{.Name}}{{end}}{{end}}' "$id")" = "volume:$volume"
  test -z "$(docker port "$id")"
}

start
first=$(server_id)
test -n "$first"
isolate "$first"
test -z "$(docker ps -aq --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.service=first-run)"
test -z "$(docker ps -aq --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.service=operator)"
probe --env ARRPILOT_SMOKE_EMPTY=1
stop "$first"

test "$(init)" = initialized
"${compose[@]}" run --rm -T --no-deps --pull never \
  --env ARRPILOT_SMOKE_SET_PREFERENCE=1 --workdir /app/apps/server \
  --entrypoint node server --input-type=module < "$here/probe.mjs"
test "$(init)" = already-initialized

start
test "$(server_id)" = "$first"
probe
stop "$first"
# Follow the operator commands shipped in the extracted kit. The test only
# retains its synthetic password and seed so it can play the authenticator
# after recreating the normal service.
admin_journey prepare-operator-fixture
ARRPILOT_FIXTURE_OPERATOR_NAME="${project}-operator-fixture" \
  ARRPILOT_FIXTURE_LOGIN_WRITER="$here/admin-journey.mjs" \
  ARRPILOT_FIXTURE_OPERATOR_IMAGE_ID="$server_image" \
  ARRPILOT_FIXTURE_OPERATOR_VOLUME="$volume" \
  python3 "$here/operator-terminal-smoke.py" compose "${compose[@]}"
start --force-recreate
recreated=$(server_id)
test -n "$recreated" && test "$recreated" != "$first"
isolate "$recreated"
probe --env ARRPILOT_SMOKE_EXPECT_ADMIN=1 --env ARRPILOT_SMOKE_EXPECT_ENROLLED_ADMIN=1
stop "$recreated"
admin_journey kit-login-and-read
start
test "$(server_id)" = "$recreated"
isolate "$recreated"
probe --env ARRPILOT_SMOKE_EXPECT_ADMIN=1 --env ARRPILOT_SMOKE_EXPECT_ENROLLED_ADMIN=1 --env ARRPILOT_SMOKE_EXPECT_KIT_READ=1
stop "$recreated"
test "$(docker image inspect --format '{{.Id}}' "$ARRPILOT_LOCAL_INIT_IMAGE")" = "$init_image"
echo "The extracted standalone kit bootstrapped its administrator in a private terminal, preserved 2FA and verified scoped dual Web/MCP reads, Web destination settings, outage and revocation after recreation."
