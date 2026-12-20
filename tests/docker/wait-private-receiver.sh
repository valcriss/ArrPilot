#!/usr/bin/env bash
# Source only in the isolated native transfer rehearsal.
wait_for_private_receiver() {
  local socket=$1 expected=$2 producer=$3
  local attempts=${4:-40} delay=${5:-1}
  local attempt root
  if [[ "$socket" != unix:///* || -z "$expected" || -z "$producer" || "$expected" == "$producer" ]]; then
    echo "Receiver isolation check failed: expected a separate Unix socket and data root." >&2
    return 1
  fi
  for ((attempt=0; attempt<attempts; attempt++)); do
    # Some Docker versions can print an empty field with a successful CLI
    # exit before the server provides its info. An empty field never admits
    # the receiver; a concrete wrong root still stops the rehearsal at once.
    if root=$(timeout 2 docker --host "$socket" info --format '{{.DockerRootDir}}' 2>/dev/null) && [[ -n "$root" ]]; then
      if [[ "$root" != "$expected" || "$root" == "$producer" ]]; then
        echo "Receiver isolation check failed: Docker answered from an unexpected data root." >&2
        return 1
      fi
      return 0
    fi
    if (( attempt + 1 < attempts )); then sleep "$delay"; fi
  done
  echo "Receiver engine did not provide its data root on the private socket within $attempts attempts." >&2
  return 1
}
