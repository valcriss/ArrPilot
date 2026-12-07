import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import process from "node:process";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, URL } from "node:url";
import { withDatabaseMaintenance } from "../../../packages/database/src/maintenance-lock.mjs";
import { applyMigrations } from "../../../packages/database/test/prisma-fixture.mjs";
import { buildApp } from "../dist/app.js";

const loopback = "127.0.0.1";
const entrypoint = fileURLToPath(new URL("../dist/main.js", import.meta.url));

async function listen() {
  const listener = createServer().listen(0, loopback);
  await once(listener, "listening");
  return listener;
}

async function ephemeralPort() {
  const listener = await listen();
  const { port } = listener.address();
  listener.close();
  await once(listener, "close");
  return port;
}

function launch(databaseFile, port) {
  const child = spawn(process.execPath, [entrypoint], {
    env: {
      ...process.env,
      ARRPILOT_DATABASE_FILE: databaseFile,
      ARRPILOT_PORT: String(port),
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  const exited = once(child, "close");
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk) => {
    stderr += chunk;
  });
  return {
    child,
    exited,
    get stderr() {
      return stderr;
    },
  };
}

async function probes(server, port) {
  const origin = "http://" + loopback + ":" + port;
  let live;
  for (let attempt = 0; attempt < 100; attempt++) {
    assert.equal(server.child.exitCode, null, server.stderr);
    try {
      live = await globalThis.fetch(origin + "/health/live", {
        signal: globalThis.AbortSignal.timeout(250),
      });
      break;
    } catch {
      await delay(50);
    }
  }
  assert.equal(live?.status, 200);
  assert.deepEqual(await live.json(), { status: "ok" });
  const ready = await globalThis.fetch(origin + "/health/ready", {
    signal: globalThis.AbortSignal.timeout(1000),
  });
  assert.equal(ready.status, 503);
  assert.deepEqual(await ready.json(), { status: "not_ready" });
}

test(
  "a compiled server excludes maintenance until it shuts down",
  { skip: process.platform === "win32", timeout: 35000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "arrpilot-server-lease-"));
    const file = join(dir, "fixture.sqlite");
    const marker = "fixture.sqlite.arrpilot-maintenance.lock";
    const servers = [];
    t.after(async () => {
      for (const server of servers) {
        if (
          server.child.exitCode === null &&
          server.child.signalCode === null
        ) {
          server.child.kill("SIGKILL");
        }
        await server.exited;
      }
      await rm(dir, { recursive: true, force: true });
    });

    applyMigrations(file);

    const firstPort = await ephemeralPort();
    const first = launch(file, firstPort);
    servers.push(first);
    await probes(first, firstPort);
    assert.ok((await readdir(dir)).includes(marker));
    await assert.rejects(
      withDatabaseMaintenance(file, () => {}),
      {
        code: "DATABASE_MAINTENANCE_LOCKED",
      },
    );

    const conflictPort = await ephemeralPort();
    const conflict = launch(file, conflictPort);
    servers.push(conflict);
    await probes(conflict, conflictPort);
    conflict.child.kill("SIGTERM");
    assert.deepEqual(await conflict.exited, [0, null]);
    assert.match(conflict.stderr, /DATABASE_MAINTENANCE_LOCKED/);
    assert.ok(!conflict.stderr.includes(file));
    assert.ok((await readdir(dir)).includes(marker));

    first.child.kill("SIGTERM");
    assert.deepEqual(await first.exited, [0, null]);
    assert.ok(!(await readdir(dir)).includes(marker));

    const occupied = await listen();
    try {
      const failsToListen = launch(file, occupied.address().port);
      servers.push(failsToListen);
      assert.deepEqual(await failsToListen.exited, [1, null]);
      assert.match(failsToListen.stderr, /ArrPilot startup failed/);
      assert.ok(!(await readdir(dir)).includes(marker));
    } finally {
      occupied.close();
      await once(occupied, "close");
    }

    const recoveredPort = await ephemeralPort();
    const recovered = launch(file, recoveredPort);
    servers.push(recovered);
    await probes(recovered, recoveredPort);
    assert.ok((await readdir(dir)).includes(marker));
    recovered.child.kill("SIGTERM");
    assert.deepEqual(await recovered.exited, [0, null]);
    assert.ok(!(await readdir(dir)).includes(marker));
  },
);

test("the compiled app loads settings under its lease without publishing them", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-server-settings-"));
  const file = join(dir, "fixture.sqlite");
  t.after(() => rm(dir, { recursive: true, force: true }));
  applyMigrations(file);

  const writer = new DatabaseSync(file);
  try {
    writer
      .prepare("INSERT INTO installation_settings VALUES (1, ?, ?)")
      .run("fr", "Pacific/Tahiti");
  } finally {
    writer.close();
  }

  const checks = [];
  const app = buildApp({
    databaseFile: file,
    onDatabaseCheck: (result) => checks.push(result),
  });
  try {
    await app.ready();
    const settings = { locale: "fr", timeZone: "Pacific/Tahiti" };
    assert.deepEqual(checks, [{ status: "verified", settings }]);
    assert.deepEqual(
      app.getDecorator("arrpilotInstallation").settings,
      settings,
    );
    assert.ok(
      Object.isFrozen(app.getDecorator("arrpilotInstallation").settings),
    );
    await assert.rejects(
      withDatabaseMaintenance(file, () => {}),
      {
        code: "DATABASE_MAINTENANCE_LOCKED",
      },
    );
    for (const route of ["/health/live", "/health/ready", "/api/v1/"]) {
      const result = await app.inject(route);
      assert.ok(!result.body.includes("Pacific/Tahiti"));
      assert.ok(!result.body.includes("locale"));
    }
    assert.equal((await app.inject("/health/ready")).statusCode, 503);
  } finally {
    await app.close();
  }
  assert.deepEqual(await readdir(dir), ["fixture.sqlite"]);
});
