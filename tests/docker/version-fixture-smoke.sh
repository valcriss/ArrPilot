#!/usr/bin/env bash
# Explicit native qualification for synthetic local version images only.
# No registry push, external service, or production-ready assertion.
set -euo pipefail
version=${1:?numeric synthetic version}
runtime=${2:?local version fixture runtime}
initializer=${3:?local version fixture initializer}
[[ "$version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ && ${#version} -le 64 ]]
[[ "$runtime" == arrpilot-local:version-fixture-* && "$initializer" == arrpilot-local:version-fixture-* && "$runtime" != "$initializer" ]]
case "$(uname -m)" in x86_64) arch=amd64 ;; aarch64) arch=arm64 ;; *) exit 2 ;; esac
if [[ -n "${DOCKER_CONTEXT:-}" ]]; then
  socket=$(docker context inspect "$DOCKER_CONTEXT" --format '{{.Endpoints.docker.Host}}')
elif [[ -n "${DOCKER_HOST:-}" ]]; then
  socket=$DOCKER_HOST
else
  socket=$(docker context inspect "$(docker context show)" --format '{{.Endpoints.docker.Host}}')
fi
[[ "$socket" == unix:///* ]]
engine=$(docker info --format '{{.OSType}}/{{.Architecture}}')
[[ "$engine" == "linux/$arch" || "$engine" == "linux/$(uname -m)" ]]
revision=$(git rev-parse --verify HEAD)
for role in server initializer; do
  if [[ "$role" == server ]]; then ref=$runtime; else ref=$initializer; fi
  observed=$(docker image inspect --format '{{.Os}}/{{.Architecture}} {{index .Config.Labels "org.opencontainers.image.revision"}} {{index .Config.Labels "org.arrpilot.kit.role"}} {{index .Config.Labels "org.opencontainers.image.version"}} {{index .Config.Labels "org.arrpilot.kit.version-fixture"}}' "$ref")
  [[ "$observed" == "linux/$arch $revision $role $version true" ]]
done
opts=(--rm --pull never --network none --read-only --cap-drop ALL --security-opt no-new-privileges
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m --init --entrypoint node)
expected="{\"component\":\"@arrpilot/server\",\"version\":\"$version\"}"
test "$(docker run "${opts[@]}" "$runtime" /app/apps/server/dist/local-admin.js version)" = "$expected"
test "$(docker run "${opts[@]}" "$initializer" /workspace/apps/server/dist/local-admin.js version)" = "$expected"
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# The standard smoke exercises boot, migrations, isolated consent and the
# packaged MCP SDK identity assertion against the package version.
bash "$here/smoke.sh" "$runtime" "$initializer"
printf 'Native synthetic version fixture checked; no release or publication qualified.\n'
