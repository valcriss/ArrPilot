#!/usr/bin/env bash
# Real local proxy executables pinned to official release archive digests.
# No live proxy, public TLS, Docker daemon or Arr connection is used.
set -euo pipefail
umask 077
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
case "$(uname -m)" in x86_64) ;; *) echo 'This proxy evidence runner is AMD64 only.' >&2; exit 2 ;; esac
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
export ARRPILOT_PROXY_RENDER_OUTPUT="$scratch/rendered.json"
bash "$root/tests/docker/production-package-smoke.sh"
fetch() {
  local url=$1 checksum=$2 file=$3 binary=$4
  curl --proto '=https' --tlsv1.2 -fsSL --retry 2 --connect-timeout 10 --max-time 120 "$url" -o "$scratch/$file"
  printf '%s  %s\n' "$checksum" "$scratch/$file" | sha256sum --strict -c
  tar -xzf "$scratch/$file" -C "$scratch" "$binary"
  test -f "$scratch/$binary" && test ! -L "$scratch/$binary" && test -x "$scratch/$binary"
}
fetch 'https://github.com/caddyserver/caddy/releases/download/v2.10.2/caddy_2.10.2_linux_amd64.tar.gz' \
  5c218bc34c9197369263da7e9317a83acdbd80ef45d94dca5eff76e727c67cdd caddy.tar.gz caddy
fetch 'https://github.com/traefik/traefik/releases/download/v3.5.4/traefik_v3.5.4_linux_amd64.tar.gz' \
  9f1d30b3f3b547da88bf95e49c416cd898968be6f9157571d000e646b2ef8bae traefik.tar.gz traefik
python3 "$root/tests/docker/production-proxy-envelope-smoke.py" \
  --caddy "$scratch/caddy" --traefik "$scratch/traefik" --compose-json "$scratch/rendered.json"
