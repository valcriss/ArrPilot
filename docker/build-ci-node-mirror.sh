#!/usr/bin/env bash
# CI-only transport for the exact Docker Official Image allowed here.
set -euo pipefail

(( $# > 0 )) || exit 2
context=$1
shift
source="$context/Dockerfile"
pin='node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530'
if [[ $(grep -Fxc -- "FROM $pin AS base" "$source") != 1 ]]; then
  printf '%s\n' 'Cannot use the CI mirror: the approved base image pin does not match exactly once.' >&2
  exit 2
fi
recipe=$(mktemp)
trap 'rm -f -- "$recipe"' EXIT
# The official Docker namespace at ECR serves the identical digest.
awk -v line="FROM $pin AS base" -v mirrored="FROM public.ecr.aws/docker/library/$pin AS base" \
  '$0 == line { $0 = mirrored } { print }' "$source" > "$recipe"
if [[ $(grep -Fxc -- "FROM public.ecr.aws/docker/library/$pin AS base" "$recipe") != 1 ]]; then
  printf '%s\n' 'Cannot use the CI mirror: Dockerfile was not rewritten as expected.' >&2
  exit 2
fi
docker build "$@" -f "$recipe" "$context"
