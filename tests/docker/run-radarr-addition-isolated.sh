#!/usr/bin/env bash
# A native write proof against a freshly created synthetic Radarr catalogue.
# This script is CI-only: no real Radarr, credentials, DNS, CA or host config.
set -euo pipefail
test "$(id -u)" -ne 0
test "$#" -eq 3
node_path="$(command -v node)"
proof="$(realpath "$1")"
binary="$(realpath "$2")"
version="$3"
test "$version" = "7.0.3.10918"
test -f "$proof"
test -x "$binary"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
chmod 700 "$work"
umask 077
# Separate certificate authority and leaf, trusted only by the disposable
# vendor process. Nothing is installed in the host's trust store.
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -sha256   -subj '/CN=ArrPilot fictional metadata CA'   -addext 'basicConstraints=critical,CA:TRUE,pathlen:0'   -addext 'keyUsage=critical,keyCertSign,cRLSign'   -keyout "$work/ca.key" -out "$work/ca.pem" >/dev/null 2>&1
openssl req -new -newkey rsa:2048 -nodes   -subj '/CN=api.radarr.video'   -keyout "$work/leaf.key" -out "$work/leaf.csr" >/dev/null 2>&1
cat > "$work/leaf.ext" <<'CERT'
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:api.radarr.video
CERT
openssl x509 -req -in "$work/leaf.csr" -CA "$work/ca.pem" -CAkey "$work/ca.key"   -CAcreateserial -days 1 -sha256 -extfile "$work/leaf.ext"   -out "$work/leaf.pem" >/dev/null 2>&1
openssl verify -CAfile "$work/ca.pem" -verify_hostname api.radarr.video "$work/leaf.pem" >/dev/null
# Create a disposable, genuinely migrated ledger before network isolation.
# The build already installed the pinned Prisma engine; no Arr instance is used.
"$node_path" --input-type=module - "$proof" "$work/group.db" <<'JS'
import { resolve, dirname } from "node:path";
import { pathToFileURL } from "node:url";
const [proof, database] = process.argv.slice(2);
const { applyMigrations } = await import(pathToFileURL(resolve(dirname(proof), "../../../packages/database/test/prisma-fixture.mjs")).href);
applyMigrations(database);
JS
chmod 600 "$work/group.db"
# The real provider name resolves to loopback only INSIDE a new mount/net
# namespace. No host /etc/hosts rewrite and no actual external DNS request.
printf '127.0.0.1 localhost api.radarr.video\n::1 localhost\n' > "$work/hosts"
sudo unshare --net --mount --propagation private -- /bin/bash -euc '
  run_uid="$1"; run_gid="$2"; work="$3"; shift 3
  ip link set lo up
  test "$(ip -o link show | wc -l)" -eq 1
  # Private test address remains on the lone isolated loopback interface.
  ip addr add 192.168.249.17/32 dev lo
  mount --bind "$work/hosts" /etc/hosts
  mount -o remount,bind,ro /etc/hosts
  # The private network namespace alone permits the dropped UID to bind 443.
  sysctl -qw net.ipv4.ip_unprivileged_port_start=443
  exec setpriv --reuid "$run_uid" --regid "$run_gid" --clear-groups --no-new-privs \
    env -i PATH=/usr/bin:/bin LANG=C.UTF-8 "$@" "$work/leaf.pem" "$work/leaf.key" "$work/ca.pem" "$work/group.db"
' bash "$(id -u)" "$(id -g)" "$work" "$node_path" "$proof" "$binary" "$version"
