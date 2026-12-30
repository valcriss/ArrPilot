#!/usr/bin/env bash
set -euo pipefail

runtime=${1:-arrpilot-local:smoke}
initializer=${2:-arrpilot-local:init}
mode=${3:-recreation}
kit_archive=${4:-}
kit_sha=${5:-}
received_kit=${6:-}
if (( $# > 3 )); then
  test "$#" -eq 6
  test -d "$received_kit"
  test ! -L "$received_kit"
  test "$mode" = operator
  test -n "$kit_archive"
  [[ "$kit_sha" =~ ^[a-f0-9]{64}$ ]]
fi
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$here/../.." && pwd)
unset ARRPILOT_INSTALL_SERVER_IMAGE ARRPILOT_INSTALL_INIT_IMAGE ARRPILOT_INSTALL_INTERNAL_PORT
unset COMPOSE_PROFILES COMPOSE_ENV_FILES

if [[ -n "${DOCKER_CONTEXT:-}" ]]; then
  endpoint=$(docker context inspect "$DOCKER_CONTEXT" --format '{{.Endpoints.docker.Host}}')
elif [[ -n "${DOCKER_HOST:-}" ]]; then
  endpoint=$DOCKER_HOST
else
  endpoint=$(docker context inspect "$(docker context show)" --format '{{.Endpoints.docker.Host}}')
fi
case "$endpoint" in
  unix://*|npipe://*) ;;
  *) echo "This installation rehearsal requires a local Docker daemon." >&2; exit 2 ;;
esac
runtime_id=$(docker image inspect --format '{{.Id}}' "$runtime")
init_id=$(docker image inspect --format '{{.Id}}' "$initializer")
test "$runtime_id" != "$init_id"

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
suffix=$(basename -- "$scratch" | tr -cd 'A-Za-z0-9' | tr '[:upper:]' '[:lower:]')
project="arrpilot-install-$suffix"
if [[ "$mode" == operator ]]; then
  project="arrpilot-essai-$suffix"
fi
volume="${project}_installation-data"
containers() {
  docker ps -aq --filter "label=com.docker.compose.project=$project"
}
volumes() {
  docker volume ls --filter "name=^$volume$" --format '{{.Name}}'
}
test -z "$(containers)"
test -z "$(volumes)"

port=38081
env_file="$scratch/fixture.env"
printf 'ARRPILOT_INSTALL_SERVER_IMAGE=%s\nARRPILOT_INSTALL_INIT_IMAGE=%s\nARRPILOT_INSTALL_INTERNAL_PORT=%s\n' \
  "$runtime" "$initializer" "$port" > "$env_file"
source_dir=$root
base_file="$root/docker/installation-rehearsal.compose.yml"
sample_file="$root/docker/installation-rehearsal.env.example"
overlay="$root/docker/private-read.compose.yaml"
if [[ "$mode" == operator ]]; then
  revision=$(git -C "$root" rev-parse HEAD)
  test "$(docker image inspect --format '{{index .Config.Labels "org.arrpilot.kit.role"}}' "$runtime")" = server
  test "$(docker image inspect --format '{{index .Config.Labels "org.arrpilot.kit.role"}}' "$initializer")" = initializer
  images_arch=$(docker image inspect --format '{{.Architecture}}' "$runtime")
  test "$(docker image inspect --format '{{.Architecture}}' "$initializer")" = "$images_arch"
  for image in "$runtime" "$initializer"; do
    test "$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")" = "$revision"
  done
  if [[ -z "$kit_archive" ]]; then
    kit_archive="$scratch/private-read.zip"
    python3 "$root/docker/build-private-read-kit.py" "$kit_archive" --revision "$revision"
    kit_sha=$(sha256sum < "$kit_archive")
    kit_sha=${kit_sha%% *}
  fi
  source_dir="$scratch/extracted"
  python3 "$root/docker/build-private-read-kit.py" "$kit_archive" \
    --revision "$revision" --sha256 "$kit_sha" --extract-to "$source_dir"
  (cd "$source_dir" && sha256sum --strict -c SHA256SUMS)
  test "$(cat "$source_dir/REVISION")" = "$revision"
  test ! -e "$source_dir/.git"
  test ! -e "$source_dir/package.json"
  overlay="$source_dir/private-read.compose.yaml"
  env_file="$source_dir/.env"
  if [[ -n "$received_kit" ]]; then
    # Compare against an independently verified extraction, then actually
    # boot and run both first reads from the directory left by resume.
    port=8080
    bash "$here/verify-resumed-private-kit.sh" "$source_dir" "$received_kit"
    source_dir="$received_kit"
    overlay="$source_dir/private-read.compose.yaml"
    env_file="$source_dir/.env"
  else
    cp "$source_dir/.env.example" "$env_file"
    sed -i \
      -e "s|^ARRPILOT_INSTALL_SERVER_IMAGE=$|ARRPILOT_INSTALL_SERVER_IMAGE=$runtime|" \
      -e "s|^ARRPILOT_INSTALL_INIT_IMAGE=$|ARRPILOT_INSTALL_INIT_IMAGE=$initializer|" \
      -e "s|^ARRPILOT_INSTALL_INTERNAL_PORT=8080$|ARRPILOT_INSTALL_INTERNAL_PORT=$port|" "$env_file"
  fi
  base_file="$source_dir/docker-compose.yml"
  sample_file="$source_dir/.env.example"
  launcher=(python3 "$source_dir/arrpilot-local.py" --project "$project")
fi
base=(docker compose --project-directory "$source_dir" --project-name "$project" -f "$base_file")
compose=("${base[@]}" --env-file "$env_file")
profiles=(--profile preflight --profile maintenance --profile operator)
review() {
  node "$root/docker/installation-preflight.mjs" "$1"
}

# Reject an unedited sample and misconfigured port without starting anything.
if "${base[@]}" --env-file "$sample_file" "${profiles[@]}" config --quiet >/dev/null 2>&1; then
  echo "Unconfigured images were not rejected." >&2
  exit 1
fi
ARRPILOT_INSTALL_INTERNAL_PORT=65536 "${compose[@]}" "${profiles[@]}" config --format json > "$scratch/invalid.json"
invalid=0
review "$scratch/invalid.json" >/dev/null || invalid=$?
test "$invalid" = 1

# Only values consumed by the rehearsal may reach the rendered configuration.
ARRPILOT_ENCRYPTION_KEY=synthetic-not-for-container \
ARRPILOT_SESSION_SECRET=synthetic-not-for-container \
ARRPILOT_PUBLIC_URL=https://rehearsal.invalid \
  "${compose[@]}" "${profiles[@]}" config --format json > "$scratch/rendered.json"
review "$scratch/rendered.json"
node --input-type=module -e '
  import assert from "node:assert/strict";
  import { readFileSync } from "node:fs";
  const [file, runtime, init, port] = process.argv.slice(1);
  const model = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(model.services.server.image, runtime);
  assert.equal(model.services["first-run"].image, init);
  assert.equal(model.services.server.environment.ARRPILOT_PORT, port);
' "$scratch/rendered.json" "$runtime" "$initializer" "$port"

cleanup() {
  local status=$?
  trap - EXIT
  if ! "${compose[@]}" "${profiles[@]}" down --volumes --remove-orphans >/dev/null; then status=1; fi
  local remaining_containers remaining_volumes
  if ! remaining_containers=$(containers) || ! remaining_volumes=$(volumes) ||
     [[ -n "$remaining_containers" || -n "$remaining_volumes" ]]; then status=1; fi
  rm -rf -- "$scratch"
  exit "$status"
}
trap cleanup EXIT

start() {
  "${compose[@]}" --profile preflight up --detach --no-build --pull never --no-deps "$@" server >/dev/null
}
probe() {
  "${compose[@]}" --profile preflight exec -T --workdir /app/apps/server \
    --env "ARRPILOT_SMOKE_EXPECT_PORT=$port" "$@" server \
    node --input-type=module < "$here/probe.mjs"
}
stop() {
  "${compose[@]}" --profile preflight stop server >/dev/null
  test "$(docker inspect --format '{{.State.ExitCode}}:{{.State.OOMKilled}}' "$1")" = 0:false
}
server_id() {
  "${compose[@]}" --profile preflight ps -q server
}
runtime_isolated() {
  test "$(docker inspect --format '{{.Image}}:{{.HostConfig.NetworkMode}}:{{.HostConfig.ReadonlyRootfs}}:{{len .HostConfig.PortBindings}}:{{.HostConfig.Privileged}}' "$1")" = "$runtime_id:none:true:0:false"
  test "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/arrpilot"}}{{.Name}}{{end}}{{end}}' "$1")" = "$volume"
  test -z "$(docker port "$1")"
}
init_db() {
  test "$(docker image inspect --format '{{.Id}}' "$initializer")" = "$init_id"
  "${compose[@]}" --profile maintenance run --rm -T --no-deps --pull never first-run
}

# These one-off tests run only with the normal process stopped. The same
# initialized volume and an independently generated test key reach each phase.
admin_journey() {
  "${compose[@]}" --profile preflight run --rm -T --no-deps --pull never \
    --env "ARRPILOT_SMOKE_ADMIN_PHASE=$1" --workdir /app/apps/server \
    --entrypoint node server --input-type=module < "$here/admin-journey.mjs"
}
offline_doctor() {
  "${compose[@]}" --profile preflight run --rm -T --no-deps --pull never \
    "$@" --entrypoint node server /app/apps/server/dist/local-admin.js doctor
}
doctor_status() {
  local account=$1 factor=$2 key=$3 output expected
  shift 3
  output=$(offline_doctor "$@")
  expected=$(printf '{"database":"verified","administrator":"%s","secondFactor":"%s","process":"unavailable","encryptionKey":"%s","readiness":"not-assessed"}' \
    "$account" "$factor" "$key")
  if [[ "$output" != "$expected" ]]; then
    echo "Unexpected first-administrator diagnostic in the installation rehearsal." >&2
    return 1
  fi
}
key_env=(--env ARRPILOT_ENCRYPTION_KEY_FILE=/var/lib/arrpilot/data/.admin-journey/key-fixture)
private_docker_web() (
  set -euo pipefail
  local_name="${project}-private-web"
  private=("${compose[@]}" -f "$overlay" --profile private-web)
  "${private[@]}" --profile preflight --profile maintenance --profile operator config --format json > "$scratch/with-private-web.json"
  node --input-type=module -e '
    import assert from "node:assert/strict";
    import { readFileSync } from "node:fs";
    const [file, original, image] = process.argv.slice(1);
    const {services} = JSON.parse(readFileSync(file, "utf8"));
    const {services: baseline} = JSON.parse(readFileSync(original, "utf8"));
    const {"private-web": p, ...unchanged} = services;
    assert.deepEqual(unchanged, baseline);
    assert.equal(p.image, image);
    assert.equal(p.network_mode, "host");
    assert.equal(p.user, "10001:10001");
    assert.equal(p.pull_policy, "never");
    assert.equal(p.read_only, true);
    assert.equal(p.logging.driver, "none");
    assert.deepEqual(p.cap_drop, ["ALL"]);
    assert.deepEqual(p.profiles, ["private-web"]);
    assert.deepEqual(p.command, ["--help"]);
    assert.equal(p.ports, undefined);
    assert.equal(p.build, undefined);
    assert.equal(p.volumes.length, 1);
    assert.equal(p.volumes[0].source, "installation-data");
  ' "$scratch/with-private-web.json" "$scratch/rendered.json" "$runtime"
  test -z "$(docker ps -aq --filter "name=^/${local_name}$")"
  fixture="$scratch/private-sources"
  mkdir -m 700 "$fixture"
  alias=192.168.249.17/32
  if ip -o -4 addr show | grep -Fq '192.168.249.17/'; then
    echo "Private Docker fixture address is already in use." >&2
    exit 1
  fi
  sudo -n ip addr add "$alias" dev lo
  https_pid=""
  packaged_pid=""
  browser_pid=""
  finish_private() {
    local status=$?
    trap - EXIT
    if [[ -n "$packaged_pid" ]]; then
      kill "$packaged_pid" 2>/dev/null || true
      wait "$packaged_pid" 2>/dev/null || true
    fi
    docker stop --time 5 "$local_name" >/dev/null 2>&1 || true
    if [[ -n "$browser_pid" ]]; then
      kill "$browser_pid" 2>/dev/null || true
      wait "$browser_pid" 2>/dev/null || true
    fi
    if [[ -n "$https_pid" ]]; then
      kill "$https_pid" 2>/dev/null || true
      wait "$https_pid" || status=1
    fi
    sudo -n ip addr del "$alias" dev lo || status=1
    exit "$status"
  }
  trap finish_private EXIT
  native_args=()
  native_mode=0
  readiness_steps=100
  if [[ -n "${ARRPILOT_PINNED_NATIVE_ROOT:-}" ]]; then
    native_args=(--pinned-binaries "$ARRPILOT_PINNED_NATIVE_ROOT")
    native_mode=1
    readiness_steps=1500
  fi
  python3 "$here/private-https-sources.py" "$fixture" "${native_args[@]}" &
  https_pid=$!
  for ((step=0; step<readiness_steps; step++)); do
    [[ ! -s "$fixture/manifest.json" ]] || break
    kill -0 "$https_pid"
    sleep .1
  done
  test -s "$fixture/manifest.json"
  # Exercise the shipped diagnostic with the real local Docker CLI. Use
  # a separate kit copy and project so the working trial remains untouched.
  diagnostic_dir="$scratch/private-diagnostic"
  diagnostic_project="arrpilot-essai-smoke-diagnostic"
  cp -R "$source_dir" "$diagnostic_dir"
  missing_ref="arrpilot-private-diagnostic:must-not-exist"
  if docker image inspect "$missing_ref" >/dev/null 2>&1; then
    echo "Diagnostic fixture unexpectedly has the missing image." >&2
    exit 1
  fi
  sed -i "s|^ARRPILOT_INSTALL_SERVER_IMAGE=.*|ARRPILOT_INSTALL_SERVER_IMAGE=$missing_ref|" "$diagnostic_dir/.env"
  diagnostic=(python3 "$diagnostic_dir/arrpilot-local.py" --project "$diagnostic_project")
  diagnostic_status=0
  "${diagnostic[@]}" check > "$scratch/diagnostic.out" 2> "$scratch/diagnostic.err" || diagnostic_status=$?
  test "$diagnostic_status" = 2
  grep -Fq 'Image locale (serveur) inaccessible' "$scratch/diagnostic.err"
  test ! -s "$scratch/diagnostic.out"
  cp "$source_dir/.env" "$diagnostic_dir/.env"
  "${diagnostic[@]}" check > "$scratch/diagnostic.out"
  grep -Fq 'Aucun volume d’essai' "$scratch/diagnostic.out"
  "${diagnostic[@]}" status > "$scratch/diagnostic.out"
  grep -Fq 'Volume d’essai : absent.' "$scratch/diagnostic.out"
  grep -Fq 'Projet : aucun conteneur en cours d’exécution.' "$scratch/diagnostic.out"
  test -z "$(docker ps -aq --filter "label=com.docker.compose.project=$diagnostic_project")"
  test -z "$(docker volume ls -q --filter "name=^${diagnostic_project}_installation-data$")"
  echo "The packaged check diagnosed a missing image, then passed without creating a container or volume."
  "${launcher[@]}" check
  start_private() {
    python3 "$here/private-web-terminal.py" "${launcher[@]}" "$@" \
      --key "$host_key" > "$scratch/private-web.out" &
    terminal=$!
    origin=""
    for ((step=0; step<350; step++)); do
      origin=$(cat "$scratch/private-web.out")
      [[ -z "$origin" ]] || break
      if ! kill -0 "$terminal" 2>/dev/null; then
        wait "$terminal"
        break
      fi
      sleep .1
    done
    if [[ ! "$origin" =~ ^http://127\.0\.0\.1:[0-9]{1,5}$ ]]; then
      echo "Private Web smoke: no loopback origin from the dedicated operator terminal." >&2
      exit 1
    fi
    echo "Private Web smoke: running operator announced a loopback origin."
    test "$(docker inspect --format '{{.Image}}:{{.HostConfig.NetworkMode}}:{{.HostConfig.LogConfig.Type}}:{{.HostConfig.ReadonlyRootfs}}:{{.HostConfig.Privileged}}:{{len .HostConfig.PortBindings}}' "$local_name")" = "$runtime_id:host:none:true:false:0"
    test "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/arrpilot"}}{{.Type}}:{{.Name}}{{end}}{{end}}' "$local_name")" = "volume:$volume"
    echo "Private Web smoke: container runtime and mounted volume verified."
    test "$(ss -H -ltn "sport = :${origin##*:}" | awk '{print $4}')" = "${origin#http://}"
    test "$(curl --noproxy '*' -sS -o /dev/null -w '%{http_code}' --max-time 5 "$origin/")" = 303
    echo "Private Web smoke: host loopback reached the login route."
  }
  record_private_resources() {
    # Report-only: exact disposable private-kit container; the cgroup
    # includes any in-container fixture clients, while Node HWM is separate.
    python3 "$here/runtime-resource-snapshot.py" --project "$project" \
      --image "$runtime_id" --stage "$1"
  }
  stop_private() {
    docker stop --time 10 "$local_name" >/dev/null
    wait "$terminal"
    test -z "$(ss -H -ltn "sport = :${origin##*:}")"
    test -z "$(docker ps -aq --filter "name=^/${local_name}$")"
  }
  private_client() {
    docker exec -i --workdir /app/apps/server \
      --env "ARRPILOT_SMOKE_PRIVATE_ORIGIN=$origin" \
      --env ARRPILOT_SMOKE_TERMINAL_OPERATOR=1 \
      --env "ARRPILOT_SMOKE_ADMIN_PHASE=$1" \
      --env "ARRPILOT_SMOKE_PRIVATE_NATIVE=$native_mode" \
      "$local_name" node --input-type=module -e "$(cat "$here/admin-journey.mjs")"
  }

  verify_readless_trial_stage() {
    local expected_container=$1 expected_next=$2 expected_check=$3
    local project_filter="label=com.docker.compose.project=$project"
    local before_containers before_volume
    before_containers=$(docker ps -a --filter "$project_filter" --format '{{.ID}}:{{.State}}')
    before_volume=$(volumes)
    "${launcher[@]}" status --json > "$scratch/transition-status.json"
    python3 "$source_dir/arrpilot-local.py" review-first-reads \
      --installation "$scratch/transition-status.json" > "$scratch/transition-review.json"
    node --input-type=module - "$scratch/transition-review.json" \
      "$expected_container" "$expected_next" "$expected_check" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const [, , path, container, next, nextCheck] = process.argv;
const review = JSON.parse(readFileSync(path, "utf8"));
assert.equal(review.stage, "before-source-reads");
assert.equal(review.nextCheck, nextCheck);
assert.equal(review.installation.volume, "recognized");
assert.equal(review.installation.container, container);
assert.equal(review.installation.next, next);
assert.deepEqual(review.sources, {
  sonarr: { state: "not-supplied" },
  radarr: { state: "not-supplied" },
});
assert.ok(review.notChecked.includes("web"));
assert.ok(!("nextRead" in review));
JS
    test "$(docker ps -a --filter "$project_filter" --format '{{.ID}}:{{.State}}')" = "$before_containers"
    test "$(volumes)" = "$before_volume"
    test ! -s "$fixture/sonarr-calls"
    test ! -s "$fixture/radarr-calls"
    echo "The extracted kit recommended $expected_check without changing Docker or reading sources."
  }

  start_private setup
  verify_readless_trial_stage running use-active-session verify-web-first-reads
  setup_volume_metadata=$(docker volume inspect --format '{{.Name}}:{{.CreatedAt}}' "$volume")
  test -n "$setup_volume_metadata"
  test "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/run/arrpilot-key"}}{{.Type}}:{{.RW}}{{end}}{{end}}' "$local_name")" = "bind:false"
  (umask 077; private_client private-docker-drafts < "$fixture/manifest.json" > "$fixture/expected-approvals.json")
  test ! -s "$fixture/sonarr-calls"
  test ! -s "$fixture/radarr-calls"
  account=$(private_client private-docker-mcp-account </dev/null)
  [[ "$account" =~ ^[A-Za-z0-9_-]{1,128}$ ]]
  draft_ids=$(node --input-type=module -e '
    import { readFileSync } from "node:fs";
    const parsed = JSON.parse(readFileSync(process.argv[1], "utf8"));
    if (parsed.sources.length !== 2) throw new Error("Missing test drafts");
    for (const {draftId} of parsed.sources) console.log(draftId);
  ' "$fixture/expected-approvals.json")
  mapfile -t draft_list <<< "$draft_ids"
  test "${#draft_list[@]}" = 2
  record_private_resources setup
  stop_private
  verify_readless_trial_stage not-running resume-existing-trial verify-existing-installation
  echo "Private Docker Web accepted TOTP and saved both drafts without enabling source reads or MCP."
  echo "Private Docker Web used the preloaded runtime and same operator volume, with host loopback only and nothing left listening after stop."

  python3 "$here/private-approval-terminal.py" "$source_dir/arrpilot-local.py" \
    "$fixture/manifest.json" "$fixture/expected-approvals.json" "$fixture/approvals.json"
  test ! -s "$fixture/sonarr-calls"
  test ! -s "$fixture/radarr-calls"
  echo "The packaged approval preparer matched the two reviewed drafts without echoing or persisting fixture keys."
  python3 "$source_dir/arrpilot-local.py" check-files \
    --approvals "$fixture/approvals.json" --ca "$fixture/trusted.pem" \
    --expect-draft "${draft_list[1]}" --expect-draft "${draft_list[0]}" \
    > "$scratch/approval-selection.out"
  grep -Fq 'Approbations : sélection exacte des brouillons vérifiée.' "$scratch/approval-selection.out"
  if python3 "$source_dir/arrpilot-local.py" check-files \
    --approvals "$fixture/approvals.json" --expect-draft "${draft_list[0]}" \
    > "$scratch/unexpected-approval.out" 2>&1; then
    echo "The packaged check unexpectedly accepted an extra approval." >&2
    exit 1
  fi
  grep -Fq 'la sélection ne correspond pas exactement' "$scratch/unexpected-approval.out"
  for draft in "${draft_list[@]}"; do
    if grep -Fq -- "$draft" "$scratch/approval-selection.out" "$scratch/unexpected-approval.out"; then
      echo "The offline check disclosed a draft identifier." >&2
      exit 1
    fi
  done
  echo "The packaged offline check matched exactly the two reviewed drafts, refused an extra approval, and printed no draft identifier."
  "${launcher[@]}" status --approvals "$fixture/approvals.json" --ca "$fixture/trusted.pem" \
    > "$scratch/private-status.out"
  grep -Fq 'Volume d’essai : reconnu.' "$scratch/private-status.out"
  grep -Fq 'Approbations : format vérifié (2 source(s)).' "$scratch/private-status.out"
  grep -Fq 'Certificats CA : format PEM vérifié.' "$scratch/private-status.out"
  (umask 077; printf '%s\n' '{"sources":[]}' > "$fixture/invalid-approvals.json")
  if python3 "$source_dir/arrpilot-local.py" check-files --approvals "$fixture/invalid-approvals.json"; then
    echo "The packaged check unexpectedly accepted an invalid approval file." >&2
    exit 1
  fi
  test ! -s "$fixture/sonarr-calls"
  test ! -s "$fixture/radarr-calls"
  test -z "$(docker ps -aq --filter "name=^/${local_name}$")"
  echo "The packaged file check accepted the local inputs and rejected malformed approvals before any source contact."
  # Host validation above accepted this private file. The verified image must
  # nevertheless refuse to open it as UID 10001 until the fixture owner is set.
  sudo -n chown 0:0 "$fixture/approvals.json"
  if "${launcher[@]}" check-mounts --approvals "$fixture/approvals.json" \
      > "$scratch/denied-mount.out" 2>&1; then
    echo "The packaged mount check accepted a root-only fixture file." >&2
    exit 1
  fi
  grep -Fq 'Approbations : montage illisible pour' "$scratch/denied-mount.out"
  sudo -n chown 10001:10001 "$fixture/approvals.json"
  "${launcher[@]}" check-mounts --key "$host_key" \
    --approvals "$fixture/approvals.json" --ca "$fixture/trusted.pem" \
    > "$scratch/approved-mount.out"
  test "$(grep -Fc 'montage lisible par l’utilisateur ArrPilot.' "$scratch/approved-mount.out")" -eq 3
  test ! -s "$fixture/sonarr-calls"
  test ! -s "$fixture/radarr-calls"
  echo "The packaged Linux mount probe refused a root-only approval, then opened all three read-only mounts as UID 10001 without source contact."
  calendar_path='/api/v3/calendar?start=2024-01-09T00%3A00%3A00.000Z&end=2024-01-09T23%3A59%3A59.999Z&includeSeries=true&unmonitored=false'
  mixed_calendar_path='/api/v3/calendar?start=2024-01-02T00%3A00%3A00.000Z&end=2024-01-09T23%3A59%3A59.999Z&includeSeries=true&unmonitored=false'
  if [[ "$native_mode" == 1 ]]; then
    # The unprivileged, pinned fixture still runs on the disposable alias.
    # Run the same extracted kit launcher an operator would use.
    python3 "$here/private-web-terminal.py" --mcp "${launcher[@]}" mcp \
      --key "$host_key" --approvals "$fixture/approvals.json" --ca "$fixture/trusted.pem" \
      --account "$account" --client arrpilot-local-test \
      --callback http://127.0.0.1:48900/client-callback \
      --draft "${draft_list[0]}" --draft "${draft_list[1]}" \
      > "$scratch/private-mcp.out" &
    terminal=$!
    for ((step=0; step<350; step++)); do
      [[ ! -s "$scratch/private-mcp.out" ]] || break
      if ! kill -0 "$terminal" 2>/dev/null; then
        wait "$terminal"
        break
      fi
      sleep .1
    done
    read -r origin issuer resource < "$scratch/private-mcp.out"
    [[ "$origin" =~ ^http://localhost:[0-9]{1,5}$ ]]
    [[ "$issuer" =~ ^http://127\.0\.0\.1:[0-9]{1,5}$ ]]
    [[ "$resource" =~ ^http://127\.0\.0\.1:[0-9]{1,5}/mcp$ ]]
    test "$(docker inspect --format '{{.Image}}:{{.HostConfig.NetworkMode}}:{{.HostConfig.LogConfig.Type}}:{{.HostConfig.ReadonlyRootfs}}:{{.HostConfig.Privileged}}:{{len .HostConfig.PortBindings}}' "$local_name")" = "$runtime_id:host:none:true:false:0"
    # Reuse the fixture browser session after 2FA, never the consent.
    # Python launches separately for each source and exchanges its own code.
    (umask 077; mkfifo "$scratch/browser-in" "$scratch/browser-out")
    exec {browser_in}<>"$scratch/browser-in"
    exec {browser_out}<>"$scratch/browser-out"
    docker exec -i --workdir /app/apps/server \
      --env "ARRPILOT_SMOKE_PRIVATE_ORIGIN=$origin" \
      --env "ARRPILOT_SMOKE_PRIVATE_ISSUER=$issuer" \
      --env "ARRPILOT_SMOKE_PRIVATE_MCP=$resource" \
      --env ARRPILOT_SMOKE_TERMINAL_OPERATOR=1 \
      --env ARRPILOT_SMOKE_ADMIN_PHASE=private-docker-mcp \
      "$local_name" node --input-type=module -e "$(cat "$here/admin-journey.mjs")" \
      < "$scratch/browser-in" > "$scratch/browser-out" &
    browser_pid=$!
    IFS= read -r -t 90 -u "$browser_out" marker
    [[ "$marker" == ready ]]
    run_packaged_mcp() {
      local expected=$1 browser_url="" status=0 step arg hidden=0
      shift
      for arg in "$@"; do
        if [[ "$arg" == --check-hidden-source ]]; then hidden=1; fi
      done
      (umask 077; : > "$scratch/packaged-browser.txt")
      (umask 077; exec python3 "$source_dir/arrpilot-mcp-check.py" \
        --issuer "$issuer" --resource "$resource" "$@" \
        > "$scratch/packaged-result.json" 2> "$scratch/packaged-browser.txt") &
      packaged_pid=$!
      for ((step=0; step<100; step++)); do
        browser_url=$(sed -n '2p' "$scratch/packaged-browser.txt")
        [[ -z "$browser_url" ]] || break
        kill -0 "$packaged_pid"
        sleep .1
      done
      [[ "$browser_url" == "$issuer/auth?"* ]]
      printf '%s\n' "$browser_url" >&"$browser_in"
      if ! IFS= read -r -t 30 -u "$browser_out" marker; then
        echo "The fixture browser did not acknowledge a fresh packaged MCP grant." >&2
        return 1
      fi
      [[ "$marker" == authorized ]]
      wait "$packaged_pid" || status=$?
      packaged_pid=""
      test -z "$(ss -H -ltn 'sport = :48900')"
      test "$status" -eq "$expected"
      if [[ "$expected" == 2 ]]; then
        if [[ "$hidden" == 0 ]]; then
          test ! -s "$scratch/packaged-result.json"
        fi
        grep -Fq 'Le catalogue n’est pas accessible à cette autorisation.' "$scratch/packaged-browser.txt"
        return
      fi
    }
    read_packaged_page() {
      local source=$1 expected=$2 title=${3:-} file_counts=${4:-0}
      local -a filters=()
      if [[ -n "$title" ]]; then filters=(--title "$title"); fi
      if [[ "$file_counts" == 1 ]]; then filters+=(--file-counts); fi
      run_packaged_mcp "$expected" --source "$source" "${filters[@]}"
      if [[ "$expected" == 2 ]]; then return; fi
      node --input-type=module -e '
        import assert from "node:assert/strict";
        import { readFileSync } from "node:fs";
        const result = JSON.parse(readFileSync(process.argv[1], "utf8"));
        const countFiles = process.argv[3] === "1";
        assert.deepEqual(Object.keys(result).sort(), countFiles
          ? ["fileCounts", "nextPage", "page", "rows", "totalMatches"]
          : ["nextPage", "page", "rows"]);
        if (countFiles) {
          assert.deepEqual(Object.keys(result.fileCounts).sort(), ["none", "reported", "unknown"]);
          assert.equal(result.totalMatches, 512);
          assert.equal(Object.values(result.fileCounts).reduce((a, b) => a + b, 0), 512);
        }
        assert.equal(result.page, 1);
        const filter = process.argv[2];
        assert.equal(result.nextPage, filter ? null : 2);
        assert.equal(result.rows.length, filter ? 1 : 20);
        if (filter) assert.equal(result.rows[0].title, "L’Île en papier");
        for (const row of result.rows)
          assert.deepEqual(Object.keys(row).sort(), ["files", "monitored", "title", "year"]);
      ' "$scratch/packaged-result.json" "$title" "$file_counts"
    }
    IFS= read -r mcp_episode_path < "$fixture/sonarr-episode-path"
    [[ "$mcp_episode_path" =~ ^/api/v3/episode[?]seriesId=[1-9][0-9]*$ ]]
    check_native_reads() {
      local repeats=$1 file=$2 endpoint=$3 agenda=${4:-0} first_read=${5:-0} mixed_reads=${6:-0} step
      # The legacy agenda, canonical agenda and statistics each perform
      # a fresh read of exactly the consented source. Keep all three exact
      # native reads in the trace and do not tolerate any hidden-source call.
      {
        for ((step=0; step<3; step++)); do
          if [[ "$endpoint" == /api/v3/series ]]; then
            printf '%s\n' "$mixed_calendar_path"
          else
            printf '%s\n' /api/v3/system/status "$endpoint"
          fi
        done
        # The mixed catalogue itself reads only the source granted to that
        # token; the immediately following swapped-source request reads neither.
        printf '%s\n' /api/v3/system/status "$endpoint"
        for ((step=0; step<repeats; step++)); do
          printf '%s\n' /api/v3/system/status "$endpoint"
          if [[ "$endpoint" == /api/v3/series && "$step" == 0 ]]; then
            printf '%s\n' "$mcp_episode_path" "$mcp_episode_path&includeEpisodeFile=true" "$calendar_path"
          fi
        done
        if [[ "$agenda" == 1 ]]; then
          if [[ "$endpoint" == /api/v3/series ]]; then
            printf '%s\n' "$mixed_calendar_path"
          else
            printf '%s\n' /api/v3/system/status "$endpoint"
          fi
        fi
        if [[ "$first_read" == 1 ]]; then
          printf '%s\n' /api/v3/system/status "$endpoint"
        fi
        for ((step=0; step<mixed_reads; step++)); do
          printf '%s\n' /api/v3/system/status "$endpoint"
        done
      } | diff -u - "$file"
    }
    # The browser grants Sonarr, Radarr, then Sonarr again. The last client
    # asks for Radarr anyway; there must be no third upstream read.
    check_native_reads 1 "$fixture/sonarr-calls" /api/v3/series
    check_native_reads 1 "$fixture/radarr-calls" /api/v3/movie
    read_packaged_page "${draft_list[0]}" 0 "" 1
    echo "The extracted MCP client counted file states across all 512 consented catalogue rows before pagination."
    check_native_reads 2 "$fixture/sonarr-calls" /api/v3/series
    check_native_reads 1 "$fixture/radarr-calls" /api/v3/movie
    read_packaged_page "${draft_list[1]}" 0 "tmdb:2000000003"
    echo "The extracted Python MCP client filtered the isolated native Radarr catalogue by exact TMDB identity."
    check_native_reads 2 "$fixture/sonarr-calls" /api/v3/series
    check_native_reads 2 "$fixture/radarr-calls" /api/v3/movie
    run_packaged_mcp 2 --source "${draft_list[1]}" --check-hidden-source
    mv "$scratch/packaged-result.json" "$scratch/first-hidden.json"
    check_native_reads 2 "$fixture/sonarr-calls" /api/v3/series
    check_native_reads 2 "$fixture/radarr-calls" /api/v3/movie
    read_packaged_agenda() {
      local expected_source=$1 event_kind=digitalOn
      if [[ "$expected_source" == sonarr ]]; then event_kind=episode; fi
      run_packaged_mcp 0 --agenda --sonarr-source "${draft_list[0]}" \
        --radarr-source "${draft_list[1]}" --from 2024-01-02 --to 2024-01-09 --file-state none --event-kind "$event_kind"
      node --input-type=module -e '
        import assert from "node:assert/strict";
        import { readFileSync } from "node:fs";
        const data = JSON.parse(readFileSync(process.argv[1], "utf8"));
        const isSonarr = process.argv[2] === "sonarr";
        assert.deepEqual(Object.keys(data).sort(),
          ["nextPage", "page", "rows", "sources", "state", "totalMatches"]);
        assert.equal(data.state, "partial");
        assert.deepEqual(data.sources, {
          sonarr: isSonarr ? "observed" : "unavailable",
          radarr: isSonarr ? "unavailable" : "observed",
        });
        assert.ok(data.rows.some(row => isSonarr
          ? row.airDateUtc === "2024-01-02T20:00:00.000Z"
          : row.day === "2024-01-02" && row.releaseKind === "digitalOn"));
        assert.ok(data.rows.every(row => isSonarr
          ? row.kind === "episode" && row.hasFile === false
          : row.kind === "movie-release" && row.releaseKind === "digitalOn" &&
            row.hasFile === false && !("airDateUtc" in row)));
      ' "$scratch/packaged-result.json" "$expected_source"
    }
    # The additional browser grants still select exactly one source each.
    # Check every added request in the traces, including the absence of a cross-read.
    read_packaged_agenda sonarr
    check_native_reads 2 "$fixture/sonarr-calls" /api/v3/series 1
    check_native_reads 2 "$fixture/radarr-calls" /api/v3/movie
    read_packaged_agenda radarr
    check_native_reads 2 "$fixture/sonarr-calls" /api/v3/series 1
    check_native_reads 2 "$fixture/radarr-calls" /api/v3/movie 1
    echo "The extracted Python MCP client reported a file- and event-filtered partial agenda under each separate native consent."
    run_packaged_mcp 0 --source "${draft_list[0]}" --summary --expect-kind sonarr
    mv "$scratch/packaged-result.json" "$scratch/first-sonarr.json"
    check_native_reads 2 "$fixture/sonarr-calls" /api/v3/series 1 1
    check_native_reads 2 "$fixture/radarr-calls" /api/v3/movie 1
    run_packaged_mcp 0 --source "${draft_list[1]}" --summary --expect-kind radarr
    mv "$scratch/packaged-result.json" "$scratch/first-radarr.json"
    check_native_reads 2 "$fixture/sonarr-calls" /api/v3/series 1 1
    check_native_reads 2 "$fixture/radarr-calls" /api/v3/movie 1 1
    "${launcher[@]}" status --json > "$scratch/first-installation.json"
    python3 "$source_dir/arrpilot-local.py" review-first-reads \
      --sonarr "$scratch/first-sonarr.json" --radarr "$scratch/first-radarr.json" \
      --installation "$scratch/first-installation.json" \
      --hidden-source "$scratch/first-hidden.json" > "$scratch/first-read-review.json"
    node --input-type=module -e '
      import assert from "node:assert/strict";
      import { readFileSync } from "node:fs";
      const observed = { state: "observed", rowCount: 20, hasNextPage: true };
      assert.deepEqual(JSON.parse(readFileSync(process.argv[1], "utf8")), {
        schemaVersion: 1, mode: "first-read-review",
        evidence: "supplied-summaries-only",
        sources: { sonarr: observed, radarr: observed },
        installation: { architecture: process.argv[2], volume: "recognized",
          container: "running", next: "use-active-session" },
        hiddenSource: { state: "not-visible", cause: "not-confirmed" },
        notChecked: ["same-installation", "web", "docker-desktop", "external-clients", "hidden-source-cause"],
      });
    ' "$scratch/first-read-review.json" "$(docker image inspect --format '{{.Architecture}}' "$runtime")"
    check_native_reads 2 "$fixture/sonarr-calls" /api/v3/series 1 1
    check_native_reads 2 "$fixture/radarr-calls" /api/v3/movie 1 1
    python3 "$source_dir/arrpilot-local.py" review-first-reads \
      --sonarr "$scratch/first-sonarr.json" > "$scratch/partial-first-read-review.json"
    node --input-type=module -e '
      import assert from "node:assert/strict";
      import { readFileSync } from "node:fs";
      const result = JSON.parse(readFileSync(process.argv[1], "utf8"));
      assert.deepEqual(result.sources, {
        sonarr: { state: "observed", rowCount: 20, hasNextPage: true },
        radarr: { state: "not-supplied" },
      });
      assert.equal(result.nextRead, "radarr");
    ' "$scratch/partial-first-read-review.json"
    check_native_reads 2 "$fixture/sonarr-calls" /api/v3/series 1 1
    check_native_reads 2 "$fixture/radarr-calls" /api/v3/movie 1 1
    echo "The extracted kit combined both packaged first reads and the masked source outcome without another source request."
    echo "The extracted kit identified a missing first-read receipt without reading either source again."
    read_packaged_mixed_summary() {
      local total=$1
      shift
      run_packaged_mcp 0 --mixed-catalogue --sonarr-source "${draft_list[0]}" \
        --radarr-source "${draft_list[1]}" --series-page 2 --films-page 3 --summary "$@"
      node --input-type=module -e '
        import assert from "node:assert/strict";
        import { readFileSync } from "node:fs";
        const data = JSON.parse(readFileSync(process.argv[1], "utf8"));
        const total = Number(process.argv[2]);
        assert.deepEqual(Object.keys(data).sort(), ["films", "series", "state"]);
        assert.equal(data.state, "observed");
        for (const [group, kind, page] of [[data.series, "sonarr", 2], [data.films, "radarr", 3]]) {
          assert.deepEqual(Object.keys(group).sort(),
            ["fileCounts", "kind", "nextPage", "page", "state", "totalMatches"]);
          assert.equal(group.kind, kind);
          assert.equal(group.state, "observed");
          assert.equal(group.page, page);
          assert.equal(group.nextPage, total ? page + 1 : null);
          assert.equal(group.totalMatches, total);
          assert.deepEqual(Object.keys(group.fileCounts).sort(), ["none", "reported", "unknown"]);
          assert.equal(Object.values(group.fileCounts).reduce((a, b) => a + b, 0), total);
        }
      ' "$scratch/packaged-result.json" "$total"
    }
    # Fresh grants select both sources; check every native call after each search.
    read_packaged_mixed_summary 512
    check_native_reads 2 "$fixture/sonarr-calls" /api/v3/series 1 1 1
    check_native_reads 2 "$fixture/radarr-calls" /api/v3/movie 1 1 1
    read_packaged_mixed_summary 0 --title "Catalogue fictif - aucun titre attendu"
    check_native_reads 2 "$fixture/sonarr-calls" /api/v3/series 1 1 2
    check_native_reads 2 "$fixture/radarr-calls" /api/v3/movie 1 1 2
    echo "The extracted Python MCP client verified independent mixed catalogue pages, summaries and observed empty results with both native sources expressly consented."
    run_packaged_mcp 0 --work-catalogue --first-source "${draft_list[0]}" \
      --second-source "${draft_list[1]}" --page 2 --summary --work-counts --source-limits
    node --input-type=module -e '
      import assert from "node:assert/strict";
      import { readFileSync } from "node:fs";
      const data = JSON.parse(readFileSync(process.argv[1], "utf8"));
      assert.deepEqual(Object.keys(data).sort(), ["nextPage", "page", "sourceLimits", "sources", "state", "totalCopies", "totalGroups", "workCounts"]);
      assert.equal(data.state, "observed");
      assert.deepEqual(data.sources, ["observed", "observed"]);
      assert.deepEqual(data.sourceLimits, [null, null]);
      assert.equal(data.totalCopies, 1024);
      assert.ok(data.totalGroups > 40 && data.totalGroups <= 1024);
      assert.equal(data.page, 2);
      assert.equal(Object.values(data.workCounts).reduce((a, b) => a + b, 0), data.totalGroups);
      assert.ok(data.workCounts.fileReported >= 1);
      assert.equal(data.nextPage, 3);
    ' "$scratch/packaged-result.json"
    check_native_reads 2 "$fixture/sonarr-calls" /api/v3/series 1 1 3
    check_native_reads 2 "$fixture/radarr-calls" /api/v3/movie 1 1 3
    echo "The extracted kit verified a page of unified works and copy counts with both native sources, without printing catalogue rows."
    run_packaged_mcp 0 --work-catalogue --first-source "${draft_list[0]}" \
      --second-source "${draft_list[1]}" --title tmdb:2000002002 --resolution 2160 --compare-files --work-counts
    node --input-type=module -e '
      import assert from "node:assert/strict";
      import { readFileSync } from "node:fs";
      const data = JSON.parse(readFileSync(process.argv[1], "utf8"));
      assert.equal(data.state, "observed");
      assert.equal(data.totalGroups, 1);
      assert.deepEqual(data.workCounts, {
        fileReported: 1, allMatchingCopiesReportNoFile: 0, insufficientEvidence: 0,
      });
      assert.equal(data.totalCopies, 1);
      assert.deepEqual(data.rows[0].identity, { service: "tmdb", id: 2000002002 });
      assert.equal(data.rows[0].copies[0].sourceSlot, 2);
      assert.equal(data.rows[0].copies[0].files, "reported");
      assert.equal(data.rows[0].copies[0].reportedResolution, 2160);
      assert.equal(data.rows[0].copies[0].reportedFileBytes, 5368709120);
      assert.equal(data.observedAt.length, 2);
      for (const observed of data.observedAt) {
        assert.match(observed, /Z$/u);
        assert.ok(Math.abs(Date.now() - Date.parse(observed)) < 60_000);
      }
      assert.ok(Date.parse(data.observedAt[0]) <= Date.parse(data.observedAt[1]));
      assert.equal("totalBytes" in data, false);
      assert.ok(!JSON.stringify(data).includes("fictional-radarr-copy"));
    ' "$scratch/packaged-result.json"
    check_native_reads 2 "$fixture/sonarr-calls" /api/v3/series 1 1 4
    check_native_reads 2 "$fixture/radarr-calls" /api/v3/movie 1 1 4
    echo "The extracted kit verified native Radarr 2160p, declared file bytes and both read times without a file path or a separate upstream request."
    run_packaged_mcp 0 --work-catalogue --first-source "${draft_list[0]}" \
      --second-source "${draft_list[1]}" --title tmdb:2000002002 --resolution 1080 --summary
    node --input-type=module -e '
      import assert from "node:assert/strict";
      import { readFileSync } from "node:fs";
      const data = JSON.parse(readFileSync(process.argv[1], "utf8"));
      assert.deepEqual(data, { state: "observed", sources: ["observed", "observed"],
        page: 1, totalGroups: 0, totalCopies: 0, nextPage: null });
    ' "$scratch/packaged-result.json"
    check_native_reads 2 "$fixture/sonarr-calls" /api/v3/series 1 1 5
    check_native_reads 2 "$fixture/radarr-calls" /api/v3/movie 1 1 5
    echo "The extracted kit found the native Radarr 2160p copy and excluded it from the 1080p summary without reading file details upstream."
    run_packaged_mcp 0 --work-catalogue --first-source "${draft_list[0]}" \
      --second-source "${draft_list[1]}" --copies multiple-sources --summary
    node --input-type=module -e '
      import assert from "node:assert/strict";
      import { readFileSync } from "node:fs";
      const data = JSON.parse(readFileSync(process.argv[1], "utf8"));
      assert.deepEqual(data, { state: "observed", sources: ["observed", "observed"],
        page: 1, totalGroups: 0, totalCopies: 0, nextPage: null });
    ' "$scratch/packaged-result.json"
    check_native_reads 2 "$fixture/sonarr-calls" /api/v3/series 1 1 6
    check_native_reads 2 "$fixture/radarr-calls" /api/v3/movie 1 1 6
    echo "The extracted kit kept both native sources observed in an empty multi-source copy summary."
    wait "$browser_pid"
    browser_pid=""
    exec {browser_in}>&- {browser_out}>&-
    echo "The packaged Python client read both native catalogues with separate consent and could not read an unselected source."
    mv "$fixture/sonarr-calls" "$fixture/sonarr-mcp-calls"
    mv "$fixture/radarr-calls" "$fixture/radarr-mcp-calls"
    record_private_resources mcp
    stop_private
    test -z "$(ss -H -ltn "sport = :${issuer##*:}")"
    mcp_port=${resource%/mcp}
    test -z "$(ss -H -ltn "sport = :${mcp_port##*:}")"
    echo "The extracted kit granted separate MCP catalogue reads over TLS to pinned Sonarr and Radarr; no other source was read."
  fi
  start_private read --approvals "$fixture/approvals.json" --ca "$fixture/trusted.pem"
  test "$(docker volume inspect --format '{{.Name}}:{{.CreatedAt}}' "$volume")" = "$setup_volume_metadata"
  verify_readless_trial_stage running use-active-session verify-web-first-reads
  "${launcher[@]}" status > "$scratch/private-status.out"
  grep -Fq 'Projet : conteneur en cours d’exécution.' "$scratch/private-status.out"
  grep -Fq 'Non vérifiés : montage effectif' "$scratch/private-status.out"
  test ! -s "$fixture/sonarr-calls"
  test ! -s "$fixture/radarr-calls"
  echo "The packaged status located the running private trial without contacting either source."
  test "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/run/arrpilot-approvals.json"}}{{.Type}}:{{.RW}}{{end}}{{end}}' "$local_name")" = "bind:false"
  test "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/run/arrpilot-source-ca.pem"}}{{.Type}}:{{.RW}}{{end}}{{end}}' "$local_name")" = "bind:false"
  private_client private-docker-approved </dev/null
  IFS= read -r episode_path < "$fixture/sonarr-episode-path"
  [[ "$episode_path" =~ ^/api/v3/episode[?]seriesId=[1-9][0-9]*$ ]]
  # Both an agenda read and an explicit export re-read the selected window.
  expected_sonarr_web=(/api/v3/system/status /api/v3/series
    "$episode_path" "$episode_path&includeEpisodeFile=true"
    "$calendar_path" "$mixed_calendar_path" "$mixed_calendar_path")
  radarr_catalogue_read=(/api/v3/system/status /api/v3/movie)
  expected_radarr_web=("${radarr_catalogue_read[@]}"
    "${radarr_catalogue_read[@]}" "${radarr_catalogue_read[@]}")
  printf '%s\n' "${expected_sonarr_web[@]}" | diff -u - "$fixture/sonarr-calls"
  printf '%s\n' "${expected_radarr_web[@]}" | diff -u - "$fixture/radarr-calls"
  touch "$fixture/sonarr-offline"
  private_client private-docker-degraded </dev/null
  printf '%s\n' "${expected_sonarr_web[@]}" /api/v3/system/status \
    "$mixed_calendar_path" "$mixed_calendar_path" | diff -u - "$fixture/sonarr-calls"
  printf '%s\n' "${expected_radarr_web[@]}" "${expected_radarr_web[@]}" | diff -u - "$fixture/radarr-calls"
  record_private_resources web
  stop_private
  kill "$https_pid"
  wait "$https_pid"
  https_pid=""
  if [[ "$native_mode" == 1 ]]; then
    echo "The transferred Docker kit verified 512 native titles per approved source."
    echo "The transferred Docker kit read native Sonarr and Radarr metadata; stopped Sonarr did not interrupt Radarr; no transfer history."
  else
    echo "The transferred Docker kit verified 512 simulated titles per approved source."
  fi
  echo "The extracted kit launcher verified the image pair and ran both Web steps with read-only mounts."
  echo "Private Docker Web read both explicitly approved HTTPS sources after restart and kept Radarr available during a Sonarr-only outage."
  echo "The extracted private Docker kit bootstrapped and read both sources using only its packaged Compose files and the matching preloaded images."

)

if [[ "$mode" == operator ]]; then
  "${launcher[@]}" check
  python3 "$here/operator-terminal-smoke.py" kit-init "${launcher[@]}"
  test "$(volumes)" = "$volume"
  "${compose[@]}" --profile preflight run --rm -T --no-deps --pull never \
    --env "ARRPILOT_SMOKE_EXPECT_PORT=$port" --env ARRPILOT_SMOKE_SET_PREFERENCE=1 \
    --workdir /app/apps/server --entrypoint node server --input-type=module < "$here/probe.mjs"
  doctor_status missing unchecked not-configured
  admin_journey prepare-operator-fixture
  # The fixture key is disposable; only its path reaches the launcher args.
  host_key="$scratch/installation.key"
  (umask 077; "${compose[@]}" run --rm -T --no-deps --pull never \
    --entrypoint cat operator /var/lib/arrpilot/data/.admin-journey/key-fixture > "$host_key")
  python3 "$source_dir/arrpilot-local.py" check-files --key "$host_key"
  sudo -n chown 10001:10001 "$host_key"
  ARRPILOT_FIXTURE_KIT_LAUNCHER="$source_dir/arrpilot-local.py" \
    ARRPILOT_FIXTURE_KIT_PROJECT="$project" ARRPILOT_FIXTURE_KIT_KEY="$host_key" \
    ARRPILOT_FIXTURE_LOGIN_WRITER="$here/admin-journey.mjs" \
    ARRPILOT_FIXTURE_OPERATOR_IMAGE_ID="$runtime_id" \
    ARRPILOT_FIXTURE_OPERATOR_VOLUME="$volume" \
    python3 "$here/operator-terminal-smoke.py" kit "${compose[@]}"
  echo "The documented packaged launcher initialized a fresh volume and enrolled the first administrator from a private terminal."
  doctor_status configured confirmed readable-format "${key_env[@]}"
  start
  installed=$(server_id)
  runtime_isolated "$installed"
  # This operator-only fixture intentionally keeps its independent synthetic
  # file until the trap removes the entire fresh test volume.
  probe --env ARRPILOT_SMOKE_EXPECT_ADMIN=1 --env ARRPILOT_SMOKE_EXPECT_ENROLLED_ADMIN=1
  stop "$installed"
  private_docker_web
  exit 0
fi
[[ "$mode" == recreation || "$mode" == recreation-only ]]

start
first=$(server_id)
test -n "$first"
runtime_isolated "$first"
probe --env ARRPILOT_SMOKE_EMPTY=1
stop "$first"

test "$(init_db)" = initialized
"${compose[@]}" --profile preflight run --rm -T --no-deps --pull never \
  --env "ARRPILOT_SMOKE_EXPECT_PORT=$port" --env ARRPILOT_SMOKE_SET_PREFERENCE=1 \
  --workdir /app/apps/server --entrypoint node server --input-type=module < "$here/probe.mjs"
test "$(init_db)" = already-initialized

doctor_status missing unchecked not-configured
admin_journey bootstrap
doctor_status configured missing readable-format "${key_env[@]}"
admin_journey enroll
doctor_status configured confirmed readable-format "${key_env[@]}"

start --force-recreate
recreated=$(server_id)
test -n "$recreated"
test "$recreated" != "$first"
runtime_isolated "$recreated"
probe --env ARRPILOT_SMOKE_EXPECT_ADMIN=1 --env ARRPILOT_SMOKE_EXPECT_ENROLLED_ADMIN=1
stop "$recreated"
admin_journey installation-login
doctor_status configured confirmed not-configured

start
test "$(server_id)" = "$recreated"
runtime_isolated "$recreated"
probe --env ARRPILOT_SMOKE_EXPECT_ADMIN=1 --env ARRPILOT_SMOKE_EXPECT_ENROLLED_ADMIN=1 --env ARRPILOT_SMOKE_EXPECT_PRIVATE_LOGIN=1
stop "$recreated"
echo "The installation Compose preserved its first administrator through recreation and verified a fresh private two-factor login without ingress."

if [[ "$mode" == recreation ]]; then
  bash "$here/installation-smoke.sh" "$runtime" "$initializer" operator
fi
