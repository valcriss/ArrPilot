#!/usr/bin/env bash
# Only disposable local test image references and a unique project are permitted.
set -euo pipefail
runtime=${1:?runtime image}
initializer=${2:?initializer image}
[[ "$runtime" == arrpilot-local:* && "$initializer" == arrpilot-local:* && "$runtime" != "$initializer" ]]
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
compose="$root/docker/recette/compose.yaml"
project="arrpilot-candidate-smoke-$(date +%s)-$$"
tmp=$(mktemp -d)
export ARRPILOT_RUNTIME_DIGEST="sha256:$(printf 'a%.0s' {1..64})"
export ARRPILOT_INIT_DIGEST="sha256:$(printf 'b%.0s' {1..64})"
docker compose -f "$compose" -p "$project" config --format json >"$tmp/config.json"
python3 "$root/docker/recette/verify-compose.py" "$tmp/config.json" "$ARRPILOT_RUNTIME_DIGEST" "$ARRPILOT_INIT_DIGEST" --project "$project"
cat > "$tmp/local.yaml" <<YAML
services:
  first-run:
    image: "$initializer"
    pull_policy: never
  server:
    image: "$runtime"
    pull_policy: never
YAML
command=(docker compose -f "$compose" -f "$tmp/local.yaml" -p "$project")
cleanup() { "${command[@]}" down -v --remove-orphans >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
"${command[@]}" up -d --pull never
server=$("${command[@]}" ps -q server)
init=$("${command[@]}" ps -aq first-run)
[[ -n "$server" && -n "$init" ]]
[[ $(docker inspect --format '{{.State.ExitCode}}:{{.State.Status}}' "$init") == 0:exited ]]
[[ $(docker inspect --format '{{.HostConfig.NetworkMode}}:{{.HostConfig.ReadonlyRootfs}}:{{len .HostConfig.PortBindings}}' "$server") == none:true:0 ]]
wait_health() {
 for ((i=0;i<30;i++)); do
    [[ $(docker inspect --format '{{.State.Health.Status}}' "$server") == healthy ]] && return
    sleep 1
 done
 return 1
}
wait_health
docker exec "$server" node /app/docker/local-healthcheck.mjs
[[ $(docker exec "$server" node /app/docker/local-readiness-probe.mjs) == not-ready ]]
"${command[@]}" restart server
wait_health
docker exec "$server" node /app/docker/local-healthcheck.mjs
"${command[@]}" stop server
# The initialized database is still the exact volume, verified by the packaged CLI.
report=$("${command[@]}" run --rm --no-deps --pull never --entrypoint node server /app/apps/server/dist/local-admin.js doctor)
jq -e '.database == "verified" and .administrator == "missing" and .secondFactor == "unchecked"' <<<"$report"
echo "Isolated candidate Compose initialized the private volume, passed liveness and restart, and correctly remains not ready for user login."

# On disposable GitHub-hosted Linux runners only, exercise the actual private
# service on the exact same already-loaded pair (also after anonymous GHCR pull).
if [[ ${GITHUB_ACTIONS:-} == true ]]; then
  bash "$root/tests/docker/private-web-service-native-smoke.sh" "$runtime" "$initializer"
fi
