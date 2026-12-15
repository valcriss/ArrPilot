import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import console from "node:console";
import { createHash, createSecretKey } from "node:crypto";
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  statfs,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { createSecretEnvelope } from "@arrpilot/security";
import { reviewLocalMonitoringRule } from "../src/local-monitoring-rule-review.mjs";
import {
  createSealedRecoveryArchive,
  previewSealedRecoveryArchive,
  restoreSealedRecoveryArchive,
} from "../src/local-recovery-sealed.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

const at = Date.parse("2026-12-14T20:00:00Z");
const archive = "2026-12-14T20-00-00Z.arrpilot.enc";
const receipt = "fixture-sha256.txt";
const email = "cross-runner-fixture@example.invalid";
const account = "cross-runner-fake-admin";
const factor = "cross-runner-fake-factor";
const source = "cross-runner-fake-sonarr";
// These public constants are for this generated fixture only. No inputs accept
// an installation, credential, existing archive, or alternative key.
const key = () => createSecretKey(Buffer.alloc(32, 54));
const vault = () =>
  createSecretEnvelope("fixture", new Map([["fixture", Buffer.alloc(32, 12)]]));
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function produce(transport, scratch) {
  // The destination is newly created; never publish an existing archive.
  await mkdir(transport, { mode: 0o700 });
  const database = join(scratch, "source.sqlite");
  applyMigrations(database);
  const db = new DatabaseSync(database);
  try {
    db.prepare("INSERT INTO installation_settings VALUES (1, ?, ?)").run(
      "fr",
      "Europe/Paris",
    );
    db.prepare(
      "INSERT INTO user_accounts VALUES (?, ?, 1, 'administrator', CURRENT_TIMESTAMP)",
    ).run(account, email);
    db.prepare("INSERT INTO totp_factors VALUES (?, ?, ?, 1, 2, 0)").run(
      factor,
      account,
      vault().seal(Buffer.alloc(20, 2), {
        purpose: "totp",
        recordId: factor,
        ownerId: account,
      }),
    );
    db.prepare(
      "INSERT INTO web_sessions VALUES (?, ?, ?, 1, 1, 100, NULL)",
    ).run("fake-old-session", account, Buffer.alloc(32, 99));
    db.prepare(
      "INSERT INTO arr_instances VALUES (?, 'sonarr', 'Synthetic source', 1)",
    ).run(source);
    db.prepare(
      "INSERT INTO monitoring_rule_intents VALUES (?, ?, ?, 501, 0, 1, 2000, 'scheduled', NULL)",
    ).run("fake-past-due-monitoring", account, source);
    db.prepare("INSERT INTO arr_instance_grants VALUES (?, ?, 'read')").run(
      account,
      source,
    );
  } finally {
    db.close();
  }
  assert.equal(
    await createSealedRecoveryArchive(database, transport, scratch, at, key),
    archive,
  );
  const bytes = await readFile(join(transport, archive));
  assert.equal(bytes.includes(email), false);
  assert.equal(bytes.includes("SQLite format 3"), false);
  await writeFile(join(transport, receipt), digest(bytes) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  assert.deepEqual((await readdir(transport)).sort(), [archive, receipt]);
  console.log(
    "Produced ciphertext and checksum from a new synthetic database.",
  );
}

async function bootRecoveredFoundation(databaseFile) {
  const { buildApp } = await import("../../../apps/server/dist/app.js");
  // Start and stop twice: a second verified startup proves the first released
  // its SQLite lease. This is the packaged server composition, not the
  // private recipe or a production readiness claim.
  for (let attempt = 0; attempt < 2; attempt++) {
    let checked;
    const app = buildApp({
      databaseFile,
      onDatabaseCheck(result) {
        checked = result;
      },
    });
    try {
      const origin = await app.listen({ host: "127.0.0.1", port: 0 });
      assert.equal(checked?.status, "verified");
      assert.equal(checked?.settings.timeZone, "Europe/Paris");
      const get = (path) =>
        globalThis.fetch(origin + path, {
          redirect: "error",
          signal: globalThis.AbortSignal.timeout(3000),
        });
      const live = await get("/health/live");
      assert.equal(live.status, 200);
      assert.deepEqual(await live.json(), { status: "ok" });
      for (const [path, status] of [
        ["/health/ready", 503],
        ["/api/v1/setup/administrator", 404],
        ["/mcp", 404],
      ]) {
        const response = await get(path);
        assert.equal(response.status, status);
        await response.body?.cancel();
      }
    } finally {
      await app.close();
    }
  }
  console.log(
    "Restored server started and stopped twice on loopback; SQLite lease released and setup/MCP not exposed.",
  );
}

async function consume(transport, scratch, boot = false) {
  assert.deepEqual((await readdir(transport)).sort(), [archive, receipt]);
  const receiptInfo = await lstat(join(transport, receipt));
  const archiveInfo = await lstat(join(transport, archive));
  assert.ok(receiptInfo.isFile() && receiptInfo.size === 65);
  assert.ok(
    archiveInfo.isFile() &&
      archiveInfo.size > 0 &&
      archiveInfo.size <= 4 * 1024 ** 2,
  );
  const expected = await readFile(join(transport, receipt), "utf8");
  assert.match(expected, /^[a-f0-9]{64}\n$/u);
  const bytes = await readFile(join(transport, archive));
  assert.equal(
    digest(bytes) + "\n",
    expected,
    "Fixture transit checksum mismatch",
  );
  // Import into a new private location; transport stays untouched.
  const inbound = join(scratch, "inbound");
  await mkdir(inbound, { mode: 0o700 });
  await copyFile(join(transport, archive), join(inbound, archive));
  await chmod(join(inbound, archive), 0o600);
  const preview = await previewSealedRecoveryArchive(
    inbound,
    archive,
    scratch,
    key,
    vault,
  );
  assert.deepEqual(preview.preserved, { accounts: 1, confirmedFactors: 1 });
  assert.equal(preview.reset.sessionsInvalidated, 1);
  assert.equal(preview.reset.grantsRemoved, 1);
  assert.equal(preview.reset.sourcesDisabled, 1);
  assert.equal(preview.reset.monitoringRulesSuspended, 1);

  const destination = join(scratch, "destination.sqlite");
  const restoreStarted = Date.now();
  await restoreSealedRecoveryArchive(
    inbound,
    archive,
    scratch,
    destination,
    key,
    vault,
  );
  if (boot) await bootRecoveredFoundation(destination);
  const review = await reviewLocalMonitoringRule(
    destination,
    "fake-past-due-monitoring",
  );
  assert.equal(review.status, "suspended");
  assert.equal(review.reason, "restored");
  assert.equal(review.source, "disabled");
  assert.equal(review.localGrant, "not-recorded");
  assert.equal(review.externalState, "not-checked");
  const observed = Date.parse(review.suspensionObservedAt);
  assert.ok(observed >= restoreStarted && observed <= Date.now());
  assert.notEqual(review.suspensionObservedAt, review.dueAt);
  const db = new DatabaseSync(destination, { readOnly: true });
  try {
    assert.equal(
      db
        .prepare("SELECT email_normalized FROM user_accounts WHERE id = ?")
        .get(account)?.email_normalized,
      email,
    );
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM web_sessions").get()?.count,
      0,
    );
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM arr_instance_grants").get()
        ?.count,
      0,
    );
    assert.equal(
      db
        .prepare("SELECT is_enabled FROM arr_instances WHERE id = ?")
        .get(source)?.is_enabled,
      0,
    );
    const events = db
      .prepare(
        "SELECT rule_id, observed_at_ms, reason FROM monitoring_rule_suspension_events",
      )
      .all()
      .map((row) => ({ ...row }));
    assert.deepEqual(events, [
      {
        rule_id: "fake-past-due-monitoring",
        observed_at_ms: observed,
        reason: "restored",
      },
    ]);
    const rule = db
      .prepare(
        "SELECT status, suspension_reason, initial_monitored, desired_monitored FROM monitoring_rule_intents WHERE id = ?",
      )
      .get("fake-past-due-monitoring");
    assert.deepEqual(rule && { ...rule }, {
      status: "suspended",
      suspension_reason: "restored",
      initial_monitored: 0,
      desired_monitored: 1,
    });
  } finally {
    db.close();
  }
  assert.deepEqual(await readFile(join(transport, archive)), bytes);
  console.log(
    "Restored synthetic archive into a new database; sessions and grants absent, source disabled.",
  );
}

const [phase, argument, ...extra] = process.argv.slice(2);
assert.ok(
  ["produce", "consume", "consume-and-boot"].includes(phase) &&
    argument &&
    extra.length === 0,
);
const transport = resolve(argument);
const memory = await realpath("/dev/shm");
assert.equal((await statfs(memory, { bigint: true })).type, 0x01021994n);
const scratch = await mkdtemp(join(memory, "arrpilot-cross-runner-recipe-"));
try {
  await (phase === "produce"
    ? produce(transport, scratch)
    : consume(transport, scratch, phase === "consume-and-boot"));
} finally {
  await rm(scratch, { recursive: true, force: true });
}
