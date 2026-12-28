/** Fresh process startup after migration, on a private disposable fixture.
 * No external sources, no user database, no network other than loopback. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { setTimeout, clearTimeout } from "node:timers";
import { arch, platform, availableParallelism } from "node:os";
import process from "node:process";
import { localPreviewFixture } from "../../apps/server/test/local-preview-fixture.mjs";

const args = process.argv.slice(2);
if (
  args.length > 1 ||
  (args.length === 1 && args[0] !== "--heap-limit=192") ||
  process.env.ARRPILOT_SMOKE_PACKAGED_OAUTH
)
  throw Error("Run only against the fresh local benchmark fixture");
const heapLimit = args.length === 1 ? 192 : null;
const cleanup = [];
const fixture = await localPreviewFixture({ after: (fn) => cleanup.push(fn) });
const startSamples = [],
  probes = [],
  rss = [],
  hwm = [],
  readyStatuses = [];
const childCode = `
import process from 'node:process';
import {runLocalAdmin} from './apps/server/dist/cli/local-admin.js';
const control=new globalThis.AbortController();
const stop=()=>control.abort();
process.once("SIGTERM",stop);
try{process.exitCode=await runLocalAdmin(["source-setup-serve"],process.env,{isTerminal:true,isInputTerminal:true,stdout:line=>process.stdout.write(line),stderr:line=>process.stderr.write(line)},control.signal);}finally{process.off("SIGTERM",stop);}
`;
function stats(values) {
  const sorted = [...values].sort((a, b) => a - b),
    p = (x) =>
      Math.round(sorted[Math.max(0, Math.ceil(x * sorted.length) - 1)] * 100) /
      100;
  return { samples: values.length, p50Ms: p(0.5), p95Ms: p(0.95), maxMs: p(1) };
}
async function memory(pid) {
  if (process.platform !== "linux" || !Number.isSafeInteger(pid)) return null;
  try {
    const status = await readFile("/proc/" + pid + "/status", "utf8");
    const read = (field) => {
      const n = new RegExp("^" + field + ":\\s+(\\d+)\\s+kB$", "mu").exec(
        status,
      );
      return n ? Math.round((Number(n[1]) / 1024) * 100) / 100 : null;
    };
    return { rss: read("VmRSS"), hwm: read("VmHWM") };
  } catch {
    return null;
  }
}
try {
  for (let i = 0; i < 3; i++) {
    const started = performance.now();
    const child = spawn(
      process.execPath,
      [
        ...(heapLimit === null ? [] : ["--max-old-space-size=" + heapLimit]),
        "--input-type=module",
        "-e",
        childCode,
      ],
      {
        env: { ...fixture.env, PATH: process.env.PATH },
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    const reader = createInterface({ input: child.stdout });
    try {
      const [line] = await Promise.race([
        once(reader, "line", { signal: globalThis.AbortSignal.timeout(15000) }),
        once(child, "exit").then(() => {
          throw Error("Disposably configured preview exited before start");
        }),
      ]);
      assert.match(line, /^http:\/\/127\.0\.0\.1:\d+$/u);
      startSamples.push(performance.now() - started);
      const request = async (path) => {
        const begun = performance.now(),
          response = await globalThis.fetch(line + path, {
            signal: globalThis.AbortSignal.timeout(3000),
            redirect: "error",
          });
        await response.arrayBuffer();
        return { status: response.status, elapsed: performance.now() - begun };
      };
      for (let j = 0; j < 10; j++) {
        const result = await request("/health/live");
        assert.equal(result.status, 200);
        probes.push(result.elapsed);
      }
      const ready = await request("/health/ready");
      assert.ok([200, 503].includes(ready.status));
      readyStatuses.push(ready.status);
      const resident = await memory(child.pid);
      if (resident?.rss != null) rss.push(resident.rss);
      if (resident?.hwm != null) hwm.push(resident.hwm);
    } finally {
      reader.close();
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, "exit");
        child.kill("SIGTERM");
        const watchdog = setTimeout(() => child.kill("SIGKILL"), 3000);
        try {
          const [code] = await exited;
          assert.equal(code, 0);
        } finally {
          clearTimeout(watchdog);
        }
      }
    }
  }
  process.stdout.write(
    JSON.stringify(
      {
        format: "arrpilot-startup-benchmark-v1",
        basis:
          "migrated-disposable-private-preview-loopback-no-arr-no-migration-in-timer",
        environment: {
          platform: platform(),
          arch: arch(),
          node: process.version,
          availableParallelism: availableParallelism(),
        },
        startup: stats(startSamples),
        liveness: stats(probes),
        readyStatuses,
        processRssAfterProbesMiB: rss.length ? rss : null,
        processObservedHwmAfterProbesMiB: hwm.length ? hwm : null,
        exploratoryOldSpaceMiB: heapLimit,
        thresholds: "report-only-liveness-not-full-source-readiness",
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  for (const work of cleanup.reverse()) await work();
}
