#!/usr/bin/env bash
# Invoked only by the explicitly dispatched candidate workflow after both native lanes.
# Never rebuild, never promote a numeric version or latest, never overwrite a different tag.
set -euo pipefail
umask 077
revision=${1:?full commit}
root=${2:?downloaded candidate artifacts}
out=${3:?new output directory}
run=${GITHUB_RUN_ID:?}
attempt=${GITHUB_RUN_ATTEMPT:?}
[[ "$revision" =~ ^[0-9a-f]{40}$ && "$revision" == "$(git rev-parse HEAD)" && "$run" =~ ^[1-9][0-9]*$ ]]
[[ ! -e "$out" ]]
mkdir "$out"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
tag="sha-$revision-run-$run"
runtime_repo=ghcr.io/valcriss/arrpilot-candidate
init_repo=ghcr.io/valcriss/arrpilot-initializer-candidate
for arch in amd64 arm64; do
  python3 docker/recette/candidate-evidence.py choose "$root" "$revision" "$run" "$attempt" "$arch" >"$scratch/$arch.json"
  directory=$(jq -er .directory "$scratch/$arch.json")
  gzip -dc "$directory/images.tar.gz" | docker load
  for role in runtime initializer; do
    if [[ "$role" == runtime ]]; then local_ref="arrpilot-local:candidate-runtime-$arch"; config=runtimeConfig; expected=server
    else local_ref="arrpilot-local:candidate-init-$arch"; config=initializerConfig; expected=initializer; fi
    id=$(jq -er ".$config" "$scratch/$arch.json")
    docker image inspect --format '{{json .}}' "$local_ref" | jq -e --arg rev "$revision" --arg arch "$arch" --arg role "$expected" --arg id "$id" '
      .Id==$id and .Os=="linux" and .Architecture==$arch and .Config.User=="10001:10001"
      and .Config.Labels["org.opencontainers.image.revision"]==$rev
      and .Config.Labels["org.opencontainers.image.source"]=="https://github.com/valcriss/ArrPilot"
      and .Config.Labels["org.arrpilot.kit.role"]==$role' >/dev/null
  done
done
# Both lanes, hashes, role, architecture and saved config IDs are now verified.
# Do not interpret an authentication or connectivity failure as absence.
remote_exists() {
  local ref=$1 output=$2
  if docker buildx imagetools inspect --raw "$ref" >"$output" 2>"$scratch/inspect-error"; then
    return 0
  fi
  if grep -Eiq 'manifest unknown|name unknown|not found|404' "$scratch/inspect-error" &&
      ! grep -Eiq 'unauthorized|denied|forbidden|429|timeout|certificate' "$scratch/inspect-error"; then
    return 1
  fi
  echo "Registry lookup failed; refusing to publish or overwrite." >&2
  cat "$scratch/inspect-error" >&2
  exit 2
}
remote_digest() {
  local value
  value=$(docker buildx imagetools inspect --format '{{json .Manifest}}' "$1" | jq -er .digest)
  [[ "$value" =~ ^sha256:[0-9a-f]{64}$ ]]
  printf '%s\n' "$value"
}
for arch in amd64 arm64; do
  for role in runtime initializer; do
    if [[ "$role" == runtime ]]; then repo=$runtime_repo; local_ref="arrpilot-local:candidate-runtime-$arch"; config=runtimeConfig
    else repo=$init_repo; local_ref="arrpilot-local:candidate-init-$arch"; config=initializerConfig; fi
    ref="$repo:$tag-$arch"
    id=$(jq -er ".$config" "$scratch/$arch.json")
    manifest="$scratch/$role-$arch-manifest.json"
    if ! remote_exists "$ref" "$manifest"; then
      docker tag "$local_ref" "$ref"
      [[ "$(docker image inspect --format '{{.Id}}' "$ref")" == "$id" ]]
      # GHCR can fail partway through transferring blobs. Retry only the
      # observed registry error, against the same tested local image and tag.
      # Recheck the tag before each write (a failed push may have committed it).
      for retry in 1 2 3 4; do
        if remote_exists "$ref" "$manifest"; then
          break
        fi
        if docker push "$ref" >"$scratch/push.log" 2>&1; then
          cat "$scratch/push.log"
          break
        fi
        cat "$scratch/push.log" >&2
        if ! grep -Eq '^unknown blob[[:space:]]*$' "$scratch/push.log" ||
            grep -Eiq 'unauthorized|denied|forbidden|429|timeout|certificate' "$scratch/push.log"; then
          exit 1
        fi
        # A partial upload is not evidence that a manifest exists.
        if remote_exists "$ref" "$manifest"; then
          break
        fi
        if [[ "$retry" == 4 ]]; then
          echo "Registry blob upload failed after four attempts; refusing publication." >&2
          exit 1
        fi
        echo "Registry reported unknown blob; retrying the same candidate image." >&2
        sleep "$((2 ** retry))"
      done
      remote_exists "$ref" "$manifest"
    fi
    # Reuse an existing tag only when its registry manifest binds the tested ID.
    python3 docker/recette/candidate-evidence.py manifest "$manifest" "$id"
    digest=$(remote_digest "$ref")
    docker buildx imagetools inspect --raw "$repo@$digest" >"$scratch/by-digest.json"
    python3 docker/recette/candidate-evidence.py manifest "$scratch/by-digest.json" "$id"
    printf '%s\n' "$digest" >"$scratch/$role-$arch-digest"
  done
done
for role in runtime initializer; do
  if [[ "$role" == runtime ]]; then repo=$runtime_repo; else repo=$init_repo; fi
  a=$(cat "$scratch/$role-amd64-digest")
  b=$(cat "$scratch/$role-arm64-digest")
  ref="$repo:$tag"
  manifest="$scratch/$role-index.json"
  if ! remote_exists "$ref" "$manifest"; then
    docker buildx imagetools create --tag "$ref" "$repo@$a" "$repo@$b"
    remote_exists "$ref" "$manifest"
  fi
  # The index must contain exactly the tested native digests, no surprise lanes.
  python3 docker/recette/candidate-evidence.py index "$manifest" "$a" "$b"
  digest=$(remote_digest "$ref")
  docker buildx imagetools inspect --raw "$repo@$digest" >"$scratch/by-digest.json"
  python3 docker/recette/candidate-evidence.py index "$scratch/by-digest.json" "$a" "$b"
  printf '%s\n' "$digest" >"$scratch/$role-index-digest"
done
runtime_digest=$(cat "$scratch/runtime-index-digest")
initializer_digest=$(cat "$scratch/initializer-index-digest")
jq -n --arg revision "$revision" --arg run "$run" --arg tag "$tag" --arg attempt "$attempt" \
  --arg runtime "$runtime_digest" --arg initializer "$initializer_digest" \
  --arg runtimeAmd64 "$(cat "$scratch/runtime-amd64-digest")" \
  --arg runtimeArm64 "$(cat "$scratch/runtime-arm64-digest")" \
  --arg initializerAmd64 "$(cat "$scratch/initializer-amd64-digest")" \
  --arg initializerArm64 "$(cat "$scratch/initializer-arm64-digest")" \
  --slurpfile amd64 "$scratch/amd64.json" --slurpfile arm64 "$scratch/arm64.json" \
  '{schema:1,revision:$revision,runId:$run,publicationAttempt:$attempt,tag:$tag,runtimeDigest:$runtime,initializerDigest:$initializer,
    runtimeNative:{amd64:$runtimeAmd64,arm64:$runtimeArm64},initializerNative:{amd64:$initializerAmd64,arm64:$initializerArm64},
    tested:{amd64:($amd64[0]|del(.directory)),arm64:($arm64[0]|del(.directory))},status:"candidate-published-verification-pending",releaseReady:false}' > "$out/candidate.json"
printf 'runtime_digest=%s\ninitializer_digest=%s\n' "$runtime_digest" "$initializer_digest"
