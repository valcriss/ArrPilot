#!/usr/bin/env bash
# Report only. Known package updates are not a CI failure; a failed check is.
set -euo pipefail
out=${1:?new report file}
[[ ! -e "$out" ]]
scratch=$(mktemp)
trap 'rm -f "$scratch"' EXIT
rc=0
pnpm outdated --recursive --format json > "$scratch" || rc=$?
if [[ "$rc" == 0 || "$rc" == 1 ]] &&
  jq -e --argjson rc "$rc" '
    type == "object" and
    (if $rc == 0 then length == 0 else length > 0 end) and
    all(.[]; type == "object" and (.isDeprecated | type == "boolean") and
      (.dependentPackages | type == "array") and
      all(.dependentPackages[]; type == "object" and (.name | type == "string")))
  ' "$scratch" >/dev/null; then
  jq -S 'with_entries(.value.dependentPackages |= (map({name}) | unique_by(.name)))' "$scratch" > "$out"
else
  printf '%s\n' '{"status":"not-analyzed","reason":"dependency inventory did not complete"}' > "$out"
  exit 1
fi
