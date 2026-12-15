#!/usr/bin/env bash
set -euo pipefail

platform=${1:?Use linux/amd64 or linux/arm64}
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$here/../.." && pwd)
tool="$root/docker/test-kit/offline-images.mjs"
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
bundle="$scratch/bundle"
receipt=$(node "$tool" export "$bundle" "$platform" arrpilot-local:smoke arrpilot-local:init)
sha=$(node -e 'console.log(JSON.parse(process.argv[1]).manifestSha256)' "$receipt")
node "$tool" verify "$bundle" "$sha" > "$scratch/receipt.json"
node "$tool" preflight "$bundle" "$sha" > "$scratch/preflight.json"
cmp "$scratch/receipt.json" "$scratch/preflight.json"
python3 - "$bundle" "$platform" <<'PY'
import hashlib, json, pathlib, sys, tarfile
base, platform = pathlib.Path(sys.argv[1]), sys.argv[2]
manifest = json.loads((base / "images.manifest.json").read_text())
assert manifest["platform"] == platform
expected = {manifest[key]["ref"]:manifest[key]["id"] for key in ("server", "initializer")}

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
        for tag in entry["RepoTags"]:
            tag = tag.removeprefix("docker.io/library/")
            assert tag not in tags
            tags[tag] = identity
    assert tags == expected
PY
node "$tool" verify-loaded "$bundle" "$sha" > "$scratch/loaded.json"
node -e '
  const assert = require("node:assert/strict");
  const [manifest, report] = process.argv.slice(1).map(path => require(path));
  assert.deepEqual(report, {
    status: "loaded-images-verified",
    platform: manifest.platform,
    server: manifest.server,
    initializer: manifest.initializer,
  });
' "$scratch/receipt.json" "$scratch/loaded.json"
node "$tool" ready-kit "$bundle" "$sha" "$scratch/verified-images.env"
bash "$here/offline-kit-smoke.sh" arrpilot-local:smoke arrpilot-local:init "$scratch/verified-images.env"
printf 'x' >> "$bundle/images.tar"
if node "$tool" verify "$bundle" "$sha" >/dev/null 2>&1; then
  echo "The verifier accepted a changed image archive." >&2
  exit 1
fi
echo "Verified native offline image export, exact image identities and refusal of changed bytes."
