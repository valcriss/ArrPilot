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
export_to=
expected_revision=
check_only=false
fixture_version=
if [[ "${1:-}" == --version-fixture ]]; then
  (( $# == 4 )) && [[ "$2" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ && ${#2} -le 64 ]] ||
    fail "Use --version-fixture <numeric-version> <two new version-fixture local aliases>."
  fixture_version=$2
  shift 2
fi
if [[ "${1:-}" == --check-export || "${1:-}" == --export-to ]]; then
  [[ "$1" != --check-export ]] || check_only=true
  (( $# >= 4 )) && [[ -n "$2" && "$3" == --revision ]] ||
    fail "Use --export-to or --check-export with <new-directory> --revision <full-commit> before any image aliases."
  export_to=$2
  expected_revision=$4
  shift 4
fi
(( $# == 0 || $# == 2 )) || fail "Provide no aliases or two new arrpilot-local image references."
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
revision=$(git --no-replace-objects -C "$root" rev-parse --verify HEAD)
[[ "$revision" =~ ^[a-f0-9]{40}$ ]] || fail "A committed Git revision is required."
if [[ -n "$export_to" ]]; then
  [[ "$expected_revision" =~ ^[a-f0-9]{40}$ && "$revision" == "$expected_revision" ]] ||
    fail "Check out the exact requested commit before exporting."
  [[ ! -e "$export_to" && ! -L "$export_to" ]] || fail "Choose a new private export directory."
  command -v node >/dev/null && command -v python3 >/dev/null ||
    fail "Node and Python 3 are required to export the private kit."
fi
server=${1:-arrpilot-local:trial-$revision-server}
initializer=${2:-arrpilot-local:trial-$revision-init}
for ref in "$server" "$initializer"; do
  [[ "$ref" =~ ^arrpilot-local:[a-z0-9][a-z0-9.-]{0,100}$ && "$ref" != arrpilot-local:latest ]] ||
    fail "Use exact new arrpilot-local tags (not latest)."
done
if [[ -n "$fixture_version" ]]; then
  [[ -z "$export_to" && "$server" == arrpilot-local:version-fixture-* && "$initializer" == arrpilot-local:version-fixture-* ]] ||
    fail "Version fixtures require separate local aliases and cannot export a private kit."
  command -v python3 >/dev/null || fail "Python 3 is required for a version fixture."
fi
[[ "$server" != "$initializer" ]] || fail "Select two different image references."
unset DOCKER_DEFAULT_PLATFORM
command -v docker >/dev/null || fail "Install a native Linux Docker CLI and Engine first."
if [[ -n "${DOCKER_CONTEXT:-}" ]]; then
  socket=$(docker context inspect "$DOCKER_CONTEXT" --format '{{.Endpoints.docker.Host}}' 2>/dev/null) || fail "The selected Docker context is unavailable."
elif [[ -n "${DOCKER_HOST:-}" ]]; then
  socket=$DOCKER_HOST
else
  context=$(docker context show 2>/dev/null) || fail "The current Docker context is unavailable."
  socket=$(docker context inspect "$context" --format '{{.Endpoints.docker.Host}}' 2>/dev/null) || fail "The current Docker context is unavailable."
fi
[[ "$socket" == unix:///* ]] || fail "Refusing a non-local Docker endpoint."
engine=$(docker info --format '{{.OSType}}/{{.Architecture}}' 2>/dev/null) || fail "The local Docker Engine is not reachable with the current permissions."
[[ "$engine" == "linux/$arch" || "$engine" == "linux/$(uname -m)" ]] ||
  fail "Docker Engine is not running the host Linux architecture."

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
# An exact snapshot excludes untracked files, local config and uncommitted changes.
# Docker COPY preserves input modes. Keep the snapshot readable by the
# non-root runtime even when the caller uses a private umask for its receipt.
# The scratch directory itself remains private and only committed files enter.
git --no-replace-objects -c tar.umask=0022 -C "$root" archive "$revision" |
  (umask 022; tar -xf - -C "$scratch")
if [[ -n "$export_to" ]]; then
  for source in docker/test-kit/offline-images.mjs docker/build-private-read-kit.py; do
    [[ -f "$root/$source" && ! -L "$root/$source" && -f "$scratch/$source" && ! -L "$scratch/$source" ]] &&
      cmp -s -- "$root/$source" "$scratch/$source" ||
      fail "Restore the committed private kit tools before exporting."
  done
fi
images=$(docker image ls --format '{{.Repository}}:{{.Tag}}' 2>/dev/null) || fail "The local Docker Engine did not return the image inventory."
for ref in "$server" "$initializer"; do
  if grep -Fqx -- "$ref" <<< "$images"; then
    fail "A requested local tag already exists; choose a fresh pair. No tag will be replaced."
  fi
done
if "$check_only"; then
  printf '{"status":"producer-preflight-only","revision":"%s","platform":"linux/%s","built":false,"exported":false}\n' "$revision" "$arch"
  exit 0
fi
version_labels=()
if [[ -n "$fixture_version" ]]; then
  # The exact committed archive is disposable. The original checkout, package
  # lock and ordinary candidate remain unchanged. Mark both images as fixtures.
  python3 "$scratch/docker/release/prepare-version-fixture.py" "$scratch" \
    --version "$fixture_version" --revision "$revision"
  version_labels=(--label "org.opencontainers.image.version=$fixture_version"
    --label org.arrpilot.kit.version-fixture=true)
fi
build=(docker build)
context=("$scratch")
if [[ "${ARRPILOT_CI_NODE_MIRROR:-}" == public-ecr ]]; then
  build=(bash "$scratch/docker/build-ci-node-mirror.sh" "$scratch")
  context=()
fi
# Keep stdout reserved for the export receipt, even with Docker progress.
if [[ -n "$export_to" ]]; then exec 3>&1 1>&2; fi
"${build[@]}" --pull --platform "linux/$arch" --target runtime \
  --label "org.opencontainers.image.revision=$revision" --label org.opencontainers.image.source=https://github.com/valcriss/ArrPilot --label org.arrpilot.kit.role=server \
  "${version_labels[@]}" --tag "$server" "${context[@]}"
"${build[@]}" --platform "linux/$arch" --target local-init \
  --label "org.opencontainers.image.revision=$revision" --label org.opencontainers.image.source=https://github.com/valcriss/ArrPilot --label org.arrpilot.kit.role=initializer \
  "${version_labels[@]}" --tag "$initializer" "${context[@]}"
for role in server initializer; do
  if [[ "$role" == server ]]; then ref=$server; else ref=$initializer; fi
  labels=$(docker image inspect --format \
    '{{.Os}}/{{.Architecture}} {{index .Config.Labels "org.opencontainers.image.revision"}} {{index .Config.Labels "org.arrpilot.kit.role"}}' "$ref")
  [[ "$labels" == "linux/$arch $revision $role" ]] || fail "Unexpected image metadata after the build."
  if [[ -n "$fixture_version" ]]; then
    observed=$(docker image inspect --format \
      '{{index .Config.Labels "org.opencontainers.image.version"}} {{index .Config.Labels "org.arrpilot.kit.version-fixture"}}' "$ref")
    [[ "$observed" == "$fixture_version true" ]] || fail "Unexpected version fixture metadata."
  fi
done
printf 'Built and verified the private trial pair from the exact committed snapshot.\n'
printf 'REVISION=%s\nARRPILOT_INSTALL_SERVER_IMAGE=%s\nARRPILOT_INSTALL_INIT_IMAGE=%s\n' "$revision" "$server" "$initializer"
if [[ -n "$export_to" ]]; then
  [[ "$(git --no-replace-objects -C "$root" rev-parse --verify HEAD)" == "$revision" ]] ||
    fail "The checkout changed during the build; the local images have not been exported."
  for source in docker/test-kit/offline-images.mjs docker/build-private-read-kit.py; do
    [[ -f "$root/$source" && ! -L "$root/$source" ]] && cmp -s -- "$root/$source" "$scratch/$source" ||
      fail "The private kit tools changed during the build; the local images have not been exported."
  done
  node "$root/docker/test-kit/offline-images.mjs" export-private-kit "$export_to" \
    "linux/$arch" "$server" "$initializer" "$revision" >&3
fi
