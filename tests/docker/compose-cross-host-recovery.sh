#!/usr/bin/env bash
# Disposable fixtures only. The transport must contain no installation material.
set -euo pipefail
umask 077
test "$#" = 4
phase=$1
transport=$(realpath -m -- "$2")
runtime=$3
initializer=$4
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$here/../.." && pwd)
[[ "$phase" = produce || "$phase" = receive ]]
[[ "$transport" != / ]]
for image in "$runtime" "$initializer"; do
  [[ "$image" =~ ^arrpilot-local:[a-zA-Z0-9][a-zA-Z0-9_.-]*$ && "${image##*:}" != latest ]]
done
if [[ -n "${DOCKER_CONTEXT:-}" ]]; then
  endpoint=$(docker context inspect "$DOCKER_CONTEXT" --format '{{.Endpoints.docker.Host}}')
elif [[ -n "${DOCKER_HOST:-}" ]]; then
  endpoint=$DOCKER_HOST
else
  endpoint=$(docker context inspect "$(docker context show)" --format '{{.Endpoints.docker.Host}}')
fi
[[ "$endpoint" = unix://* ]]
case "$(uname -m)" in
  x86_64) arch=amd64 ;;
  aarch64) arch=arm64 ;;
  *) exit 2 ;;
esac
runtime_id=$(docker image inspect --format '{{.Id}}' "$runtime")
init_id=$(docker image inspect --format '{{.Id}}' "$initializer")
test "$runtime_id" != "$init_id"
for image in "$runtime_id" "$init_id"; do
  test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image")" = "linux/$arch"
done
if [[ "$phase" = receive ]]; then
  id=$(node "$here/compose-recovery-transit.mjs" verify "$transport")
else
  test ! -e "$transport"
fi
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
suffix=$(basename "$scratch" | tr -cd 'A-Za-z0-9' | tr '[:upper:]' '[:lower:]')
project="arrpilot-offline-kit-${phase}${suffix}"
archive="$project-archive"
install_key="$project-installation-key"
archive_key="$project-archive-key"
wrong_archive_key="$project-invalid-archive-key"
for name in "${project}_fixture-data" "$archive" "$install_key" "$archive_key" "$wrong_archive_key"; do
  test -z "$(docker volume ls --filter "name=^$name$" --format '{{.Name}}')"
done
test -z "$(docker ps -aq --filter "label=com.docker.compose.project=$project")"
# No checkout or environment from the producer is needed on the receiver.
cp -- "$root/docker/test-kit/"{compose.yaml,recovery.yaml,images.env.example,README.md} "$scratch/"
cd -- "$scratch"
printf 'ARRPILOT_KIT_SERVER_REPOSITORY=%s\nARRPILOT_KIT_SERVER_TAG=%s\nARRPILOT_KIT_INIT_REPOSITORY=%s\nARRPILOT_KIT_INIT_TAG=%s\n' \
  "${runtime%:*}" "${runtime##*:}" "${initializer%:*}" "${initializer##*:}" > images.env
base=(env -u ARRPILOT_KIT_SERVER_REPOSITORY -u ARRPILOT_KIT_SERVER_TAG \
  -u ARRPILOT_KIT_INIT_REPOSITORY -u ARRPILOT_KIT_INIT_TAG \
  -u COMPOSE_FILE -u COMPOSE_PROFILES -u COMPOSE_ENV_FILES -u COMPOSE_PROJECT_NAME \
  docker compose -p "$project" --env-file images.env --file compose.yaml)
recovery=(env "ARRPILOT_KIT_ARCHIVE_VOLUME=$archive" "${base[@]}" --file recovery.yaml --profile recovery)
containers=(docker run --rm --pull=never --network none --user 10001:10001 \
  --read-only --cap-drop ALL --security-opt no-new-privileges)
created=()
cleanup() {
  local status=$?
  trap - EXIT
  if ! "${base[@]}" --profile maintenance down --volumes --remove-orphans >/dev/null; then status=1; fi
  for volume in "${created[@]}"; do
    if ! docker volume rm "$volume" >/dev/null; then status=1; fi
  done
  if [[ -n $(docker ps -aq --filter "label=com.docker.compose.project=$project") ]]; then status=1; fi
  cd /
  rm -rf -- "$scratch"
  exit "$status"
}
trap cleanup EXIT
for volume in "$archive" "$install_key" "$archive_key" "$wrong_archive_key"; do
  docker volume create --label "org.arrpilot.host-recovery=$project" "$volume" >/dev/null
  test "$(docker volume inspect --format '{{index .Labels "org.arrpilot.host-recovery"}}' "$volume")" = "$project"
  created+=("$volume")
done
"${recovery[@]}" --profile maintenance --profile operator config --format json > model.json
ARRPILOT_LOCAL_SERVER_IMAGE="$runtime" ARRPILOT_LOCAL_INIT_IMAGE="$initializer" \
  node "$here/compose-contract.mjs" "$project" kit-recovery model.json "$archive"

fixture() {
  local action=$1
  shift
  "${base[@]}" run --rm -T --no-deps --pull never "$@" \
    --env "ARRPILOT_SMOKE_RECOVERY_PHASE=$action" --workdir /app/apps/server \
    --entrypoint node server --input-type=module < "$here/recovery-fixture.mjs"
}
key() {
  local action=$1 volume=$2
  "${containers[@]}" -i --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m \
    --mount "type=volume,source=$volume,target=/var/lib/arrpilot" \
    --env "ARRPILOT_SMOKE_RECOVERY_PHASE=$action" --workdir /app/apps/server \
    --entrypoint node "$runtime_id" --input-type=module < "$here/recovery-fixture.mjs"
}
archive_bytes() {
  "${containers[@]}" --mount "type=volume,source=$archive,target=/var/lib/arrpilot-archive,readonly" \
    --entrypoint node "$init_id" -e '
      const assert = require("node:assert/strict");
      const fs = require("node:fs");
      const id = process.argv[1];
      const root = "/var/lib/arrpilot-archive/data";
      assert.deepEqual(fs.readdirSync(root), [id]);
      const name = root + "/" + id;
      const info = fs.lstatSync(name);
      assert.ok(info.isFile() && info.size > 0 && info.size <= 4 * 1024 ** 2);
      process.stdout.write(fs.readFileSync(name));
    ' "$id"
}
boot_and_stop() {
  local mode=$1 handle
  "${base[@]}" up -d --no-build --pull never --no-deps server >/dev/null
  handle=$("${base[@]}" ps -q server)
  test -n "$handle"
  test "$(docker inspect --format '{{.Image}}:{{.HostConfig.NetworkMode}}:{{.HostConfig.ReadonlyRootfs}}:{{len .HostConfig.PortBindings}}' "$handle")" = "$runtime_id:none:true:0"
  test "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/arrpilot"}}{{.Name}}{{end}}{{end}}' "$handle")" = "${project}_fixture-data"
  "${base[@]}" exec -T --env ARRPILOT_SMOKE_EXPECT_ADMIN=1 \
    --env ARRPILOT_SMOKE_EXPECT_ENROLLED_ADMIN=1 \
    --env "ARRPILOT_SMOKE_EXPECT_RECOVERY_SOURCE=$mode" --workdir /app/apps/server \
    server node --input-type=module < "$here/probe.mjs"
  "${base[@]}" stop server >/dev/null
  test "$(docker inspect --format '{{.State.Running}}:{{.State.ExitCode}}:{{.State.OOMKilled}}' "$handle")" = false:0:false
  test -z "$("${base[@]}" ps -q server)"
}

key archive-key "$archive_key"
sealed_flags=(--volume "$archive_key:/run/arrpilot-archive-key:ro")
if [[ "$phase" = produce ]]; then
  test "$("${base[@]}" --profile maintenance run --rm -T --no-deps --pull never first-run)" = initialized
  "${base[@]}" run --rm -T --no-deps --pull never \
    --env ARRPILOT_SMOKE_SET_PREFERENCE=1 --workdir /app/apps/server \
    --entrypoint node server --input-type=module < "$here/probe.mjs"
  fixture seed
  boot_and_stop 1
  id=$("${recovery[@]}" run --rm -T --no-deps --pull never "${sealed_flags[@]}" backup-rehearsal backup-encrypted)
  [[ "$id" =~ ^[2-9][0-9]{3}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}Z\.arrpilot\.enc$ ]]
  fixture source
  mkdir -- "$transport"
  archive_bytes > "$transport/archive.enc"
  node "$here/compose-recovery-transit.mjs" receipt "$transport" "$id"
  test "$(node "$here/compose-recovery-transit.mjs" verify "$transport")" = "$id"
  echo "Compose source stopped on $arch; only sealed fixture bytes and receipt are ready for a second host."
  exit
fi

key key "$install_key"
key_flags=(--volume "$install_key:/run/arrpilot-recovery:ro")
"${containers[@]}" -i --mount "type=volume,source=$archive,target=/var/lib/arrpilot-archive" \
  --entrypoint node "$init_id" -e '
    const fs = require("node:fs");
    const [id] = process.argv.slice(1);
    void (async () => {
      const chunks = [];
      let size = 0;
      for await (const chunk of process.stdin) {
        size += chunk.length;
        if (size > 4 * 1024 ** 2) throw Error("Oversized encrypted fixture");
        chunks.push(chunk);
      }
      if (!size) throw Error("Missing encrypted fixture");
      fs.writeFileSync("/var/lib/arrpilot-archive/data/" + id, Buffer.concat(chunks, size), { mode: 0o600, flag: "wx" });
    })();
  ' "$id" < "$transport/archive.enc"
expected=$(sha256sum < "$transport/archive.enc")
test "$(archive_bytes | sha256sum)" = "$expected"
key wrong-archive-key "$wrong_archive_key"
if wrong=$("${recovery[@]}" run --rm -T --no-deps --pull never \
  --volume "$wrong_archive_key:/run/arrpilot-archive-key:ro" "${key_flags[@]}" \
  preview-recovery preview-encrypted "$id" 2>&1) ||
  ! grep -Fxq RECOVERY_SEALED_INTEGRITY <<< "$wrong"; then
  echo "Second-host authentication did not reject a wrong archive key." >&2
  exit 1
fi
test -z "$(docker volume ls --filter "name=^${project}_fixture-data$" --format '{{.Name}}')"
echo "Second host rejected the wrong archive key without creating a destination."
preview=$("${recovery[@]}" run --rm -T --no-deps --pull never "${sealed_flags[@]}" "${key_flags[@]}" \
  preview-recovery preview-encrypted "$id")
node -e '
  const assert = require("node:assert/strict");
  const [id, raw] = process.argv.slice(1);
  const data = JSON.parse(raw);
  assert.equal(data.archive, id);
  assert.equal(data.format, "encrypted");
  assert.equal(data.status, "archive-verified");
  assert.deepEqual(data.preserved, {accounts: 1, confirmedFactors: 1});
  assert.equal(data.reset.sessionsInvalidated, 1);
  assert.equal(data.reset.grantsRemoved, 1);
  assert.equal(data.reset.sourcesDisabled, 2);
' "$id" "$preview"
test -z "$(docker volume ls --filter "name=^${project}_fixture-data$" --format '{{.Name}}')"
test "$("${recovery[@]}" run --rm -T --no-deps --pull never "${sealed_flags[@]}" "${key_flags[@]}" \
  restore-rehearsal restore-encrypted "$id")" = restored
fixture restored
boot_and_stop 0
boot_and_stop 0
fixture restored
proof=$(fixture restored-fresh-login "${key_flags[@]}")
test "$proof" = "Restored catalogue: fresh 2FA, matching Web/MCP reads, no old access or ungranted source."
test "$(archive_bytes | sha256sum)" = "$expected"
test "$(node "$here/compose-recovery-transit.mjs" verify "$transport")" = "$id"
echo "$proof"
echo "Second-host Compose verified the encrypted fixture on $arch, restored a new volume and booted twice without public ports."
