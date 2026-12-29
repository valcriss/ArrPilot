#!/usr/bin/env bash
# Read official release metadata and schemas; never update the lock or source code.
set -euo pipefail
out=${1:?new report directory}
mkdir "$out"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
failed=0
for kind in sonarr radarr; do
  if [[ "$kind" == sonarr ]]; then upstream=Sonarr; else upstream=Radarr; fi
  report="$out/$kind.json"
  # A release title or body is never used as instructions or a URL.
  if ! tag=$(gh api --hostname github.com "repos/$upstream/$upstream/releases/latest" --jq .tag_name) ||
    [[ ! "$tag" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ || ${#tag} -gt 64 ]]; then
    jq -n --arg kind "$kind" '{kind:$kind,status:"not-analyzed",reason:"official stable tag unavailable or invalid"}' > "$report"
    failed=1
    continue
  fi
  document="$scratch/$kind.json"
  if ! curl --proto '=https' --proto-redir '=https' --fail --silent --show-error --location \
    --max-time 90 --max-filesize 2097152 \
    "https://raw.githubusercontent.com/$upstream/$upstream/$tag/src/$upstream.Api.V3/openapi.json" -o "$document"; then
    jq -n --arg kind "$kind" --arg tag "$tag" '{kind:$kind,releaseTag:$tag,status:"not-analyzed",reason:"official schema unavailable"}' > "$report"
    failed=1
    continue
  fi
  rc=0
  node apps/server/test/arr-openapi-candidate.mjs "$kind" "$document" > "$scratch/compare-$kind.json" || rc=$?
  if { [[ "$rc" == 0 ]] && jq -e '.status == "no-difference-found"' "$scratch/compare-$kind.json" >/dev/null; } ||
     { [[ "$rc" == 1 ]] && jq -e '.status == "review-needed"' "$scratch/compare-$kind.json" >/dev/null; }; then
    jq --arg tag "$tag" --arg sha "$(sha256sum "$document" | cut -d' ' -f1)" \
      '. + {releaseTag:$tag, schemaSha256:$sha}' "$scratch/compare-$kind.json" > "$report"
  else
    jq -n --arg kind "$kind" --arg tag "$tag" '{kind:$kind,releaseTag:$tag,status:"not-analyzed",reason:"schema comparison did not complete"}' > "$report"
    failed=1
  fi
  jq -r '"\(.kind): \(.status) (\(.releaseTag // "unknown"))"' "$report"
done
exit "$failed"
