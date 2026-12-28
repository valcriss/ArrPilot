#!/usr/bin/env bash
set -euo pipefail

# Local CI-only disposable internal network. Neither service publishes a port
# or has an external relay/forwarder. The only possible recipient is fictional.
runtime=${1:-arrpilot-local:smoke}
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
if [[ -n "${DOCKER_CONTEXT:-}" ]]; then
  endpoint=$(docker context inspect "$DOCKER_CONTEXT" --format '{{.Endpoints.docker.Host}}')
elif [[ -n "${DOCKER_HOST:-}" ]]; then
  endpoint=$DOCKER_HOST
else
  endpoint=$(docker context inspect "$(docker context show)" --format '{{.Endpoints.docker.Host}}')
fi
case "$endpoint" in
  unix://*) ;;
  *) echo "Mailpit smoke requires a local Unix Docker daemon." >&2; exit 2 ;;
esac
docker image inspect "$runtime" >/dev/null
# Published multi-platform manifest from the official package page; no mutable tag.
mailpit='ghcr.io/axllent/mailpit:v1.35.1@sha256:1f1a10999bb1ff72519f4d2693b1e08d878dd90f3beeb6abb5ecf1889f960721'
docker pull "$mailpit" >/dev/null
scratch=$(mktemp -d)
suffix=$(basename "$scratch" | tr -cd 'A-Za-z0-9' | tr '[:upper:]' '[:lower:]')
network="arrpilot-notification-$suffix"
server="$network-mailpit"
created_network=0
created_server=0
cleanup() {
  local status=$?
  trap - EXIT
  if (( created_server )); then docker rm -f "$server" >/dev/null || status=1; fi
  if (( created_network )); then docker network rm "$network" >/dev/null || status=1; fi
  rm -f -- "$scratch/cert.pem" "$scratch/key.pem"
  rmdir -- "$scratch"
  exit "$status"
}
trap cleanup EXIT
umask 077
openssl req -x509 -nodes -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -days 1 \
  -subj '/CN=mailpit.fixture.invalid' -addext 'subjectAltName=DNS:mailpit.fixture.invalid' \
  -keyout "$scratch/key.pem" -out "$scratch/cert.pem" >/dev/null 2>&1
chmod 0444 "$scratch/cert.pem"
# Create, never reuse or remove a preexisting project/network.
docker network create --driver bridge --internal "$network" >/dev/null
created_network=1
test "$(docker network inspect --format '{{.Internal}}' "$network")" = true
docker create --name "$server" --pull never --network "$network" \
  --user "$(id -u):$(id -g)" --read-only --cap-drop=ALL --security-opt no-new-privileges \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=32m \
  --mount "type=bind,src=$scratch,dst=/fixture,readonly" \
  --env MP_SMTP_TLS_CERT=/fixture/cert.pem --env MP_SMTP_TLS_KEY=/fixture/key.pem \
  --env MP_SMTP_REQUIRE_TLS=true --env MP_SMTP_DISABLE_RDNS=true \
  --env MP_SMTP_AUTH='fixture-notification:fixture-mailpit-password' \
  --env MP_SMTP_ALLOWED_RECIPIENTS='^recipient@fixture[.]invalid$' \
  --env MP_SMTP_STRICT_RFC_HEADERS=true --env MP_MAX_MESSAGES=10 \
  "$mailpit" >/dev/null
created_server=1
docker start "$server" >/dev/null
test "$(docker inspect --format '{{len .NetworkSettings.Networks}}:{{len .HostConfig.PortBindings}}:{{.HostConfig.Privileged}}:{{.HostConfig.ReadonlyRootfs}}' "$server")" = '1:0:false:true'
test -z "$(docker port "$server")"
address=$(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$server")
case "$address" in
  10.*|192.168.*|172.1[6-9].*|172.2[0-9].*|172.3[01].*) ;;
  *) echo "Fixture network did not have a private IPv4 address." >&2; exit 2 ;;
esac
# The runtime receives only the public ephemeral CA certificate, not the
# Mailpit private key, and has no external route or published ports.
docker run --rm -i --pull never --network "$network" --read-only --cap-drop=ALL \
  --security-opt no-new-privileges --tmpfs /tmp:rw,noexec,nosuid,nodev,size=16m \
  --mount "type=bind,src=$scratch/cert.pem,dst=/fixture-ca.pem,readonly" \
  --env NODE_EXTRA_CA_CERTS=/fixture-ca.pem \
  --env ARRPILOT_FIXTURE_MAILPIT_ADDRESS="$address" \
  --workdir /app/apps/server --entrypoint node "$runtime" --input-type=module \
  < "$here/mailpit-notification-probe.mjs"
