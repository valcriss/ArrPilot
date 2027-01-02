/** Test-only reference limit verification; never changes the production host
 * hierarchy. The CI wrapper owns the exact ephemeral cgroup and its cleanup. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import process from "node:process";
const root = "/sys/fs/cgroup/";
const maxMemory = 512 * 1024 * 1024;
const groupPattern =
  /^\/sys\/fs\/cgroup\/arrpilot-reference-[a-zA-Z0-9-]{1,80}$/u;
export function referenceLimits(path) {
  if (!path) return { enforced: false, reason: "no-reference-cgroup" };
  assert.match(path, groupPattern);
  const read = (file) => readFileSync(path + "/" + file, "utf8").trim();
  assert.equal(read("memory.max"), String(maxMemory));
  const [quota, period] = read("cpu.max").split(" ").map(Number);
  assert.ok(
    Number.isInteger(quota) && Number.isInteger(period) && quota === period * 2,
  );
  assert.equal(read("memory.swap.max"), "0");
  return {
    enforced: true,
    cpuQuota: 2,
    memoryMaxBytes: maxMemory,
    swapMaxBytes: 0,
  };
}
export function admitReferenceChild(path, pid) {
  const limits = referenceLimits(path);
  if (!limits.enforced) return limits;
  assert.equal(
    process.env.CI,
    "true",
    "privileged reference admission only runs in the isolated CI wrapper",
  );
  assert.ok(Number.isSafeInteger(pid) && pid > 1);
  // Only the just-spawned, IPC-gated synthetic listener is moved. The
  // parent/load driver and synthetic upstream fixture stay outside.
  const result = spawnSync("sudo", ["-n", "tee", path + "/cgroup.procs"], {
    input: String(pid) + "\n",
    encoding: "utf8",
    timeout: 5000,
    stdio: ["pipe", "ignore", "pipe"],
  });
  assert.equal(
    result.status,
    0,
    "could not place synthetic listener in the reference cgroup",
  );
  const actual = readFileSync("/proc/" + pid + "/cgroup", "utf8");
  assert.ok(actual.split("\n").includes("0::/" + path.slice(root.length)));
  return limits;
}
export function referenceMemory(path) {
  if (!path) return null;
  referenceLimits(path);
  const read = (file) => readFileSync(path + "/" + file, "utf8").trim();
  const number = (file) => {
    const value = Number(read(file));
    assert.ok(Number.isSafeInteger(value) && value >= 0);
    return value;
  };
  const events = Object.fromEntries(
    read("memory.events")
      .split("\n")
      .map((line) => {
        const [key, value] = line.split(" ");
        return [key, Number(value)];
      }),
  );
  assert.equal(
    events.oom_kill,
    0,
    "synthetic listener was killed for memory pressure",
  );
  return {
    currentBytes: number("memory.current"),
    peakBytes: number("memory.peak"),
    events,
  };
}
