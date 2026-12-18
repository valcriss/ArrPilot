#!/usr/bin/env bash
# Use pinned official binaries for the running GitHub-hosted architecture.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
case "$(uname -m)" in
  x86_64)
    asset_arch=x64
    sonarr_sha=1fc48544b5a3401b2fc3df8d0642c1e6a73a28e41a351169edd9cd8f54770db5
    radarr_sha=1737e72150ea991c8f224fcf529c419b7e6c567ba672cbf27a61f11c9a51fe8e
    ;;
  aarch64)
    asset_arch=arm64
    sonarr_sha=bd93f7f06b8cb940da0814106d1293df12bf9199af0514e95b893f0c603fc7b9
    radarr_sha=79c97999edd13bd34ee0f2cdb82de659f09daffda3be7548e07aedda56204538
    ;;
  *)
    echo "Unsupported native Arr fixture architecture." >&2
    exit 2
    ;;
esac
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
fetch Sonarr "https://github.com/Sonarr/Sonarr/releases/download/v4.0.20.3014/Sonarr.main.4.0.20.3014.linux-$asset_arch.tar.gz" \
  "$sonarr_sha"
fetch Radarr "https://github.com/Radarr/Radarr/releases/download/v7.0.3.10918/Radarr.master.7.0.3.10918.linux-core-$asset_arch.tar.gz" \
  "$radarr_sha"
