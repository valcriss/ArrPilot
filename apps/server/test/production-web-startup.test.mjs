import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmod, copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { URL } from "node:url";
import { test } from "node:test";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { localPreviewFixture } from "./local-preview-fixture.mjs";
import { acquireStartupDatabase } from "@arrpilot/database";

const supported =
  process.platform === "linux" && (process.geteuid?.() ?? 0) > 0;
const executable = new URL("../dist/main.js", import.meta.url);
const delay = (ms) =>
  new Promise((resolve) => globalThis.setTimeout(resolve, ms));
function launch(env) {
  // Inherit only the normal system environment, never a fixture/production
  // ARRPILOT declaration from the outer runner.
  const child = spawn(process.execPath, [executable.pathname], {
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(
          ([key]) => !key.startsWith("ARRPILOT_"),
        ),
      ),
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (part) => {
      if (output.length < 4096) output += part.toString();
    });
  return { child, done: once(child, "exit"), output: () => output };
}

test(
  "explicit production startup uses installation lease and loopback health without exposing a ready MCP service",
  { skip: !supported, timeout: 30_000 },
  async (t) => {
    const seed = await localPreviewFixture(t, { initializeSettings: true });
    const root = await mkdtemp(join(tmpdir(), "arrpilot-startup-admission-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const data = join(root, "data"),
      backups = join(root, "backups"),
      file = join(data, "arrpilot.sqlite");
    await mkdir(data, { mode: 0o700 });
    await mkdir(backups, { mode: 0o700 });
    seed.withDb((db) => db.exec("PRAGMA wal_checkpoint(TRUNCATE)"));
    await copyFile(seed.file, file);
    await chmod(file, 0o600);
    const db = new DatabaseSync(file);
    try {
      assert.equal(
        db
          .prepare("SELECT 1 AS present FROM installation_settings WHERE id=1")
          .get()?.present,
        1,
        "actual first-run must create preferences",
      );
    } finally {
      db.close();
    }
    const env = {
      ARRPILOT_RUNTIME_MODE: "production",
      ARRPILOT_PUBLIC_URL: "https://arrpilot.example.com",
      ARRPILOT_PORT: "8080",
      ARRPILOT_BIND_IP: "127.0.0.1",
      ARRPILOT_TRUST_PROXY: "127.0.0.2",
      ARRPILOT_DATA_PATH: data,
      ARRPILOT_BACKUP_PATH: backups,
      ARRPILOT_ENCRYPTION_KEY_FILE: seed.env.ARRPILOT_ENCRYPTION_KEY_FILE,
      ARRPILOT_SESSION_SECRET: "cd".repeat(32),
    };
    const unknown = launch({ ...env, ARRPILOT_RUNTIME_MODE: "unknown" });
    assert.deepEqual(await unknown.done, [1, null]);
    assert.match(unknown.output(), /unknown runtime mode/u);
    const rejected = launch({
      ...env,
      ARRPILOT_PUBLIC_URL: "http://arrpilot.example.com",
    });
    assert.deepEqual(await rejected.done, [1, null]);
    assert.match(rejected.output(), /production startup blocked/u);
    assert.ok(!rejected.output().includes(env.ARRPILOT_SESSION_SECRET));
    const active = launch(env);
    t.after(async () => {
      if (active.child.exitCode === null) {
        active.child.kill("SIGKILL");
        await active.done;
      }
    });
    let live;
    for (let n = 0; n < 40; n++) {
      if (active.child.exitCode !== null) break;
      try {
        live = await globalThis.fetch("http://127.0.0.1:8080/health/live", {
          signal: globalThis.AbortSignal.timeout(500),
        });
        if (live.status === 200) break;
      } catch {
        /* Await local startup, not arbitrary remote services. */
      }
      await delay(150);
    }
    assert.equal(live?.status, 200, active.output());
    assert.equal((await live.json()).status, "ok");
    assert.equal(
      (await globalThis.fetch("http://127.0.0.1:8080/health/ready")).status,
      503,
    );
    assert.equal(
      (
        await globalThis.fetch("http://127.0.0.1:8080/login", {
          headers: {
            "X-Forwarded-Proto": "https",
            "X-Forwarded-For": "203.0.113.11",
          },
        })
      ).status,
      403,
    );
    assert.equal(
      (await globalThis.fetch("http://127.0.0.1:8080/mcp")).status,
      403,
    );
    const second = launch(env);
    assert.deepEqual(await second.done, [1, null]);
    assert.match(second.output(), /production startup blocked/u);
    active.child.kill("SIGTERM");
    assert.deepEqual(await active.done, [0, null]);
    const released = await acquireStartupDatabase(file);
    assert.equal(released.status, "verified");
    if (released.status === "verified") await released.release();
  },
);
