import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { readServerConfig } from "./dist/config.js";
import { localBootstrapPath } from "./dist/http/local-bootstrap-endpoint.js";

const { host, port, databaseFile } = readServerConfig(process.env);
assert.equal(host, "127.0.0.1");
assert.equal(port, Number(process.env.ARRPILOT_SMOKE_EXPECT_PORT ?? "3451"));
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

if (process.env.ARRPILOT_SMOKE_SET_PREFERENCE === "1") {
  assert.ok(!existsSync(leaseFile));
  const db = new DatabaseSync(databaseFile);
  try {
    assert.equal(db.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
    assert.equal(
      db
        .prepare("SELECT 1 AS present FROM installation_settings WHERE id=1")
        .get()?.present,
      1,
      "first-run must initialise preferences",
    );
    assert.equal(
      db
        .prepare(
          "UPDATE installation_settings SET locale=?, timeZone=? WHERE id=1",
        )
        .run("fr", "Europe/Paris").changes,
      1,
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
        process.env.ARRPILOT_SMOKE_EXPECT_ADMIN === "1" ? 1 : 0,
      );
      if (process.env.ARRPILOT_SMOKE_EXPECT_ENROLLED_ADMIN === "1") {
        const afterKitRead = process.env.ARRPILOT_SMOKE_EXPECT_KIT_READ === "1";
        const afterPrivateLogin =
          process.env.ARRPILOT_SMOKE_EXPECT_PRIVATE_LOGIN === "1";
        if (afterPrivateLogin) {
          const sandbox = databaseFile.replace(/[^/]+$/u, ".admin-journey");
          assert.ok(
            !existsSync(sandbox),
            "the private fixture files must be removed",
          );
          assert.equal(
            db.prepare("SELECT COUNT(*) AS n FROM arr_instances").get().n,
            0,
          );
        }

        assert.equal(
          db
            .prepare(
              "SELECT count(*) AS count FROM totp_factors WHERE confirmed_at_ms IS NOT NULL",
            )
            .get().count,
          1,
        );
        const recoverySource =
          process.env.ARRPILOT_SMOKE_EXPECT_RECOVERY_SOURCE === "1";
        assert.equal(
          db.prepare("SELECT count(*) AS count FROM web_sessions").get().count,
          afterKitRead || afterPrivateLogin || recoverySource ? 1 : 0,
        );
        if (recoverySource) {
          assert.equal(
            db.prepare("SELECT id FROM web_sessions").get().id,
            "fixture-old-session",
          );
        }
        if (afterKitRead) {
          assert.deepEqual(
            db
              .prepare("SELECT id FROM arr_instances ORDER BY id")
              .all()
              .map(({ id }) => id),
            ["radarr-kit-test", "sonarr-kit-test"],
          );
          assert.deepEqual(
            db
              .prepare(
                "SELECT instance_id FROM arr_instance_grants ORDER BY instance_id",
              )
              .all()
              .map(({ instance_id }) => instance_id),
            ["radarr-kit-test"],
          );
        }
      }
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
  const login = await fetchLocal(origin, "/api/v1/demo/session");
  assert.equal(login.status, 404);
  await login.body?.cancel();
  for (const route of [
    "/api/v1/demo/library",
    "/api/v1/demo/destination-settings?source=radarr-kit-test",
    "/mcp",
  ]) {
    const dormant = await fetchLocal(origin, route);
    assert.equal(dormant.status, 404);
    await dormant.body?.cancel();
  }
  const asset = process.env.ARRPILOT_SMOKE_WEB_ASSET;
  if (asset !== undefined) {
    assert.match(asset, /^\/assets\/[a-zA-Z0-9_-]+\.js$/u);
    for (const path of ["/", asset]) {
      const dormant = await fetchLocal(origin, path);
      assert.equal(dormant.status, 404);
      await dormant.body?.cancel();
    }
  }
}
