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
started=no
finished=no
cleanup() {
  local status=$? mount_status=0
  trap - EXIT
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
  sudo -n rm -rf --one-file-system -- "$scratch" || status=1
  if [[ "$status" == 0 && "$finished" == yes ]]; then
    # Compare the host link after stopping the receiver, not just during boot.
    if [[ "$(cat "/sys/class/net/$producer_bridge/ifindex")" != "$producer_ifindex" ]]; then
      echo "The producer Docker bridge did not survive the receiver rehearsal." >&2
      exit 1
    fi
    echo "The receiver used a separate loopback-only network namespace and left the producer Docker bridge unchanged."
    echo "A distinct empty Docker Engine loaded the pair, ran the extracted private read journey, and retained no test containers or volumes."
  fi
  exit "$status"
}
trap cleanup EXIT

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
# Use only a private Unix socket, a dedicated image store and the
# built-in host/none networks inside an isolated loopback namespace.
# The same-namespace rehearsal damaged the producer bridge on shutdown.
producer_root=$(docker info --format '{{.DockerRootDir}}')
producer_bridge=$(docker network inspect bridge --format '{{index .Options "com.docker.network.bridge.name"}}')
[[ "$producer_bridge" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]]
producer_ifindex=$(cat "/sys/class/net/$producer_bridge/ifindex")
[[ "$producer_ifindex" =~ ^[1-9][0-9]*$ ]]
printf '{"features":{"containerd-snapshotter":false}}\n' > "$scratch/daemon.json"
sudo -n systemd-run --quiet --unit "$unit" --collect --property=PrivateNetwork=yes \
  "$(command -v dockerd)" --config-file "$scratch/daemon.json" \
  --host "unix://$scratch/docker.sock" --group "$(id -gn)" \
  --data-root "$scratch/data" --exec-root "$scratch/exec" \
  --pidfile "$scratch/dockerd.pid" --bridge none --iptables=false \
  --ip6tables=false --ip-masq=false --ip-forward=false --storage-driver overlay2
started=yes
export DOCKER_HOST="unix://$scratch/docker.sock"
for ((attempt=0; attempt<40; attempt++)); do
  if docker info --format '{{.DockerRootDir}}' > "$scratch/root" 2>/dev/null; then
    break
  fi
  sleep 1
done
test "$(cat "$scratch/root")" = "$scratch/data"
test "$producer_root" != "$scratch/data"
images=$(docker image ls --all --quiet)
containers=$(docker container ls --all --quiet)
volumes=$(docker volume ls --quiet)
test -z "$images"
test -z "$containers"
test -z "$volumes"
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
receiver_pid=$(sudo -n systemctl show "$unit.service" --property=MainPID --value)
[[ "$receiver_pid" =~ ^[1-9][0-9]*$ ]]
receiver_ns="/proc/$receiver_pid/ns/net"
host_ns=$(readlink /proc/self/ns/net)
actual_ns=$(sudo -n readlink "$receiver_ns")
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
  bash "$here/installation-smoke.sh" "$runtime" "$initializer" operator
test -z "$(docker container ls --all --quiet)"
test -z "$(docker volume ls --quiet)"
finished=yes
