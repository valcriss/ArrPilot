#!/usr/bin/env bash
# Run only on an ephemeral GitHub-hosted CI runner. This rehearsal removes
# the two CI-local image references before loading the verified export.
set -euo pipefail

test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${RUNNER_OS:-}" = Linux
platform=${1:?Use linux/amd64 or linux/arm64}
case "$platform" in
  linux/amd64|linux/arm64) ;;
  *) exit 2 ;;
esac
test -z "${DOCKER_HOST:-}${DOCKER_CONTEXT:-}"
test "$(docker context show)" = default

here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$here/../.." && pwd)
tool="$root/docker/test-kit/offline-images.mjs"
revision=$(git -C "$root" rev-parse HEAD)
runtime=arrpilot-local:smoke
initializer=arrpilot-local:init
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT

receipt=$(node "$tool" export "$scratch/producer" "$platform" "$runtime" "$initializer")
sha=$(node -e 'console.log(JSON.parse(process.argv[1]).manifestSha256)' "$receipt")
node "$tool" verify "$scratch/producer" "$sha" > "$scratch/manifest.json"
test "$(node -p 'require(process.argv[1]).revision' "$scratch/manifest.json")" = "$revision"
runtime_id=$(node -p 'require(process.argv[1]).server.id' "$scratch/manifest.json")
initializer_id=$(node -p 'require(process.argv[1]).initializer.id' "$scratch/manifest.json")
test "$runtime_id" != "$initializer_id"

mkdir "$scratch/receiver"
mv "$scratch/producer/images.tar" "$scratch/producer/images.manifest.json" "$scratch/receiver/"
rmdir "$scratch/producer"
bundle="$scratch/receiver"
node "$tool" preflight "$bundle" "$sha" >/dev/null
test "$(docker image inspect --format '{{.Id}}' "$runtime")" = "$runtime_id"
test "$(docker image inspect --format '{{.Id}}' "$initializer")" = "$initializer_id"
docker image rm "$runtime" "$initializer"
for image in "$runtime" "$initializer" "$runtime_id" "$initializer_id"; do
  if docker image inspect "$image" >/dev/null 2>&1; then
    echo "The isolated CI receiver still had an exported image." >&2
    exit 1
  fi
done

node "$tool" preflight "$bundle" "$sha" >/dev/null
if node "$tool" verify-loaded "$bundle" "$sha" >/dev/null 2>&1; then
  echo "The receiver reported verified images before load." >&2
  exit 1
fi
docker image load --input "$bundle/images.tar"
node "$tool" verify-loaded "$bundle" "$sha" > "$scratch/loaded.json"
node -e '
  const assert = require("node:assert/strict");
  const [manifest, loaded] = process.argv.slice(1).map(path => require(path));
  assert.deepEqual(loaded, {
    status: "loaded-images-verified",
    platform: manifest.platform,
    revision: manifest.revision,
    server: manifest.server,
    initializer: manifest.initializer,
  });
' "$scratch/manifest.json" "$scratch/loaded.json"
echo "The native CI receiver loaded the verified private image pair from the transfer directory, with no image references or identities present before import."
