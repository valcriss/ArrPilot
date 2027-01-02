/** Actual installed production binary, from a disposable initialized fixture.
 * Migrations, password/TOTP setup and database copies happen outside the timer.
 * No external sources or real users. The test only uses loopback health. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
} from "node:fs/promises";
import { createServer } from "node:net";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { setTimeout, clearTimeout } from "node:timers";
import { fileURLToPath, URL } from "node:url";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import process from "node:process";
import { localPreviewFixture } from "../../apps/server/test/local-preview-fixture.mjs";
import {
  admitReferenceChild,
  referenceMemory,
} from "../../apps/server/test/reference-cgroup.mjs";
import { acquireStartupDatabase } from "../../packages/database/dist/index.mjs";

const args = process.argv.slice(2);
assert.ok(args.length === 0 || (args.length === 1 && args[0] === "--single"));
assert.equal(process.platform, "linux");
assert.ok(
  !process.env.ARRPILOT_SMOKE_PACKAGED_OAUTH,
  "Run only against a fresh synthetic startup fixture",
);
assert.ok(
  (process.geteuid?.() ?? 0) > 0,
  "Run the disposable fixture as a non-root user",
);
const count = args.length === 1 ? 1 : 3;
const cgroup = process.env.ARRPILOT_REFERENCE_CGROUP;
assert.ok(
  !cgroup || count === 1,
  "Each enforced startup repetition needs its own fresh cgroup",
);
const cleanup = [];
const seed = await localPreviewFixture(
  { after: (fn) => cleanup.push(fn) },
  { initializeSettings: true },
);
const root = await mkdtemp(join(tmpdir(), "arrpilot-reference-startup-"));
const executable = fileURLToPath(
  new URL("../../apps/server/dist/main.js", import.meta.url),
);
const samples = [];
async function assertPortFree() {
  const probe = createServer();
  try {
    probe.listen(8080, "127.0.0.1");
    await once(probe, "listening");
  } finally {
    if (probe.listening) await new Promise((resolve) => probe.close(resolve));
  }
}
function migrations(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(
      db
        .prepare("SELECT count(*) AS n FROM installation_settings WHERE id=1")
        .get().n,
      1,
    );
    return db
      .prepare(
        "SELECT migration_name,checksum,finished_at,rolled_back_at FROM _prisma_migrations ORDER BY migration_name",
      )
      .all();
  } finally {
    db.close();
  }
}
async function memory(pid) {
  const status = await readFile("/proc/" + pid + "/status", "utf8");
  const value = (field) => {
    const row = new RegExp("^" + field + ":\\s+(\\d+)\\s+kB$", "mu").exec(
      status,
    );
    assert.ok(row);
    return Math.round((Number(row[1]) / 1024) * 100) / 100;
  };
  return { rssMiB: value("VmRSS"), hwmMiB: value("VmHWM") };
}
const stats = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q) =>
    Math.round(sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] * 100) /
    100;
  return {
    samples: values.length,
    p50Ms: at(0.5),
    p95Ms: at(0.95),
    maxMs: at(1),
  };
};
try {
  seed.withDb((db) => db.exec("PRAGMA wal_checkpoint(TRUNCATE)"));
  const baseline = migrations(seed.file);
  assert.ok(
    baseline.length > 0 &&
      baseline.every((m) => m.finished_at && !m.rolled_back_at),
  );
  for (let i = 0; i < count; i++) {
    const run = join(root, "sample-" + i),
      data = join(run, "data"),
      backups = join(run, "backups"),
      file = join(data, "arrpilot.sqlite");
    await mkdir(run, { mode: 0o700 });
    await mkdir(data, { mode: 0o700 });
    await mkdir(backups, { mode: 0o700 });
    await copyFile(seed.file, file);
    await chmod(file, 0o600);
    const lease = await acquireStartupDatabase(file);
    assert.equal(lease.status, "verified");
    if (lease.status === "verified") await lease.release();
    assert.deepEqual(migrations(file), baseline);
    await assertPortFree();
    const env = {
      ...Object.fromEntries(
        Object.entries(process.env).filter(
          ([key]) => !key.startsWith("ARRPILOT_"),
        ),
      ),
      ARRPILOT_RUNTIME_MODE: "production",
      ARRPILOT_PUBLIC_URL: "https://arrpilot.example.com",
      ARRPILOT_PORT: "8080",
      ARRPILOT_BIND_IP: "127.0.0.1",
      ARRPILOT_TRUST_PROXY: "127.0.0.2",
      ARRPILOT_DATA_PATH: data,
      ARRPILOT_BACKUP_PATH: backups,
      ARRPILOT_ENCRYPTION_KEY_FILE: seed.env.ARRPILOT_ENCRYPTION_KEY_FILE,
      ARRPILOT_SESSION_SECRET: randomBytes(32).toString("hex"),
    };
    const child = spawn(
      "bash",
      [
        "-ec",
        'IFS= read -r gate; test "$gate" = reference-start; exec "$@"',
        "arrpilot-startup-admission",
        process.execPath,
        executable,
      ],
      { env, stdio: ["pipe", "ignore", "ignore"] },
    );
    const done = once(child, "exit");
    try {
      const limits = admitReferenceChild(cgroup, child.pid);
      const began = performance.now();
      child.stdin.end("reference-start\n");
      let live;
      while (
        performance.now() - began < 25000 &&
        child.exitCode === null &&
        child.signalCode === null
      ) {
        try {
          live = await globalThis.fetch("http://127.0.0.1:8080/health/live", {
            signal: globalThis.AbortSignal.timeout(300),
            redirect: "error",
            headers: { Connection: "close" },
          });
          if (live.status === 200) break;
        } catch {
          /* Only the local disposable process is checked. */
        }
        await sleep(50);
      }
      assert.equal(
        live?.status,
        200,
        "installed production process did not become live",
      );
      assert.equal((await live.json()).status, "ok");
      const startupMs = performance.now() - began;
      assert.equal(child.exitCode, null);
      const competing = await acquireStartupDatabase(file);
      if (competing.status === "verified") {
        await competing.release();
        assert.fail("live process did not hold the installed database lease");
      }
      const snapshot = await memory(child.pid);
      const request = async (path, headers = {}) =>
        globalThis.fetch("http://127.0.0.1:8080" + path, {
          headers: { Connection: "close", ...headers },
          signal: globalThis.AbortSignal.timeout(2000),
          redirect: "error",
        });
      const ready = await request("/health/ready");
      assert.equal(
        ready.status,
        503,
        "unqualified readiness must remain unavailable",
      );
      assert.equal(
        (
          await request("/login", {
            "X-Forwarded-Proto": "https",
            "X-Forwarded-For": "203.0.113.11",
          })
        ).status,
        403,
      );
      assert.equal((await request("/mcp")).status, 403);
      const reference = referenceMemory(cgroup);
      samples.push({
        sample: i + 1,
        startupMs: Math.round(startupMs * 100) / 100,
        ...snapshot,
        readyStatus: ready.status,
        limits,
        reference,
      });
      child.kill("SIGTERM");
      const watchdog = setTimeout(() => child.kill("SIGKILL"), 3000);
      try {
        assert.deepEqual(await done, [0, null]);
      } finally {
        clearTimeout(watchdog);
      }
      assert.deepEqual(
        migrations(file),
        baseline,
        "startup may not apply migrations in the timed sample",
      );
      const released = await acquireStartupDatabase(file);
      assert.equal(released.status, "verified");
      if (released.status === "verified") await released.release();
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
        await done;
      }
    }
  }
  process.stdout.write(
    JSON.stringify(
      {
        format: "arrpilot-installed-startup-benchmark-v1",
        basis:
          "actual compiled production binary, migrated disposable settings and admin MFA, no Arr/MCP/real account, migration outside timer",
        node: process.version,
        binary: basename(executable),
        noMigrationVerified: true,
        readyQualification: "not-assessed-503",
        limitsVerified: samples.every((s) => s.limits.enforced === true),
        startup: stats(samples.map((s) => s.startupMs)),
        targetMs: 15000,
        samples,
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  await rm(root, { recursive: true, force: true });
  for (const fn of cleanup.reverse()) await fn();
}
