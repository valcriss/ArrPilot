#!/usr/bin/env bash
# The transfer rehearsal runs the same x64 pins as Arr compatibility.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "$(uname -m)" = x86_64
target=${1:?Use a new private fixture directory}
umask 077
mkdir -- "$target"
fetch() {
  local name=$1 url=$2 sha=$3 folder="$target/$1"
  mkdir -- "$folder"
  curl --proto '=https' --proto-redir '=https' --fail --location --silent --show-error \
    --max-time 120 "$url" -o "$folder/binary.tar.gz"
  printf '%s  %s\n' "$sha" "$folder/binary.tar.gz" | sha256sum --check
  tar --extract --gzip --file "$folder/binary.tar.gz" --directory "$folder" \
    --no-same-owner --no-same-permissions
}
fetch Sonarr https://github.com/Sonarr/Sonarr/releases/download/v4.0.20.3014/Sonarr.main.4.0.20.3014.linux-x64.tar.gz \
  1fc48544b5a3401b2fc3df8d0642c1e6a73a28e41a351169edd9cd8f54770db5
fetch Radarr https://github.com/Radarr/Radarr/releases/download/v7.0.3.10918/Radarr.master.7.0.3.10918.linux-core-x64.tar.gz \
  1737e72150ea991c8f224fcf529c419b7e6c567ba672cbf27a61f11c9a51fe8e
