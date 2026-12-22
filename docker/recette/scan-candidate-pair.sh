#!/usr/bin/env bash
# Scan both tested images without publishing or ignoring any finding.
set -euo pipefail
scanner=${1:?verified Trivy executable}
output=${2:?candidate evidence directory}
runtime=${3:?runtime image}
initializer=${4:?initializer image}
scan_failed=0
for role in runtime initializer; do
  if [[ "$role" == runtime ]]; then image=$runtime; else image=$initializer; fi
  # Conservative candidate gate: no exceptions; high without a fix requires review.
  if ! "$scanner" image --image-src docker --scanners vuln,secret --severity HIGH,CRITICAL \
    --exit-code 1 --format json --output "$output/$role-scan.json" "$image"; then
    scan_failed=1
  fi
done
# Preserve both diagnostics even when one scan is blocked. No SBOM/export
# receipt or registry publication is possible until both scans succeed.
if (( scan_failed != 0 )); then exit 1; fi
for role in runtime initializer; do
  if [[ "$role" == runtime ]]; then image=$runtime; else image=$initializer; fi
  "$scanner" image --image-src docker --format spdx-json \
    --output "$output/$role-sbom.spdx.json" "$image"
done
