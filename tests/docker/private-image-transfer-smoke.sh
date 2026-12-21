#!/usr/bin/env bash
# Run only on an ephemeral GitHub-hosted CI runner. The receiver uses
# a separate Docker Engine with no pre-existing images, volumes or cache.
set -euo pipefail

test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${RUNNER_OS:-}" = Linux
platform=${1:?Use linux/amd64 or linux/arm64}
case "$platform" in
  linux/amd64|linux/arm64) ;;
  *) exit 2 ;;
esac
# Never publish a native success summary for a simulated or cross-arch run.
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  case "$platform:$(uname -m)" in
    linux/amd64:x86_64|linux/arm64:aarch64) ;;
    *) echo "The trial summary requires a native runner." >&2; exit 1 ;;
  esac
  test -n "${ARRPILOT_PINNED_NATIVE_ROOT:-}"
fi
test -z "${DOCKER_HOST:-}${DOCKER_CONTEXT:-}"
test "$(docker context show)" = default

here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$here/../.." && pwd)
tool="$root/docker/test-kit/offline-images.mjs"
revision=$(git -C "$root" rev-parse HEAD)
runtime=arrpilot-local:smoke
initializer=arrpilot-local:init
scratch=$(mktemp -d)
suffix=$(basename -- "$scratch" | tr -cd 'A-Za-z0-9')
test -n "$suffix"
unit="arrpilot-receiver-$suffix"
runtime_unit="$unit-runtime"
receiver_ns="/run/netns/$unit"
namespace_created=no
runtime_started=no
started=no
finished=no
cleanup() {
  local status=$? mount_status=0
  trap - EXIT
  if [[ "$status" == 0 && "$finished" == yes && -n "${ARRPILOT_CANDIDATE_EVIDENCE:-}" ]]; then
    # Keep only verified public identity fields, not the tested image archives.
    if [[ -z "${GITHUB_STEP_SUMMARY:-}" ]]; then
      status=1
    else
      python3 "$here/private-candidate-evidence.py" record "$scratch/manifest.json" \
        "$revision" "$platform" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" \
        "$sha" "$kit_sha" "$ARRPILOT_CANDIDATE_EVIDENCE" || status=1
      if [[ "$status" == 0 && -n "${ARRPILOT_SAVED_OCI_EVIDENCE:-}" ]]; then
        python3 "$here/private-candidate-evidence.py" verify-saved "$ARRPILOT_CANDIDATE_EVIDENCE" \
          "$bundle/images.tar" "$ARRPILOT_SAVED_OCI_EVIDENCE" || status=1
      fi
    fi
  fi
  if [[ "$started" == yes ]]; then
    if [[ "$status" != 0 ]]; then
      sudo -n journalctl -u "$unit.service" --no-pager -n 40 >&2 || true
    fi
    sudo -n systemctl stop "$unit.service" || exit 1
    # Docker can leave the default namespace bind-mounted after shutdown.
    # Touch only the exact path under this receiver's disposable exec root.
    if sudo -n test -e "$scratch/exec/netns/default"; then
      sudo -n mountpoint -q --nofollow -- "$scratch/exec/netns/default" || mount_status=$?
      case "$mount_status" in
        0) sudo -n umount -- "$scratch/exec/netns/default" || exit 1 ;;
        32) ;;
        *) exit 1 ;;
      esac
    fi
  fi
  if [[ "$runtime_started" == yes ]]; then
    sudo -n systemctl stop "$runtime_unit.service" || exit 1
  fi
  if [[ "$namespace_created" == yes ]]; then
    sudo -n ip netns del "$unit" || exit 1
  fi
  sudo -n rm -rf --one-file-system -- "$scratch" || status=1
  if [[ "$status" == 0 && "$finished" == yes ]]; then
    # Compare the host link after stopping the receiver, not just during boot.
    if [[ "$(cat "/sys/class/net/$producer_bridge/ifindex")" != "$producer_ifindex" ]]; then
      echo "The producer Docker bridge did not survive the receiver rehearsal." >&2
      exit 1
    fi
    echo "The receiver used a separate loopback-only network namespace and left the producer Docker bridge unchanged."
    echo "A distinct empty Docker Engine loaded the pair, ran the extracted private read journey, and retained no test containers or volumes."
    if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
      python3 "$here/private-trial-summary.py" "$revision" "$platform" >> "$GITHUB_STEP_SUMMARY" || exit 1
    fi
  fi
  exit "$status"
}
trap cleanup EXIT

producer="$scratch/producer"
if [[ -n "${ARRPILOT_PRIVATE_PRODUCER:-}" ]]; then
  producer=$ARRPILOT_PRIVATE_PRODUCER
  test "$producer" = "${RUNNER_TEMP:?}/arrpilot-native-producer"
  receipt=$(cat "$producer.json")
else
  receipt=$(node "$tool" export-private-kit "$producer" "$platform" "$runtime" "$initializer" "$revision")
fi
test "$(node -p 'JSON.parse(process.argv[1]).status' "$receipt")" = private-kit-exported
test "$(node -p 'JSON.parse(process.argv[1]).platform' "$receipt")" = "$platform"
test "$(node -p 'JSON.parse(process.argv[1]).revision' "$receipt")" = "$revision"
kit_sha=$(node -p 'JSON.parse(process.argv[1]).kitSha256' "$receipt")
echo "The packaged producer exported the exact matching images and configuration ZIP in one local command."
sha=$(node -e 'console.log(JSON.parse(process.argv[1]).manifestSha256)' "$receipt")
node "$tool" verify "$producer" "$sha" > "$scratch/manifest.json"
test "$(node -p 'require(process.argv[1]).revision' "$scratch/manifest.json")" = "$revision"
runtime_id=$(node -p 'require(process.argv[1]).server.id' "$scratch/manifest.json")
initializer_id=$(node -p 'require(process.argv[1]).initializer.id' "$scratch/manifest.json")
test "$runtime_id" != "$initializer_id"

# Replay reception with only the trusted tools handed to the receiver.
# Do not extract runnable tools from the transfer being validated.
receiver_tools="$scratch/receiver-tools"
mkdir -m 700 "$receiver_tools"
git -C "$root" archive "$revision" -- docker/test-kit/offline-images.mjs docker/build-private-read-kit.py \
  | tar -xf - -C "$receiver_tools"
test "$(find "$receiver_tools" -type f | wc -l)" -eq 2
test ! -e "$receiver_tools/.git"
test ! -e "$receiver_tools/node_modules"
tool="$receiver_tools/docker/test-kit/offline-images.mjs"
kit_tool="$receiver_tools/docker/build-private-read-kit.py"
mkdir "$scratch/receiver"
mv "$producer/images.tar" "$producer/images.manifest.json" \
  "$producer/private-read.zip" "$scratch/receiver/"
rmdir "$producer"
if [[ -n "${ARRPILOT_PRIVATE_PRODUCER:-}" ]]; then rm -- "$producer.json"; fi
bundle="$scratch/receiver"
# Use only a private Unix socket, a dedicated image store and the
# built-in host/none networks inside an isolated loopback namespace.
# The same-namespace rehearsal damaged the producer bridge on shutdown.
producer_root=$(docker info --format '{{.DockerRootDir}}')
producer_bridge=$(docker network inspect bridge --format '{{index .Options "com.docker.network.bridge.name"}}')
[[ "$producer_bridge" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]]
producer_ifindex=$(cat "/sys/class/net/$producer_bridge/ifindex")
[[ "$producer_ifindex" =~ ^[1-9][0-9]*$ ]]
printf '{"features":{"containerd-snapshotter":false}}\n' > "$scratch/daemon.json"
# Join only the network namespace. Systemd PrivateNetwork creates a
# separate mount namespace as well, which breaks container init on these runners.
sudo -n ip netns add "$unit"
namespace_created=yes
sudo -n nsenter --net="$receiver_ns" -- ip link set dev lo up
printf 'version = 2\ndisabled_plugins = ["io.containerd.grpc.v1.cri"]\n' > "$scratch/containerd.toml"
sudo -n systemd-run --quiet --unit "$runtime_unit" --collect \
  "$(command -v nsenter)" --net="$receiver_ns" -- "$(command -v containerd)" \
  --config "$scratch/containerd.toml" --address "$scratch/containerd.sock" \
  --root "$scratch/containerd-root" --state "$scratch/containerd-state"
runtime_started=yes
for ((attempt=0; attempt<40; attempt++)); do
  [[ ! -S "$scratch/containerd.sock" ]] || break
  sleep 1
done
test -S "$scratch/containerd.sock"
sudo -n systemd-run --quiet --unit "$unit" --collect \
  "$(command -v nsenter)" --net="$receiver_ns" -- \
  "$(command -v dockerd)" --config-file "$scratch/daemon.json" \
  --containerd "$scratch/containerd.sock" \
  --host "unix://$scratch/docker.sock" --group "$(id -gn)" \
  --data-root "$scratch/data" --exec-root "$scratch/exec" \
  --pidfile "$scratch/dockerd.pid" --bridge none --iptables=false \
  --ip6tables=false --ip-masq=false --ip-forward=false --storage-driver overlay2
started=yes
export DOCKER_HOST="unix://$scratch/docker.sock"
source "$here/wait-private-receiver.sh"
wait_for_private_receiver "$DOCKER_HOST" "$scratch/data" "$producer_root"
echo "The receiver engine answered on the private socket with the expected isolated data root."
check_receiver_empty() {
  local objects
  if ! objects=$(docker "$1" ls "${@:2}"); then
    echo "Could not enumerate receiver $1 objects before import." >&2
    return 1
  fi
  if [[ -n "$objects" ]]; then
    echo "The isolated receiver already had $1 objects before import." >&2
    return 1
  fi
}
check_receiver_empty image --all --quiet
check_receiver_empty container --all --quiet
check_receiver_empty volume --quiet
for image in "$runtime" "$initializer" "$runtime_id" "$initializer_id"; do
  if docker image inspect "$image" >/dev/null 2>&1; then
    echo "The isolated CI receiver still had an exported image." >&2
    exit 1
  fi
done
echo "The receiver had no images, containers or volumes before preflight."
if ! node "$tool" preflight "$bundle" "$sha" >/dev/null; then
  echo "The receiver archive preflight failed before image import." >&2
  exit 1
fi
if ! python3 "$kit_tool" "$bundle/private-read.zip" --revision "$revision" \
  --sha256 "$kit_sha" --extract-to "$scratch/validated-config"; then
  echo "The receiver could not extract the verified configuration archive." >&2
  exit 1
fi
if node "$tool" verify-loaded "$bundle" "$sha" >/dev/null 2>&1; then
  echo "The receiver reported verified images before load." >&2
  exit 1
fi
if node "$tool" ready-private-kit "$bundle" "$sha" "$scratch/validated-config" >/dev/null 2>&1; then
  echo "The receiver prepared a kit environment before loading the verified images." >&2
  exit 1
fi
test ! -e "$scratch/validated-config/.env"
wrong_prefix=0
[[ "${kit_sha:0:1}" != 0 ]] || wrong_prefix=1
if node "$tool" preflight-private-kit "$bundle" "$sha" "$wrong_prefix${kit_sha:1}" >/dev/null 2>&1; then
  echo "The complete preflight accepted a mismatched ZIP digest." >&2
  exit 1
fi
node "$tool" preflight-private-kit "$bundle" "$sha" "$kit_sha" > "$scratch/transfer-preflight.json"
node -e '
  const assert = require("node:assert/strict");
  const [manifest, result] = process.argv.slice(1).map(path => require(path));
  assert.deepEqual(result, {
    status: "private-kit-preflight-passed",
    platform: manifest.platform,
    revision: manifest.revision,
  });
' "$scratch/manifest.json" "$scratch/transfer-preflight.json"
test -z "$(docker image ls --all --quiet)"
test -z "$(docker container ls --all --quiet)"
test -z "$(docker volume ls --quiet)"
echo "The complete private kit preflight accepted the exact transfer, rejected the wrong ZIP digest, and left the receiver empty."
if node "$tool" receive-private-kit "$bundle" "$sha" "$wrong_prefix${kit_sha:1}" "$scratch/wrong-digest-kit" >/dev/null 2>&1; then
  echo "The combined receiver imported an archive despite a mismatched ZIP digest." >&2
  exit 1
fi
test ! -e "$scratch/wrong-digest-kit"
test -z "$(docker image ls --all --quiet)"
node "$tool" receive-private-kit "$bundle" "$sha" "$kit_sha" "$scratch/received-kit" > "$scratch/ready-private.json"
node -e '
  const assert = require("node:assert/strict");
  const [manifest, received] = process.argv.slice(1).map(path => require(path));
  assert.deepEqual(received, {
    status: "private-kit-received",
    platform: manifest.platform,
    revision: manifest.revision,
  });
' "$scratch/manifest.json" "$scratch/ready-private.json"
echo "The native CI receiver loaded the verified private image pair from the transfer directory, with no image references or identities present before import."
test "$(stat -c '%a' "$scratch/received-kit/.env")" = 600
python3 "$scratch/received-kit/arrpilot-local.py" --project arrpilot-essai-transfer-check check
python3 "$scratch/received-kit/arrpilot-local.py" --project arrpilot-essai-transfer-check \
  status --json > "$scratch/initial-status.json"
node --input-type=module - "$scratch/initial-status.json" "${platform#linux/}" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const status = JSON.parse(readFileSync(process.argv[2], "utf8"));
assert.deepEqual(status, {
  schemaVersion: 1, architecture: process.argv[3], kit: "verified",
  images: "verified", compose: "verified", volume: "missing", container: "not-running",
  files: {key: "not-supplied", approvals: "not-supplied", ca: "not-supplied"},
  next: "initialize-new-trial",
  notChecked: ["mounts", "account", "second-factor", "approvals-active", "source-read"],
});
console.log("Private kit initial status verified without starting services.");
JS
test -z "$(docker container ls --all --quiet)"
test -z "$(docker volume ls --quiet)"
python3 "$scratch/received-kit/arrpilot-local.py" review-first-reads \
  --installation "$scratch/initial-status.json" > "$scratch/initial-review.json"
node --input-type=module - "$scratch/initial-review.json" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const review = JSON.parse(readFileSync(process.argv[2], "utf8"));
assert.equal(review.stage, "before-source-reads");
assert.equal(review.nextCheck, "verify-first-installation");
assert.deepEqual(review.sources, {
  sonarr: {state: "not-supplied"}, radarr: {state: "not-supplied"},
});
assert.ok(!("nextRead" in review));
console.log("The extracted kit identified the first installation as the next check without initializing it.");
JS
test -z "$(docker container ls --all --quiet)"
test -z "$(docker volume ls --quiet)"
echo "The isolated receiver prepared the transferred kit environment without copying image tags or starting Docker resources."
# Model an interrupted load on this disposable receiver only: the
# exact server image is already present, and the initializer is absent.
docker image rm "$initializer" >/dev/null
test "$(docker image inspect --format '{{.Id}}' "$runtime")" = "$runtime_id"
if docker image inspect "$initializer" >/dev/null 2>&1; then
  echo "The interrupted-load fixture retained the initializer." >&2
  exit 1
fi
node "$tool" preflight-private-kit "$bundle" "$sha" "$kit_sha" "$scratch/uncreated-kit" > "$scratch/next-receive.json"
node "$tool" preflight-private-kit "$bundle" "$sha" "$kit_sha" "$scratch/validated-config" > "$scratch/next-resume.json"
blocked_status=0
node "$tool" preflight-private-kit "$bundle" "$sha" "$kit_sha" "$scratch/received-kit" > "$scratch/next-blocked.json" || blocked_status=$?
test "$blocked_status" -eq 4
node -e '
  const assert = require("node:assert/strict");
  const [fresh, paused, existing] = process.argv.slice(1).map(path => require(path));
  for (const [result, next] of [[fresh, "receive-new"], [paused, "resume-extracted"], [existing, "destination-occupied"]]) {
    assert.equal(result.status, "private-kit-preflight-passed");
    assert.equal(result.next, next);
    assert.deepEqual(Object.keys(result).sort(), ["next", "platform", "revision", "status"]);
  }
' "$scratch/next-receive.json" "$scratch/next-resume.json" "$scratch/next-blocked.json"
# The extracted kit can prepare an anonymized report before any source
# or account exists. Reuse real receiver receipts, including a refusal.
python3 "$scratch/received-kit/arrpilot-local.py" review-first-reads \
  --installation "$scratch/initial-status.json" \
  --transfer "$scratch/next-blocked.json" > "$scratch/early-review.json"
node --input-type=module - "$scratch/early-review.json" "${platform#linux/}" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const review = JSON.parse(readFileSync(process.argv[2], "utf8"));
assert.deepEqual(review, {
  schemaVersion: 1, mode: "first-read-review", evidence: "supplied-summaries-only",
  stage: "before-source-reads", nextCheck: "inspect-transfer-destination",
  sources: {sonarr: {state: "not-supplied"}, radarr: {state: "not-supplied"}},
  installation: {architecture: process.argv[3], volume: "missing",
    container: "not-running", next: "initialize-new-trial"},
  transfer: {platform: "linux/" + process.argv[3], next: "destination-occupied"},
  notChecked: ["same-installation", "web", "denied-source", "docker-desktop", "external-clients"],
});
console.log("The extracted kit produced a safe before-read report from receiver status and refused transfer without starting Docker resources.");
JS
if [[ -n "${ARRPILOT_PRODUCER_PREFLIGHT:-}" ]]; then
  python3 "$scratch/received-kit/arrpilot-local.py" review-first-reads \
    --producer "$ARRPILOT_PRODUCER_PREFLIGHT" --check-local-kit \
    --installation "$scratch/initial-status.json" \
    --transfer "$scratch/next-blocked.json" > "$scratch/paired-review.json"
  node --input-type=module - "$scratch/early-review.json" "$scratch/paired-review.json" "$platform" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const [baseline, paired] = process.argv.slice(2, 4).map(path => JSON.parse(readFileSync(path, "utf8")));
assert.deepEqual(paired, {
  ...baseline,
  producer: {platform: process.argv[4], state: "preflight-only"},
  handoffComparison: {state: "matching-metadata-only", mismatches: []},
  localKitComparison: {files: "match-local-manifest", transferRevision: "matches"},
});
JS
fi
test -z "$(docker container ls --all --quiet)"
test -z "$(docker volume ls --quiet)"
test ! -e "$scratch/uncreated-kit"
test ! -e "$scratch/validated-config/.env"
if node "$tool" resume-private-kit "$bundle" "$sha" "$kit_sha" "$scratch/received-kit" >/dev/null 2>&1; then
  echo "The receiver resumed into a configured directory." >&2
  exit 1
fi
if docker image inspect "$initializer" >/dev/null 2>&1; then
  echo "A refused resume unexpectedly loaded the missing image." >&2
  exit 1
fi
node "$tool" resume-private-kit "$bundle" "$sha" "$kit_sha" "$scratch/validated-config" > "$scratch/resumed-private.json"
test "$(node -p 'require(process.argv[1]).status' "$scratch/resumed-private.json")" = private-kit-resumed
test "$(docker image inspect --format '{{.Id}}' "$initializer")" = "$initializer_id"
cmp "$scratch/received-kit/.env" "$scratch/validated-config/.env"
test -z "$(docker container ls --all --quiet)"
test -z "$(docker volume ls --quiet)"
echo "The isolated receiver resumed a partial image import without replacing a configured kit."
receiver_pid=$(sudo -n systemctl show "$unit.service" --property=MainPID --value)
[[ "$receiver_pid" =~ ^[1-9][0-9]*$ ]]
host_ns=$(readlink /proc/self/ns/net)
actual_ns=$(sudo -n readlink "/proc/$receiver_pid/ns/net")
runtime_pid=$(sudo -n systemctl show "$runtime_unit.service" --property=MainPID --value)
[[ "$runtime_pid" =~ ^[1-9][0-9]*$ ]]
test "$(sudo -n readlink "/proc/$runtime_pid/ns/net")" = "$actual_ns"
expected_inode=$(sudo -n stat --format='%i' "$receiver_ns")
test "$actual_ns" = "net:[$expected_inode]"
[[ "$actual_ns" == net:\[*\] && "$actual_ns" != "$host_ns" ]]
links=$(sudo -n nsenter --net="$receiver_ns" -- ip -j link show)
node -e '
  const assert = require("node:assert/strict");
  assert.deepEqual(JSON.parse(process.argv[1]).map(link => link.ifname), ["lo"]);
' "$links"

# The Unix socket is usable from either namespace, but the operator and
# its synthetic HTTPS peers must share the receiver loopback. Run the
# existing harness as the runner account, not as the namespace-entering root.
sudo -n nsenter --net="$receiver_ns" -- \
  setpriv --reuid "$(id -u)" --regid "$(id -g)" --init-groups \
  env "PATH=$PATH" "HOME=$HOME" "DOCKER_HOST=$DOCKER_HOST" \
  "ARRPILOT_PINNED_NATIVE_ROOT=${ARRPILOT_PINNED_NATIVE_ROOT:-}" \
  bash "$here/installation-smoke.sh" "$runtime" "$initializer" operator \
    "$bundle/private-read.zip" "$kit_sha" "$scratch/validated-config"
cmp "$scratch/received-kit/.env" "$scratch/validated-config/.env"
(cd "$scratch/validated-config" && sha256sum --strict -c SHA256SUMS)
echo "The isolated receiver booted and read both sources from the resumed kit directory."
echo "The receiver verified, imported, and resumed using only two trusted scripts outside a checkout."
test -z "$(docker container ls --all --quiet)"
test -z "$(docker volume ls --quiet)"
finished=yes
