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
    '{{.Config.User}}|{{.HostConfig.NetworkMode}}|{{.HostConfig.ReadonlyRootfs}}|'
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
# The packaged operator uses Docker init (PID 1), with a single main
# Node child. Do not guess if the topology differs; don't read cmdline/env.
if [ -r "$proc/1/task/1/children" ]; then
  children=$(cat "$proc/1/task/1/children")
  set -- $children
  if [ "$#" -eq 1 ] && [ -r "$proc/$1/comm" ] && [ -r "$proc/$1/status" ]; then
    if [ "$(cat "$proc/$1/comm")" = node ]; then
      awk '$1=="VmRSS:" && $3=="kB" {print "nodeRssKiB=" $2}
           $1=="VmHWM:" && $3=="kB" {print "nodePeakKiB=" $2}' "$proc/$1/status"
    fi
  fi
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
        if len(fields) != 11 or fields[:8] != [
            "/" + container, image, project, "10001:10001", "host", "true", "false", "true",
        ]:
            report["reason"] = "fixture-identity-mismatch"
            return report
        for key, raw in zip(("dockerMemoryBytes", "dockerMemorySwapBytes", "dockerNanoCpus"), fields[8:]):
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
