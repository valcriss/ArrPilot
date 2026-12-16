#!/usr/bin/env bash
set -euo pipefail

platform=${1:?Use linux/amd64 or linux/arm64}
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$here/../.." && pwd)
tool="$root/docker/test-kit/offline-images.mjs"
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
bundle="$scratch/bundle"
revision=$(git -C "$root" rev-parse HEAD)
receipt=$(node "$tool" export "$bundle" "$platform" arrpilot-local:smoke arrpilot-local:init)
sha=$(node -e 'console.log(JSON.parse(process.argv[1]).manifestSha256)' "$receipt")
node "$tool" verify "$bundle" "$sha" > "$scratch/receipt.json"
node "$tool" preflight "$bundle" "$sha" > "$scratch/preflight.json"
cmp "$scratch/receipt.json" "$scratch/preflight.json"
python3 - "$bundle" "$platform" "$revision" <<'PY'
import hashlib, json, pathlib, sys, tarfile
base, platform, revision = pathlib.Path(sys.argv[1]), sys.argv[2], sys.argv[3]
manifest = json.loads((base / "images.manifest.json").read_text())
assert manifest["platform"] == platform
assert manifest["format"] == "arrpilot-offline-images-v2"
assert manifest["revision"] == revision
expected = {manifest[key]["ref"]:(manifest[key]["id"], key) for key in ("server", "initializer")}

# Read only known metadata from our own Docker save archive. Never extract it
# into the filesystem and never load or retag anything as part of this test.
with tarfile.open(base / "images.tar", "r:") as archive:
    member = archive.getmember("manifest.json")
    assert member.isfile() and member.size < 256 * 1024
    entries = json.load(archive.extractfile(member))
    tags = {}
    for entry in entries:
        config = archive.getmember(entry["Config"])
        assert config.isfile() and config.size < 1024 * 1024
        payload = archive.extractfile(config).read()
        identity = "sha256:" + hashlib.sha256(payload).hexdigest()
        fields = json.loads(payload)
        assert fields["os"] + "/" + fields["architecture"] == platform
        labels = fields["config"]["Labels"]
        assert labels["org.opencontainers.image.revision"] == revision
        for tag in entry["RepoTags"]:
            tag = tag.removeprefix("docker.io/library/")
            assert tag not in tags
            tags[tag] = (identity, labels["org.arrpilot.kit.role"])
    assert tags == expected
PY
if [[ -n "${ARRPILOT_KIT_PREVIOUS_REVISION:-}" ]]; then
  code=0
  reason=$(node "$tool" export "$scratch/mixed-build" "$platform" arrpilot-local:smoke arrpilot-local:previous-init 2>&1) || code=$?
  test "$code" = 1
  test "$reason" = "Image roles must match and declare the same full source revision"
  test ! -e "$scratch/mixed-build"
fi
code=0
reason=$(node "$tool" export "$scratch/swapped-roles" "$platform" arrpilot-local:init arrpilot-local:smoke 2>&1) || code=$?
test "$code" = 1
test "$reason" = "Image roles must match and declare the same full source revision"
test ! -e "$scratch/swapped-roles"
echo "Offline image bundle verified both build roles and their source revision, and refused swapped or mixed pairs."
node "$tool" verify-loaded "$bundle" "$sha" > "$scratch/loaded.json"
node -e '
  const assert = require("node:assert/strict");
  const [manifest, report] = process.argv.slice(1).map(path => require(path));
  assert.deepEqual(report, {
    status: "loaded-images-verified",
    platform: manifest.platform,
    revision: manifest.revision,
    server: manifest.server,
    initializer: manifest.initializer,
  });
' "$scratch/receipt.json" "$scratch/loaded.json"
node "$tool" ready-kit "$bundle" "$sha" "$scratch/verified-images.env"
# Verify an untouched disposable namespace, then independently check a named
# orphan volume and a stopped container. Nothing is run by the reviewer.
suffix=$(basename "$scratch" | tr -cd 'A-Za-z0-9' | tr '[:upper:]' '[:lower:]')
project="arrpilot-prestart-$suffix"
volume="${project}_fixture-data"
guard="${project}-unstarted"
review() {
  node "$tool" review-first-start "$bundle" "$sha" "$scratch/verified-images.env" "$project"
}
assert_review() {
  local status=$1 state=$2 volume_state=$3 container_state=$4 code=0 output
  output=$(review) || code=$?
  test "$code" = "$status"
  node -e '
    const assert = require("node:assert/strict");
    const [json, status, volume, container, platform, revision] = process.argv.slice(1);
    assert.deepEqual(JSON.parse(json), {
      status, platform, revision, images: "verified", environment: "matched", volume,
      container, exclusive: false, runtimeBoot: "not-checked", effect: "none",
    });
  ' "$output" "$state" "$volume_state" "$container_state" "$platform" "$revision"
}
assert_review 0 no-project-resources-observed none-observed none-observed
test -z "$(docker container ls --all --filter "label=com.docker.compose.project=$project" --quiet)"
test -z "$(docker volume ls --filter "name=^$volume$" --format '{{.Name}}')"
cleanup_review() {
  local status=$?
  trap - EXIT
  if [[ -n "${created_container:-}" ]]; then
    docker container rm "$created_container" >/dev/null || status=1
  fi
  if [[ "${created_volume:-}" = yes ]]; then
    docker volume rm "$volume" >/dev/null || status=1
  fi
  rm -rf -- "$scratch"
  exit "$status"
}
trap cleanup_review EXIT
docker volume create "$volume" >/dev/null
created_volume=yes
assert_review 4 blocked present none-observed
docker volume rm "$volume" >/dev/null
created_volume=no
created_container=$(docker container create --pull never --network none --read-only --name "$guard" \
  --label "com.docker.compose.project=$project" arrpilot-local:smoke)
assert_review 4 blocked none-observed present
test "$(docker container inspect --format '{{.State.Status}}' "$created_container")" = created
docker container rm "$created_container" >/dev/null
created_container=""
assert_review 0 no-project-resources-observed none-observed none-observed
echo "Offline first-start review verified the exact environment and refused both existing resources without starting a container."
bash "$here/offline-kit-smoke.sh" arrpilot-local:smoke arrpilot-local:init "$scratch/verified-images.env" "$bundle" "$sha"
printf 'x' >> "$bundle/images.tar"
if node "$tool" verify "$bundle" "$sha" >/dev/null 2>&1; then
  echo "The verifier accepted a changed image archive." >&2
  exit 1
fi
echo "Verified native offline image export, exact image identities and refusal of changed bytes."
