#!/usr/bin/env bash
set -euo pipefail

image=${1:?Pass the locally built runtime image}
initializer=${2:?Pass the locally built local-init image}
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$here/../.." && pwd)
test_dir=$root/apps/server/test
scratch=$(mktemp -d)
staged=$scratch/test
volume="arrpilot-oauth-smoke-$(date +%s)-$$"
cleanup() {
  rm -rf -- "$scratch"
  docker volume rm "$volume" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# Mount the test sources and dedicated, pinned client SDK only. The server and
# its native SQLite dependencies resolve from the unmodified final image.
mkdir -m 0755 "$staged"
install -m 0644 "$here/oauth-test-client/"{package.json,pnpm-lock.yaml} "$staged/"
expected_pnpm=$(cd "$root" && node -p "require('./package.json').packageManager.split('@')[1]")
test "$(pnpm --version)" = "$expected_pnpm"
# The private producer runs with umask 077. Keep the enclosing scratch
# directory private; only the copied, public SDK fixture will be bind-mounted.
(
  umask 022
  pnpm --dir "$staged" install --prod --frozen-lockfile --ignore-scripts \
    --store-dir "$scratch/store" --config.package-import-method=copy \
    --config.node-linker=isolated --config.enable-global-virtual-store=false
)
for fixture in local-private-oauth-sdk.test proxied-mcp-fixture fixture-tls-material \
  arr-https-draft-fixture arr-tls-fixture local-mcp-oauth-fixture-protocol \
  local-preview-fixture bootstrap-fixture; do
  install -m 0644 "$test_dir/$fixture.mjs" "$staged/$fixture.mjs"
done
# The image runs as UID/GID 10001, not the runner. No host UID assumptions,
# root override or weakening of the read-only container is permitted.
if [[ -n "$(find "$staged" -type d ! -perm -005 -print -quit)" ||
      -n "$(find "$staged" -type f ! -perm -004 -print -quit)" ]]; then
  echo "The staged OAuth test fixture is not readable by the non-root runtime." >&2
  exit 1
fi
export ARRPILOT_SMOKE_OAUTH_PEMS
ARRPILOT_SMOKE_OAUTH_PEMS=$(cd "$test_dir" && node --input-type=module - <<'JS'
import {
  makeFixtureCertificate,
  makeLoopbackMcpFixtureCertificate,
} from "./fixture-tls-material.mjs";
const entries = await Promise.all([
  ["mcp", makeLoopbackMcpFixtureCertificate()],
  ["sonarr", makeFixtureCertificate("sonarr-draft.fixture.invalid")],
  ["radarr", makeFixtureCertificate("radarr-draft.fixture.invalid")],
].map(async ([name, material]) => {
  const {key, cert, ca} = await material;
  return [name, {key: key.toString("utf8"), cert: cert.toString("utf8"), ca}];
}));
process.stdout.write(JSON.stringify(Object.fromEntries(entries)));
JS
)

runtime=(--network none --read-only --cap-drop ALL --security-opt no-new-privileges
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m --init --stop-timeout 60)
docker volume create "$volume" >/dev/null
test "$(docker run --rm "${runtime[@]}" \
  --mount "type=volume,source=$volume,target=/var/lib/arrpilot" "$initializer")" = initialized

scenario='real SQLite Web consent controls the same private MCP catalogue through loopback HTTPS'
if ! result=$(docker run --rm "${runtime[@]}" \
  --mount "type=volume,source=$volume,target=/run/arrpilot-oauth-seed,readonly" \
  --mount "type=bind,source=$staged,target=/app/apps/server/test,readonly" \
  --env ARRPILOT_SMOKE_PACKAGED_OAUTH=1 --env ARRPILOT_SMOKE_OAUTH_PEMS \
  --env ARRPILOT_SMOKE_OAUTH_SEED=/run/arrpilot-oauth-seed/data/arrpilot.sqlite \
  --workdir /app/apps/server --entrypoint node "$image" \
  --test --test-reporter=spec --test-name-pattern="^$scenario\$" test/local-private-oauth-sdk.test.mjs); then
  printf '%s\n' "$result" >&2
  exit 1
fi
printf '%s\n' "$result"
grep -Fq "✔ $scenario (" <<< "$result"
grep -Eq '^ℹ tests 1$' <<< "$result"
echo "Packaged SQLite Web consent and MCP HTTPS verified offline."
