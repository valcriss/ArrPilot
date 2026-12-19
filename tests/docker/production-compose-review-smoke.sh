#!/usr/bin/env bash
# Parse a fictional candidate only. No daemon exists at the supplied socket.
set -euo pipefail
umask 077
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
cp "$here/production-compose.review.yaml" "$scratch/compose.yaml"
: > "$scratch/empty.env"
env -i HOME="$scratch" PATH="$PATH" docker compose version
digest=sha256:1111111111111111111111111111111111111111111111111111111111111111
render() {
  env -i HOME="$scratch" PATH="$PATH" DOCKER_HOST="unix://$scratch/no-daemon.sock" \
    REVIEW_INDEX_DIGEST="$digest" REVIEW_HOST_IP="$1" \
    docker compose --env-file "$scratch/empty.env" --profile review-only \
      --project-directory "$scratch" -f "$scratch/compose.yaml" config --format json > "$2"
}
render 127.0.0.1 "$scratch/safe.json"
python3 "$here/review-production-compose.py" "$scratch/safe.json" "$digest"
render 0.0.0.0 "$scratch/public.json"
result=0
python3 "$here/review-production-compose.py" "$scratch/public.json" "$digest" > "$scratch/result.json" || result=$?
test "$result" = 3
python3 - "$scratch/result.json" <<'PYTHON'
import json
import sys
with open(sys.argv[1]) as stream:
    review = json.load(stream)
assert review["checks"]["loopback"] is False
assert review["releaseReady"] is False
print("Production Compose review refused the fictional public bind without accessing a daemon.")
PYTHON
test ! -e "$scratch/data"
test ! -e "$scratch/backups"
test ! -e "$scratch/secrets"
