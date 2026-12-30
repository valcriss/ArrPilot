#!/usr/bin/env bash
set -euo pipefail

image=${1:?Pass the locally built runtime image}
initializer=${2:?Pass the locally built local-init image}
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
suffix="$(date +%s)-$$"
name="arrpilot-local-smoke-$suffix"
volume="arrpilot-local-smoke-$suffix"
empty="arrpilot-local-empty-$suffix"
db=/var/lib/arrpilot/data/arrpilot.sqlite
health=/app/docker/local-healthcheck.mjs
runtime=(--network none --read-only --cap-drop ALL --security-opt no-new-privileges
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m --init --stop-timeout 60
  --log-opt max-size=10m --log-opt max-file=5)
env=(--env "ARRPILOT_DATABASE_FILE=$db" --env ARRPILOT_PORT=3451)
fixture_tls=""
cleanup() {
  if [[ -n "$fixture_tls" ]]; then rm -rf -- "$fixture_tls"; fi
  docker rm -f "$name" "$empty" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# Check the actual final image, including a non-root identity without overriding USER.
test "$(docker image inspect --format '{{.Config.User}}' "$image")" = 10001:10001
test "$(docker image inspect --format '{{.Config.User}}' "$initializer")" = 10001:10001
docker run --rm "${runtime[@]}" --entrypoint sh "$image" -ec '
  for tool in git python3 g++ make pnpm npm npx yarn corepack; do
    if command -v "$tool"; then exit 1; fi
  done
  for pkg in typescript vitest playwright storybook prisma; do
    test -z "$(find /app/node_modules -type d -name "$pkg" -print -quit)"
  done
  node apps/server/dist/local-admin.js --help
  if node apps/server/dist/local-admin.js bootstrap-serve; then
    echo "Setup should refuse a non-interactive process" >&2
    exit 1
  else
    test "$?" = 2
  fi
'
# The migration/maintenance image retains its pinned CLI, not the build toolchain.
docker run --rm "${runtime[@]}" --entrypoint sh "$initializer" -ec '
  for tool in git python3 g++ make pnpm npm npx yarn corepack; do
    if command -v "$tool"; then exit 1; fi
  done
  test ! -d /usr/local/lib/node_modules
  for pkg in typescript vitest playwright storybook; do
    test -z "$(find /workspace/node_modules -type d -name "$pkg" -print -quit)"
  done
  test -n "$(find /workspace/node_modules -type d -name prisma -print -quit)"
  node --input-type=module -e "import { createRequire } from \"node:module\"; createRequire(\"/workspace/packages/database/src/pinned-prisma-deploy.mjs\").resolve(\"prisma/build/index.js\")"
'
docker volume create "$volume" >/dev/null
mount=(--mount "type=volume,source=$volume,target=/var/lib/arrpilot")
cli=/app/apps/server/dist/local-admin.js
doctor_status() {
  local expected=$1 output
  shift
  output=$("$@")
  if [[ "$output" != "$expected" ]]; then
    echo "Unexpected installation diagnostic" >&2
    return 1
  fi
}
doctor_json() {
  printf '{"database":"%s","administrator":"%s","secondFactor":"%s","process":"%s","encryptionKey":"%s","readiness":"not-assessed"}' "$@"
}
offline_doctor() {
  docker run --rm "${runtime[@]}" "${mount[@]}" "${env[@]}" \
    "$@" --entrypoint node "$image" "$cli" doctor
}

# An ordinary boot on a new volume stays diagnostic and does not migrate.
docker run -d --name "$empty" "${runtime[@]}" "${mount[@]}" "${env[@]}" \
  --env ARRPILOT_SMOKE_EMPTY=1 "$image" >/dev/null
ui_entry=$(docker exec -i "$empty" node --input-type=module - /app/apps/web/dist < "$here/web-assets.mjs")
# Build-only MCP App: a self-contained sandbox resource, not a separate listener.
docker exec "$empty" node --input-type=module -e 'import assert from "node:assert/strict"; import { loadLibraryOverviewApp, loadGroupedCalendarApp, loadSourceDiagnosticsApp, loadDownloadQueueApp, loadInstanceHealthApp } from "/app/apps/server/dist/http/local-mcp-library-app.js"; assert.ok(loadLibraryOverviewApp(), "Missing or invalid self-contained MCP App asset"); assert.ok(loadGroupedCalendarApp(), "Missing or invalid grouped calendar MCP App asset"); assert.ok(loadSourceDiagnosticsApp(), "Missing or invalid source diagnostics MCP App asset"); assert.ok(loadDownloadQueueApp(), "Missing or invalid download queue MCP App asset"); assert.ok(loadInstanceHealthApp(), "Missing or invalid instance health MCP App asset");' >/dev/null
[[ "$ui_entry" =~ ^/assets/[a-zA-Z0-9_-]+\.js$ ]]
docker exec -i --env "ARRPILOT_SMOKE_WEB_ASSET=$ui_entry" --workdir /app/apps/server \
  "$empty" node --input-type=module < "$here/probe.mjs"
doctor_status "$(doctor_json missing unchecked unchecked responding not-configured)" \
  docker exec "$empty" node "$cli" doctor
# A deployment review in the packaged binary is advisory and doesn't read
# mounted secrets or change the server. These paths are intentionally absent.
review_exit=0
incomplete_review=$(docker exec "$empty" node "$cli" review-deployment) || review_exit=$?
test "$review_exit" = 3
[[ "$incomplete_review" == '{"status":"needs-review",'* ]]
doctor_status '{"status":"syntax-checked","checks":{"publicOrigin":"https-origin","bindAddress":"loopback","publishedPort":"valid","trustedProxy":"explicit-addresses","encryptionKey":"file-declared","sessionSecret":"file-declared","secrets":"not-verified"},"readiness":"not-assessed","verified":{"files":false,"https":false,"proxyTraffic":false,"database":false}}' \
  docker exec \
    --env ARRPILOT_PUBLIC_URL=https://arrpilot.fixture.invalid \
    --env ARRPILOT_TRUST_PROXY=127.0.0.1 \
    --env ARRPILOT_ENCRYPTION_KEY_FILE=/run/secrets/fixture-key \
    --env ARRPILOT_SESSION_SECRET_FILE=/run/secrets/fixture-session \
    "$empty" node "$cli" review-deployment
# Production preparation exercises actual private files in a disposable tmpfs,
# without opening a DB, exposing a port, applying settings or claiming readiness.
docker exec -i "$empty" node --input-type=module - "$cli" < "$here/production-preflight.mjs"
docker stop "$empty" >/dev/null
test "$(docker inspect --format '{{.State.ExitCode}}:{{.State.OOMKilled}}' "$empty")" = 0:false

# An invalid fixture is classified without replacing it or printing its path.
invalid=/var/lib/arrpilot/data/invalid-fixture.sqlite
docker run --rm "${runtime[@]}" "${mount[@]}" --entrypoint node "$image" \
  -e 'require("node:fs").writeFileSync(process.argv[1], "not-sqlite", {flag:"wx"})' "$invalid"
doctor_status "$(doctor_json schema-unverified unchecked unchecked unavailable not-configured)" \
  offline_doctor --env "ARRPILOT_DATABASE_FILE=$invalid"
docker run --rm "${runtime[@]}" "${mount[@]}" --entrypoint node "$image" \
  -e 'if (require("node:fs").readFileSync(process.argv[1], "utf8") !== "not-sqlite") process.exit(1)' "$invalid"

# Apply real migrations separately, then prove a second run preserves state.
test "$(docker run --rm "${runtime[@]}" "${mount[@]}" "$initializer")" = initialized
doctor_status "$(doctor_json verified missing unchecked unavailable not-configured)" offline_doctor
docker run --rm -i "${runtime[@]}" "${mount[@]}" "${env[@]}" \
  --env ARRPILOT_SMOKE_SET_PREFERENCE=1 --workdir /app/apps/server --entrypoint node \
  "$image" --input-type=module < "$here/probe.mjs"
test "$(docker run --rm "${runtime[@]}" "${mount[@]}" "$initializer")" = already-initialized

docker run -d --name "$name" "${runtime[@]}" "${mount[@]}" "${env[@]}" "$image" >/dev/null
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}:{{.HostConfig.ReadonlyRootfs}}:{{len .HostConfig.PortBindings}}' "$name")" = none:true:0
test -z "$(docker port "$name")"

probe() {
  docker exec -i --workdir /app/apps/server "$name" node --input-type=module < "$here/probe.mjs"
}
stop() {
  docker stop "$name" >/dev/null
  test "$(docker inspect --format '{{.State.ExitCode}}:{{.State.OOMKilled}}' "$name")" = 0:false
}
probe
docker exec "$name" node "$health"
doctor_status "$(doctor_json busy unchecked unchecked responding not-configured)" \
  docker exec "$name" node "$cli" doctor
for ((attempt=0; attempt<35; attempt++)); do
  state=$(docker inspect --format '{{.State.Health.Status}}' "$name")
  if [[ "$state" != starting ]]; then break; fi
  sleep 1
done
test "$state" = healthy
stop
docker start "$name" >/dev/null
probe
stop

# Separate networkless processes exercise the real private bootstrap and TOTP
# flows. Only the test harness serves the login route.
admin() {
  local phase=$1
  shift
  docker run --rm -i "${runtime[@]}" "${mount[@]}" "${env[@]}" \
    --env "ARRPILOT_SMOKE_ADMIN_PHASE=$phase" "$@" --workdir /app/apps/server --entrypoint node \
    "$image" --input-type=module < "$here/admin-journey.mjs"
}
admin bootstrap
doctor_status "$(doctor_json verified configured missing unavailable readable-format)" \
  offline_doctor --env ARRPILOT_ENCRYPTION_KEY_FILE=/var/lib/arrpilot/data/.admin-journey/key-fixture
admin enroll
doctor_status "$(doctor_json verified configured confirmed unavailable readable-format)" \
  offline_doctor --env ARRPILOT_ENCRYPTION_KEY_FILE=/var/lib/arrpilot/data/.admin-journey/key-fixture
docker start "$name" >/dev/null
docker exec -i --env ARRPILOT_SMOKE_EXPECT_ADMIN=1 --workdir /app/apps/server \
  "$name" node --input-type=module < "$here/probe.mjs"
stop
fixture_tls=$(mktemp -d)
openssl req -new -x509 -nodes -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 \
  -days 1 -subj /CN=arrpilot.sqlite-rehearsal.test \
  -addext subjectAltName=DNS:arrpilot.sqlite-rehearsal.test \
  -keyout "$fixture_tls/key.pem" -out "$fixture_tls/cert.pem" 2>/dev/null
ARRPILOT_SMOKE_TLS_KEY="$(base64 -w0 "$fixture_tls/key.pem")" \
ARRPILOT_SMOKE_TLS_CERT="$(base64 -w0 "$fixture_tls/cert.pem")" \
  admin login --env ARRPILOT_SMOKE_TLS_KEY --env ARRPILOT_SMOKE_TLS_CERT
echo "Isolated SQLite browser rehearsal startup, source gating, restart and TLS Web bundle verified."
# Exercise the same restrictive inherited umask as candidate publication.
(umask 077; bash "$here/oauth-https-smoke.sh" "$image" "$initializer")
echo "Local image lifecycle and isolated first-admin journey verified."
