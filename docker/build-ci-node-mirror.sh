#!/usr/bin/env bash
# CI-only transport for the exact Docker Official Image allowed here.
set -euo pipefail

(( $# > 0 )) || exit 2
context=$1
shift
source="$context/Dockerfile"
# The previous schema-boundary fixture still uses its historical Bookworm
# image. This is a fixed allowlist, not a way to rewrite arbitrary tags.
approved_pins=(
  'node:24.22.3-alpine3.24@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5'
  'node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530'
)
pin=
for candidate in "${approved_pins[@]}"; do
  if [[ $(grep -Fxc -- "FROM $candidate AS base" "$source") == 1 ]]; then
    [[ -z "$pin" ]] || exit 2
    pin=$candidate
  fi
done
if [[ -z "$pin" || $(grep -c '^FROM node:' "$source") != 1 ]]; then
  printf '%s\n' 'Cannot use the CI mirror: the approved base image pin does not match exactly once.' >&2
  exit 2
fi
recipe=$(mktemp)
log=$(mktemp)
trap 'rm -f -- "$recipe" "$log"' EXIT
# The official Docker namespace at ECR serves the identical digest.
awk -v line="FROM $pin AS base" -v mirrored="FROM public.ecr.aws/docker/library/$pin AS base" \
  '$0 == line { $0 = mirrored } { print }' "$source" > "$recipe"
if [[ $(grep -Fxc -- "FROM public.ecr.aws/docker/library/$pin AS base" "$recipe") != 1 ]]; then
  printf '%s\n' 'Cannot use the CI mirror: Dockerfile was not rewritten as expected.' >&2
  exit 2
fi
# Only a rate limit on resolving the approved mirror manifest permits a
# fallback to the original Docker Official Image, pinned to the same digest.
# Compilation/test failures and all other registry errors remain failures.
if docker build "$@" -f "$recipe" "$context" 2>&1 | tee "$log"; then
  exit 0
else
  statuses=("${PIPESTATUS[@]}")
fi
if [[ "${statuses[0]}" == 0 || "${statuses[1]}" != 0 ]]; then
  exit 1
fi
mirror="public.ecr.aws/docker/library/$pin"
if grep -F -- "failed to resolve source metadata for $mirror:" "$log" |
  grep -F -- '429 Too Many Requests' >/dev/null; then
  echo "Approved mirror manifest rate-limited; retrying the original identical pinned Docker Official Image." >&2
  docker build "$@" -f "$source" "$context"
else
  exit "${statuses[0]}"
fi
