#!/usr/bin/env bash
# Real host-loopback service smoke on disposable GitHub-hosted Linux runners only.
# No user installations, public listeners, live Arr sources or external requests.
set -euo pipefail
umask 077
runtime=${1:?runtime image}
initializer=${2:?initializer image}
[[ "$runtime" == arrpilot-local:* && "$initializer" == arrpilot-local:* && "$runtime" != "$initializer" ]]
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted && ${RUNNER_OS:-} == Linux ]]
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
if [[ -n ${DOCKER_CONTEXT:-} ]]; then
  endpoint=$(docker context inspect "$DOCKER_CONTEXT" --format '{{.Endpoints.docker.Host}}')
elif [[ -n ${DOCKER_HOST:-} ]]; then
  endpoint=$DOCKER_HOST
else
  endpoint=$(docker context inspect "$(docker context show)" --format '{{.Endpoints.docker.Host}}')
fi
[[ "$endpoint" == unix://* ]]
unset COMPOSE_PROFILES COMPOSE_ENV_FILES COMPOSE_PROJECT_NAME COMPOSE_FILE
command -v ss >/dev/null
command -v curl >/dev/null
command -v jq >/dev/null
runtime_id=$(docker image inspect --format '{{.Id}}' "$runtime")
init_id=$(docker image inspect --format '{{.Id}}' "$initializer")
[[ "$runtime_id" =~ ^sha256:[a-f0-9]{64}$ && "$init_id" =~ ^sha256:[a-f0-9]{64}$ && "$runtime_id" != "$init_id" ]]
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
suffix=$(basename -- "$scratch" | tr -cd 'A-Za-z0-9' | tr '[:upper:]' '[:lower:]')
project="arrpilot-web-smoke-$suffix"
volume="${project}_installation-data"
containers() { docker ps -aq --filter "label=com.docker.compose.project=$project"; }
volumes() { docker volume ls --filter "name=^$volume$" --format '{{.Name}}'; }
existing_containers=$(containers)
existing_volumes=$(volumes)
test -z "$existing_containers"
test -z "$existing_volumes"
export ARRPILOT_RUNTIME_DIGEST="sha256:$(printf 'a%.0s' {1..64})"
export ARRPILOT_INIT_DIGEST="sha256:$(printf 'b%.0s' {1..64})"
export ARRPILOT_PRIVATE_WEB_PORT
ARRPILOT_PRIVATE_WEB_PORT=$(python3 - <<'PY'
import socket
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    print(sock.getsockname()[1])
PY
)
export ARRPILOT_PRIVATE_WEB_KEY_FILE="$scratch/installation.key"
python3 -c 'import secrets,sys; open(sys.argv[1],"x").write(secrets.token_hex(32))' "$ARRPILOT_PRIVATE_WEB_KEY_FILE"
sudo -n chown 10001:10001 "$ARRPILOT_PRIVATE_WEB_KEY_FILE"
: > "$scratch/empty.env"
base=(docker compose --env-file "$scratch/empty.env" --profile private-web-service
  -f "$root/docker/recette/compose.yaml" -f "$root/docker/recette/private-web-service.compose.yaml")
# The shipping pair and mount contract are verified before substituting the
# already-tested local image names, in a unique disposable Compose project.
"${base[@]}" config --format json > "$scratch/config.json"
"${base[@]}" config --no-interpolate --no-normalize --no-path-resolution --format json > "$scratch/config-raw.json"
python3 "$root/docker/recette/verify-private-web-compose.py" --raw-config "$scratch/config-raw.json" "$scratch/config.json" \
  "$ARRPILOT_RUNTIME_DIGEST" "$ARRPILOT_INIT_DIGEST" "$ARRPILOT_PRIVATE_WEB_PORT" "$ARRPILOT_PRIVATE_WEB_KEY_FILE"
cat > "$scratch/local.yaml" <<YAML
services:
  first-run:
    image: "$initializer"
    pull_policy: never
  server:
    image: "$runtime"
    pull_policy: never
  private-web-service:
    image: "$runtime"
YAML
compose=("${base[@]}" -p "$project" -f "$scratch/local.yaml")
cleanup() {
  local status=$?
  trap - EXIT
  if ! "${compose[@]}" down -v --remove-orphans >/dev/null; then status=1; fi
  local remaining_containers remaining_volumes
  if ! remaining_containers=$(containers) || ! remaining_volumes=$(volumes) ||
     [[ -n "$remaining_containers" || -n "$remaining_volumes" ]]; then status=1; fi
  rm -rf -- "$scratch"
  exit "$status"
}
trap cleanup EXIT
listener() { ss -H -ltn "sport = :$ARRPILOT_PRIVATE_WEB_PORT" | awk '{print $4}'; }
observed=$(listener)
test -z "$observed"
"${compose[@]}" run --rm -T --no-deps --pull never first-run >/dev/null
doctor() {
  "${compose[@]}" run --rm -T --no-deps --pull never --entrypoint node server /app/apps/server/dist/local-admin.js doctor
}
doctor | jq -e '.database == "verified" and .administrator == "missing" and .secondFactor == "unchecked"' >/dev/null
# The ordinary server never starts in this project; the same initialized volume
# is held by the private service alone, without external Arr credentials.
"${compose[@]}" up -d --no-deps --no-build --pull never private-web-service >/dev/null
web=$("${compose[@]}" ps -q private-web-service)
test -n "$web"
test "$(docker inspect --format '{{.Image}}:{{.HostConfig.NetworkMode}}:{{.HostConfig.ReadonlyRootfs}}:{{len .HostConfig.PortBindings}}:{{.HostConfig.Privileged}}:{{.HostConfig.LogConfig.Type}}:{{.HostConfig.RestartPolicy.Name}}:{{.Config.User}}' "$web")" = "$runtime_id:host:true:0:false:none:no:10001:10001"
test "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/arrpilot"}}{{.Name}}{{end}}{{end}}' "$web")" = "$volume"
test "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/run/arrpilot/installation.key"}}{{.Type}}:{{.RW}}{{end}}{{end}}' "$web")" = bind:false
healthy=0
for ((i=0;i<35;i++)); do
  if [[ $(docker inspect --format '{{.State.Health.Status}}' "$web") == healthy ]]; then healthy=1; break; fi
  sleep 1
done
test "$healthy" = 1
observed=$(listener)
test "$observed" = "127.0.0.1:$ARRPILOT_PRIVATE_WEB_PORT"
origin="http://127.0.0.1:$ARRPILOT_PRIVATE_WEB_PORT"
request=(curl --noproxy '*' --silent --show-error --max-time 4)
"${request[@]}" --fail "$origin/health/live" | jq -e '. == {status:"ok"}' >/dev/null
status() { "${request[@]}" --output /dev/null --write-out '%{http_code}' "$@"; }
test "$(status "$origin/")" = 303
test "$(status "$origin/api/v1/demo/instance-drafts")" = 401
test "$(status -H 'Host: fixture.invalid' "$origin/health/live")" = 403
"${compose[@]}" stop private-web-service >/dev/null
test "$(docker inspect --format '{{.State.ExitCode}}:{{.State.OOMKilled}}' "$web")" = 0:false
observed=$(listener)
test -z "$observed"
doctor | jq -e '.database == "verified" and .administrator == "missing" and .secondFactor == "unchecked"' >/dev/null
echo "Private candidate service bound only to loopback, denied forged host and unauthenticated source access, and released the initialized volume."
