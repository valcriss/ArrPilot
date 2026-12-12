import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { issueOfflineBootstrapToken } from "@arrpilot/database";
import { readServerConfig } from "./dist/config.js";
import { localBootstrapPath } from "./dist/http/local-bootstrap-endpoint.js";
import { startLocalBootstrapSession } from "./dist/infrastructure/local-bootstrap-session.js";

const { host, port, databaseFile } = readServerConfig(process.env);
assert.equal(host, "127.0.0.1");
assert.equal(port, 3451);
assert.ok(databaseFile);
const leaseFile = databaseFile + ".arrpilot-maintenance.lock";
const fetchLocal = (origin, path) =>
  globalThis.fetch(origin + path, {
    redirect: "error",
    signal: globalThis.AbortSignal.timeout(1000),
  });

assert.equal(process.getuid(), 10001);
assert.equal(process.getgid(), 10001);
assert.match(readFileSync("/proc/self/status", "utf8"), /^CapEff:\s+0+$/m);
assert.match(readFileSync("/proc/self/status", "utf8"), /^NoNewPrivs:\s+1$/m);
assert.ok(
  Object.values(networkInterfaces())
    .flat()
    .every((nic) => nic.internal),
);
assert.ok(!existsSync("/var/run/docker.sock"));

if (process.env.ARRPILOT_SMOKE_ADMIN === "1") {
  assert.ok(!existsSync(leaseFile), "server must release the database lease");
  assert.ok(
    await issueOfflineBootstrapToken(databaseFile),
    "fixture proof must stay private",
  );
  const session = await startLocalBootstrapSession(databaseFile, {
    host,
    port: 0,
  });
  assert.equal(session.kind, "listening");
  try {
    assert.ok(existsSync(leaseFile));
    const localPort = session.port.toString(16).padStart(4, "0").toUpperCase();
    const leasesAtPort = (path) =>
      readFileSync(path, "utf8")
        .split("\n")
        .slice(1)
        .map((line) => line.trim().split(/\s+/))
        .filter(
          (columns) =>
            columns[3] === "0A" && columns[1]?.endsWith(":" + localPort),
        )
        .map((columns) => columns[1]);
    assert.deepEqual(leasesAtPort("/proc/net/tcp"), ["0100007F:" + localPort]);
    assert.deepEqual(leasesAtPort("/proc/net/tcp6"), []);
    const response = await fetchLocal(`http://${host}:${session.port}`, "/");
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.match(response.headers.get("content-type"), /text\/html/);
    await response.body?.cancel();
  } finally {
    await session.close();
  }
  assert.ok(!existsSync(leaseFile));
} else if (process.env.ARRPILOT_SMOKE_SET_PREFERENCE === "1") {
  assert.ok(!existsSync(leaseFile));
  const db = new DatabaseSync(databaseFile);
  try {
    assert.equal(db.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
    db.prepare("INSERT INTO installation_settings VALUES (1, ?, ?)").run(
      "fr",
      "Europe/Paris",
    );
  } finally {
    db.close();
  }
} else {
  const origin = `http://${host}:${port}`;
  let live;
  for (let attempt = 0; attempt < 40 && !live; attempt++) {
    live = await fetchLocal(origin, "/health/live").catch(() => undefined);
    if (!live) await delay(250);
  }
  assert.equal(live?.status, 200);
  assert.deepEqual(await live.json(), { status: "ok" });
  const ready = await fetchLocal(origin, "/health/ready");
  assert.equal(ready.status, 503);
  assert.deepEqual(await ready.json(), { status: "not_ready" });
  if (process.env.ARRPILOT_SMOKE_EMPTY === "1") {
    assert.ok(
      !existsSync(databaseFile),
      "server must not initialize automatically",
    );
    assert.ok(!existsSync(leaseFile));
  } else {
    assert.ok(
      existsSync(leaseFile),
      "fixture schema and native SQLite must load",
    );
    const db = new DatabaseSync(databaseFile, { readOnly: true });
    try {
      assert.equal(
        db.prepare("SELECT count(*) AS count FROM user_accounts").get().count,
        0,
      );
      assert.equal(
        db
          .prepare("SELECT timeZone FROM installation_settings WHERE id = 1")
          .get().timeZone,
        "Europe/Paris",
      );
    } finally {
      db.close();
    }
  }
  const setup = await fetchLocal(origin, localBootstrapPath);
  assert.equal(setup.status, 404);
  await setup.body?.cancel();
}
