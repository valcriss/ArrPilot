#!/usr/bin/env bash
set -euo pipefail

export ARRPILOT_LOCAL_SERVER_IMAGE=${1:-arrpilot-local:smoke}
export ARRPILOT_LOCAL_INIT_IMAGE=${2:-arrpilot-local:init}
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$here/../.." && pwd)
if [[ -n "${DOCKER_CONTEXT:-}" ]]; then
  endpoint=$(docker context inspect "$DOCKER_CONTEXT" --format '{{.Endpoints.docker.Host}}')
elif [[ -n "${DOCKER_HOST:-}" ]]; then
  endpoint=$DOCKER_HOST
else
  endpoint=$(docker context inspect "$(docker context show)" --format '{{.Endpoints.docker.Host}}')
fi
case "$endpoint" in
  unix://*|npipe://*) ;;
  *) echo "This smoke test requires a local Docker daemon." >&2; exit 2 ;;
esac
docker compose version
docker image inspect "$ARRPILOT_LOCAL_SERVER_IMAGE" "$ARRPILOT_LOCAL_INIT_IMAGE" >/dev/null

scratch=$(mktemp -d)
remove_scratch() {
  rm -f -- "$scratch/base.json" "$scratch/overlay.json"
  rmdir -- "$scratch"
}
trap remove_scratch EXIT
suffix=$(basename "$scratch" | tr -cd 'A-Za-z0-9' | tr '[:upper:]' '[:lower:]')
project="arrpilot-compose-$suffix"
volume="${project}_fixture-data"
archive_volume="${project}-archive"
transfer_volume="${project}-transfer"
recovery_volume="${project}-recovered"
upgrade_volume="${project}-older-schema"
upgrade_snapshot_volume="${project}-pre-upgrade"
tampered_volume="${project}-tampered"
key_volume="${project}-key"
wrong_key_volume="${project}-wrong-key"
sealed_archive_volume="${project}-sealed-archive"
sealed_transfer_volume="${project}-sealed-transfer"
sealed_recovery_volume="${project}-sealed-recovered"
archive_key_volume="${project}-archive-key"
wrong_archive_key_volume="${project}-wrong-archive-key"
recovered_container="${project}-recovered-check"
extra_volumes=()
extra_container=""
base=(docker compose --env-file /dev/null --project-name "$project" -f "$root/docker/compose.local.yaml")
compose=("${base[@]}" -f "$here/compose.smoke.override.yaml")

containers() {
  docker ps -aq --filter "label=com.docker.compose.project=$project" "$@"
}
volumes() {
  docker volume ls --filter "name=^$volume$" --format '{{.Name}}'
}
active_containers=$(containers)
active_volumes=$(volumes)
if [[ -n "$active_containers" || -n "$active_volumes" ]]; then
  echo "Refusing an existing smoke project or volume." >&2
  exit 2
fi

# Check the actual Compose renderer both with and without the CI overlay
# before a cleanup trap can act on anything described by these files.
"${base[@]}" --profile maintenance config --format json > "$scratch/base.json"
node "$here/compose-contract.mjs" "$project" base "$scratch/base.json"
"${compose[@]}" --profile maintenance config --format json > "$scratch/overlay.json"
node "$here/compose-contract.mjs" "$project" overlay "$scratch/overlay.json"
test "$("${base[@]}" config --services)" = server

cleanup() {
  local status=$?
  trap - EXIT
  if ! "${compose[@]}" --profile maintenance down --volumes --remove-orphans >/dev/null; then
    status=1
  fi
  if [[ -n "$extra_container" ]]; then
    docker rm -f "$extra_container" >/dev/null 2>&1 || status=1
  fi
  if (( ${#extra_volumes[@]} > 0 )); then
    docker volume rm "${extra_volumes[@]}" >/dev/null || status=1
  fi
  local remaining_containers remaining_volumes
  if ! remaining_containers=$(containers) || ! remaining_volumes=$(volumes) ||
     [[ -n "$remaining_containers" || -n "$remaining_volumes" ]]; then
    echo "The Compose smoke project was not fully removed." >&2
    status=1
  fi
  remove_scratch
  exit "$status"
}
trap cleanup EXIT

start() {
  "${compose[@]}" up --detach --no-build --pull never --no-deps "$@" server >/dev/null
}
probe() {
  "${compose[@]}" exec -T --workdir /app/apps/server "$@" server \
    node --input-type=module < "$here/probe.mjs"
}
doctor() {
  "${compose[@]}" exec -T server node /app/apps/server/dist/local-admin.js doctor
}
stop() {
  "${compose[@]}" stop server >/dev/null
  test "$(docker inspect --format '{{.State.ExitCode}}:{{.State.OOMKilled}}' "$1")" = 0:false
}
server_id() {
  "${compose[@]}" ps -q server
}
runtime_isolated() {
  test "$(docker inspect --format '{{.HostConfig.NetworkMode}}:{{.HostConfig.ReadonlyRootfs}}:{{len .HostConfig.PortBindings}}:{{.HostConfig.Privileged}}' "$1")" = none:true:0:false
  test "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/arrpilot"}}{{.Name}}{{end}}{{end}}' "$1")" = "$volume"
  test -z "$(docker port "$1")"
}
init_db() {
  "${compose[@]}" --profile maintenance run --rm -T --no-deps --pull never first-run
}

# Up must not apply migrations on a new named volume.
start
first=$(server_id)
test -n "$first"
runtime_isolated "$first"
test -z "$(containers --filter label=com.docker.compose.service=first-run)"
probe --env ARRPILOT_SMOKE_EMPTY=1
test "$(doctor)" = '{"database":"missing","administrator":"unchecked","secondFactor":"unchecked","process":"responding","encryptionKey":"not-configured","readiness":"not-assessed"}'
stop "$first"

# Offline maintenance is an explicit one-off; a second run cannot erase data.
test "$(init_db)" = initialized
"${compose[@]}" run --rm -T --no-deps --pull never \
  --env ARRPILOT_SMOKE_SET_PREFERENCE=1 --workdir /app/apps/server \
  --entrypoint node server --input-type=module < "$here/probe.mjs"
test "$(init_db)" = already-initialized

start
test "$(server_id)" = "$first"
probe
test "$(doctor)" = '{"database":"busy","administrator":"unchecked","secondFactor":"unchecked","process":"responding","encryptionKey":"not-configured","readiness":"not-assessed"}'
stop "$first"

# Recreate rather than merely restart to verify the volume is the source of state.
start --force-recreate
recreated=$(server_id)
test -n "$recreated"
test "$recreated" != "$first"
runtime_isolated "$recreated"
probe
stop "$recreated"
echo "Local Compose plan, explicit initialization and volume persistence verified."

# Offline recovery operates only on the source fixture and fresh test volumes.
new_volume() {
  local name=$1 matches
  matches=$(docker volume ls --filter "name=^$name$" --format '{{.Name}}')
  if [[ -n "$matches" ]]; then
    echo "Refusing an existing recovery volume." >&2
    return 2
  fi
  docker volume create --label "org.arrpilot.local-recovery=$project" "$name" >/dev/null
  test "$(docker volume inspect --format '{{index .Labels "org.arrpilot.local-recovery"}}' "$name")" = "$project"
  extra_volumes+=("$name")
}
new_volume "$archive_volume"
new_volume "$transfer_volume"
new_volume "$recovery_volume"
new_volume "$upgrade_volume"
new_volume "$upgrade_snapshot_volume"
new_volume "$tampered_volume"
new_volume "$key_volume"
new_volume "$wrong_key_volume"
new_volume "$sealed_archive_volume"
new_volume "$sealed_transfer_volume"
new_volume "$sealed_recovery_volume"
new_volume "$archive_key_volume"
new_volume "$wrong_archive_key_volume"
recovery_flags=(--network none --read-only --cap-drop ALL --security-opt no-new-privileges
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m --init --stop-timeout 60)
source_mount=(--mount "type=volume,source=$volume,target=/var/lib/arrpilot")
recovery_mount=(--mount "type=volume,source=$recovery_volume,target=/var/lib/arrpilot")
key_mount=(--mount "type=volume,source=$key_volume,target=/run/arrpilot-recovery,readonly")
wrong_key_mount=(--mount "type=volume,source=$wrong_key_volume,target=/run/arrpilot-recovery,readonly")
sealed_recovery_mount=(--mount "type=volume,source=$sealed_recovery_volume,target=/var/lib/arrpilot")
archive_key_mount=(--mount "type=volume,source=$archive_key_volume,target=/run/arrpilot-archive-key,readonly")
wrong_archive_key_mount=(--mount "type=volume,source=$wrong_archive_key_volume,target=/run/arrpilot-archive-key,readonly")
recovery_cli=/workspace/packages/database/tools/local-recovery-image.mjs
recovery_fixture() {
  local phase=$1
  shift
  docker run --rm -i "${recovery_flags[@]}" "$@" \
    --env "ARRPILOT_SMOKE_RECOVERY_PHASE=$phase" --workdir /app/apps/server \
    --entrypoint node "$ARRPILOT_LOCAL_SERVER_IMAGE" --input-type=module < "$here/recovery-fixture.mjs"
}
maintain_from() {
  local operation=$1 mounted_archive=$2
  shift 2
  docker run --rm "${recovery_flags[@]}" \
    --mount "type=volume,source=$mounted_archive,target=/var/lib/arrpilot-archive" "$@" \
    --entrypoint node "$ARRPILOT_LOCAL_INIT_IMAGE" "$recovery_cli" "$operation"
}
maintain() {
  local operation=$1
  shift
  maintain_from "$operation" "$archive_volume" "$@"
}
maintain_dated() {
  local operation=$1 mounted_archive=$2 id=$3
  shift 3
  docker run --rm "${recovery_flags[@]}" \
    --mount "type=volume,source=$mounted_archive,target=/var/lib/arrpilot-archive" "$@" \
    --entrypoint node "$ARRPILOT_LOCAL_INIT_IMAGE" "$recovery_cli" "$operation" "$id"
}
preflight_archive() {
  local operation=$1 archive_source=$2 id=$3
  shift 3
  docker run --rm "${recovery_flags[@]}" \
    --mount "type=volume,source=$archive_source,target=/var/lib/arrpilot-archive,readonly" "$@" \
    --entrypoint node "$ARRPILOT_LOCAL_INIT_IMAGE" "$recovery_cli" "$operation" "$id"
}
preflight_dated() {
  preflight_archive preflight-dated "$@"
}
export_archive() {
  local operation=$1 archive_source=$2 transfer_target=$3 id=$4
  shift 4
  docker run --rm "${recovery_flags[@]}" \
    --mount "type=volume,source=$archive_source,target=/var/lib/arrpilot-archive,readonly" \
    --mount "type=volume,source=$transfer_target,target=/var/lib/arrpilot-transfer" "$@" \
    --entrypoint node "$ARRPILOT_LOCAL_INIT_IMAGE" "$recovery_cli" "$operation" "$id"
}
export_dated() {
  export_archive export-dated "$@"
}
reject_recovery() {
  local expected=$1 output
  shift
  if output=$("$@" 2>&1); then
    echo "Offline recovery accepted an invalid operation." >&2
    return 1
  fi
  test "$output" = "$expected"
}
# Inspect the stopped Compose source without any archive or key mounts.
upgrade_readiness() {
  docker run --rm "${recovery_flags[@]}" "$@" \
    --entrypoint node "$ARRPILOT_LOCAL_INIT_IMAGE" "$recovery_cli" upgrade-readiness
}
readiness=$(upgrade_readiness "${source_mount[@]}")
node --input-type=module -e '
  import assert from "node:assert/strict";
  const report = JSON.parse(process.argv[1]);
  assert.equal(report.status, "ready");
  assert.ok(Number.isInteger(report.applied) && report.applied > 0);
  assert.deepEqual(report.pending, []);
' "$readiness"
reject_recovery DATABASE_SCHEMA_FILE_UNAVAILABLE upgrade_readiness "${recovery_mount[@]}"

# Have the pinned Prisma engine create a real previous release ledger in a
# separate disposable volume; its config exposes only migration #1.
upgrade_mount=(--mount "type=volume,source=$upgrade_volume,target=/var/lib/arrpilot")
docker run --rm -i "${recovery_flags[@]}" "${upgrade_mount[@]}" \
  --entrypoint node "$ARRPILOT_LOCAL_INIT_IMAGE" --input-type=module <<'JS'
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { expectedMigrations } from "/workspace/packages/database/src/schema-check.mjs";
const packageRoot = "/workspace/packages/database";
const require = createRequire(packageRoot + "/package.json");
const dir = "/var/lib/arrpilot/data";
mkdirSync(dir, { recursive: true, mode: 0o700 });
const file = dir + "/arrpilot.sqlite";
const fixture = mkdtempSync("/tmp/arrpilot-older-");
try {
  const name = expectedMigrations().keys().next().value;
  mkdirSync(fixture + "/former", { mode: 0o700 });
  const migrationRoot = packageRoot + "/prisma/migrations";
  cpSync(migrationRoot + "/" + name, fixture + "/former/" + name, { recursive: true });
  copyFileSync(migrationRoot + "/migration_lock.toml", fixture + "/former/migration_lock.toml");
  writeFileSync(fixture + "/former.prisma", 'datasource db {\n provider = "sqlite"\n}\n');
  const config = fixture + "/former.config.mjs";
  writeFileSync(config, 'export default { schema: "former.prisma", migrations: { path: "former" }, datasource: { url: process.env.ARRPILOT_MIGRATION_DATABASE_URL } };\n');
  execFileSync(process.execPath, [require.resolve("prisma/build/index.js"), "migrate", "deploy", "--config", config], {
    cwd: packageRoot,
    env: { ...process.env, HOME: "/tmp", TMPDIR: "/tmp", CHECKPOINT_DISABLE: "1",
      PRISMA_HIDE_UPDATE_MESSAGE: "1", ARRPILOT_MIGRATION_DATABASE_URL: pathToFileURL(file).href },
    timeout: 60_000,
    stdio: "pipe",
  });
  const db = new DatabaseSync(file);
  try {
    db.prepare("INSERT INTO installation_settings VALUES (1, ?, ?)").run("fr", "Europe/Paris");
  } finally {
    db.close();
  }
} finally {
  rmSync(fixture, { recursive: true, force: true });
}
JS
old_status=0
old_report=$(upgrade_readiness "${upgrade_mount[@]}") || old_status=$?
test "$old_status" = 3
node --input-type=module -e '
  import assert from "node:assert/strict";
  const report = JSON.parse(process.argv[1]);
  assert.equal(report.status, "migration-required");
  assert.equal(report.applied, 1);
  assert.ok(report.pending.length > 0);
  assert.ok(report.pending.every((name) => /^\d{14}_[a-z0-9_]+$/.test(name)));
' "$old_report"
old_status=0
recheck=$(upgrade_readiness "${upgrade_mount[@]}") || old_status=$?
test "$old_status" = 3
test "$recheck" = "$old_report"

# Only an unchanged pre-upgrade file survives, never the upgraded candidate.
upgrade_checksum() {
  docker run --rm "${recovery_flags[@]}" \
    --mount "type=volume,source=$upgrade_volume,target=/var/lib/arrpilot,readonly" \
    --entrypoint node "$ARRPILOT_LOCAL_INIT_IMAGE" -e '
      const fs = require("node:fs");
      const crypto = require("node:crypto");
      console.log(crypto.createHash("sha256").update(fs.readFileSync("/var/lib/arrpilot/data/arrpilot.sqlite")).digest("hex"));
    '
}
upgrade_before=$(upgrade_checksum)
reject_recovery RECOVERY_UPGRADE_SAME_DIRECTORY maintain_from rehearse-upgrade "$upgrade_volume" "${upgrade_mount[@]}"
reject_recovery DATABASE_UPGRADE_NOT_REQUIRED maintain_from rehearse-upgrade "$upgrade_snapshot_volume" "${source_mount[@]}"
plan=$(maintain_from plan-upgrade-space "$upgrade_snapshot_volume" "${upgrade_mount[@]}")
tiny_upgrade() {
  docker run --rm "${recovery_flags[@]}" "${upgrade_mount[@]}" \
    --tmpfs /var/lib/arrpilot-archive/data:rw,noexec,nosuid,nodev,size=8m,uid=10001,gid=10001,mode=0700 \
    --entrypoint node "$ARRPILOT_LOCAL_INIT_IMAGE" "$recovery_cli" "$1"
}
tiny_status=0
tiny_plan=$(tiny_upgrade plan-upgrade-space) || tiny_status=$?
test "$tiny_status" = 4
node --input-type=module -e '
  import assert from "node:assert/strict";
  const [normal, tiny] = process.argv.slice(1).map((value) => JSON.parse(value));
  assert.equal(normal.status, "enough-space");
  assert.equal(tiny.status, "insufficient-space");
  assert.equal(normal.databaseBytes, tiny.databaseBytes);
  assert.equal(normal.minimumBytes, tiny.minimumBytes);
  assert.ok(BigInt(tiny.availableBytes) <= 8n * 1024n ** 2n);
  assert.ok(BigInt(tiny.availableBytes) < BigInt(tiny.minimumBytes));
  assert.ok(BigInt(normal.availableBytes) >= BigInt(normal.minimumBytes));
' "$plan" "$tiny_plan"
reject_recovery RECOVERY_UPGRADE_SPACE_INSUFFICIENT tiny_upgrade rehearse-upgrade
rehearse_rollback() {
  docker run --rm "${recovery_flags[@]}" "${upgrade_mount[@]}" \
    --mount "type=volume,source=$upgrade_snapshot_volume,target=/var/lib/arrpilot-archive" \
    --entrypoint node "$ARRPILOT_LOCAL_INIT_IMAGE" "$recovery_cli" rehearse-upgrade --verify-rollback "$1"
}
reject_recovery RECOVERY_ROLLBACK_MIGRATION_MISMATCH rehearse_rollback 20261207164000_accounts_roles
rehearsed=$(rehearse_rollback 20261207114500_installation_settings)
verified=$(maintain_from verify-upgrade-snapshot "$upgrade_snapshot_volume")
test "$verified" = "$old_report"
test "$(upgrade_checksum)" = "$upgrade_before"
node --input-type=module -e '
  import assert from "node:assert/strict";
  const [result, before, current] = process.argv.slice(1).map((value) => JSON.parse(value));
  assert.equal(result.status, "rehearsed");
  assert.equal(result.applied, current.applied);
  assert.deepEqual(result.upgraded, before.pending);
  assert.deepEqual(result.rollback, {
    status: "historical-copy-verified",
    lastMigration: "20261207114500_installation_settings",
  });
' "$rehearsed" "$old_report" "$readiness"
reject_recovery RECOVERY_TARGET_EXISTS rehearse_rollback 20261207114500_installation_settings
docker run --rm "${recovery_flags[@]}" \
  --mount "type=volume,source=$upgrade_snapshot_volume,target=/var/lib/arrpilot-archive,readonly" \
  --entrypoint node "$ARRPILOT_LOCAL_INIT_IMAGE" --input-type=module -e '
    import assert from "node:assert/strict";
    import { readdirSync, statSync } from "node:fs";
    import { DatabaseSync } from "node:sqlite";
    const dir = "/var/lib/arrpilot-archive/data";
    const backup = dir + "/pre-upgrade.sqlite";
    assert.deepEqual(readdirSync(dir), ["pre-upgrade.sqlite"]);
    assert.equal(statSync(backup).mode & 0o077, 0);
    const db = new DatabaseSync(backup, { readOnly: true });
    try {
      assert.equal(db.prepare("SELECT locale FROM installation_settings WHERE id = 1").get().locale, "fr");
    } finally { db.close(); }
  '

echo "Rehearsed return to the exact historical schema without retaining or running a rollback copy."

# The fixed legacy archive intentionally predates the fixture account and
# thus cannot satisfy the dated restore checks if selected by accident.
test "$(maintain backup "${source_mount[@]}")" = snapshot-created
test "$(maintain verify)" = verified
reject_recovery RECOVERY_TARGET_EXISTS maintain backup "${source_mount[@]}"
recovery_fixture seed "${source_mount[@]}"
dated_id=$(maintain backup-dated "${source_mount[@]}")
[[ "$dated_id" =~ ^[2-9][0-9]{3}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}Z\.arrpilot$ ]]
test "$(maintain_dated verify-dated "$archive_volume" "$dated_id")" = verified
ref_time="${dated_id:0:13}:${dated_id:14:2}:${dated_id:17:2}Z"
dated_preview=$(docker run --rm "${recovery_flags[@]}" \
  --mount "type=volume,source=$archive_volume,target=/var/lib/arrpilot-archive,readonly" \
  --entrypoint node "$ARRPILOT_LOCAL_INIT_IMAGE" "$recovery_cli" \
  retention-preview "$ref_time" Europe/Paris)
docker run --rm "${recovery_flags[@]}" --entrypoint node "$ARRPILOT_LOCAL_SERVER_IMAGE" -e '
  const assert = require("node:assert/strict");
  const plan = JSON.parse(process.argv[1]);
  assert.equal(plan.protectedWithoutDate, 1);
  assert.deepEqual(plan.entries, [
    {name: process.argv[2], status: "keep", reasons: ["daily", "weekly", "monthly"]},
  ]);
' "$dated_preview" "$dated_id"

# Use only a separate fixture collection. Its source is mounted read-only.
docker run --rm "${recovery_flags[@]}" \
  --mount "type=volume,source=$archive_volume,target=/var/lib/arrpilot-archive,readonly" \
  --mount "type=volume,source=$tampered_volume,target=/var/lib/arrpilot" \
  --entrypoint node "$ARRPILOT_LOCAL_SERVER_IMAGE" -e '
    const fs = require("node:fs");
    const dir = "/var/lib/arrpilot/data";
    const bytes = fs.readFileSync("/var/lib/arrpilot-archive/data/recovery.arrpilot");
    const options = {flag:"wx",mode:0o600};
    fs.writeFileSync(dir + "/2026-12-13T23-10-00Z.arrpilot", bytes, options);
    fs.writeFileSync(dir + "/2026-12-13T22-40-00Z.arrpilot", bytes, options);
    fs.writeFileSync(dir + "/2026-06-30T21-59-59Z.arrpilot", bytes, options);
    bytes[bytes.length - 1] ^= 1;
    fs.writeFileSync(dir + "/2026-12-13T23-12-00Z.arrpilot", bytes, options);
    fs.writeFileSync(dir + "/recovery.arrpilot", bytes, options);
  '
reject_recovery RECOVERY_ARCHIVE_INTEGRITY maintain_from verify "$tampered_volume"
reject_recovery RECOVERY_ARCHIVE_INTEGRITY maintain_from restore "$tampered_volume" "${recovery_mount[@]}"
# The preview never opens or mounts the database and works without write access
# to the archive volume. Only its private scratch copy is writable.
preview=$(docker run --rm "${recovery_flags[@]}" \
  --mount "type=volume,source=$tampered_volume,target=/var/lib/arrpilot-archive,readonly" \
  --entrypoint node "$ARRPILOT_LOCAL_INIT_IMAGE" "$recovery_cli" \
  retention-preview 2026-12-13T23:15:00Z Europe/Paris)
docker run --rm "${recovery_flags[@]}" --entrypoint node "$ARRPILOT_LOCAL_SERVER_IMAGE" -e '
  const assert = require("node:assert/strict");
  const plan = JSON.parse(process.argv[1]);
  assert.equal(plan.mode, "preview");
  assert.equal(plan.protectedWithoutDate, 1);
  assert.deepEqual(plan.entries.map(({status, reasons}) => [status, reasons]), [
    ["protected", ["verification-failed"]],
    ["keep", ["daily", "weekly", "monthly"]],
    ["keep", ["daily", "weekly"]],
    ["outside-policy", []],
  ]);
' "$preview"
reject_recovery RECOVERY_ARCHIVE_INTEGRITY maintain_from verify "$tampered_volume"
reject_recovery RECOVERY_ARCHIVE_ID maintain_dated restore-dated "$archive_volume" latest "${recovery_mount[@]}"
reject_recovery RECOVERY_ARCHIVE_UNAVAILABLE maintain_dated restore-dated "$archive_volume" 2001-01-01T00-00-00Z.arrpilot "${recovery_mount[@]}"
reject_recovery RECOVERY_ARCHIVE_INTEGRITY maintain_dated restore-dated "$tampered_volume" 2026-12-13T23-12-00Z.arrpilot "${recovery_mount[@]}"
# Transfer only the explicitly selected archive, without mounting the key
# or any database. Verify both contents and absence of unrelated files.
reject_recovery RECOVERY_TRANSFER_SAME_COLLECTION export_dated "$archive_volume" "$archive_volume" "$dated_id"
reject_recovery RECOVERY_ARCHIVE_INTEGRITY export_dated "$tampered_volume" "$transfer_volume" 2026-12-13T23-12-00Z.arrpilot
test "$(export_dated "$archive_volume" "$transfer_volume" "$dated_id")" = exported
reject_recovery RECOVERY_TARGET_EXISTS export_dated "$archive_volume" "$transfer_volume" "$dated_id"
docker run --rm "${recovery_flags[@]}" \
  --mount "type=volume,source=$archive_volume,target=/var/lib/arrpilot-archive,readonly" \
  --mount "type=volume,source=$transfer_volume,target=/var/lib/arrpilot-transfer,readonly" \
  --entrypoint node "$ARRPILOT_LOCAL_SERVER_IMAGE" -e '
    const assert = require("node:assert/strict");
    const fs = require("node:fs");
    const id = process.argv[1];
    const original = "/var/lib/arrpilot-archive/data";
    const copy = "/var/lib/arrpilot-transfer/data";
    assert.deepEqual(fs.readdirSync(original).sort(), [id, "recovery.arrpilot"]);
    assert.deepEqual(fs.readdirSync(copy), [id]);
    assert.deepEqual(fs.readFileSync(original + "/" + id), fs.readFileSync(copy + "/" + id));
    assert.equal(fs.statSync(copy + "/" + id).mode & 0o777, 0o600);
  ' "$dated_id"

# Only these temporary secret volumes contain the synthetic key bytes.
recovery_fixture key --mount "type=volume,source=$key_volume,target=/var/lib/arrpilot"
recovery_fixture wrong-key --mount "type=volume,source=$wrong_key_volume,target=/var/lib/arrpilot"
reject_recovery RECOVERY_KEY_UNAVAILABLE preflight_dated "$transfer_volume" "$dated_id"
reject_recovery RECOVERY_KEY_INCOMPATIBLE preflight_dated "$transfer_volume" "$dated_id" "${wrong_key_mount[@]}"
test "$(preflight_dated "$transfer_volume" "$dated_id" "${key_mount[@]}")" = keys-verified
reject_recovery RECOVERY_KEY_INCOMPATIBLE preflight_archive preview-dated "$transfer_volume" "$dated_id" "${wrong_key_mount[@]}"
dated_impact=$(preflight_archive preview-dated "$transfer_volume" "$dated_id" "${key_mount[@]}")
node --input-type=module -e '
  import assert from "node:assert/strict";
  const report = JSON.parse(process.argv[1]);
  assert.deepEqual(report, {
    status: "archive-verified",
    archive: process.argv[2],
    format: "plain",
    installationKey: "keys-verified",
    preserved: { accounts: 1, confirmedFactors: 1 },
    reset: {
      sessionsInvalidated: 1,
      grantsRemoved: 1,
      sourcesDisabled: 2,
      monitoringRulesSuspended: 1,
      pendingFactorsDiscarded: 0,
      bootstrapTokensCleared: 0,
      scheduledRulesSuspended: 0,
      schedulerRunsQuarantined: 0,
      healthIncidentsQuarantined: 0,
      healthTrackersCleared: 0,
      downloadIncidentsQuarantined: 0,
      healthAlertsQuarantined: 0,
      notificationRoutesDisabled: 0,
      notificationDeliveriesQuarantined: 0,
      downloadExternalPreferencesDisabled: 0,
      calendarExternalPreferencesDisabled: 0,
      calendarClaimsQuarantined: 0,
      commandsQuarantined: 0,
      commandWritesHeld: 1,
    },
  });
' "$dated_impact" "$dated_id"
reject_recovery RECOVERY_KEY_UNAVAILABLE maintain_dated restore-dated "$transfer_volume" "$dated_id" "${recovery_mount[@]}"
reject_recovery RECOVERY_KEY_INCOMPATIBLE maintain_dated restore-dated "$transfer_volume" "$dated_id" "${recovery_mount[@]}" "${wrong_key_mount[@]}"
test "$(maintain_dated restore-dated "$transfer_volume" "$dated_id" "${recovery_mount[@]}" "${key_mount[@]}")" = restored
reject_recovery RECOVERY_TARGET_EXISTS maintain_dated restore-dated "$transfer_volume" "$dated_id" "${recovery_mount[@]}" "${key_mount[@]}"
reject_recovery RECOVERY_TARGET_EXISTS maintain restore "${recovery_mount[@]}"
recovery_fixture restored "${recovery_mount[@]}"
recovery_fixture source "${source_mount[@]}"
test "$(maintain verify)" = verified
test "$(maintain_dated verify-dated "$archive_volume" "$dated_id")" = verified
test "$(maintain_dated verify-dated "$transfer_volume" "$dated_id")" = verified

# Opt-in full archive encryption uses a different, separately mounted key.
# Only the encrypted bytes go to the archive and transfer volumes.
recovery_fixture archive-key --mount "type=volume,source=$archive_key_volume,target=/var/lib/arrpilot"
recovery_fixture wrong-archive-key --mount "type=volume,source=$wrong_archive_key_volume,target=/var/lib/arrpilot"
reject_recovery RECOVERY_SEALED_KEY_UNAVAILABLE maintain_from backup-encrypted "$sealed_archive_volume" "${source_mount[@]}"
sealed_id=$(maintain_from backup-encrypted "$sealed_archive_volume" "${source_mount[@]}" "${archive_key_mount[@]}")
[[ "$sealed_id" =~ ^[2-9][0-9]{3}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}Z\.arrpilot\.enc$ ]]
reject_recovery RECOVERY_SEALED_INTEGRITY export_archive export-encrypted "$sealed_archive_volume" "$sealed_transfer_volume" "$sealed_id" "${wrong_archive_key_mount[@]}"
test "$(export_archive export-encrypted "$sealed_archive_volume" "$sealed_transfer_volume" "$sealed_id" "${archive_key_mount[@]}")" = exported
reject_recovery RECOVERY_TARGET_EXISTS export_archive export-encrypted "$sealed_archive_volume" "$sealed_transfer_volume" "$sealed_id" "${archive_key_mount[@]}"
docker run --rm "${recovery_flags[@]}" \
  --mount "type=volume,source=$sealed_archive_volume,target=/var/lib/arrpilot-archive,readonly" \
  --mount "type=volume,source=$sealed_transfer_volume,target=/var/lib/arrpilot-transfer,readonly" \
  --entrypoint node "$ARRPILOT_LOCAL_SERVER_IMAGE" -e '
    const assert = require("node:assert/strict");
    const fs = require("node:fs");
    const id = process.argv[1];
    const original = "/var/lib/arrpilot-archive/data";
    const copy = "/var/lib/arrpilot-transfer/data";
    assert.deepEqual(fs.readdirSync(original), [id]);
    assert.deepEqual(fs.readdirSync(copy), [id]);
    const encrypted = fs.readFileSync(copy + "/" + id);
    assert.deepEqual(fs.readFileSync(original + "/" + id), encrypted);
    assert.equal(encrypted.includes("SQLite format 3"), false);
    assert.equal(encrypted.includes("recovery-fixture@example.invalid"), false);
  ' "$sealed_id"
reject_recovery RECOVERY_SEALED_KEY_UNAVAILABLE preflight_archive preflight-encrypted "$sealed_transfer_volume" "$sealed_id" "${key_mount[@]}"
reject_recovery RECOVERY_KEY_UNAVAILABLE preflight_archive preflight-encrypted "$sealed_transfer_volume" "$sealed_id" "${archive_key_mount[@]}"
test "$(preflight_archive preflight-encrypted "$sealed_transfer_volume" "$sealed_id" "${archive_key_mount[@]}" "${key_mount[@]}")" = keys-verified
reject_recovery RECOVERY_SEALED_INTEGRITY preflight_archive preview-encrypted "$sealed_transfer_volume" "$sealed_id" "${wrong_archive_key_mount[@]}" "${key_mount[@]}"
inventory_sealed() {
  docker run --rm "${recovery_flags[@]}" \
    --mount "type=volume,source=$sealed_transfer_volume,target=/var/lib/arrpilot-archive,readonly" "$@" \
    --entrypoint node "$ARRPILOT_LOCAL_INIT_IMAGE" "$recovery_cli" \
    retention-preview "$sealed_time" Europe/Paris --verify-encrypted
}
sealed_time="${sealed_id:0:13}:${sealed_id:14:2}:${sealed_id:17:2}Z"
missing_inventory=$(inventory_sealed)
wrong_inventory=$(inventory_sealed "${wrong_archive_key_mount[@]}")
verified_inventory=$(inventory_sealed "${archive_key_mount[@]}")
selected_id=$(node --input-type=module -e '
  import assert from "node:assert/strict";
  const [id, without, wrong, valid] = process.argv.slice(1);
  for (const [value, reason] of [
    [without, "archive-key-unavailable"],
    [wrong, "verification-failed"],
  ]) {
    assert.deepEqual(JSON.parse(value).entries, [{ name: id, status: "protected", reasons: [reason] }]);
  }
  const plan = JSON.parse(valid);
  assert.deepEqual(plan.entries, [{
    name: id, status: "keep", reasons: ["daily", "weekly", "monthly"],
    restorePreview: { command: "preview-encrypted", archiveId: id },
  }]);
  console.log(plan.entries[0].restorePreview.archiveId);
' "$sealed_id" "$missing_inventory" "$wrong_inventory" "$verified_inventory")
test "$selected_id" = "$sealed_id"
sealed_impact=$(preflight_archive preview-encrypted "$sealed_transfer_volume" "$selected_id" "${archive_key_mount[@]}" "${key_mount[@]}")
echo "Verified key-aware read-only retention and exact restore preview on a transferred encrypted fixture."
node --input-type=module -e '
  import assert from "node:assert/strict";
  const plain = JSON.parse(process.argv[1]);
  const sealed = JSON.parse(process.argv[2]);
  assert.deepEqual(sealed, {
    ...plain,
    archive: process.argv[3],
    format: "encrypted",
  });
' "$dated_impact" "$sealed_impact" "$sealed_id"
reject_recovery RECOVERY_SEALED_INTEGRITY maintain_dated restore-encrypted "$sealed_transfer_volume" "$sealed_id" "${sealed_recovery_mount[@]}" "${wrong_archive_key_mount[@]}" "${key_mount[@]}"
reject_recovery RECOVERY_KEY_UNAVAILABLE maintain_dated restore-encrypted "$sealed_transfer_volume" "$sealed_id" "${sealed_recovery_mount[@]}" "${archive_key_mount[@]}"
test "$(maintain_dated restore-encrypted "$sealed_transfer_volume" "$sealed_id" "${sealed_recovery_mount[@]}" "${archive_key_mount[@]}" "${key_mount[@]}")" = restored
recovery_fixture restored "${sealed_recovery_mount[@]}"
recovery_fixture source "${source_mount[@]}"

# Boot the recovered database without wiring any external network or Arr service.
test -z "$(docker ps -aq --filter "name=^/$recovered_container$")"
extra_container=$(docker create --name "$recovered_container" "${recovery_flags[@]}" "${sealed_recovery_mount[@]}" \
  --env ARRPILOT_DATABASE_FILE=/var/lib/arrpilot/data/arrpilot.sqlite --env ARRPILOT_PORT=3451 \
  "$ARRPILOT_LOCAL_SERVER_IMAGE")
docker start "$extra_container" >/dev/null
test -z "$(docker port "$recovered_container")"
docker exec -i --env ARRPILOT_SMOKE_EXPECT_ADMIN=1 --workdir /app/apps/server \
  "$recovered_container" node --input-type=module < "$here/probe.mjs"
docker stop "$recovered_container" >/dev/null
test "$(docker inspect --format '{{.State.ExitCode}}:{{.State.OOMKilled}}' "$recovered_container")" = 0:false
docker rm "$recovered_container" >/dev/null
extra_container=""
# Exercise an actual private challenge on the restored encrypted copy. The
# key is passed independently and never copied into the restored volume.
recovery_fixture restored-wrong-key-login "${sealed_recovery_mount[@]}" "${wrong_key_mount[@]}"
recovery_fixture restored-fresh-login "${sealed_recovery_mount[@]}" "${key_mount[@]}"
recovery_fixture source "${source_mount[@]}"
echo "Verified a fresh two-factor sign-in after restore without reviving old access."
