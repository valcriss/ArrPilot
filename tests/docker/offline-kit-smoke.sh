#!/usr/bin/env bash
set -euo pipefail

export ARRPILOT_LOCAL_SERVER_IMAGE=${1:-arrpilot-local:smoke}
export ARRPILOT_LOCAL_INIT_IMAGE=${2:-arrpilot-local:init}
prepared_env=${3:-}
verified_bundle=${4:-}
trusted_manifest=${5:-}
if [[ -n "$verified_bundle" || -n "$trusted_manifest" ]]; then
  test -n "$prepared_env" && test -d "$verified_bundle"
  [[ "$trusted_manifest" =~ ^[a-f0-9]{64}$ ]]
fi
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

validate_fixture_image() {
  local ref=$1
  # The smoke accepts only simple explicit fixture aliases to serialize safely.
  [[ "$ref" =~ ^[a-z0-9][a-z0-9_./-]*:[a-zA-Z0-9_][a-zA-Z0-9_.-]*$ && "${ref##*:}" != latest ]]
}
validate_fixture_image "$ARRPILOT_LOCAL_SERVER_IMAGE"
validate_fixture_image "$ARRPILOT_LOCAL_INIT_IMAGE"
server_image=$(docker image inspect --format '{{.Id}}' "$ARRPILOT_LOCAL_SERVER_IMAGE")
init_image=$(docker image inspect --format '{{.Id}}' "$ARRPILOT_LOCAL_INIT_IMAGE")
test "$server_image" != "$init_image"

previous_image=${ARRPILOT_KIT_PREVIOUS_IMAGE_ID:-}
previous_revision=${ARRPILOT_KIT_PREVIOUS_REVISION:-}
if [[ -n "$previous_image" || -n "$previous_revision" ]]; then
  [[ "$previous_image" =~ ^sha256:[0-9a-f]{64}$ && "$previous_revision" =~ ^[0-9a-f]{40}$ ]]
  test "$previous_image" != "$server_image"
  test "$previous_image" != "$init_image"
  test "$(docker image inspect --format '{{.Id}}' "$previous_image")" = "$previous_image"
  test "$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$previous_image")" = "$previous_revision"
  test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$previous_image")" = \
    "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$server_image")"
fi

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
suffix=$(basename "$scratch" | tr -cd 'A-Za-z0-9' | tr '[:upper:]' '[:lower:]')
project="arrpilot-offline-kit-$suffix"
volume="${project}_fixture-data"
resources() {
  docker ps -aq --filter "label=com.docker.compose.project=$project" || return
  docker volume ls --filter "name=^$volume$" --format '{{.Name}}'
}
existing=$(resources)
test -z "$existing"

# Only the standalone kit files cross from the repository to the empty location.
tar -C "$root/docker/test-kit" -cf "$scratch/kit.tar" README.md compose.yaml daily-rehearsal.yaml images.env.example offline-images.mjs recovery-plan.yaml recovery.yaml target-check.yaml
mkdir "$scratch/standalone"
cd "$scratch/standalone"
tar -xf "$scratch/kit.tar"
test "$(find . -type f | LC_ALL=C sort)" = $'./README.md\n./compose.yaml\n./daily-rehearsal.yaml\n./images.env.example\n./offline-images.mjs\n./recovery-plan.yaml\n./recovery.yaml\n./target-check.yaml'
test ! -e .git && test ! -e Dockerfile
if [[ -n "$prepared_env" ]]; then
  cp -- "$prepared_env" images.env
else
  printf 'ARRPILOT_KIT_SERVER_REPOSITORY=%s\nARRPILOT_KIT_SERVER_TAG=%s\nARRPILOT_KIT_INIT_REPOSITORY=%s\nARRPILOT_KIT_INIT_TAG=%s\n' \
    "${ARRPILOT_LOCAL_SERVER_IMAGE%:*}" "${ARRPILOT_LOCAL_SERVER_IMAGE##*:}" \
    "${ARRPILOT_LOCAL_INIT_IMAGE%:*}" "${ARRPILOT_LOCAL_INIT_IMAGE##*:}" > images.env
fi
compose_clean=(env -u ARRPILOT_KIT_SERVER_REPOSITORY -u ARRPILOT_KIT_SERVER_TAG \
  -u ARRPILOT_KIT_INIT_REPOSITORY -u ARRPILOT_KIT_INIT_TAG \
  -u COMPOSE_FILE -u COMPOSE_PROFILES -u COMPOSE_ENV_FILES -u COMPOSE_PROJECT_NAME \
  docker compose --file compose.yaml)
compose=("${compose_clean[@]}" -p "$project" --env-file images.env)
# The model must reject missing explicit tags. This does not start anything.
if "${compose_clean[@]}" --env-file /dev/null --profile maintenance --profile operator config >/dev/null 2>&1; then
  echo "The kit silently resolved a missing image selection." >&2
  exit 2
fi
"${compose[@]}" --profile maintenance --profile operator config --format json > "$scratch/kit.json"
node "$here/compose-contract.mjs" "$project" kit "$scratch/kit.json"
test "$("${compose[@]}" config --services)" = server
existing=$(resources)
test -z "$existing"

cleanup() {
  local status=$?
  trap - EXIT
  if ! "${compose[@]}" --profile maintenance --profile operator down --volumes --remove-orphans >/dev/null; then
    status=1
  fi
  if [[ "${recovery_started:-}" = yes ]]; then
    for target in "${recovery_projects[@]}"; do
      if ! "${compose_clean[@]}" -p "$target" --env-file images.env \
          --profile maintenance down --volumes >/dev/null; then status=1; fi
      if [[ -n $(docker ps -aq --filter "label=com.docker.compose.project=$target") ]] ||
         [[ -n $(docker volume ls --filter "name=^${target}_fixture-data$" --format '{{.Name}}') ]]; then
        status=1
      fi
    done
    for created in "${created_recovery_volumes[@]}"; do
      if ! docker volume rm "$created" >/dev/null; then status=1; fi
    done
  fi
  local remaining
  if ! remaining=$(resources) || [[ -n "$remaining" ]]; then status=1; fi
  cd /
  rm -rf -- "$scratch"
  exit "$status"
}
trap cleanup EXIT

init() {
  "${compose[@]}" --profile maintenance run --rm -T --no-deps --pull never first-run
}
start() {
  "${compose[@]}" up -d --no-build --pull never --no-deps "$@" server >/dev/null
}
probe() {
  "${compose[@]}" exec -T --workdir /app/apps/server "$@" server \
    node --input-type=module < "$here/probe.mjs"
}
admin_journey() {
  # Test client via stdin, not an installed kit service or exposed route.
  "${compose[@]}" run --rm -T --no-deps --pull never \
    --env "ARRPILOT_SMOKE_ADMIN_PHASE=$1" --env ARRPILOT_SMOKE_TERMINAL_OPERATOR=1 \
    --workdir /app/apps/server \
    --entrypoint node server --input-type=module < "$here/admin-journey.mjs"
}
stop() {
  "${compose[@]}" stop server >/dev/null
  test "$(docker inspect --format '{{.State.ExitCode}}:{{.State.OOMKilled}}' "$1")" = 0:false
}
server_id() { "${compose[@]}" ps -q server; }
isolate() {
  local id=$1
  test "$(docker inspect --format '{{.Image}}' "$id")" = "$server_image"
  test "$(docker inspect --format '{{.HostConfig.NetworkMode}}:{{.HostConfig.ReadonlyRootfs}}:{{len .HostConfig.PortBindings}}:{{.HostConfig.Privileged}}' "$id")" = none:true:0:false
  test "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/arrpilot"}}{{.Type}}:{{.Name}}{{end}}{{end}}' "$id")" = "volume:$volume"
  test -z "$(docker port "$id")"
}

kit_review() {
  node ./offline-images.mjs "$1" "$verified_bundle" "$trusted_manifest" images.env "$project"
}
assert_runtime_review() {
  local expected=$1 reason=$2 expected_code=$3 code=0 output
  output=$(kit_review review-running-kit) || code=$?
  test "$code" = "$expected_code"
  node -e '
    const assert = require("node:assert/strict");
    const [json,status,reason] = process.argv.slice(1);
    const report = JSON.parse(json);
    assert.equal(report.status, status);
    assert.equal(report.reason, reason);
    assert.equal(report.applicationReadiness, "not-checked");
    assert.equal(report.effect, "none");
    assert.equal(report.liveness, status === "blocked" ? "not-checked" : "docker-healthy");
  ' "$output" "$expected" "$reason"
}
if [[ -n "$verified_bundle" ]]; then
  report=$(kit_review review-first-start)
  test "$(node -p 'JSON.parse(process.argv[1]).status' "$report")" = no-project-resources-observed
  assert_runtime_review blocked no-project-container 4
fi
start
first=$(server_id)
test -n "$first"
isolate "$first"
test -z "$(docker ps -aq --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.service=first-run)"
test -z "$(docker ps -aq --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.service=operator)"
probe --env ARRPILOT_SMOKE_EMPTY=1
stop "$first"

test "$(init)" = initialized
"${compose[@]}" run --rm -T --no-deps --pull never \
  --env ARRPILOT_SMOKE_SET_PREFERENCE=1 --workdir /app/apps/server \
  --entrypoint node server --input-type=module < "$here/probe.mjs"
test "$(init)" = already-initialized

start
test "$(server_id)" = "$first"
probe
stop "$first"
# Follow the operator commands shipped in the extracted kit. The test only
# retains its synthetic password and seed so it can play the authenticator
# after recreating the normal service.
admin_journey prepare-operator-fixture
ARRPILOT_FIXTURE_OPERATOR_NAME="${project}-operator-fixture" \
  ARRPILOT_FIXTURE_LOGIN_WRITER="$here/admin-journey.mjs" \
  ARRPILOT_FIXTURE_OPERATOR_IMAGE_ID="$server_image" \
  ARRPILOT_FIXTURE_OPERATOR_VOLUME="$volume" \
  python3 "$here/operator-terminal-smoke.py" compose "${compose[@]}"
start --force-recreate
recreated=$(server_id)
test -n "$recreated" && test "$recreated" != "$first"
isolate "$recreated"
probe --env ARRPILOT_SMOKE_EXPECT_ADMIN=1 --env ARRPILOT_SMOKE_EXPECT_ENROLLED_ADMIN=1
stop "$recreated"
admin_journey kit-login-and-read
start
test "$(server_id)" = "$recreated"
isolate "$recreated"
probe --env ARRPILOT_SMOKE_EXPECT_ADMIN=1 --env ARRPILOT_SMOKE_EXPECT_ENROLLED_ADMIN=1 --env ARRPILOT_SMOKE_EXPECT_KIT_READ=1
if [[ -n "$verified_bundle" ]]; then
  for ((attempt=0; attempt<60; attempt++)); do
    [[ "$(docker inspect --format '{{.State.Health.Status}}' "$recreated")" == healthy ]] && break
    sleep 1
  done
  assert_runtime_review isolated-kit-running-observed exact-runtime-and-volume 0
  readiness_code=0
  readiness=$(kit_review review-kit-readiness) || readiness_code=$?
  test "$readiness_code" = 4
  node -e '
    const assert = require("node:assert/strict");
    const report = JSON.parse(process.argv[1]);
    assert.equal(report.status, "kit-readiness-observed");
    assert.equal(report.liveness, "docker-healthy");
    assert.equal(report.applicationReadiness, "not-ready");
    assert.equal(report.effect, "none");
  ' "$readiness"

fi
stop "$recreated"
if [[ -n "$verified_bundle" ]]; then
  assert_runtime_review blocked container-not-running 4
  readiness_code=0
  readiness=$(kit_review review-kit-readiness) || readiness_code=$?
  test "$readiness_code" = 4
  node -e '
    const assert = require("node:assert/strict");
    const report = JSON.parse(process.argv[1]);
    assert.equal(report.status, "blocked");
    assert.equal(report.reason, "container-not-running");
    assert.equal(report.applicationReadiness, "not-checked");
  ' "$readiness"
  echo "Offline readiness probe observed a healthy container that was not application-ready and did not probe after shutdown."

  echo "Verified offline kit review matched the preflight image, healthy non-root container and exact volume without a published port."
fi
test "$(docker image inspect --format '{{.Id}}' "$ARRPILOT_LOCAL_INIT_IMAGE")" = "$init_image"
echo "The extracted standalone kit bootstrapped its administrator in a private terminal, preserved 2FA and verified scoped dual Web/MCP reads, Web destination settings, outage and revocation after recreation."

# Exercise the extracted kit's opt-in overlay after the base operator path.
# These resources are never mounted outside this group of disposable projects.
source_project="${project}backup"
restore_project="${project}restore"
rollback_project="${project}rollback"
recovery_projects=("$source_project" "$restore_project")
if [[ -n "$previous_image" ]]; then recovery_projects+=("$rollback_project"); fi
archive_volume="$project-archive"
transferred_volume="$project-transferred-archive"
key_volume="$project-installation-key"
archive_key_volume="$project-archive-key"
wrong_key_volume="$project-wrong-key"
wrong_archive_key_volume="$project-wrong-archive-key"
recovery_volumes=("$archive_volume" "$transferred_volume" "$key_volume" "$archive_key_volume" "$wrong_key_volume" "$wrong_archive_key_volume")
daily_archive="$project-daily-archive"
daily_journal="$project-daily-journal"
monitoring_journal="$project-monitoring-journal"
recovery_volumes+=("$daily_archive" "$daily_journal" "$monitoring_journal")
if [[ -n "$previous_image" ]]; then
  historical_data="$project-historical-data"
  historical_archive="$project-historical-archive"
  recovery_volumes+=("$historical_data" "$historical_archive")
fi
for target in "${recovery_projects[@]}"; do
  test -z "$(docker ps -aq --filter "label=com.docker.compose.project=$target")"
  test -z "$(docker volume ls --filter "name=^${target}_fixture-data$" --format '{{.Name}}')"
done
for target in "${recovery_volumes[@]}"; do
  test -z "$(docker volume ls --filter "name=^$target$" --format '{{.Name}}')"
done
created_recovery_volumes=()
recovery_started=yes
for target in "${recovery_volumes[@]}"; do
  docker volume create --label "org.arrpilot.kit-recovery=$project" "$target" >/dev/null
  test "$(docker volume inspect --format '{{index .Labels "org.arrpilot.kit-recovery"}}' "$target")" = "$project"
  created_recovery_volumes+=("$target")
done

kit() {
  local target=$1
  shift
  "${compose_clean[@]}" -p "$target" --env-file images.env "$@"
}
recovery() {
  local target=$1
  shift
  ARRPILOT_KIT_ARCHIVE_VOLUME="$archive_volume" kit "$target" --file recovery.yaml --profile recovery "$@"
}
recover_run() {
  local target=$1
  shift
  recovery "$target" run --rm -T --no-deps --pull never "$@"
}
recovery_source() {
  local target=$1 phase=$2
  shift 2
  kit "$target" run --rm -T --no-deps --pull never "$@" \
    --env "ARRPILOT_SMOKE_RECOVERY_PHASE=$phase" --workdir /app/apps/server \
    --entrypoint node server --input-type=module < "$here/recovery-fixture.mjs"
}
seed_key() {
  local phase=$1 target=$2
  docker run --rm -i --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
    --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m \
    --mount "type=volume,source=$target,target=/var/lib/arrpilot" \
    --env "ARRPILOT_SMOKE_RECOVERY_PHASE=$phase" --workdir /app/apps/server \
    --entrypoint node "$ARRPILOT_LOCAL_SERVER_IMAGE" --input-type=module < "$here/recovery-fixture.mjs"
}
expect_rejected() {
  local expected=$1
  shift
  local output
  if output=$("$@" 2>&1) || ! grep -Fxq "$expected" <<< "$output"; then
    echo "Expected closed failure: $expected" >&2
    printf '%s\n' "$output" >&2
    return 1
  fi
}
assert_no_destination() {
  kit "$restore_project" run --rm -T --no-deps --pull never \
    --entrypoint node server -e '
      const assert = require("node:assert/strict");
      const fs = require("node:fs");
      assert.deepEqual(fs.readdirSync("/var/lib/arrpilot/data"), []);
    '
}

if env -u ARRPILOT_KIT_ARCHIVE_VOLUME "${compose_clean[@]}" -p "$restore_project" \
    --env-file images.env --file recovery.yaml --profile recovery config >/dev/null 2>&1; then
  echo "Recovery silently selected an archive volume." >&2
  exit 2
fi
recovery "$restore_project" --profile maintenance --profile operator config --format json > "$scratch/kit-recovery.json"
node "$here/compose-contract.mjs" "$restore_project" kit-recovery "$scratch/kit-recovery.json" "$archive_volume"
test "$(kit "$source_project" --profile maintenance run --rm -T --no-deps --pull never first-run)" = initialized
kit "$source_project" run --rm -T --no-deps --pull never \
  --env ARRPILOT_SMOKE_SET_PREFERENCE=1 --workdir /app/apps/server \
  --entrypoint node server --input-type=module < "$here/probe.mjs"
recovery_source "$source_project" seed
recovery_source "$source_project" source
kit "$source_project" up -d --no-build --pull never --no-deps server >/dev/null
source_container=$(kit "$source_project" ps -q server)
test -n "$source_container"
test "$(docker inspect --format '{{.State.Running}}:{{.Image}}:{{.HostConfig.NetworkMode}}:{{len .HostConfig.PortBindings}}' "$source_container")" = "true:$server_image:none:0"
test "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/arrpilot"}}{{.Name}}{{end}}{{end}}' "$source_container")" = "${source_project}_fixture-data"
kit "$source_project" exec -T --env ARRPILOT_SMOKE_EXPECT_ADMIN=1 \
  --env ARRPILOT_SMOKE_EXPECT_ENROLLED_ADMIN=1 \
  --env ARRPILOT_SMOKE_EXPECT_RECOVERY_SOURCE=1 --workdir /app/apps/server \
  server node --input-type=module < "$here/probe.mjs"
kit "$source_project" stop server >/dev/null
assert_source_stopped() {
  test "$(docker inspect --format '{{.State.Running}}:{{.State.ExitCode}}:{{.State.OOMKilled}}' "$source_container")" = "false:0:false"
  test -z "$(kit "$source_project" ps -q server)"
}
assert_source_stopped
seed_key key "$key_volume"
seed_key wrong-key "$wrong_key_volume"
seed_key archive-key "$archive_key_volume"
seed_key wrong-archive-key "$wrong_archive_key_volume"
key_flags=(--volume "$key_volume:/run/arrpilot-recovery:ro")
sealed_flags=(--volume "$archive_key_volume:/run/arrpilot-archive-key:ro")
wrong_key_flags=(--volume "$wrong_key_volume:/run/arrpilot-recovery:ro")
wrong_sealed_flags=(--volume "$wrong_archive_key_volume:/run/arrpilot-archive-key:ro")
expect_rejected 'RECOVERY_EXPLICIT_COMMAND_REQUIRED: backup-encrypted' recover_run "$source_project" backup-rehearsal
backup_id=$(recover_run "$source_project" "${sealed_flags[@]}" backup-rehearsal backup-encrypted)
[[ "$backup_id" =~ ^[2-9][0-9]{3}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}Z\.arrpilot\.enc$ ]]
archive_fingerprint() {
  local volume=${1:-$archive_volume}
  docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
    --mount "type=volume,source=$volume,target=/var/lib/arrpilot-archive,readonly" \
    --entrypoint node "$ARRPILOT_LOCAL_INIT_IMAGE" -e '
      const { createHash } = require("node:crypto");
      const { readFileSync, readdirSync } = require("node:fs");
      const assert = require("node:assert/strict");
      const [id] = process.argv.slice(1);
      const root = "/var/lib/arrpilot-archive/data";
      assert.deepEqual(readdirSync(root), [id]);
      const raw = readFileSync(root + "/" + id);
      assert.equal(raw.includes("SQLite format 3"), false);
      console.log(createHash("sha256").update(raw).digest("hex"));
    ' "$backup_id"
}
source_database_fingerprint() {
  local owner=${1:-$source_project}
  local data_volume="${owner}_fixture-data"
  test "$(docker volume inspect --format '{{index .Labels "com.docker.compose.project"}}' "$data_volume")" = "$owner"
  docker run --rm --pull=never --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
    --mount "type=volume,source=$data_volume,target=/var/lib/arrpilot,readonly" \
    --entrypoint node "$init_image" -e '
      const { createHash } = require("node:crypto");
      const { readFileSync } = require("node:fs");
      const database = "/var/lib/arrpilot/data/arrpilot.sqlite";
      console.log(createHash("sha256").update(readFileSync(database)).digest("hex"));
    '
}
source_before=$(source_database_fingerprint)
before=$(archive_fingerprint)

# The daily runner is a disposable single invocation, not a timer.
daily_clean=(env -u ARRPILOT_KIT_INIT_REPOSITORY -u ARRPILOT_KIT_INIT_TAG
  -u COMPOSE_FILE -u COMPOSE_PROFILES -u COMPOSE_ENV_FILES -u COMPOSE_PROJECT_NAME
  docker compose --env-file images.env -p "$source_project" --file daily-rehearsal.yaml)
daily_compose() {
  ARRPILOT_REHEARSAL_SOURCE="${source_project}_fixture-data" \
    ARRPILOT_REHEARSAL_ARCHIVES="$daily_archive" \
    ARRPILOT_REHEARSAL_JOURNAL="$daily_journal" "${daily_clean[@]}" "$@"
}
daily_run() {
  daily_compose run --rm -T --no-deps --pull never "${sealed_flags[@]}" "${key_flags[@]}" "$@"
}
unset ARRPILOT_REHEARSAL_SOURCE ARRPILOT_REHEARSAL_ARCHIVES ARRPILOT_REHEARSAL_JOURNAL
if "${daily_clean[@]}" config >/dev/null 2>&1; then
  echo "Daily rehearsal silently selected test volumes." >&2
  exit 2
fi
daily_compose config --format json > "$scratch/kit-daily.json"
node -e '
  const assert = require("node:assert/strict");
  const model = JSON.parse(require("node:fs").readFileSync(process.argv[1]));
  const [source, archives, journal, image] = process.argv.slice(2);
  assert.deepEqual(Object.keys(model.services), ["daily-backup"]);
  const job = model.services["daily-backup"];
  assert.equal(job.image, image);
  assert.equal(job.network_mode, "none");
  assert.equal(job.restart, "no");
  assert.equal(job.read_only, true);
  assert.equal(job.user, "10001:10001");
  assert.deepEqual(job.cap_drop, ["ALL"]);
  assert.equal(job.ports?.length ?? 0, 0);
  assert.deepEqual(job.volumes.map(({ type, source, target }) => [type, source, target]), [
    ["volume", "rehearsal-source", "/var/lib/arrpilot"],
    ["volume", "rehearsal-archives", "/var/lib/arrpilot-archive"],
    ["volume", "rehearsal-journal", "/var/lib/arrpilot-backup-journal"],
  ]);
  assert.deepEqual(Object.values(model.volumes).map(v => v.name).sort(), [source, archives, journal].sort());
  assert.ok(Object.values(model.volumes).every(v => v.external === true));
' "$scratch/kit-daily.json" "${source_project}_fixture-data" "$daily_archive" "$daily_journal" "$ARRPILOT_LOCAL_INIT_IMAGE"
expect_rejected 'RECOVERY_EXPLICIT_COMMAND_REQUIRED: daily-backup-rehearsal' daily_run \
  daily-backup restore-encrypted "$backup_id"
before_due=$(daily_run daily-backup daily-backup-rehearsal 2026-03-29T00:59:59Z Europe/Paris)
test "$before_due" = '{"status":"not-due","day":"2026-03-29"}'
daily_code=0
alias_report=$(daily_journal="$daily_archive" daily_run daily-backup \
  daily-backup-rehearsal 2026-03-29T01:00:00Z Europe/Paris) || daily_code=$?
test "$daily_code" = 4
test "$alias_report" = '{"status":"blocked","day":"2026-03-29"}'
daily_code=0
daily_run --entrypoint node daily-backup --input-type=module < "$here/daily-backup-interruption.mjs" || daily_code=$?
test "$daily_code" = 86
daily_id=2026-03-29T01-00-00Z.arrpilot.enc
daily_before=$(backup_id="$daily_id" archive_fingerprint "$daily_archive")
daily_result=$(daily_run daily-backup daily-backup-rehearsal 2026-03-29T01:00:30Z Europe/Paris)
test "$daily_result" = '{"status":"verified","day":"2026-03-29"}'
daily_repeat=$(daily_run daily-backup daily-backup-rehearsal 2026-03-29T01:01:00Z Europe/Paris)
test "$daily_repeat" = '{"status":"already-verified","day":"2026-03-29"}'
test "$(backup_id="$daily_id" archive_fingerprint "$daily_archive")" = "$daily_before"
test "$(source_database_fingerprint)" = "$source_before"
assert_source_stopped
echo "Offline daily backup adopted the same encrypted archive after the rehearsal container exited."

expect_rejected 'RECOVERY_EXPLICIT_COMMAND_REQUIRED: preview-encrypted' recover_run "$restore_project" \
  "${sealed_flags[@]}" "${key_flags[@]}" preview-recovery restore-encrypted "$backup_id"
expect_rejected RECOVERY_ARCHIVE_ID recover_run "$restore_project" \
  "${sealed_flags[@]}" "${key_flags[@]}" preview-recovery preview-encrypted latest
expect_rejected RECOVERY_SEALED_INTEGRITY recover_run "$restore_project" \
  "${wrong_sealed_flags[@]}" "${key_flags[@]}" preview-recovery preview-encrypted "$backup_id"
doctor_json() {
  local expected_code=$1 expected_status=$2 expected_detail=$3 output code=0
  shift 3
  output=$(recover_run "$restore_project" "$@") || code=$?
  test "$code" = "$expected_code"
  node --input-type=module -e '
    import assert from "node:assert/strict";
    const [json, status, detail] = process.argv.slice(1);
    const report = JSON.parse(json);
    assert.equal(report.status, status);
    assert.equal(report.timeSource, "declared-archive-id");
    if (status === "verified") {
      assert.equal(report.schema, "compatible");
      assert.equal(report.freshness, detail);
      assert.equal(report.installationKey, "keys-verified");
    } else assert.equal(report.reason, detail);
    assert.doesNotMatch(json, /\/var\/lib|@example\.invalid|fictitious-recovery-credential/u);
  ' "$output" "$expected_status" "$expected_detail"
}
expect_rejected 'RECOVERY_EXPLICIT_COMMAND_REQUIRED: doctor-encrypted' recover_run "$restore_project" \
  "${sealed_flags[@]}" "${key_flags[@]}" doctor-recovery restore-encrypted "$backup_id"
expect_rejected RECOVERY_ARCHIVE_ID recover_run "$restore_project" \
  doctor-recovery doctor-encrypted latest
doctor_json 0 verified fresh "${sealed_flags[@]}" "${key_flags[@]}" doctor-recovery doctor-encrypted "$backup_id"
doctor_json 1 blocked archive-missing doctor-recovery doctor-encrypted 2025-01-01T00-00-00Z.arrpilot.enc
doctor_json 1 blocked archive-key-unavailable "${key_flags[@]}" doctor-recovery doctor-encrypted "$backup_id"
doctor_json 1 blocked archive-authentication-failed "${wrong_sealed_flags[@]}" "${key_flags[@]}" doctor-recovery doctor-encrypted "$backup_id"
doctor_json 1 blocked installation-key-unavailable "${sealed_flags[@]}" doctor-recovery doctor-encrypted "$backup_id"
doctor_json 1 blocked installation-key-incompatible "${sealed_flags[@]}" "${wrong_key_flags[@]}" doctor-recovery doctor-encrypted "$backup_id"
coverage_time=$(node -e '
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})Z\.arrpilot\.enc$/.exec(process.argv[1]);
  if (!match) process.exit(1);
  process.stdout.write(match[1] + ":" + match[2] + ":" + match[3] + "Z");
' "$backup_id")
coverage_later=$(node -e '
  process.stdout.write(new Date(Date.parse(process.argv[1]) + 86400000).toISOString().replace(".000Z", "Z"));
' "$coverage_time")
coverage_json() {
  local reference=$1 first=$2 second=$3 output code=0
  shift 3
  output=$(recover_run "$restore_project" "$@" coverage-recovery backup-coverage "$reference" UTC) || code=$?
  test "$code" = 4
  node -e '
    const assert = require("node:assert/strict");
    const [json, first, second, archive] = process.argv.slice(1);
    const report = JSON.parse(json);
    assert.equal(report.status, "attention");
    assert.equal(report.scheduler, "not-checked");
    assert.equal(report.installationKey, "not-checked");
    assert.equal(report.boundaryHour, 3);
    assert.equal(report.days.length, 7);
    assert.deepEqual(report.days.slice(0, 2).map(day => day.status), [first, second]);
    for (const day of report.days)
      assert.equal(day.archiveId, day.status === "verified-archive-observed" ? archive : undefined);
    assert.doesNotMatch(json, /\/var\/lib|@example\.invalid|fictitious-recovery-credential/u);
  ' "$output" "$first" "$second" "$backup_id"
}
coverage_json "$coverage_time" verified-archive-observed no-archive-observed "${sealed_flags[@]}"
coverage_json "$coverage_later" no-archive-observed verified-archive-observed "${sealed_flags[@]}"
coverage_json "$coverage_time" unverified no-archive-observed "${wrong_sealed_flags[@]}"
expect_rejected 'RECOVERY_EXPLICIT_COMMAND_REQUIRED: backup-coverage' recover_run "$restore_project" \
  coverage-recovery restore-encrypted "$backup_id"
test -z "$(docker volume ls --filter "name=^${restore_project}_fixture-data$" --format '{{.Name}}')"
test "$(archive_fingerprint)" = "$before"
echo "Offline backup coverage separated a verified archive, a gap and an unverified archive without restoring."

retention_time=$(node -e 'console.log(new Date(Date.parse(process.argv[1]) + 864000000).toISOString().replace(".000Z", "Z"))' "$coverage_time")
retention_default=$(recover_run "$restore_project" "${sealed_flags[@]}" \
  retention-recovery retention-preview "$retention_time" UTC)
retention_custom=$(recover_run "$restore_project" "${sealed_flags[@]}" \
  retention-recovery retention-preview "$retention_time" UTC --keep 21/1/1)
retention_blocked=$(recover_run "$restore_project" "${wrong_sealed_flags[@]}" \
  retention-recovery retention-preview "$retention_time" UTC --keep 21/1/1)
node -e '
  const assert = require("node:assert/strict");
  const [base, tuned, wrong, id] = process.argv.slice(1);
  const reports = [base, tuned, wrong].map((json) => JSON.parse(json));
  for (const report of reports) {
    assert.equal(report.mode, "preview");
    assert.equal(report.entries.length, 1);
    assert.equal(report.entries[0].name, id);
  }
  assert.deepEqual(reports[0].policy, { daily: 7, weekly: 4, monthly: 6 });
  assert.deepEqual(reports[1].policy, { daily: 21, weekly: 1, monthly: 1 });
  assert.equal(reports[0].entries[0].reasons.includes("daily"), false);
  assert.equal(reports[1].entries[0].reasons.includes("daily"), true);
  assert.equal(reports[2].entries[0].status, "protected");
  assert.doesNotMatch(base + tuned + wrong, /\/var\/lib|@example\.invalid/u);
' "$retention_default" "$retention_custom" "$retention_blocked" "$backup_id"
expect_rejected RECOVERY_RETENTION_POLICY recover_run "$restore_project" \
  "${sealed_flags[@]}" retention-recovery retention-preview "$retention_time" UTC --keep 0/1/1
expect_rejected 'RECOVERY_EXPLICIT_COMMAND_REQUIRED: retention-preview' recover_run "$restore_project" \
  retention-recovery restore-encrypted "$backup_id"
test -z "$(docker volume ls --filter "name=^${restore_project}_fixture-data$" --format '{{.Name}}')"
test "$(archive_fingerprint)" = "$before"
echo "Offline retention compared the default and custom policies without changing the encrypted archive."

target_clean=(env -u ARRPILOT_KIT_INIT_REPOSITORY -u ARRPILOT_KIT_INIT_TAG
  -u COMPOSE_FILE -u COMPOSE_PROFILES -u COMPOSE_ENV_FILES -u COMPOSE_PROJECT_NAME
  docker compose --env-file images.env -p "$restore_project" --file target-check.yaml)
target_check() {
  local target=$1
  shift
  ARRPILOT_KIT_TARGET_VOLUME="$target" "${target_clean[@]}" run --rm -T --no-deps --pull never check-target "$@"
}
target_volume="${restore_project}_fixture-data"
if target_check "$target_volume" >/dev/null 2>&1 || docker volume inspect "$target_volume" >/dev/null 2>&1; then
  echo "The target check accepted or created a missing external volume." >&2
  exit 2
fi
ARRPILOT_KIT_TARGET_VOLUME="${source_project}_fixture-data" \
  "${target_clean[@]}" config --format json > "$scratch/kit-target.json"
node -e '
  const assert = require("node:assert/strict");
  const config = require(process.argv[1]);
  const service = config.services["check-target"];
  assert.equal(config.volumes["checked-target"].external, true);
  assert.equal(service.network_mode, "none");
  assert.equal(service.pull_policy, "never");
  assert.equal(service.read_only, true);
  assert.equal(service.user, "10001:10001");
  assert.deepEqual(service.ports ?? [], []);
  assert.equal(service.volumes.length, 1);
  assert.equal(service.volumes[0].read_only, true);
  assert.equal(service.volumes[0].volume.nocopy, true);
' "$scratch/kit-target.json"
test -z "$(docker volume ls --filter "name=^${restore_project}_fixture-data$" --format '{{.Name}}')"
test "$(archive_fingerprint)" = "$before"
echo "Offline archive doctor verified exact selection, no destination, and separate missing or incompatible keys."
preview=$(recover_run "$restore_project" "${sealed_flags[@]}" "${key_flags[@]}" preview-recovery preview-encrypted "$backup_id")
node -e '
  const assert = require("node:assert/strict");
  const [id, report] = process.argv.slice(1);
  const data = JSON.parse(report);
  assert.equal(data.archive, id);
  assert.equal(data.format, "encrypted");
  assert.equal(data.status, "archive-verified");
  assert.deepEqual(data.preserved, { accounts: 1, confirmedFactors: 1 });
  assert.equal(data.reset.sessionsInvalidated, 1);
  assert.equal(data.reset.grantsRemoved, 1);
  assert.equal(data.reset.sourcesDisabled, 2);
  assert.doesNotMatch(report, /@example\.invalid|fictitious-recovery-credential/u);
' "$backup_id" "$preview"
test -z "$(docker volume ls --filter "name=^${restore_project}_fixture-data$" --format '{{.Name}}')"
expect_rejected RECOVERY_KEY_INCOMPATIBLE recover_run "$restore_project" \
  "${sealed_flags[@]}" "${wrong_key_flags[@]}" restore-rehearsal restore-encrypted "$backup_id"
assert_no_destination
target_report() {
  local expected=$1 status=$2 detail=$3 output code=0
  shift 3
  output=$(target_check "$@") || code=$?
  test "$code" = "$expected"
  node --input-type=module -e '
    import assert from "node:assert/strict";
    const [json, status, detail] = process.argv.slice(1);
    const report = JSON.parse(json);
    assert.deepEqual(report, {
      status,
      [status === "blocked" ? "reason" : "layout"]: detail,
      exclusive: false,
      effect: "none",
    });
  ' "$output" "$status" "$detail"
}
target_report 0 observed-empty empty-data-directory "$target_volume"
target_report 1 blocked volume-not-empty "${source_project}_fixture-data"
expect_rejected 'RECOVERY_EXPLICIT_COMMAND_REQUIRED: check-recovery-target' target_check "$target_volume" restore-encrypted "$backup_id"
assert_no_destination
test "$(source_database_fingerprint)" = "$source_before"
test "$(archive_fingerprint)" = "$before"
echo "Offline target check refused the missing and occupied destinations, and observed the empty volume without changes."
plan_clean=(env -u ARRPILOT_KIT_INIT_REPOSITORY -u ARRPILOT_KIT_INIT_TAG
  -u COMPOSE_FILE -u COMPOSE_PROFILES -u COMPOSE_ENV_FILES -u COMPOSE_PROJECT_NAME
  docker compose --env-file images.env -p "$restore_project" --file recovery-plan.yaml)
plan_run() {
  local target=$1
  shift
  ARRPILOT_KIT_ARCHIVE_VOLUME="$archive_volume" ARRPILOT_KIT_TARGET_VOLUME="$target" \
    "${plan_clean[@]}" run --rm -T --no-deps --pull never \
    "${sealed_flags[@]}" "${key_flags[@]}" plan-recovery "$@"
}
# The service name does not pass the explicit command to the entrypoint.
expect_rejected "RECOVERY_EXPLICIT_COMMAND_REQUIRED: plan-recovery" plan_run "$target_volume" "$backup_id" "$before"
plan_json() {
  local expected=$1 status=$2 archive_status=$3 target_status=$4 output code=0
  shift 4
  output=$(plan_run "$1" plan-recovery "${@:2}") || code=$?
  test "$code" = "$expected"
  node --input-type=module -e '
    import assert from "node:assert/strict";
    const [json, status, archiveStatus, targetStatus, exact] = process.argv.slice(1);
    const plan = JSON.parse(json);
    assert.equal(plan.status, status);
    assert.equal(plan.archive.archive, exact);
    assert.equal(plan.archive.status, archiveStatus);
    if (archiveStatus === "verified") {
      assert.equal(plan.archive.sourceFingerprint, "matched");
      assert.equal(plan.archive.installationKey, "keys-verified");
    } else assert.equal(plan.archive.reason, "source-fingerprint-mismatch");
    assert.equal(plan.destination.status, targetStatus);
    assert.equal(plan.destination.effect, "none");
    assert.equal(plan.runtimeBoot, "not-checked");
    assert.equal(plan.exclusive, false);
    assert.equal(plan.effect, "none");
    assert.doesNotMatch(json, /\/var\/lib|@example\.invalid|fictitious-recovery-credential/u);
  ' "$output" "$status" "$archive_status" "$target_status" "$backup_id"
}
plan_json 0 checks-passed verified observed-empty "$target_volume" "$backup_id" "$before"
wrong_hash=$(node -e 'process.stdout.write((process.argv[1][0] === "0" ? "1" : "0") + process.argv[1].slice(1))' "$before")
plan_json 1 blocked blocked observed-empty "$target_volume" "$backup_id" "$wrong_hash"
plan_json 1 blocked verified blocked "${source_project}_fixture-data" "$backup_id" "$before"
assert_no_destination
test "$(source_database_fingerprint)" = "$source_before"
test "$(archive_fingerprint)" = "$before"
echo "Offline recovery plan matched the trusted ciphertext and refused a wrong fingerprint or occupied target without restoring."
expect_rejected RECOVERY_TARGET_EXISTS recover_run "$source_project" \
  "${sealed_flags[@]}" "${key_flags[@]}" restore-rehearsal restore-encrypted "$backup_id"
export_copy() {
  docker run --rm --pull=never --network none --user 10001:10001 --read-only --cap-drop ALL --security-opt no-new-privileges \
    --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m \
    --mount "type=volume,source=$archive_volume,target=/var/lib/arrpilot-archive,readonly" \
    --mount "type=volume,source=$transferred_volume,target=/var/lib/arrpilot-transfer" \
    "$@" --entrypoint node "$init_image" /workspace/packages/database/tools/local-recovery-image.mjs \
    export-encrypted "$backup_id"
}
assert_source_stopped
expect_rejected RECOVERY_SEALED_INTEGRITY export_copy "${wrong_sealed_flags[@]}"
test "$(export_copy "${sealed_flags[@]}")" = exported
expect_rejected RECOVERY_TARGET_EXISTS export_copy "${sealed_flags[@]}"
test "$(archive_fingerprint "$transferred_volume")" = "$before"
archive_volume="$transferred_volume" doctor_json 0 verified fresh "${sealed_flags[@]}" "${key_flags[@]}" \
  doctor-recovery doctor-encrypted "$backup_id"
test "$(archive_volume="$transferred_volume" recover_run "$restore_project" "${sealed_flags[@]}" "${key_flags[@]}" \
  restore-rehearsal restore-encrypted "$backup_id")" = restored
target_report 1 blocked volume-not-empty "$target_volume"
expect_rejected RECOVERY_TARGET_EXISTS recover_run "$restore_project" \
  "${sealed_flags[@]}" "${key_flags[@]}" restore-rehearsal restore-encrypted "$backup_id"
test "$(archive_fingerprint)" = "$before"
recovery_source "$source_project" source
recovery_source "$restore_project" restored

assert_source_stopped
kit "$restore_project" up -d --no-build --pull never --no-deps server >/dev/null
assert_source_stopped
restored=$(kit "$restore_project" ps -q server)
test "$(docker inspect --format '{{.Image}}:{{.HostConfig.NetworkMode}}:{{.HostConfig.ReadonlyRootfs}}:{{len .HostConfig.PortBindings}}' "$restored")" = "$server_image:none:true:0"
test -z "$(docker port "$restored")"
kit "$restore_project" exec -T --env ARRPILOT_SMOKE_EXPECT_ADMIN=1 \
  --env ARRPILOT_SMOKE_EXPECT_ENROLLED_ADMIN=1 --workdir /app/apps/server \
  server node --input-type=module < "$here/probe.mjs"
kit "$restore_project" stop server >/dev/null
test "$(docker inspect --format '{{.State.ExitCode}}:{{.State.OOMKilled}}' "$restored")" = 0:false
review_monitoring_rule() {
  docker run --rm --pull=never --network none --user 10001:10001 --read-only --cap-drop ALL \
    --security-opt no-new-privileges \
    --mount "type=volume,source=${restore_project}_fixture-data,target=/var/lib/arrpilot" \
    --entrypoint node "$init_image" /workspace/packages/database/tools/local-recovery-image.mjs \
    review-monitoring-rule "$@"
}
review_before=$(source_database_fingerprint "$restore_project")
review_result=$(review_monitoring_rule fixture-dated-rule)
node -e '
  const assert = require("node:assert/strict");
  const { suspensionObservedAt, ...report } = JSON.parse(process.argv[1]);
  assert.ok(Date.parse(suspensionObservedAt) > Date.parse(report.dueAt));
  assert.deepEqual(report, {
    status: "suspended",
    reason: "restored",
    dueAt: "1970-01-01T00:00:02.000Z",
    initialMonitored: false,
    desiredMonitored: true,
    creator: "active",
    source: "disabled",
    localGrant: "not-recorded",
    externalState: "not-checked",
    mode: "read-only"
  });
' "$review_result"
review_code=0
missing_rule=$(review_monitoring_rule fixture-absent-rule) || review_code=$?
test "$review_code" = 4
test "$missing_rule" = '{"status":"not-found","mode":"read-only"}'
expect_rejected RECOVERY_MONITORING_RULE_ID review_monitoring_rule '../fixture-dated-rule'
test "$(source_database_fingerprint "$restore_project")" = "$review_before"
echo "Offline review explained the suspended rule without changing the restored database."
rehearse_monitoring_rule() {
  docker run --rm --pull=never --network none --user 10001:10001 --read-only --cap-drop ALL \
    --security-opt no-new-privileges \
    --mount "type=volume,source=${1}_fixture-data,target=/var/lib/arrpilot" \
    --entrypoint node "$init_image" /workspace/packages/database/tools/local-recovery-image.mjs \
    rehearse-monitoring-rule "${@:2}"
}
scenario_at=2026-12-16T00:00:00Z
correctly_blocked=$(rehearse_monitoring_rule "$restore_project" fixture-dated-rule "$scenario_at" unmonitored)
test "$correctly_blocked" = '{"state":"suspended","mode":"rehearsal","execution":"not-attempted","scenarioAt":"2026-12-16T00:00:00.000Z","assumedState":"unmonitored","externalState":"not-checked"}'
test "$(rehearse_monitoring_rule "$restore_project" fixture-dated-rule "$scenario_at" unmonitored)" = "$correctly_blocked"
future=$(rehearse_monitoring_rule "$source_project" fixture-dated-rule 1970-01-01T00:00:01Z unknown)
test "$future" = '{"state":"not-due","mode":"rehearsal","execution":"not-attempted","scenarioAt":"1970-01-01T00:00:01.000Z","assumedState":"unknown","externalState":"not-checked"}'
expect_rejected RECOVERY_MONITORING_SCENARIO rehearse_monitoring_rule "$restore_project" fixture-dated-rule "$scenario_at" live
condition_state() {
  local expected=$1
  shift
  local report
  report=$(rehearse_monitoring_rule "$source_project" fixture-dated-rule "$scenario_at" unmonitored "$@")
  node -e '
    const assert = require("node:assert/strict");
    const report = JSON.parse(process.argv[1]);
    assert.equal(report.state, process.argv[2]);
    assert.equal(report.externalState, "not-checked");
    assert.equal(report.execution, "not-attempted");
  ' "$report" "$expected"
}
condition_state condition-unverified 1:2=at-cutoff 1:3=at-cutoff
condition_state waiting-for-files 1:2=at-cutoff 1:4=missing
condition_state waiting-for-quality 1:2=at-cutoff 1:4=below-cutoff
condition_state condition-matches-at-review 1:4=at-cutoff 1:2=at-cutoff
condition_state condition-matches-at-review 1:2=at-cutoff 1:4=at-cutoff
test "$(rehearse_monitoring_rule "$restore_project" fixture-dated-rule "$scenario_at" unmonitored 1:2=at-cutoff 1:4=at-cutoff)" = "$correctly_blocked"
echo "Offline episode condition matched only persisted positions and never resumed the restored rule."
rehearse_monitoring_receipt() {
  local data_volume="${1}_fixture-data"
  local journal_volume=$2
  shift 2
  docker run --rm --pull=never --network none --user 10001:10001 --read-only --cap-drop ALL \
    --security-opt no-new-privileges \
    --mount "type=volume,source=$data_volume,target=/var/lib/arrpilot,volume-nocopy" \
    --mount "type=volume,source=$journal_volume,target=/var/lib/arrpilot-monitoring-receipts" \
    --entrypoint node "$init_image" /workspace/packages/database/tools/local-recovery-image.mjs \
    rehearse-monitoring-receipt "$@"
}
receipt_check() {
  local expected=$1
  shift
  local outcome
  outcome=$(rehearse_monitoring_receipt "$restore_project" "$monitoring_journal" incident-01 fixture-dated-rule "$scenario_at" unmonitored "$@")
  node -e '
    const assert = require("node:assert/strict");
    const report = JSON.parse(process.argv[1]);
    assert.equal(report.status, process.argv[2]);
    assert.equal(report.requestId, "incident-01");
    assert.equal(report.result.state, "suspended");
    assert.equal(report.result.execution, "not-attempted");
  ' "$outcome" "$expected"
}
receipt_check recorded 1:2=at-cutoff 1:4=at-cutoff
receipt_check recovered 1:4=at-cutoff 1:2=at-cutoff
receipt_code=0
receipt_conflict=$(rehearse_monitoring_receipt "$restore_project" "$monitoring_journal" incident-01 fixture-dated-rule "$scenario_at" monitored) || receipt_code=$?
test "$receipt_code" = 4
test "$receipt_conflict" = '{"status":"request-conflict","requestId":"incident-01"}'
expect_rejected RECOVERY_MONITORING_RECEIPT_PATH rehearse_monitoring_receipt "$source_project" "${source_project}_fixture-data" \
  incident-01 fixture-dated-rule "$scenario_at" unmonitored
expect_rejected RECOVERY_MONITORING_RECEIPT_SOURCE rehearse_monitoring_receipt "$source_project" "$monitoring_journal" \
  incident-01 fixture-dated-rule "$scenario_at" unmonitored 1:2=at-cutoff 1:4=at-cutoff
docker run --rm --pull=never --network none --user 10001:10001 --read-only --cap-drop ALL \
  --security-opt no-new-privileges \
  --mount "type=volume,source=$monitoring_journal,target=/var/lib/arrpilot-monitoring-receipts,readonly,volume-nocopy" \
  --entrypoint node "$init_image" -e '
    const assert = require("node:assert/strict");
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync("/var/lib/arrpilot-monitoring-receipts/data/monitoring.sqlite", {readOnly: true});
    const rows = db.prepare("SELECT request_id, state FROM monitoring_receipt").all();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].request_id, "incident-01");
    assert.equal(rows[0].state, "suspended");
    db.close();
  '
echo "Offline monitoring receipt survived a fresh container without duplicate, source substitution or rule activation."
test "$(source_database_fingerprint "$restore_project")" = "$review_before"
test "$(source_database_fingerprint)" = "$source_before"
echo "Offline monitoring rehearsal kept a restored rule suspended and an original future rule unchanged after reopening."
recovery_source "$restore_project" restored-wrong-key-login "${wrong_key_flags[@]}"
catalogue_proof=$(recovery_source "$restore_project" restored-fresh-login "${key_flags[@]}")
test "$catalogue_proof" = "Restored catalogue: fresh 2FA, matching Web/MCP reads, no old access or ungranted source."
echo "$catalogue_proof"
test "$(archive_fingerprint "$transferred_volume")" = "$before"
assert_source_stopped
echo "Transfer rehearsal: stopped source, exact copy on a separate volume, restored target."
if [[ -n "$previous_image" ]]; then
  source_volume="${source_project}_fixture-data"
  restored_volume="${restore_project}_fixture-data"
  rollback_volume="${rollback_project}_fixture-data"
  test ! "$rollback_volume" = "$source_volume"
  test ! "$rollback_volume" = "$restored_volume"

  test "$(recover_run "$rollback_project" "${sealed_flags[@]}" "${key_flags[@]}" \
    restore-rehearsal restore-encrypted "$backup_id")" = restored
  test "$(docker volume inspect --format '{{index .Labels "com.docker.compose.project"}}' "$rollback_volume")" = "$rollback_project"
  recovery_source "$rollback_project" restored

  previous_args=(--pull=never --network none --read-only --user 10001:10001
    --cap-drop ALL --security-opt no-new-privileges --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m
    --workdir /app/apps/server)
  # The real current-schema copy, not a deliberately altered ledger.
  unchanged=$(source_database_fingerprint "$rollback_project")
  docker run --rm -i "${previous_args[@]}" \
    --mount "type=volume,source=$rollback_volume,target=/var/lib/arrpilot,readonly" \
    --entrypoint node "$previous_image" --input-type=module < "$here/previous-image-schema-probe.mjs"
  test "$(source_database_fingerprint "$rollback_project")" = "$unchanged"
  recovery_source "$rollback_project" restored
  echo "Previous image ${previous_revision} rejected the actual newer schema without modifying its restored volume."

  # A separate old initializer creates the real historical ledger and encrypted
  # archive. The current diagnostic must classify it without migrating it.
  old_init=$(docker image inspect --format '{{.Id}}' arrpilot-local:previous-init)
  test "$old_init" != "$init_image"
  test "$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$old_init")" = "$previous_revision"
  legacy_options=(--pull=never --network none --read-only --user 10001:10001
    --cap-drop ALL --security-opt no-new-privileges --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m)
  local_legacy_data="type=volume,source=$historical_data,target=/var/lib/arrpilot"
  test "$(docker run --rm "${legacy_options[@]}" --mount "$local_legacy_data" "$old_init")" = initialized
  old_archive_id=$(docker run --rm "${legacy_options[@]}" --mount "$local_legacy_data" \
    --mount "type=volume,source=$historical_archive,target=/var/lib/arrpilot-archive" \
    --mount "type=volume,source=$archive_key_volume,target=/run/arrpilot-archive-key,readonly" \
    --entrypoint node "$old_init" /workspace/packages/database/tools/local-recovery-image.mjs backup-encrypted)
  original_old_ciphertext=$(backup_id="$old_archive_id" archive_fingerprint "$historical_archive")
  status=0
  schema_report=$(archive_volume="$historical_archive" recover_run "$rollback_project" \
    "${sealed_flags[@]}" doctor-recovery doctor-encrypted "$old_archive_id") || status=$?
  test "$status" = 1
  node -e '
    const assert = require("node:assert/strict");
    const [json, id] = process.argv.slice(1);
    const report = JSON.parse(json);
    assert.equal(report.archive, id);
    assert.equal(report.status, "blocked");
    assert.equal(report.reason, "schema-unverified");
    assert.equal(report.schema, "unverified");
    assert.equal(report.schemaDetails.finding, "kit-migrations-missing-from-archive");
    assert.equal(report.schemaDetails.nextStep, "verify-compatible-kit-before-rehearsal");
    assert.match(report.schemaDetails.kitMigration, /^\d{14}_[a-z0-9_]+$/);
    assert.doesNotMatch(json, /\/var\/lib|@example\.invalid/);
  ' "$schema_report" "$old_archive_id"
  test "$(backup_id="$old_archive_id" archive_fingerprint "$historical_archive")" = "$original_old_ciphertext"
  echo "Offline archive doctor classified a genuine historical schema without modifying the archive."

  # Check the exact same ciphertext with the documented candidate, not an
  # archive recreated by the candidate. Keep both database volumes unmounted.
  test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$old_init")" = \
    "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$previous_image")"
  historical_doctor() {
    local sealed_key=$1
    docker run --rm "${legacy_options[@]}" \
      --mount "type=volume,source=$historical_archive,target=/var/lib/arrpilot-archive,readonly" \
      --mount "type=volume,source=$sealed_key,target=/run/arrpilot-archive-key,readonly" \
      --entrypoint node "$old_init" /workspace/packages/database/tools/local-recovery-image.mjs \
      --kit-doctor doctor-encrypted "$old_archive_id"
  }
  status=0
  candidate_blocked=$(historical_doctor "$wrong_archive_key_volume") || status=$?
  test "$status" = 1
  candidate_verified=$(historical_doctor "$archive_key_volume")
  node -e '
    const assert = require("node:assert/strict");
    const [rejected, accepted, id] = process.argv.slice(1);
    const blocked = JSON.parse(rejected);
    const proof = JSON.parse(accepted);
    assert.equal(blocked.archive, id);
    assert.equal(blocked.status, "blocked");
    assert.equal(blocked.reason, "archive-authentication-failed");
    assert.equal(blocked.schema, "not-verified");
    assert.equal(proof.archive, id);
    assert.equal(proof.status, "verified");
    assert.equal(proof.schema, "compatible");
    assert.equal(proof.timeSource, "declared-archive-id");
    assert.equal(proof.installationKey, "keys-not-required");
    assert.doesNotMatch(rejected + accepted, /\/var\/lib|@example\.invalid/u);
  ' "$candidate_blocked" "$candidate_verified" "$old_archive_id"
  test "$(backup_id="$old_archive_id" archive_fingerprint "$historical_archive")" = "$original_old_ciphertext"
  echo "The documented historical kit verified the same encrypted archive without mounting a destination."

fi
recovery_source "$source_project" source
test "$(source_database_fingerprint)" = "$source_before"
test "$(archive_fingerprint)" = "$before"
echo "The extracted offline kit restored a verified encrypted archive to a new project and proved fresh 2FA with previous access revoked."
