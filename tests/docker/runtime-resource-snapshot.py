#!/usr/bin/env python3
"""Read only resource counters of the exact disposable private-kit container.

A cgroup high-water mark includes the test client(s) run inside the same
container. The main Node process high-water mark, when independently observed,
is separate. Missing or unsupported counters remain unknown.
"""
import argparse
import json
import re
import subprocess

PROJECT = re.compile(r"arrpilot-essai-[a-z0-9][a-z0-9-]{0,28}\Z")
IMAGE = re.compile(r"sha256:[a-f0-9]{64}\Z")
STAGES = ("setup", "mcp", "web")
INSPECT_FORMAT = (
    '{{.Name}}|{{.Image}}|{{index .Config.Labels "com.docker.compose.project"}}|'
    '{{.Config.User}}|{{.HostConfig.NetworkMode}}|{{.HostConfig.PidMode}}|{{.HostConfig.ReadonlyRootfs}}|'
    '{{.HostConfig.Privileged}}|{{.State.Running}}|{{.HostConfig.Memory}}|'
    '{{.HostConfig.MemorySwap}}|{{.HostConfig.NanoCpus}}'
)
COUNTERS = r'''
proc=$1
cgroup=$2
emit() {
  if [ -r "$2" ]; then
    IFS= read -r value < "$2" || true
    if [ -n "${value:-}" ]; then printf '%s=%s\n' "$1" "$value"; fi
  fi
}
# Only read mount-root cgroup counters when PID 1's cgroup is rooted
# in this namespace. A host cgroup namespace can expose broader counters.
if [ -r "$proc/1/cgroup" ] && awk -F: '$3!="/" {bad=1} END {exit (NR==0 || bad)}' "$proc/1/cgroup"; then
if [ -r "$cgroup/cgroup.controllers" ]; then
  printf 'cgroupVersion=2\n'
  emit cgroupCurrentBytes "$cgroup/memory.current"
  emit cgroupPeakBytes "$cgroup/memory.peak"
  emit cgroupLimitBytes "$cgroup/memory.max"
  if [ -r "$cgroup/cpu.max" ]; then
    read -r quota period < "$cgroup/cpu.max" || true
    printf 'cgroupCpuQuotaUs=%s\ncgroupCpuPeriodUs=%s\n' "${quota:-}" "${period:-}"
  fi
  if [ -r "$cgroup/memory.events" ]; then
    awk '$1=="oom_kill" {print "cgroupOomKills=" $2}' "$cgroup/memory.events"
  fi
elif [ -r "$cgroup/memory/memory.usage_in_bytes" ]; then
  printf 'cgroupVersion=1\n'
  emit cgroupCurrentBytes "$cgroup/memory/memory.usage_in_bytes"
  emit cgroupPeakBytes "$cgroup/memory/memory.max_usage_in_bytes"
  emit cgroupLimitBytes "$cgroup/memory/memory.limit_in_bytes"
  emit cgroupCpuQuotaUs "$cgroup/cpu/cpu.cfs_quota_us"
  emit cgroupCpuPeriodUs "$cgroup/cpu/cpu.cfs_period_us"
fi
fi
# Only in the verified private PID namespace: identify the single Node
# direct child of init by PPid, UID, and executable basename, not comm.
# Node 24 may name its main thread MainThread. Docker exec may also have
# a transient shell child. Never inspect argv, environment, paths outside
# the namespace, or emit a process identifier/executable path.
node_pid=""
ambiguous=0
seen=0
for status in "$proc"/[0-9]*/status; do
  [ -r "$status" ] || continue
  seen=$((seen + 1))
  if [ "$seen" -gt 128 ]; then ambiguous=1; break; fi
  pid=${status%/status}
  pid=${pid##*/}
  # Status only, with numeric PID 1 parent and exact nonroot runtime UID.
  if ! awk '$1=="PPid:" {parent=$2} $1=="Uid:" {uid=($2==10001 && $3==10001 && $4==10001 && $5==10001)} END {exit !(parent==1 && uid)}' "$status"; then
    continue
  fi
  exe=$(readlink "$proc/$pid/exe" 2>/dev/null) || { ambiguous=1; continue; }
  case "${exe##*/}" in
    node|nodejs)
      if [ -n "$node_pid" ]; then ambiguous=1; else node_pid=$pid; fi ;;
  esac
done
if [ "$ambiguous" -eq 0 ] && [ -n "$node_pid" ] && [ -r "$proc/$node_pid/status" ]; then
  before=$(readlink "$proc/$node_pid/exe" 2>/dev/null) || before=""
  case "${before##*/}" in
  node|nodejs)
    measured=$(awk '$1=="PPid:" {parent=$2} $1=="Uid:" {uid=($2==10001 && $3==10001 && $4==10001 && $5==10001)}
         $1=="VmRSS:" && $3=="kB" {rss=$2} $1=="VmHWM:" && $3=="kB" {hwm=$2}
         END {if(parent==1 && uid) {if(rss!="")print "nodeRssKiB=" rss; if(hwm!="")print "nodePeakKiB=" hwm}}' "$proc/$node_pid/status")
    after=$(readlink "$proc/$node_pid/exe" 2>/dev/null) || after=""
    if [ "$before" = "$after" ] && [ -n "$measured" ]; then printf '%s\n' "$measured"; fi ;;
  esac
fi
'''
COUNTER_KEYS = (
    "cgroupVersion", "cgroupCurrentBytes", "cgroupPeakBytes", "cgroupLimitBytes",
    "cgroupCpuQuotaUs", "cgroupCpuPeriodUs", "cgroupOomKills", "nodeRssKiB", "nodePeakKiB",
)


def numeric(value):
    if re.fullmatch(r"[0-9]{1,19}", value):
        n = int(value)
        if n <= 2**63 - 1:
            return n
    return None


def parse_counters(raw):
    result = {key: None for key in COUNTER_KEYS}
    if not isinstance(raw, str) or len(raw) > 4096:
        return result
    seen = set()
    for line in raw.splitlines():
        key, sep, value = line.partition("=")
        if not sep or key not in result:
            continue
        if key in seen:
            result[key] = None
            continue
        seen.add(key)
        result[key] = numeric(value)
    if result["cgroupVersion"] not in (1, 2):
        for key in COUNTER_KEYS:
            if key.startswith("cgroup"):
                result[key] = None
    # Linux v1 may use a large sentinel for unlimited. Don't report a
    # meaningless multi-exabyte limit; zero or 'max' are also not finite caps.
    limit = result["cgroupLimitBytes"]
    if limit is not None and (limit == 0 or limit >= 2**60):
        result["cgroupLimitBytes"] = None
    if result["cgroupCpuQuotaUs"] == 0:
        result["cgroupCpuQuotaUs"] = None
    if result["cgroupCpuPeriodUs"] == 0:
        result["cgroupCpuPeriodUs"] = None
    return result


def command(args):
    return subprocess.run(
        args, check=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        text=True, timeout=10,
    ).stdout.strip()


def snapshot(project, image, stage, run=command):
    report = {
        "format": "arrpilot-private-kit-resource-snapshot-v1",
        "stage": stage if stage in STAGES else None,
        "state": "unavailable",
        "basis": "disposable-packaged-container-cgroup-includes-in-container-test-client",
        "dockerMemoryBytes": None, "dockerMemorySwapBytes": None, "dockerNanoCpus": None,
        **{key: None for key in COUNTER_KEYS},
    }
    if not PROJECT.fullmatch(project) or not IMAGE.fullmatch(image) or stage not in STAGES:
        report["reason"] = "invalid-fixture-identity"
        return report
    container = project + "-private-web"
    try:
        # Only the exact fixture identity and resource configuration; never
        # inspect the entire object, environment, arguments or container logs.
        model = run(["docker", "inspect", "--format", INSPECT_FORMAT, container])
        fields = model.split("|")
        if len(fields) != 12 or fields[:9] != [
            "/" + container, image, project, "10001:10001", "host", "", "true", "false", "true",
        ]:
            report["reason"] = "fixture-identity-mismatch"
            return report
        for key, raw in zip(("dockerMemoryBytes", "dockerMemorySwapBytes", "dockerNanoCpus"), fields[9:]):
            value = numeric(raw)
            report[key] = value if value is not None and value > 0 else None
        raw = run(["docker", "exec", container, "sh", "-c", COUNTERS, "sh", "/proc", "/sys/fs/cgroup"])
    except (OSError, UnicodeError, subprocess.SubprocessError):
        report["reason"] = "counter-read-unavailable"
        return report
    report.update(parse_counters(raw))
    if any(report[field] is not None for field in ("cgroupCurrentBytes", "cgroupPeakBytes", "nodeRssKiB", "nodePeakKiB")):
        report["state"] = "observed"
    else:
        report["reason"] = "counters-not-reported"
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", required=True)
    parser.add_argument("--image", required=True)
    parser.add_argument("--stage", choices=STAGES, required=True)
    args = parser.parse_args()
    print(json.dumps(snapshot(args.project, args.image, args.stage), separators=(",", ":")))
