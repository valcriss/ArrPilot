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
cleanup() {
  docker rm -f "$name" "$empty" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# Check the actual final image, including a non-root identity without overriding USER.
test "$(docker image inspect --format '{{.Config.User}}' "$image")" = 10001:10001
test "$(docker image inspect --format '{{.Config.User}}' "$initializer")" = 10001:10001
docker run --rm "${runtime[@]}" --entrypoint sh "$image" -ec '
  for tool in git python3 g++ make pnpm; do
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
docker volume create "$volume" >/dev/null
mount=(--mount "type=volume,source=$volume,target=/var/lib/arrpilot")

# An ordinary boot on a new volume stays diagnostic and does not migrate.
docker run -d --name "$empty" "${runtime[@]}" "${mount[@]}" "${env[@]}" \
  --env ARRPILOT_SMOKE_EMPTY=1 "$image" >/dev/null
docker exec -i --workdir /app/apps/server "$empty" node --input-type=module < "$here/probe.mjs"
docker stop "$empty" >/dev/null
test "$(docker inspect --format '{{.State.ExitCode}}:{{.State.OOMKilled}}' "$empty")" = 0:false

# Apply real migrations separately, then prove a second run preserves state.
test "$(docker run --rm "${runtime[@]}" "${mount[@]}" "$initializer")" = initialized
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
  docker run --rm -i "${runtime[@]}" "${mount[@]}" "${env[@]}" \
    --env "ARRPILOT_SMOKE_ADMIN_PHASE=$1" --workdir /app/apps/server --entrypoint node \
    "$image" --input-type=module < "$here/admin-journey.mjs"
}
admin bootstrap
admin enroll
docker start "$name" >/dev/null
docker exec -i --env ARRPILOT_SMOKE_EXPECT_ADMIN=1 --workdir /app/apps/server \
  "$name" node --input-type=module < "$here/probe.mjs"
stop
admin login
echo "Local image lifecycle and isolated first-admin journey verified."
