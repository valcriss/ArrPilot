import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, cp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { URL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { acquireStartupDatabase } from "../dist/index.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";
import { assertDatabaseSchema } from "../src/schema-check.mjs";
import { enableDatabaseWal } from "../src/wal-maintenance.mjs";
import {
  backupLocalInstallation,
  restoreLocalInstallation,
} from "../src/local-recovery.mjs";
import { previewRestoreImpact } from "../src/local-recovery-impact.mjs";

const cleanups = new WeakMap();
function cleanup(t, work) {
  let tasks = cleanups.get(t);
  if (!tasks) {
    tasks = [];
    cleanups.set(t, tasks);
    t.after(async () => {
      for (const f of tasks.reverse()) await f();
    });
  }
  tasks.push(work);
}
const movie = { kind: "film", movieId: 8, tmdbId: 401 };
const episode = {
  kind: "episode",
  seriesId: 8,
  episodeId: 91,
  seasonNumber: 1,
  episodeNumber: 1,
};
function intent(
  target = movie,
  sourceId = "films",
  operation = "release-grab",
) {
  return {
    sourceId,
    operationId: randomUUID(),
    operation,
    channel: "mcp",
    target,
  };
}
const key = (q) => ({ sourceId: q.sourceId, operationId: q.operationId });
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-command-ledger-"));
  cleanup(t, () => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  applyMigrations(file);
  await enableDatabaseWal(file);
  const db = new DatabaseSync(file, { allowExtension: false });
  cleanup(t, () => db.close());
  const user = db.prepare(
    "INSERT INTO user_accounts (id,email_normalized,is_active,role_key,created_at) VALUES (?,?,?,?,CURRENT_TIMESTAMP)",
  );
  for (const [id, active, role] of [
    ["admin", 1, "administrator"],
    ["member", 1, "user"],
    ["observer", 1, "observer"],
    ["reader", 1, "user"],
    ["inactive", 0, "user"],
  ])
    user.run(id, id + "@example.invalid", active, role);
  db.exec("INSERT INTO roles (key,is_builtin) VALUES ('custom',0)");
  user.run("custom", "custom@example.invalid", 1, "custom");
  const source = db.prepare(
    "INSERT INTO arr_instances (id,kind,name,is_enabled) VALUES (?,?,?,?)",
  );
  for (const [id, kind, on] of [
    ["films", "radarr", 1],
    ["series", "sonarr", 1],
    ["other-films", "radarr", 1],
    ["disabled", "radarr", 0],
    ["draft-source", "radarr", 1],
  ])
    source.run(id, kind, id, on);
  db.exec(
    "INSERT INTO arr_instance_drafts (instance_id) VALUES ('draft-source')",
  );
  const grant = db.prepare("INSERT INTO arr_instance_grants VALUES (?,?,?)");
  for (const target of [
    "films",
    "series",
    "other-films",
    "disabled",
    "draft-source",
  ])
    grant.run("admin", target, "write");
  grant.run("member", "films", "write");
  grant.run("observer", "films", "write");
  grant.run("reader", "films", "read");
  grant.run("inactive", "films", "write");
  grant.run("custom", "films", "write");
  return { dir, file, db, grant };
}
async function leaseFor(t, file) {
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  cleanup(t, () => lease.release());
  return lease;
}
function command(lease, actor = "admin") {
  return async (action, q) => lease.runArrCommandLedger(actor, action, q);
}
test("local reservation requires exact enabled write grant; replay and unresolved target cannot duplicate command", async (t) => {
  const { file, db } = await fixture(t),
    lease = await leaseFor(t, file),
    run = command(lease);
  const q = intent();
  for (const actor of ["observer", "reader", "inactive", "custom", "unknown"])
    assert.deepEqual(await command(lease, actor)("reserve", q), {
      state: "not-visible",
    });
  for (const sourceId of ["disabled", "draft-source", "foreign"])
    assert.deepEqual(await run("reserve", { ...q, sourceId }), {
      state: "not-visible",
    });
  assert.deepEqual(await run("reserve", { ...q, target: episode }), {
    state: "invalid-target",
  });
  assert.deepEqual(
    await run("reserve", { ...q, rawGuid: "https://private.invalid" }),
    { state: "invalid" },
  );
  assert.deepEqual(
    await run("reserve", {
      ...q,
      target: { ...movie, downloadUrl: "https://private.invalid" },
    }),
    { state: "invalid" },
  );
  const result = await run("reserve", q);
  assert.equal(result.state, "recorded");
  assert.equal(result.receipt.state, "reserved");
  assert.equal(result.receipt.reason, "confirmed-intent");
  assert.equal(result.receipt.dispatchAdmittedAt, null);
  assert.equal(result.receipt.transfer, "not-checked");
  assert.equal(result.receipt.file, "not-checked");
  assert.equal(result.receipt.events.length, 1);
  assert.doesNotMatch(JSON.stringify(result), /claimId|rawGuid|downloadUrl/u);
  assert.deepEqual(await run("reserve", q), {
    state: "replayed",
    receipt: result.receipt,
  });
  assert.deepEqual(
    await run("reserve", { ...q, target: { ...movie, tmdbId: 402 } }),
    { state: "conflict" },
  );
  assert.deepEqual(await command(lease, "member")("reserve", q), {
    state: "not-visible",
  });
  assert.deepEqual(await command(lease, "member")("read", key(q)), {
    state: "not-visible",
  });
  assert.deepEqual(await command(lease, "member")("reserve", intent()), {
    state: "target-unresolved",
  });
  assert.deepEqual(
    await run("reserve", intent(movie, "films", "targeted-search")),
    { state: "target-unresolved" },
  );
  const independent = await run("reserve", intent(movie, "other-films"));
  assert.equal(independent.state, "recorded");
  const independentEpisode = await run("reserve", intent(episode, "series"));
  assert.equal(independentEpisode.state, "recorded");
  assert.deepEqual(
    await run("reserve", intent({ ...episode, seriesId: 999 }, "series")),
    { state: "target-unresolved" },
  );
  assert.equal(
    (
      await run(
        "reserve",
        intent({ ...episode, episodeId: 92, episodeNumber: 2 }, "series"),
      )
    ).state,
    "recorded",
  );
  const cancelled = await run("cancel", key(q));
  assert.equal(cancelled.receipt.state, "cancelled-before-dispatch");
  assert.equal(
    (await run("reserve", q)).receipt.state,
    "cancelled-before-dispatch",
  );
  assert.equal((await run("reserve", intent())).state, "recorded");
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS n FROM arr_command_events WHERE command_id=?",
      )
      .get(q.operationId).n,
    2,
  );
});
test("claim and admission are consumed once; accepted, rejected and ambiguous results retain accurate evidence", async (t) => {
  const { file, db } = await fixture(t),
    lease = await leaseFor(t, file),
    run = command(lease);
  const q = intent(movie, "films", "targeted-search");
  assert.equal((await run("reserve", q)).state, "recorded");
  const claims = await Promise.all([
    run("claim", key(q)),
    run("claim", key(q)),
  ]);
  const claim = claims.find((x) => x.state === "claimed");
  assert.ok(claim);
  const storedClaim = db
    .prepare("SELECT claim_digest FROM arr_command_intents WHERE id=?")
    .get(q.operationId).claim_digest;
  assert.match(storedClaim, /^[0-9a-f]{64}$/u);
  assert.notEqual(storedClaim, claim.claimId);

  assert.equal(claims.filter((x) => x.state === "claimed").length, 1);
  assert.equal(claim.receipt.state, "dispatching");
  assert.equal(claim.receipt.dispatchAdmittedAt, null);
  const p = { ...key(q), claimId: claim.claimId };
  assert.deepEqual(
    await run("settle", { ...p, outcome: "accepted", nativeCommandId: 48 }),
    { state: "invalid-result" },
  );
  assert.deepEqual(
    await run("admit-dispatch", { ...p, claimId: randomUUID() }),
    { state: "not-claimable" },
  );
  const admitted = await Promise.all([
    run("admit-dispatch", p),
    run("admit-dispatch", p),
  ]);
  assert.equal(admitted.filter((r) => r.state === "admitted").length, 1);
  assert.deepEqual(await run("admit-dispatch", p), { state: "not-claimable" });
  const inFlight = await run("read", key(q));
  assert.ok(inFlight.receipt.dispatchAdmittedAt);
  assert.equal(Object.hasOwn(inFlight.receipt, "claimId"), false);
  assert.deepEqual(await run("settle", { ...p, outcome: "accepted" }), {
    state: "invalid-result",
  });
  const accepted = await run("settle", {
    ...p,
    outcome: "accepted",
    nativeCommandId: 48,
  });
  assert.equal(accepted.receipt.state, "accepted");
  assert.equal(accepted.receipt.nativeCommandId, 48);
  assert.equal(accepted.receipt.transfer, "not-checked");
  assert.equal(accepted.receipt.events.length, 3);
  assert.deepEqual(
    await run("settle", { ...p, outcome: "accepted", nativeCommandId: 48 }),
    { state: "replayed", receipt: accepted.receipt },
  );
  assert.deepEqual(await run("settle", { ...p, outcome: "rejected" }), {
    state: "conflict",
  });
  assert.deepEqual(await run("reserve", intent()), {
    state: "target-unresolved",
  });
  const e = intent(episode, "series");
  await run("reserve", e);
  const ec = await run("claim", key(e));
  const ep = { ...key(e), claimId: ec.claimId };
  await run("admit-dispatch", ep);
  const rejected = await run("settle", { ...ep, outcome: "rejected" });
  assert.equal(rejected.receipt.state, "rejected");
  assert.equal(
    (await run("reserve", intent(episode, "series"))).state,
    "recorded",
  );
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});
test("revoked grants cannot dispatch; uncertain result and crash recovery never permit replay of native attempt", async (t) => {
  const { file, db, grant } = await fixture(t);
  let lease = await leaseFor(t, file),
    run = command(lease);
  const q = intent(),
    e = intent(episode, "series"),
    reserved = intent(
      { ...episode, episodeId: 93, episodeNumber: 3 },
      "series",
    );
  await run("reserve", q);
  const cq = await run("claim", key(q));
  await run("admit-dispatch", { ...key(q), claimId: cq.claimId });
  db.exec(
    "DELETE FROM arr_instance_grants WHERE user_id='admin' AND instance_id='films'",
  );
  assert.deepEqual(
    await run("settle", {
      ...key(q),
      claimId: cq.claimId,
      outcome: "accepted",
    }),
    { state: "not-visible" },
  );
  assert.deepEqual(await run("read", key(q)), { state: "not-visible" });
  grant.run("admin", "films", "read");
  const unknown = await run("read", key(q));
  assert.equal(unknown.receipt.state, "outcome-unknown");
  assert.equal(unknown.receipt.reason, "authorization-changed");
  assert.deepEqual(await run("reserve", intent()), { state: "not-visible" });
  db.exec(
    "UPDATE arr_instance_grants SET level='write' WHERE user_id='admin' AND instance_id='films'",
  );
  assert.deepEqual(await run("reserve", intent()), {
    state: "target-unresolved",
  });
  await run("reserve", e);
  const ce = await run("claim", key(e));
  await run("admit-dispatch", { ...key(e), claimId: ce.claimId });
  await run("reserve", reserved);
  await lease.release();
  assert.deepEqual(await run("claim", key(reserved)), { state: "unavailable" });
  lease = await leaseFor(t, file);
  run = command(lease);
  const recovered = await run("read", key(e)),
    abandoned = await run("read", key(reserved));
  assert.equal(recovered.receipt.state, "outcome-unknown");
  assert.equal(recovered.receipt.reason, "startup-interrupted");
  assert.equal(abandoned.receipt.state, "cancelled-before-dispatch");
  assert.equal(abandoned.receipt.reason, "startup-reservation");
  assert.deepEqual(
    await run("admit-dispatch", { ...key(e), claimId: ce.claimId }),
    { state: "not-claimable" },
  );
  assert.deepEqual(
    await run("settle", {
      ...key(e),
      claimId: ce.claimId,
      outcome: "accepted",
    }),
    { state: "conflict" },
  );
  assert.deepEqual(await run("reserve", intent(episode, "series")), {
    state: "target-unresolved",
  });
  assert.equal(
    (await run("reserve", intent(reserved.target, "series"))).state,
    "recorded",
  );
  await lease.release();
  lease = await leaseFor(t, file);
  run = command(lease);
  assert.equal((await run("read", key(e))).receipt.events.length, 3);
});
test("restoring an older snapshot holds new command writes and quarantines unsubmitted and dispatching rows", async (t) => {
  const { file, dir, db } = await fixture(t),
    lease = await leaseFor(t, file),
    run = command(lease);
  const q = intent(),
    e = intent(episode, "series");
  await run("reserve", q);
  await run("claim", key(q));
  await run("reserve", e);
  await lease.release();
  const archive = join(dir, "archive.db"),
    restored = join(dir, "restored.db");
  await backupLocalInstallation(file, archive);
  const preview = previewRestoreImpact(
    archive,
    "fixture",
    "plain",
    "keys-not-required",
  );
  assert.equal(preview.reset.commandsQuarantined, 2);
  assert.equal(preview.reset.commandWritesHeld, 1);
  await restoreLocalInstallation(archive, restored);
  const restoredDB = new DatabaseSync(restored);
  cleanup(t, () => restoredDB.close());
  assert.deepEqual(
    {
      ...restoredDB
        .prepare("SELECT write_hold,hold_reason FROM arr_command_ledger_state")
        .get(),
    },
    { write_hold: 1, hold_reason: "restored" },
  );
  assert.equal(
    restoredDB
      .prepare(
        "SELECT count(*) AS n FROM arr_command_intents WHERE state='outcome-unknown' AND reason='restored-uncertain'",
      )
      .get().n,
    2,
  );
  assert.equal(
    restoredDB
      .prepare(
        "SELECT count(*) AS n FROM arr_command_events WHERE reason='restored-uncertain'",
      )
      .get().n,
    2,
  );
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS n FROM arr_command_intents WHERE state='dispatching'",
      )
      .get().n,
    1,
  );
  // Even explicitly re-established fixture source grant cannot resume writes
  // until future reconciliation review clears the separate hold.
  restoredDB.exec(
    "UPDATE arr_instances SET is_enabled=1 WHERE id='films'; INSERT INTO arr_instance_grants VALUES ('admin','films','write')",
  );
  const other = await leaseFor(t, restored),
    restoredRun = command(other);
  assert.equal(
    (await restoredRun("read", key(q))).receipt.state,
    "outcome-unknown",
  );
  assert.deepEqual(
    await restoredRun("reserve", intent({ ...movie, movieId: 9 })),
    { state: "held", reason: "restored" },
  );
});
test("additive migration preserves prior accounts and sets a review hold for existing installations", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-command-upgrade-"));
  cleanup(t, () => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "old.db"),
    old = join(dir, "migrations");
  const root = new URL("../prisma/migrations/", import.meta.url);
  await cp(root, old, {
    recursive: true,
    filter: (path) =>
      !String(path).includes("20261222114500_arr_command_ledger") &&
      !String(path).includes("20261223040000_arr_command_source_provenance") &&
      !String(path).includes("20261223071500_arr_personal_media_preferences") &&
      !String(path).includes("20261223093000_arr_targeted_search_grants") &&
      !String(path).includes("20261223102000_arr_command_reconciliation") &&
      !String(path).includes("20261223103200_arr_command_batch_link") &&
      !String(path).includes("20261223105400_arr_empty_migration_review"),
  });
  const schema = join(dir, "old.prisma");
  await writeFile(schema, 'datasource db {\n provider = "sqlite"\n }\n');
  const config = join(dir, "old.config.mts");
  await writeFile(
    config,
    'export default { schema: "old.prisma", migrations: { path: "migrations" }, datasource: { url: process.env.ARRPILOT_MIGRATION_DATABASE_URL } };\n',
  );
  applyMigrations(file, config);
  const db = new DatabaseSync(file);
  db.exec(
    "INSERT INTO user_accounts VALUES ('existing','existing@example.invalid',1,'administrator',CURRENT_TIMESTAMP)",
  );
  db.close();
  assert.throws(() => assertDatabaseSchema(file), {
    code: "DATABASE_SCHEMA_MIGRATION_MISSING",
  });
  applyMigrations(file);
  assertDatabaseSchema(file);
  const migrated = new DatabaseSync(file, { readOnly: true });
  cleanup(t, () => migrated.close());
  assert.equal(
    migrated.prepare("SELECT id FROM user_accounts").get().id,
    "existing",
  );
  assert.deepEqual(
    {
      ...migrated
        .prepare("SELECT write_hold,hold_reason FROM arr_command_ledger_state")
        .get(),
    },
    { write_hold: 1, hold_reason: "migration-review" },
  );
  assert.deepEqual(migrated.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(
    (await readdir(old)).includes("20261222114500_arr_command_ledger"),
    false,
  );
});
test("receipt inventory is cursor-bounded and scoped, and schema refuses missing duplicate guard", async (t) => {
  const { file, db } = await fixture(t),
    lease = await leaseFor(t, file),
    run = command(lease);
  for (let i = 1; i <= 21; i++) {
    const q = intent({ ...movie, movieId: 100 + i, tmdbId: 400 + i });
    assert.equal((await run("reserve", q)).state, "recorded");
    assert.equal(
      (await run("cancel", key(q))).receipt.state,
      "cancelled-before-dispatch",
    );
  }
  const first = await run("list", { sourceId: "films" });
  assert.equal(first.receipts.length, 20);
  assert.ok(first.next);
  const last = await run("list", { sourceId: "films", after: first.next });
  assert.equal(last.receipts.length, 1);
  assert.equal(last.next, null);
  assert.equal(
    new Set([...first.receipts, ...last.receipts].map((r) => r.operationId))
      .size,
    21,
  );
  assert.deepEqual(
    await command(lease, "member")("list", { sourceId: "films" }),
    { state: "listed", next: null, receipts: [] },
  );
  const targets = await run("list", {
    sourceId: "films",
    operation: "release-grab",
    summaryDays: 7,
  });
  assert.equal(targets.receipts.length, 20);
  assert.equal(targets.summary.total, 21);
  const filteredNext = await run("list", {
    sourceId: "films",
    operation: "release-grab",
    after: targets.next,
    summaryDays: 7,
  });
  assert.equal(filteredNext.receipts.length, 1);
  assert.equal(filteredNext.summary.total, 21);
  assert.deepEqual(
    await run("list", {
      sourceId: "films",
      operation: "targeted-search",
      after: targets.next,
    }),
    { state: "not-visible" },
  );
  assert.deepEqual(
    await command(lease, "member")("list", {
      sourceId: "films",
      operation: "release-grab",
      after: targets.next,
    }),
    { state: "not-visible" },
  );
  await lease.release();
  db.exec("DROP INDEX arr_command_unresolved_target_key");
  assert.throws(() => assertDatabaseSchema(file), {
    code: "DATABASE_SCHEMA_LAYOUT",
  });
});

test("command receipts retain original activation and cannot dispatch after source reactivation", async (t) => {
  const { file, db } = await fixture(t);
  const old = intent({ ...movie, movieId: 9, tmdbId: 402 }),
    q = intent(movie, "films", "targeted-search");
  const lease = await leaseFor(t, file),
    run = command(lease);
  const legacy = await run("reserve", old);
  assert.equal(legacy.receipt.sourceBinding, "unknown");
  const activation = randomUUID();
  db.prepare("INSERT INTO arr_instance_connections VALUES (?,?,?,?,?,?,?)").run(
    "films",
    "https://fixture.invalid/",
    "fixture-envelope",
    "192.168.10.2",
    "7.0.3.10918",
    Date.now(),
    activation,
  );
  assert.deepEqual(await run("reserve", q), { state: "not-visible" });
  db.prepare("INSERT INTO arr_targeted_search_grants VALUES(?,?,?,?,?)").run(
    "admin",
    "films",
    activation,
    randomUUID(),
    Date.now(),
  );
  assert.deepEqual(await run("claim", key(old)), { state: "not-visible" });
  const reserved = await run("reserve", q);
  assert.equal(reserved.receipt.sourceBinding, "current-activation");
  assert.doesNotMatch(JSON.stringify(reserved), new RegExp(activation, "u"));
  const c = await run("claim", key(q));
  assert.equal(c.state, "claimed");
  db.prepare(
    "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id='films'",
  ).run(randomUUID());
  assert.deepEqual(
    await run("admit-dispatch", { ...key(q), claimId: c.claimId }),
    { state: "not-visible" },
  );
  const current = await run("read", key(q));
  assert.equal(current.receipt.sourceBinding, "changed");
  assert.equal(current.receipt.state, "outcome-unknown");
  assert.equal(current.receipt.reason, "authorization-changed");
  assert.equal(current.receipt.file, "not-checked");
  assert.equal((await run("read", key(old))).receipt.sourceBinding, "unknown");
  const summary = await run("list", { sourceId: "films", summaryDays: 7 });
  assert.deepEqual(summary.summary.sourceBindings, {
    "current-activation": 0,
    changed: 1,
    unknown: 1,
  });
  assert.equal(summary.summary.dispatchAdmitted, 0);
  assert.equal(summary.summary.states["outcome-unknown"], 1);
});

test("owner-only journal operation filter and rolling creation-cohort statistics use persisted intents, not transfer outcomes", async (t) => {
  const { file, db, grant } = await fixture(t),
    lease = await leaseFor(t, file),
    run = command(lease);
  const target = (n) => ({ ...movie, movieId: n, tmdbId: 400 + n });
  async function complete(q, outcome, nativeCommandId) {
    assert.equal((await run("reserve", q)).state, "recorded");
    const claimed = await run("claim", key(q));
    assert.equal(claimed.state, "claimed");
    const req = { ...key(q), claimId: claimed.claimId };
    assert.equal((await run("admit-dispatch", req)).state, "admitted");
    const result = await run("settle", {
      ...req,
      outcome,
      ...(nativeCommandId ? { nativeCommandId } : {}),
    });
    assert.equal(result.receipt.state, outcome);
  }
  await complete(
    intent(target(20), "films", "targeted-search"),
    "accepted",
    50,
  );
  await complete(intent(target(21), "films", "targeted-search"), "rejected");
  await complete(
    intent(target(22), "films", "targeted-search"),
    "outcome-unknown",
  );
  const cancelled = intent(target(23), "films", "targeted-search");
  assert.equal((await run("reserve", cancelled)).state, "recorded");
  assert.equal(
    (await run("cancel", key(cancelled))).receipt.state,
    "cancelled-before-dispatch",
  );
  const old = intent(target(24), "films", "targeted-search");
  assert.equal((await run("reserve", old)).state, "recorded");
  const older = Date.now() - 60 * 86_400_000;
  db.prepare(
    "UPDATE arr_command_intents SET created_at_ms=?,updated_at_ms=? WHERE id=?",
  ).run(older, older, old.operationId);
  db.prepare(
    "UPDATE arr_command_events SET observed_at_ms=? WHERE command_id=?",
  ).run(older, old.operationId);
  const grab = intent(target(25));
  assert.equal((await run("reserve", grab)).state, "recorded");
  assert.equal(
    (await run("reserve", intent(target(26), "other-films", "targeted-search")))
      .state,
    "recorded",
  );
  assert.equal(
    (
      await command(lease, "member")(
        "reserve",
        intent(target(27), "films", "targeted-search"),
      )
    ).state,
    "recorded",
  );
  const filtered = await run("list", {
    sourceId: "films",
    operation: "targeted-search",
    summaryDays: 30,
  });
  assert.equal(filtered.state, "listed");
  assert.equal(filtered.receipts.length, 5); // history filter does not truncate the older retained receipt
  assert.ok(
    filtered.receipts.every((row) => row.operation === "targeted-search"),
  );
  const summary = filtered.summary;
  assert.equal(summary.scope, "owned-source-intents-created-in-window");
  assert.equal(summary.operation, "targeted-search");
  assert.equal(summary.total, 4);
  assert.equal(summary.dispatchAdmitted, 3);
  assert.deepEqual(summary.states, {
    reserved: 0,
    dispatching: 0,
    accepted: 1,
    rejected: 1,
    "outcome-unknown": 1,
    "cancelled-before-dispatch": 1,
  });
  assert.equal(summary.sourceBindings.unknown, 4);
  assert.equal(summary.grouping, "day");
  assert.equal(
    summary.buckets.reduce((a, b) => a + b.total, 0),
    4,
  );
  assert.equal(summary.transfer, "not-checked");
  assert.equal(summary.file, "not-checked");
  const annual = await run("list", {
    sourceId: "films",
    operation: "targeted-search",
    summaryDays: 365,
  });
  assert.equal(annual.summary.total, 5);
  assert.equal(annual.summary.grouping, "month");
  assert.equal(annual.summary.states.reserved, 1);
  const all = await run("list", { sourceId: "films", summaryDays: 30 });
  assert.equal(all.summary.total, 5);
  assert.equal(all.summary.operation, "all");
  const noRows = await command(lease, "reader")("list", {
    sourceId: "films",
    summaryDays: 30,
  });
  assert.equal(noRows.summary.total, 0);
  assert.equal(noRows.summary.buckets.length, 0);
  assert.deepEqual(
    await run("list", {
      sourceId: "films",
      operation: "unknown",
      summaryDays: 30,
    }),
    { state: "invalid" },
  );
  assert.deepEqual(await run("list", { sourceId: "films", summaryDays: 366 }), {
    state: "invalid",
  });
  assert.deepEqual(
    await command(lease, "member")("list", {
      sourceId: "other-films",
      summaryDays: 30,
    }),
    { state: "not-visible" },
  );
  db.prepare(
    "DELETE FROM arr_instance_grants WHERE user_id='admin' AND instance_id='films'",
  ).run();
  assert.deepEqual(await run("list", { sourceId: "films", summaryDays: 30 }), {
    state: "not-visible",
  });
  grant.run("admin", "films", "read");
  assert.equal(
    (await run("list", { sourceId: "films", summaryDays: 30 })).summary.total,
    5,
  );
});

test("owner-only command preflight is exact, bounded, and never reserves or exposes another owner's records", async (t) => {
  const { file, db } = await fixture(t);
  const lease = await leaseFor(t, file);
  const run = command(lease);
  const target2 = { kind: "film", movieId: 9, tmdbId: 402 };
  const query = { sourceId: "films", targets: [movie, target2] };
  const no = (target) => ({ target, conflict: "none-observed" });
  assert.deepEqual(await run("preflight", query), {
    state: "preflight",
    entries: [no(movie), no(target2)],
  });
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM arr_command_intents").get().n,
    0,
  );
  const q = intent();
  assert.equal((await run("reserve", q)).state, "recorded");
  assert.deepEqual(await run("preflight", query), {
    state: "preflight",
    entries: [{ target: movie, conflict: "own-unresolved" }, no(target2)],
  });
  assert.deepEqual(await command(lease, "member")("preflight", query), {
    state: "preflight",
    entries: [no(movie), no(target2)],
  });
  assert.deepEqual(await command(lease, "reader")("preflight", query), {
    state: "preflight",
    entries: [no(movie), no(target2)],
  });
  assert.deepEqual(
    await run("preflight", {
      ...query,
      targets: [movie, { ...movie, tmdbId: 999 }],
    }),
    { state: "invalid" },
  );
  assert.deepEqual(await run("preflight", { ...query, targets: [episode] }), {
    state: "invalid-target",
  });
  assert.deepEqual(
    await run("preflight", {
      ...query,
      targets: Array.from({ length: 26 }, (_, i) => ({
        ...movie,
        movieId: i + 1,
      })),
    }),
    { state: "invalid" },
  );
  assert.deepEqual(
    await run("preflight", {
      ...query,
      targets: [movie],
      rawCommand: "ignored",
    }),
    { state: "invalid" },
  );
  assert.deepEqual(await run("preflight", { ...query, sourceId: "disabled" }), {
    state: "not-visible",
  });
  assert.deepEqual(await command(lease, "inactive")("preflight", query), {
    state: "not-visible",
  });
  assert.equal((await run("cancel", key(q))).state, "recorded");
  assert.deepEqual(await run("preflight", query), {
    state: "preflight",
    entries: [no(movie), no(target2)],
  });
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM arr_command_intents").get().n,
    1,
  );
});

test("terminal native reconciliation preserves acceptance and blocks a recent duplicate across owners", async (t) => {
  const { file, db } = await fixture(t),
    lease = await leaseFor(t, file),
    run = command(lease);
  const activation = randomUUID(),
    writeEpoch = randomUUID(),
    memberEpoch = randomUUID();
  db.prepare("INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)").run(
    "films",
    "https://fixture.invalid/",
    "fixture-envelope",
    "192.168.10.2",
    "7.0.3.10918",
    Date.now(),
    activation,
  );
  for (const [owner, epoch] of [
    ["admin", writeEpoch],
    ["member", memberEpoch],
  ])
    db.prepare("INSERT INTO arr_targeted_search_grants VALUES(?,?,?,?,?)").run(
      owner,
      "films",
      activation,
      epoch,
      Date.now(),
    );
  const q = intent(movie, "films", "targeted-search");
  assert.equal((await run("reserve", q)).state, "recorded");
  const claimed = await run("claim", key(q));
  assert.equal(claimed.state, "claimed");
  const proof = { ...key(q), claimId: claimed.claimId };
  assert.equal((await run("admit-dispatch", proof)).state, "admitted");
  const accepted = (
    await run("settle", { ...proof, outcome: "accepted", nativeCommandId: 431 })
  ).receipt;
  assert.equal(accepted.state, "accepted");
  assert.equal(accepted.reconciliation, undefined);
  const evidence = {
    ...key(q),
    writeEpoch,
    nativeCommandId: 431,
    receiptUpdatedAtMs: Date.parse(accepted.updatedAt),
    queuedAtMs: Date.parse(accepted.dispatchAdmittedAt),
    observedAtMs: Date.now(),
    terminalStatus: "completed",
  };
  assert.deepEqual(
    await run("reconcile-targeted", {
      ...evidence,
      terminalStatus: "orphaned",
    }),
    { state: "invalid" },
  );
  assert.deepEqual(
    await run("reconcile-targeted", { ...evidence, nativeCommandId: 432 }),
    { state: "invalid-result" },
  );
  assert.deepEqual(
    await run("reconcile-targeted", { ...evidence, writeEpoch: randomUUID() }),
    { state: "not-visible" },
  );
  assert.deepEqual(
    await run("reconcile-targeted", {
      ...evidence,
      queuedAtMs: evidence.queuedAtMs - 121000,
    }),
    { state: "invalid-result" },
  );
  assert.deepEqual(
    await run("reconcile-targeted", {
      ...evidence,
      observedAtMs: Date.now() - 31000,
    }),
    { state: "invalid-result" },
  );
  assert.deepEqual(
    await command(lease, "member")("reconcile-targeted", {
      ...evidence,
      writeEpoch: memberEpoch,
    }),
    { state: "not-visible" },
  );
  assert.throws(() =>
    db
      .prepare("UPDATE arr_command_intents SET reconciled_at_ms=? WHERE id=?")
      .run(Date.now(), q.operationId),
  );
  assert.equal(
    (await run("reserve", intent(movie, "films", "targeted-search"))).state,
    "target-unresolved",
  );
  const result = await run("reconcile-targeted", evidence);
  assert.equal(result.state, "recorded");
  assert.equal(result.receipt.state, "accepted");
  assert.deepEqual(result.receipt.events, accepted.events);
  assert.equal(result.receipt.nativeCommandId, 431);
  assert.equal(result.receipt.updatedAt, accepted.updatedAt);
  assert.equal(
    result.receipt.reconciliation.evidence,
    "current-activation-terminal-native-command",
  );
  assert.equal(result.receipt.reconciliation.status, "completed");
  assert.equal(result.receipt.transfer, "not-checked");
  assert.equal(result.receipt.file, "not-checked");
  assert.equal(
    (await run("preflight", { sourceId: "films", targets: [movie] })).entries[0]
      .conflict,
    "own-recent",
  );
  assert.equal(
    (await run("reserve", intent(movie, "films", "targeted-search"))).state,
    "target-unresolved",
  );
  assert.equal(
    (
      await command(lease, "member")(
        "reserve",
        intent(movie, "films", "targeted-search"),
      )
    ).state,
    "target-unresolved",
  );
  assert.deepEqual(
    (await run("reconcile-targeted", evidence)).receipt,
    result.receipt,
  );
  // Move the entire fictitious journal cohort back together to test the
  // cooldown boundary without sleeping; no real commands are involved.
  const shift = 25 * 60 * 60_000;
  db.prepare(
    `UPDATE arr_command_intents SET created_at_ms=created_at_ms-?,updated_at_ms=updated_at_ms-?,
  dispatch_admitted_at_ms=dispatch_admitted_at_ms-?,reconciled_queued_at_ms=reconciled_queued_at_ms-?,
  reconciled_observed_at_ms=reconciled_observed_at_ms-?,reconciled_at_ms=reconciled_at_ms-? WHERE id=?`,
  ).run(shift, shift, shift, shift, shift, shift, q.operationId);
  db.prepare(
    "UPDATE arr_command_events SET observed_at_ms=observed_at_ms-? WHERE command_id=?",
  ).run(shift, q.operationId);
  assert.equal(
    (await run("preflight", { sourceId: "films", targets: [movie] })).entries[0]
      .conflict,
    "none-observed",
  );
  const next = intent(movie, "films", "targeted-search");
  assert.equal(
    (await command(lease, "member")("reserve", next)).state,
    "recorded",
  );
  assert.equal(
    (await run("reserve", intent(movie, "films", "targeted-search"))).state,
    "target-unresolved",
  );
  const old = await run("read", key(q));
  assert.equal(old.receipt.state, "accepted");
  assert.equal(old.receipt.reconciliation.status, "completed");
});

test("linked manual batch receipts are immutable, owner-only and filterable without broadening native targets", async (t) => {
  const { file, db } = await fixture(t),
    lease = await leaseFor(t, file),
    run = command(lease);
  const reference = randomUUID(),
    activation = randomUUID(),
    epoch = randomUUID();
  const first = {
    ...intent(movie, "films", "targeted-search"),
    batch: { reference, position: 1, size: 2 },
  };
  assert.deepEqual(await run("reserve", first), { state: "not-visible" });
  db.prepare("INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)").run(
    "films",
    "https://fixture.invalid/",
    "fixture-envelope",
    "192.168.10.2",
    "7.0.3.10918",
    Date.now(),
    activation,
  );
  db.prepare("INSERT INTO arr_targeted_search_grants VALUES(?,?,?,?,?)").run(
    "admin",
    "films",
    activation,
    epoch,
    Date.now(),
  );
  const a = await run("reserve", first);
  assert.equal(a.state, "recorded");
  assert.deepEqual(a.receipt.batch, first.batch);
  assert.equal((await run("reserve", first)).state, "replayed");
  assert.equal(
    (await run("reserve", { ...first, batch: { ...first.batch, position: 2 } }))
      .state,
    "conflict",
  );
  const secondTarget = { ...movie, movieId: 9, tmdbId: 402 };
  assert.equal(
    (
      await run("reserve", {
        ...intent(secondTarget, "films", "targeted-search"),
        batch: { reference, position: 1, size: 2 },
      })
    ).state,
    "conflict",
  );
  assert.equal(
    (
      await run("reserve", {
        ...intent(secondTarget, "films", "targeted-search"),
        batch: { reference, position: 2, size: 3 },
      })
    ).state,
    "conflict",
  );
  const second = {
    ...intent(secondTarget, "films", "targeted-search"),
    batch: { reference, position: 2, size: 2 },
  };
  assert.equal((await run("reserve", second)).state, "recorded");
  const independent = intent(
    { ...movie, movieId: 11, tmdbId: 411 },
    "films",
    "targeted-search",
  );
  assert.equal((await run("reserve", independent)).state, "recorded");
  assert.equal((await run("list", { sourceId: "films" })).receipts.length, 3);
  const list = await run("list", { sourceId: "films", batchRef: reference });
  assert.equal(list.state, "listed");
  assert.equal(list.receipts.length, 2);
  assert.ok(list.receipts.every((row) => row.batch?.reference === reference));
  assert.deepEqual(
    (
      await command(lease, "member")("list", {
        sourceId: "films",
        batchRef: reference,
      })
    ).receipts,
    [],
  );
  assert.deepEqual(
    await run("list", {
      sourceId: "films",
      batchRef: reference,
      summaryDays: 7,
    }),
    { state: "invalid" },
  );
  assert.deepEqual(
    await run("list", {
      sourceId: "films",
      batchRef: reference,
      after: {
        operationId: independent.operationId,
        createdAtMs: Date.parse(
          (await run("read", key(independent))).receipt.createdAt,
        ),
      },
    }),
    { state: "not-visible" },
  );
});
