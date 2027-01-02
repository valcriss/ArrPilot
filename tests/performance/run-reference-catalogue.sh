#!/usr/bin/env bash
# Qualification runner only. Never moves the load driver or touches a running
# ArrPilot installation; the only admission target is its newly forked child.
set -euo pipefail
umask 077
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
out=${1:?Supply an output directory}
mkdir -p "$out"
out=$(realpath "$out")
if [[ "${ARRPILOT_REFERENCE_CGROUP_REQUIRED:-0}" == 1 ]]; then
  [[ "${CI:-}" == true ]] || { echo "Reference cgroup admission is CI-only." >&2; exit 1; }
  test -f /sys/fs/cgroup/cgroup.controllers
  grep -qw cpu /sys/fs/cgroup/cgroup.controllers
  grep -qw memory /sys/fs/cgroup/cgroup.controllers
fi
# Independent listener process and kernel accounting group per sample: no reused
# V8 or memory.peak high-water mark, or inherited cache state between samples.
run_one() (
  local suffix=$1 target=$2
  shift 2
  unset ARRPILOT_REFERENCE_CGROUP
  if [[ "${ARRPILOT_REFERENCE_CGROUP_REQUIRED:-0}" == 1 ]]; then
    group="/sys/fs/cgroup/arrpilot-reference-${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}-$$-$suffix"
    [[ "$group" =~ ^/sys/fs/cgroup/arrpilot-reference-[a-zA-Z0-9-]{1,80}$ ]]
    # The script uses umask 077 for private result files. Give only
    # traversal on the root-owned ephemeral group to the unprivileged
    # driver, even under that umask. Do not grant writes/delegation.
    sudo -n mkdir -m 0711 "$group"
    trap 'sudo -n rmdir "$group"' EXIT
    printf '%s\n' '200000 100000' | sudo -n tee "$group/cpu.max" >/dev/null
    printf '%s\n' '536870912' | sudo -n tee "$group/memory.max" >/dev/null
    printf '%s\n' '0' | sudo -n tee "$group/memory.swap.max" >/dev/null
    # Fail before spawning any listener unless the unprivileged driver
    # can read the exact kernel controls and accounting files. No sudo
    # fallback, cap weakening or broad permission changes.
    for control in cpu.max memory.max memory.swap.max memory.current memory.peak memory.events; do
      test -r "$group/$control" || { echo "Reference cgroup is not readable: $control" >&2; exit 1; }
    done
    export ARRPILOT_REFERENCE_CGROUP="$group"
  fi
  temp=$(mktemp "$out/.reference-XXXXXX")
  if ! node "$@" > "$temp"; then
    rm -f "$temp"
    exit 1
  fi
  mv -n "$temp" "$target"
  test ! -f "$temp"
)
for count in 5000 10000; do
  modes=(fresh warmed-cache)
  [[ "$count" != 5000 ]] || modes+=(mixed-fresh)
  for mode in "${modes[@]}"; do
    for repetition in 1 2 3; do
      suffix="$count-$mode-$repetition"
      run_one "$suffix" "$out/reference-movie-$suffix.json" "$root/apps/server/test/private-catalogue-pressure-benchmark.mjs" "--reference=$count:$mode"
    done
  done
done
# Actual installed production binary, migrated disposable settings and admin
# outside the timer; no Arr source or MCP configured. Each child is measured
# under a fresh cap with the same admission boundary as the catalogue runner.
for repetition in 1 2 3; do
  run_one "startup-$repetition" "$out/reference-startup-$repetition.json" "$root/tests/performance/installed-startup-benchmark.mjs" --single
done
node "$root/tests/performance/summarize-reference-catalogue.mjs" "$out" > "$out/reference-summary.json"
