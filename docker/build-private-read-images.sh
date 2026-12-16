#!/usr/bin/env bash
# Build the trial images from committed sources; never start containers or publish.
set -euo pipefail

fail() { printf '%s\n' "$1" >&2; exit 2; }
[[ "$(uname -s)" == Linux ]] || fail "A native Linux Docker Engine is required."
case "$(uname -m)" in
  x86_64) arch=amd64 ;;
  aarch64) arch=arm64 ;;
  *) fail "Use a native Linux AMD64 or ARM64 host." ;;
esac
(( $# == 0 || $# == 2 )) || fail "Provide no arguments or two new arrpilot-local image references."
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
revision=$(git -C "$root" rev-parse --verify HEAD)
[[ "$revision" =~ ^[a-f0-9]{40}$ ]] || fail "A committed Git revision is required."
server=${1:-arrpilot-local:trial-$revision-server}
initializer=${2:-arrpilot-local:trial-$revision-init}
for ref in "$server" "$initializer"; do
  [[ "$ref" =~ ^arrpilot-local:[a-z0-9][a-z0-9.-]{0,100}$ && "$ref" != arrpilot-local:latest ]] ||
    fail "Use exact new arrpilot-local tags (not latest)."
done
[[ "$server" != "$initializer" ]] || fail "Select two different image references."
unset DOCKER_DEFAULT_PLATFORM
if [[ -n "${DOCKER_CONTEXT:-}" ]]; then
  socket=$(docker context inspect "$DOCKER_CONTEXT" --format '{{.Endpoints.docker.Host}}')
elif [[ -n "${DOCKER_HOST:-}" ]]; then
  socket=$DOCKER_HOST
else
  socket=$(docker context inspect "$(docker context show)" --format '{{.Endpoints.docker.Host}}')
fi
[[ "$socket" == unix:///* ]] || fail "Refusing a non-local Docker endpoint."
engine=$(docker info --format '{{.OSType}}/{{.Architecture}}')
[[ "$engine" == "linux/$arch" || "$engine" == "linux/$(uname -m)" ]] ||
  fail "Docker Engine is not running the host Linux architecture."

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
# An exact snapshot excludes untracked files, local config and uncommitted changes.
git -C "$root" archive "$revision" | tar -xf - -C "$scratch"
images=$(docker image ls --format '{{.Repository}}:{{.Tag}}')
for ref in "$server" "$initializer"; do
  if grep -Fqx -- "$ref" <<< "$images"; then
    fail "A requested local tag already exists; choose a fresh pair. No tag will be replaced."
  fi
done
build=(docker build)
context=("$scratch")
if [[ "${ARRPILOT_CI_NODE_MIRROR:-}" == public-ecr ]]; then
  build=(bash "$scratch/docker/build-ci-node-mirror.sh" "$scratch")
  context=()
fi
"${build[@]}" --pull --platform "linux/$arch" --target runtime \
  --label "org.opencontainers.image.revision=$revision" --label org.arrpilot.kit.role=server \
  --tag "$server" "${context[@]}"
"${build[@]}" --platform "linux/$arch" --target local-init \
  --label "org.opencontainers.image.revision=$revision" --label org.arrpilot.kit.role=initializer \
  --tag "$initializer" "${context[@]}"
for role in server initializer; do
  if [[ "$role" == server ]]; then ref=$server; else ref=$initializer; fi
  labels=$(docker image inspect --format \
    '{{.Os}}/{{.Architecture}} {{index .Config.Labels "org.opencontainers.image.revision"}} {{index .Config.Labels "org.arrpilot.kit.role"}}' "$ref")
  [[ "$labels" == "linux/$arch $revision $role" ]] || fail "Unexpected image metadata after the build."
done
printf 'Built and verified the private trial pair from the exact committed snapshot.\n'
printf 'REVISION=%s\nARRPILOT_INSTALL_SERVER_IMAGE=%s\nARRPILOT_INSTALL_INIT_IMAGE=%s\n' "$revision" "$server" "$initializer"
