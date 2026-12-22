#!/usr/bin/env bash
# Build/scan one native pair; no registry write or credentials are allowed here.
set -euo pipefail
umask 077
revision=${1:?full commit}
arch=${2:?native architecture}
output=${3:?new output directory}
[[ "$revision" =~ ^[0-9a-f]{40}$ && "$revision" == "$(git rev-parse HEAD)" ]]
[[ "$arch" =~ ^(amd64|arm64)$ && ! -e "$output" ]]
case "$arch:$(uname -m)" in
  amd64:x86_64) scanner="trivy_0.77.0_Linux-64bit.tar.gz"; scanner_sha=c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6 ;;
  arm64:aarch64) scanner="trivy_0.77.0_Linux-ARM64.tar.gz"; scanner_sha=fd74c0251b136a68532f1cdbe38c3a52c2da1b4f11b0b81f643babfbc36ca595 ;;
  *) exit 2 ;;
esac
# Fail before building expensive images if the host OAuth test toolchain is missing.
if ! command -v node >/dev/null || ! command -v pnpm >/dev/null; then
  echo "Candidate host tooling requires the pinned Node.js and pnpm versions." >&2
  exit 1
fi
expected_node="v$(cat .node-version)"
expected_pnpm=$(node -p "require('./package.json').packageManager.split('@')[1]")
if ! actual_node=$(node --version) || ! actual_pnpm=$(pnpm --version) ||
  [[ "$actual_node" != "$expected_node" || "$actual_pnpm" != "$expected_pnpm" ]]; then
  echo "Candidate host Node.js or pnpm version does not match the repository pins." >&2
  exit 1
fi
mkdir -p "$output"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
runtime="arrpilot-local:candidate-runtime-$arch"
initializer="arrpilot-local:candidate-init-$arch"
ARRPILOT_CI_NODE_MIRROR=public-ecr bash docker/build-private-read-images.sh "$runtime" "$initializer"
bash tests/docker/smoke.sh "$runtime" "$initializer"
bash tests/docker/candidate-compose-smoke.sh "$runtime" "$initializer"
# Immutable Trivy release assets, checked against published GitHub asset digests.
# See official https://github.com/aquasecurity/trivy/releases/tag/v0.77.0
curl --proto '=https' --proto-redir '=https' -fLsS --retry 2 --max-time 180 \
  "https://github.com/aquasecurity/trivy/releases/download/v0.77.0/$scanner" -o "$scratch/$scanner"
printf '%s  %s\n' "$scanner_sha" "$scratch/$scanner" | sha256sum --check
tar -xzf "$scratch/$scanner" -C "$scratch" trivy
"$scratch/trivy" --version
for role in runtime initializer; do
  if [[ "$role" == runtime ]]; then image=$runtime; else image=$initializer; fi
  # Conservative candidate gate: no exceptions; high without a fix requires review.
  "$scratch/trivy" image --image-src docker --scanners vuln,secret --severity HIGH,CRITICAL \
    --exit-code 1 --format json --output "$output/$role-scan.json" "$image"
  "$scratch/trivy" image --image-src docker --format spdx-json \
    --output "$output/$role-sbom.spdx.json" "$image"
done
# Same locally identified bytes that passed native tests and scans.
docker save "$runtime" "$initializer" | gzip -1 > "$output/images.tar.gz"
for role in runtime initializer; do
  if [[ "$role" == runtime ]]; then image=$runtime; expected=server; else image=$initializer; expected=initializer; fi
  docker image inspect --format '{{json .}}' "$image" > "$scratch/$role-inspect.json"
  jq -e --arg rev "$revision" --arg arch "$arch" --arg role "$expected" '
    .Os=="linux" and .Architecture==$arch and .Config.User=="10001:10001"
    and .Config.Labels["org.opencontainers.image.revision"]==$rev
    and .Config.Labels["org.opencontainers.image.source"]=="https://github.com/valcriss/ArrPilot"
    and .Config.Labels["org.arrpilot.kit.role"]==$role and (.Id|test("^sha256:[0-9a-f]{64}$"))' "$scratch/$role-inspect.json" >/dev/null
done
runtime_id=$(jq -er .Id "$scratch/runtime-inspect.json")
init_id=$(jq -er .Id "$scratch/initializer-inspect.json")
(
 cd "$output"
 sha256sum images.tar.gz runtime-scan.json initializer-scan.json runtime-sbom.spdx.json initializer-sbom.spdx.json > SHA256SUMS
)
jq -n --arg revision "$revision" --arg arch "$arch" --arg run "${GITHUB_RUN_ID:?}" \
  --arg attempt "${GITHUB_RUN_ATTEMPT:?}" --arg runtime "$runtime_id" --arg initializer "$init_id" \
  --arg checksum "$(sha256sum "$output/SHA256SUMS"|cut -d' ' -f1)" \
  '{schema:1,revision:$revision,architecture:$arch,runId:$run,runAttempt:$attempt,
    runtimeConfig:$runtime,initializerConfig:$initializer,checksumsSha256:$checksum,
    tests:"native-smoke-and-isolated-compose",scan:"high-critical-clear",releaseReady:false}' > "$output/evidence.json"
echo "Verified native candidate archive; no registry write performed."
