/** Report-only exploratory V8 heap qualification of actual compiled local
 * Web/OAuth/TLS, SQLite scheduler/recovery and bounded library test entrypoints.
 * This is not a Docker cgroup or deployed application benchmark. The synthetic
 * test fixtures and their clients live in the measured test process.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { availableParallelism, arch, platform } from "node:os";
import { performance } from "node:perf_hooks";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import {
  setInterval,
  clearInterval,
  setTimeout,
  clearTimeout,
} from "node:timers";
import process from "node:process";

const root = fileURLToPath(new URL("../../", import.meta.url));
const options = process.argv.slice(2);
assert.ok(options.length <= 1, "Use --heap-limit=192 or --heap-limit=default");
const heap = options[0] ?? "--heap-limit=192";
assert.ok(
  ["--heap-limit=192", "--heap-limit=default"].includes(heap),
  "Unsupported exploratory heap profile",
);
const limited = heap === "--heap-limit=192";
// No inherited application configuration, credentials or Docker selectors.
const allowedEnv =
  /^(PATH|HOME|TMPDIR|TEMP|TMP|LANG|LC_[A-Z_]+|TZ|XDG_(?:DATA|CACHE|STATE)_HOME)$/u;
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => allowedEnv.test(key)),
);
if (limited) env.NODE_OPTIONS = "--max-old-space-size=192";
env.NO_COLOR = "1";
const scenarios = [
  {
    name: "web-2fa-oauth-sdk",
    file: "test/local-private-oauth-sdk.test.mjs",
    pattern: "verified Web 2FA binds separate source approvals",
    pass: 1,
    timeoutMs: 300_000,
  },
  {
    name: "sqlite-web-consent-https",
    file: "test/local-private-oauth-sdk.test.mjs",
    pattern: "real SQLite Web consent controls the same private MCP catalogue",
    pass: 1,
    timeoutMs: 300_000,
  },
  {
    name: "scheduler-sqlite-recovery",
    file: "test/monitoring-automation-worker.test.mjs",
    pass: 6,
    timeoutMs: 240_000,
  },
  {
    name: "library-scale-and-export-sdk",
    file: "test/private-library-scale-sdk.test.mjs",
    pass: 1,
    timeoutMs: 90_000,
  },
  {
    name: "pinned-tls-boundaries",
    file: "test/arr-tls-channel.test.mjs",
    pass: 4,
    timeoutMs: 240_000,
  },
];
const kibToMib = (n) =>
  n === null ? null : Math.round((n / 1024) * 100) / 100;
function summary(output) {
  const read = (key) => {
    const line = new RegExp("^# " + key + " ([0-9]+)$", "mu").exec(output);
    return line ? Number(line[1]) : null;
  };
  return Object.fromEntries(
    ["tests", "pass", "fail", "cancelled", "skipped", "todo"].map((key) => [
      key,
      read(key),
    ]),
  );
}
async function memory(pid) {
  if (process.platform !== "linux" || !Number.isSafeInteger(pid)) return null;
  try {
    const status = await readFile("/proc/" + pid + "/status", "utf8");
    const number = (field) => {
      const value = new RegExp("^" + field + ":\\s+([0-9]+)\\s+kB$", "mu").exec(
        status,
      );
      return value ? Number(value[1]) : null;
    };
    return { rss: number("VmRSS"), hwm: number("VmHWM") };
  } catch {
    return null;
  }
}
async function run(scenario) {
  const args = [
    "--test",
    "--test-isolation=none",
    "--test-concurrency=1",
    "--test-reporter=tap",
    ...(scenario.pattern ? ["--test-name-pattern", scenario.pattern] : []),
    scenario.file,
  ];
  const start = performance.now();
  const ownGroup = process.platform === "linux";
  const child = spawn(process.execPath, args, {
    cwd: join(root, "apps/server"),
    env,
    detached: ownGroup,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const terminate = (signal) => {
    // The test starts only its own disposable process group. On a
    // timeout, terminate its fixture children too, not unrelated processes.
    try {
      if (ownGroup && Number.isSafeInteger(child.pid) && child.pid > 1)
        process.kill(-child.pid, signal);
      else child.kill(signal);
    } catch (error) {
      if (error?.code !== "ESRCH") throw error;
    }
  };
  let output = "",
    peakRss = null,
    peakHwm = null,
    lastRss = null,
    samples = 0,
    sampling = false,
    timedOut = false,
    kill;
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    output = (output + chunk).slice(-131072);
  });
  // Do not export test-specific logs or fixture values in the aggregate report.
  child.stderr.resume();
  async function sample() {
    if (sampling) return;
    sampling = true;
    try {
      const data = await memory(child.pid);
      if (!data) return;
      samples++;
      if (data.rss !== null) {
        lastRss = data.rss;
        peakRss = Math.max(peakRss ?? 0, data.rss);
      }
      if (data.hwm !== null) peakHwm = Math.max(peakHwm ?? 0, data.hwm);
    } finally {
      sampling = false;
    }
  }
  const timer = setInterval(() => void sample(), 25);
  timer.unref();
  const timeout = setTimeout(() => {
    timedOut = true;
    terminate("SIGTERM");
    kill = setTimeout(() => terminate("SIGKILL"), 3000);
    kill.unref();
  }, scenario.timeoutMs);
  timeout.unref();
  try {
    await sample();
    const [code, signal] = await once(child, "close");
    const counts = summary(output);
    const success =
      !timedOut &&
      code === 0 &&
      signal === null &&
      counts.pass === scenario.pass &&
      counts.fail === 0 &&
      counts.cancelled === 0;
    return {
      scenario: scenario.name,
      success,
      timedOut,
      exitCode: code,
      elapsedMs: Math.round(performance.now() - start),
      counts,
      memorySamples: samples,
      peakObservedRssMiB: kibToMib(peakRss),
      peakObservedHwmMiB: kibToMib(peakHwm),
      lastObservedRssMiB: kibToMib(lastRss),
    };
  } finally {
    clearInterval(timer);
    clearTimeout(timeout);
    if (kill) clearTimeout(kill);
  }
}
const results = [];
for (const scenario of scenarios) {
  const result = await run(scenario);
  results.push(result);
  process.stderr.write(
    JSON.stringify({
      scenario: result.scenario,
      success: result.success,
      elapsedMs: result.elapsedMs,
    }) + "\n",
  );
}
process.stdout.write(
  JSON.stringify(
    {
      format: "arrpilot-local-heap-qualification-v1",
      basis:
        "compiled-local-auth-sdk-sqlite-test-process-fixtures-no-native-docker",
      environment: {
        node: process.version,
        platform: platform(),
        arch: arch(),
        cpus: availableParallelism(),
      },
      requestedOldSpaceMiB: limited ? 192 : null,
      memoryBasis:
        "sampled Linux test-process RSS and observed VmHWM; includes same-process fixtures/clients, excludes subprocesses; not deployed runtime RSS",
      results,
      acceptance: "report-only, no production heap default changed",
    },
    null,
    2,
  ) + "\n",
);
if (results.some((result) => !result.success)) process.exitCode = 1;
