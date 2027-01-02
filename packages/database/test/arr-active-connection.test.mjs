import {
  seedFictionalPasswordCredential,
  recordFictionalMfaSession,
} from "./fictional-mfa-session.mjs";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createSecretEnvelope } from "@arrpilot/security";
import { acquireStartupDatabase } from "../dist/index.mjs";
import { enableDatabaseWal } from "../src/wal-maintenance.mjs";
import { resetRestoredAccess } from "../src/local-recovery-impact.mjs";
import { checkLocalRecoveryKeys } from "../src/local-recovery-keys.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

test("activation requires exact draft, fresh authenticated admin session and explicit current grant; restore returns to draft", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-active-"));
  const file = join(dir, "active.db");
  const cleanup = [() => rm(dir, { recursive: true, force: true })];
  t.after(async () => {
    for (const work of cleanup.reverse()) await work();
  });
  applyMigrations(file);
  await enableDatabaseWal(file);
  // Never keep a second SQLite engine connection open across Prisma calls.
  const sql = (work) => {
    const db = new DatabaseSync(file);
    try {
      return work(db);
    } finally {
      db.close();
    }
  };
  const envelope = createSecretEnvelope(
    "fixture",
    new Map([["fixture", Buffer.alloc(32, 32)]]),
  );
  const sessionDigest = Buffer.alloc(32, 10),
    now = Date.now();
  sql((db) => {
    const insert = db.prepare(
      "INSERT INTO user_accounts (id,email_normalized,is_active,role_key,created_at) VALUES (?,?,1,?,CURRENT_TIMESTAMP)",
    );
    insert.run("admin", "admin@example.invalid", "administrator");
    insert.run("other", "other@example.invalid", "user");
    const factor = envelope.seal(Buffer.alloc(20, 12), {
      purpose: "totp",
      ownerId: "admin",
      recordId: "factor",
    });
    db.prepare(
      "INSERT INTO totp_factors VALUES ('factor','admin',?,1,2,0)",
    ).run(factor);
    seedFictionalPasswordCredential(db, "admin", now - 2000);
    db.prepare(
      "INSERT INTO web_sessions VALUES ('session','admin',?,?,?, ?,NULL)",
    ).run(sessionDigest, now - 1000, now - 500, now + 60000);
    recordFictionalMfaSession(db, "admin", "session");
  });
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  cleanup.push(() => lease.release());
  const baseUrl = "https://sonarr.example.invalid/",
    apiKey = "fake-key";
  const draft = await lease.createArrDraft(
    "admin",
    { kind: "sonarr", name: "Test", baseUrl, apiKey },
    envelope,
  );
  const digest = createHash("sha256").update(apiKey).digest();
  const binding = await lease.readPrivateArrDraftBinding(
    "admin",
    draft.id,
    baseUrl,
    digest,
    envelope.open,
  );
  const input = {
    id: draft.id,
    revision: binding.revision,
    address: "192.168.10.2",
    version: "4.0.0.100",
    testedAt: now,
  };
  assert.equal(
    await lease.activateArrConnection("other", input, sessionDigest),
    false,
  );
  assert.equal(
    await lease.activateArrConnection("admin", input, Buffer.alloc(32)),
    false,
  );
  assert.equal(
    await lease.activateArrConnection(
      "admin",
      { ...input, testedAt: now - 600000 },
      sessionDigest,
    ),
    false,
  );
  assert.equal(
    await lease.activateArrConnection(
      "admin",
      { ...input, revision: "a".repeat(64) },
      sessionDigest,
    ),
    false,
  );
  sql((db) =>
    db
      .prepare("INSERT INTO arr_instance_grants VALUES (?,?,?)")
      .run("other", draft.id, "write"),
  );
  assert.deepEqual(await lease.listActiveArrSources("admin"), []);
  assert.equal(
    await lease.activateArrConnection("admin", input, sessionDigest),
    true,
  );
  assert.equal(
    await lease.activateArrConnection("admin", input, sessionDigest),
    false,
  );
  const grant = sql((db) =>
    db
      .prepare(
        "SELECT user_id,level FROM arr_instance_grants WHERE instance_id=?",
      )
      .all(draft.id),
  );
  assert.deepEqual(
    grant.map((r) => ({ ...r })),
    [{ user_id: "admin", level: "read" }],
  );
  const personal = await lease.readAccountSecurityNotifications(
    "admin",
    sessionDigest,
  );
  assert.equal(personal.count, 1);
  assert.equal(personal.items[0].code, "arr-read-grant-activated");
  assert.deepEqual(Object.keys(personal.items[0]).sort(), [
    "code",
    "id",
    "observedAtMs",
  ]);
  assert.equal(
    await lease.readAccountSecurityNotifications("other", sessionDigest),
    null,
  );
  assert.equal(
    await lease.readAccountSecurityNotifications("admin", Buffer.alloc(32)),
    null,
  );

  assert.equal(
    (await lease.listActiveArrSources("admin"))[0].state,
    "active-read-only",
  );
  assert.equal(
    (
      await lease.runArrCommandLedger("admin", "reserve", {
        sourceId: draft.id,
        operationId: randomUUID(),
        operation: "targeted-search",
        channel: "web",
        target: {
          kind: "episode",
          seriesId: 8,
          episodeId: 91,
          seasonNumber: 1,
          episodeNumber: 1,
        },
      })
    ).state,
    "not-visible",
  );
  assert.equal(
    await lease.readPrivateArrDraftBinding(
      "admin",
      draft.id,
      baseUrl,
      digest,
      envelope.open,
    ),
    null,
  );
  const active = await lease.readActiveArrBinding(
    "admin",
    draft.id,
    baseUrl,
    input.address,
    digest,
    envelope.open,
  );
  assert.notEqual(active.revision, binding.revision);
  // The actual activated admin has a read grant. A write-specific reader
  // must not open credentials before a current explicit grant exists.
  let opens = 0;
  const observedOpen = (encoded, context) => {
    opens++;
    return envelope.open(encoded, context);
  };
  const writeBinding = (actor = "admin") =>
    lease.readActiveArrWriteBinding(
      actor,
      draft.id,
      baseUrl,
      input.address,
      digest,
      observedOpen,
    );
  const writeKey = (revision = active.revision, epoch = undefined) =>
    lease.readActiveArrWriteKey(
      "admin",
      draft.id,
      baseUrl,
      input.address,
      digest,
      observedOpen,
      revision,
      epoch,
    );
  assert.equal(await writeBinding(), null);
  assert.equal(await writeKey(), null);
  assert.equal(opens, 0);
  const enable = {
    id: draft.id,
    revision: active.revision,
    expectedEpoch: null,
    enable: true,
  };
  assert.deepEqual(await lease.readTargetedSearchAccess("admin", draft.id), {
    revision: active.revision,
    writeEpoch: null,
    enabled: false,
  });
  assert.equal(
    await lease.changeTargetedSearchAccess("other", enable, sessionDigest),
    false,
  );
  assert.equal(
    await lease.changeTargetedSearchAccess(
      "admin",
      { ...enable, revision: "b".repeat(64) },
      sessionDigest,
    ),
    false,
  );
  assert.equal(
    await lease.changeTargetedSearchAccess("admin", enable, Buffer.alloc(32)),
    false,
  );
  // A raw legacy write grant is still not targeted-search consent.
  sql((db) =>
    db
      .prepare(
        "UPDATE arr_instance_grants SET level='write' WHERE user_id='admin' AND instance_id=?",
      )
      .run(draft.id),
  );
  assert.equal(await writeBinding(), null);
  assert.equal(await lease.readTargetedSearchAccess("admin", draft.id), null);
  sql((db) =>
    db
      .prepare(
        "UPDATE arr_instance_grants SET level='read' WHERE user_id='admin' AND instance_id=?",
      )
      .run(draft.id),
  );
  assert.equal(
    await lease.changeTargetedSearchAccess("admin", enable, sessionDigest),
    true,
  );
  assert.equal(
    await lease.changeTargetedSearchAccess("admin", enable, sessionDigest),
    false,
  );
  assert.deepEqual(
    (await lease.readAccountSecurityNotifications("admin", sessionDigest)).items
      .map((x) => x.code)
      .sort(),
    ["arr-read-grant-activated", "arr-write-grant-activated"],
  );
  const approved = await lease.readTargetedSearchAccess("admin", draft.id);
  assert.equal(approved.enabled, true);
  assert.equal(approved.revision, active.revision);
  assert.match(approved.writeEpoch, /^[a-f0-9-]{36}$/u);
  assert.deepEqual(await writeBinding(), {
    ...active,
    writeEpoch: approved.writeEpoch,
  });
  assert.equal(
    (await lease.listActiveArrSources("admin"))[0].state,
    "active-targeted-search",
  );
  assert.equal(await writeKey(), null);
  const owned = await writeKey(active.revision, approved.writeEpoch);
  assert.equal(owned.toString(), apiKey);
  owned.fill(0);
  assert.equal(await writeKey("0".repeat(64), approved.writeEpoch), null);
  assert.equal(await writeBinding("other"), null);
  const activationId = sql(
    (db) =>
      db
        .prepare(
          "SELECT activation_id FROM arr_instance_connections WHERE instance_id=?",
        )
        .get(draft.id).activation_id,
  );
  const draftInput = {
    sourceId: draft.id,
    activationId,
    writeEpoch: approved.writeEpoch,
    mode: "missing",
    nextRunMs: now + 86400000,
    intervalMs: 86400000,
    perRun: 10,
    perDay: 50,
    cooldownMs: 86400000,
    targets: [
      {
        target: {
          kind: "episode",
          seriesId: 8,
          episodeId: 91,
          seasonNumber: 1,
          episodeNumber: 1,
        },
        profileRevision: "a".repeat(64),
        priority: 20,
      },
    ],
  };
  assert.equal(
    await lease.createScheduledSearchDraft("other", draftInput, sessionDigest),
    null,
  );
  assert.equal(
    await lease.createScheduledSearchDraft(
      "admin",
      draftInput,
      Buffer.alloc(32),
    ),
    null,
  );
  for (const patch of [
    { status: "scheduled" },
    { schedulerConsent: true },
    { writeEpoch: randomUUID() },
    { activationId: randomUUID() },
    { nextRunMs: now - 1 },
    { perRun: 11 },
    { perDay: 51 },
    { cooldownMs: 1 },
    { targets: [...draftInput.targets, ...draftInput.targets] },
    {
      targets: [
        {
          ...draftInput.targets[0],
          target: { kind: "film", movieId: 5, tmdbId: 123 },
        },
      ],
    },
  ])
    assert.equal(
      await lease.createScheduledSearchDraft(
        "admin",
        { ...draftInput, ...patch },
        sessionDigest,
      ),
      null,
    );
  const scheduledDraft = await lease.createScheduledSearchDraft(
    "admin",
    draftInput,
    sessionDigest,
  );
  assert.equal(scheduledDraft.status, "draft");
  assert.equal(scheduledDraft.execution, "not-attempted");
  assert.deepEqual(
    await lease.listScheduledSearchDrafts("admin", draft.id, sessionDigest),
    [
      {
        id: scheduledDraft.id,
        createdAtMs: scheduledDraft.createdAtMs,
        visibility: "current",
      },
    ],
  );
  assert.equal(
    await lease.listScheduledSearchDrafts("other", draft.id, sessionDigest),
    null,
  );

  assert.equal(scheduledDraft.targets[0].target.episodeId, 91);
  assert.match(scheduledDraft.targets[0].key, /^[0-9a-f]{64}$/u);
  assert.deepEqual(
    await lease.readScheduledSearchDraft(
      "admin",
      scheduledDraft.id,
      sessionDigest,
    ),
    scheduledDraft,
  );
  assert.equal(
    await lease.readScheduledSearchDraft(
      "other",
      scheduledDraft.id,
      sessionDigest,
    ),
    null,
  );
  assert.equal(
    await lease.readScheduledSearchDraft(
      "admin",
      scheduledDraft.id,
      Buffer.alloc(32),
    ),
    null,
  );
  const cancelDraft = await lease.createScheduledSearchDraft(
    "admin",
    { ...draftInput, mode: "upgrade" },
    sessionDigest,
  );
  assert.equal(
    await lease.cancelScheduledSearchDraft(
      "other",
      cancelDraft.id,
      sessionDigest,
    ),
    false,
  );
  assert.equal(
    await lease.cancelScheduledSearchDraft(
      "admin",
      cancelDraft.id,
      sessionDigest,
    ),
    true,
  );
  assert.equal(
    await lease.cancelScheduledSearchDraft(
      "admin",
      cancelDraft.id,
      sessionDigest,
    ),
    false,
  );
  assert.equal(
    await lease.readScheduledSearchDraft(
      "admin",
      cancelDraft.id,
      sessionDigest,
    ),
    null,
  );
  sql((db) => {
    assert.throws(
      () =>
        db
          .prepare(
            "UPDATE arr_scheduled_search_drafts SET status='scheduled' WHERE id=?",
          )
          .run(scheduledDraft.id),
      /CHECK constraint failed/,
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM arr_command_intents").get().n,
      0,
    );
  });
  const command = (episodeId, operation = "targeted-search") => ({
    sourceId: draft.id,
    operationId: randomUUID(),
    operation,
    channel: "web",
    target: {
      kind: "episode",
      seriesId: 8,
      episodeId,
      seasonNumber: 1,
      episodeNumber: episodeId,
    },
  });
  const reserved = command(91),
    claimed = command(92);
  assert.equal(
    (
      await lease.runArrCommandLedger(
        "admin",
        "reserve",
        command(93, "release-grab"),
      )
    ).state,
    "not-visible",
  );
  assert.equal(
    (await lease.runArrCommandLedger("admin", "reserve", reserved)).state,
    "recorded",
  );
  assert.equal(
    (await lease.runArrCommandLedger("admin", "reserve", claimed)).state,
    "recorded",
  );
  const claim = await lease.runArrCommandLedger("admin", "claim", {
    sourceId: draft.id,
    operationId: claimed.operationId,
  });
  assert.equal(claim.state, "claimed");
  const disable = {
    ...enable,
    enable: false,
    expectedEpoch: approved.writeEpoch,
  };
  assert.equal(
    await lease.changeTargetedSearchAccess(
      "admin",
      { ...disable, expectedEpoch: randomUUID() },
      sessionDigest,
    ),
    false,
  );
  assert.equal(
    await lease.changeTargetedSearchAccess("admin", disable, sessionDigest),
    true,
  );
  assert.equal(
    await lease.changeTargetedSearchAccess("admin", disable, sessionDigest),
    false,
  );
  assert.equal(
    (
      await lease.runArrCommandLedger("admin", "read", {
        sourceId: draft.id,
        operationId: reserved.operationId,
      })
    ).receipt.state,
    "cancelled-before-dispatch",
  );
  assert.equal(
    (
      await lease.runArrCommandLedger("admin", "read", {
        sourceId: draft.id,
        operationId: claimed.operationId,
      })
    ).receipt.state,
    "outcome-unknown",
  );
  const before = opens;
  assert.equal(await writeBinding(), null);
  assert.equal(await writeKey(active.revision, approved.writeEpoch), null);
  assert.equal(opens, before);
  assert.equal(
    await lease.changeTargetedSearchAccess("admin", enable, sessionDigest),
    true,
  );
  assert.equal(
    await lease.readScheduledSearchDraft(
      "admin",
      scheduledDraft.id,
      sessionDigest,
    ),
    null,
  );
  assert.equal(
    await lease.createScheduledSearchDraft("admin", draftInput, sessionDigest),
    null,
  );
  assert.deepEqual(
    await lease.listScheduledSearchDrafts("admin", draft.id, sessionDigest),
    [
      {
        id: scheduledDraft.id,
        createdAtMs: scheduledDraft.createdAtMs,
        visibility: "stale",
      },
    ],
  );
  assert.equal(
    await lease.cancelScheduledSearchDraft(
      "admin",
      scheduledDraft.id,
      sessionDigest,
    ),
    true,
  );
  const newApproval = await lease.readTargetedSearchAccess("admin", draft.id);
  assert.notEqual(newApproval.writeEpoch, approved.writeEpoch);
  const restoreDraft = await lease.createScheduledSearchDraft(
    "admin",
    { ...draftInput, writeEpoch: newApproval.writeEpoch },
    sessionDigest,
  );
  assert.equal(restoreDraft.status, "draft");

  assert.equal(newApproval.revision, active.revision);
  assert.equal(await writeKey(active.revision, approved.writeEpoch), null);
  assert.equal(
    (
      await lease.runArrCommandLedger("admin", "admit-dispatch", {
        sourceId: draft.id,
        operationId: claimed.operationId,
        claimId: claim.claimId,
      })
    ).state,
    "not-visible",
  );
  assert.equal(
    await lease.changeTargetedSearchAccess(
      "admin",
      { ...disable, expectedEpoch: newApproval.writeEpoch },
      sessionDigest,
    ),
    true,
  );

  assert.equal(
    await lease.readActiveArrBinding(
      "other",
      draft.id,
      baseUrl,
      input.address,
      digest,
      envelope.open,
    ),
    null,
  );
  assert.equal(
    await lease.readActiveArrBinding(
      "admin",
      draft.id,
      baseUrl,
      "192.168.10.3",
      digest,
      envelope.open,
    ),
    null,
  );
  assert.equal(
    await lease.readActiveArrBinding(
      "admin",
      draft.id,
      baseUrl,
      input.address,
      Buffer.alloc(32),
      envelope.open,
    ),
    null,
  );
  const key = await lease.readActiveArrKey(
    "admin",
    draft.id,
    baseUrl,
    input.address,
    digest,
    envelope.open,
    active.revision,
  );
  assert.equal(key.toString(), apiKey);
  key.fill(0);
  assert.equal(
    await lease.disableArrConnection("other", draft.id, sessionDigest),
    false,
  );
  assert.equal(
    await lease.disableArrConnection("admin", draft.id, sessionDigest),
    true,
  );
  const revokedHistory = await lease.readAccountSecurityNotifications(
    "admin",
    sessionDigest,
  );
  assert.ok(
    revokedHistory.items.some((x) => x.code === "arr-write-grant-revoked"),
  );
  assert.ok(
    revokedHistory.items.some((x) => x.code === "arr-source-grant-revoked"),
  );
  assert.equal(
    await lease.readAccountSecurityNotifications("other", sessionDigest),
    null,
  );

  assert.equal(
    await lease.readActiveArrBinding(
      "admin",
      draft.id,
      baseUrl,
      input.address,
      digest,
      envelope.open,
    ),
    null,
  );
  const again = await lease.readPrivateArrDraftBinding(
    "admin",
    draft.id,
    baseUrl,
    digest,
    envelope.open,
  );
  assert.equal(
    await lease.activateArrConnection(
      "admin",
      { ...input, revision: again.revision, testedAt: Date.now() },
      sessionDigest,
    ),
    true,
  );
  assert.equal(
    await lease.readActiveArrKey(
      "admin",
      draft.id,
      baseUrl,
      input.address,
      digest,
      envelope.open,
      active.revision,
    ),
    null,
  );
  sql((db) =>
    db
      .prepare("DELETE FROM arr_instance_grants WHERE instance_id=?")
      .run(draft.id),
  );
  assert.equal(
    await lease.readActiveArrBinding(
      "admin",
      draft.id,
      baseUrl,
      input.address,
      digest,
      envelope.open,
    ),
    null,
  );
  assert.equal(
    await checkLocalRecoveryKeys(file, async () => envelope),
    "keys-verified",
  );
  await assert.rejects(
    checkLocalRecoveryKeys(file, async () => ({ open: () => null })),
    { code: "RECOVERY_KEY_INCOMPATIBLE" },
  );
  await lease.release();
  resetRestoredAccess(file);
  sql((db) => {
    const row = db
      .prepare(
        "SELECT status,write_epoch FROM arr_scheduled_search_drafts WHERE id=?",
      )
      .get(restoreDraft.id);
    assert.equal(row.status, "draft");
    assert.equal(row.write_epoch, newApproval.writeEpoch);
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM arr_scheduled_search_drafts WHERE status NOT IN ('draft','cancelled')",
        )
        .get().n,
      0,
    );
  });

  sql((db) => {
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM arr_instance_connections").get().n,
      0,
    );
    assert.equal(
      db
        .prepare("SELECT is_enabled AS n FROM arr_instances WHERE id=?")
        .get(draft.id).n,
      0,
    );
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM arr_instance_drafts WHERE instance_id=?",
        )
        .get(draft.id).n,
      1,
    );
  });
  const reopened = await acquireStartupDatabase(file);
  assert.equal(reopened.status, "verified");
  cleanup.push(() => reopened.release());
  assert.equal(
    await reopened.readActiveArrBinding(
      "admin",
      draft.id,
      baseUrl,
      input.address,
      digest,
      envelope.open,
    ),
    null,
  );
  assert.equal(
    (
      await reopened.readPrivateArrDraftBinding(
        "admin",
        draft.id,
        baseUrl,
        digest,
        envelope.open,
      )
    ).revision,
    binding.revision,
  );
  await reopened.release();
});

test("only an explicit fresh administrator review of a genuinely empty migration ledger releases its hold; restored/history remains held", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-empty-migration-review-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const key = createSecretEnvelope(
    "fixture",
    new Map([["fixture", Buffer.alloc(32, 32)]]),
  );
  const digest = Buffer.alloc(32, 15);
  for (const scenario of ["empty", "history", "restored"]) {
    const file = join(dir, scenario + ".db");
    applyMigrations(file);
    await enableDatabaseWal(file);
    const sql = (work) => {
      const db = new DatabaseSync(file);
      try {
        return work(db);
      } finally {
        db.close();
      }
    };
    const now = Date.now();
    sql((db) => {
      const insert = db.prepare(
        "INSERT INTO user_accounts (id,email_normalized,is_active,role_key,created_at) VALUES (?,?,1,?,CURRENT_TIMESTAMP)",
      );
      insert.run("admin", "admin@example.invalid", "administrator");
      insert.run("member", "member@example.invalid", "user");
      db.prepare(
        "INSERT INTO totp_factors VALUES('factor','admin',?,1,2,0)",
      ).run(
        key.seal(Buffer.alloc(20, 12), {
          purpose: "totp",
          ownerId: "admin",
          recordId: "factor",
        }),
      );
      seedFictionalPasswordCredential(db, "admin", now - 2000);
      db.prepare(
        "INSERT INTO web_sessions VALUES ('session','admin',?,?,?, ?,NULL)",
      ).run(digest, now - 1000, now - 500, now + 60000);
      recordFictionalMfaSession(db, "admin", "session");
      db.exec(
        "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES('fixture-source','sonarr','Fixture',1); INSERT INTO arr_instance_grants VALUES('admin','fixture-source','write');",
      );
    });
    let lease = await acquireStartupDatabase(file);
    assert.equal(lease.status, "verified");
    try {
      assert.deepEqual(
        await lease.readCommandMigrationReview("admin", digest),
        { state: "fresh", canConfirmEmptyMigration: false, reviewedAt: null },
      );
      assert.equal(
        await lease.confirmEmptyCommandMigrationReview("admin", digest),
        false,
      );
      if (scenario === "history") {
        assert.equal(
          (
            await lease.runArrCommandLedger("admin", "reserve", {
              sourceId: "fixture-source",
              operationId: randomUUID(),
              operation: "targeted-search",
              channel: "web",
              target: {
                kind: "episode",
                seriesId: 8,
                episodeId: 91,
                seasonNumber: 1,
                episodeNumber: 1,
              },
            })
          ).state,
          "recorded",
        );
      }
      sql((db) =>
        db
          .prepare(
            "UPDATE arr_command_ledger_state SET write_hold=1,hold_reason=? WHERE id=1",
          )
          .run(scenario === "restored" ? "restored" : "migration-review"),
      );
      const review = await lease.readCommandMigrationReview("admin", digest);
      assert.equal(
        review.state,
        scenario === "restored" ? "restored" : "migration-review",
      );
      assert.equal(review.canConfirmEmptyMigration, scenario === "empty");
      assert.equal(
        await lease.readCommandMigrationReview("member", digest),
        null,
      );
      assert.equal(
        await lease.confirmEmptyCommandMigrationReview("member", digest),
        false,
      );
      assert.equal(
        await lease.confirmEmptyCommandMigrationReview(
          "admin",
          Buffer.alloc(32),
        ),
        false,
      );
      sql((db) =>
        db
          .prepare("UPDATE web_sessions SET revoked_at_ms=? WHERE id='session'")
          .run(Date.now()),
      );
      assert.equal(
        await lease.confirmEmptyCommandMigrationReview("admin", digest),
        false,
      );
      sql((db) =>
        db
          .prepare(
            "UPDATE web_sessions SET revoked_at_ms=NULL WHERE id='session'",
          )
          .run(),
      );
      assert.equal(
        await lease.confirmEmptyCommandMigrationReview("admin", digest),
        scenario === "empty",
      );
      const witness = sql((db) =>
        db
          .prepare(
            "SELECT reviewer_id,reviewed_at_ms,evidence FROM arr_command_migration_review",
          )
          .all(),
      );
      assert.equal(witness.length, scenario === "empty" ? 1 : 0);
      if (scenario === "empty") {
        assert.equal(witness[0].reviewer_id, "admin");
        assert.equal(witness[0].evidence, "empty-migration-journal");
        assert.deepEqual(
          await lease.readCommandMigrationReview("admin", digest),
          {
            state: "migration-reviewed",
            canConfirmEmptyMigration: false,
            reviewedAt: new Date(witness[0].reviewed_at_ms).toISOString(),
          },
        );
        assert.equal(
          await lease.confirmEmptyCommandMigrationReview("admin", digest),
          false,
        );
        assert.equal(
          sql(
            (db) =>
              db.prepare("SELECT count(*) AS n FROM arr_command_intents").get()
                .n,
          ),
          0,
        );
      } else {
        assert.equal(
          sql(
            (db) =>
              db
                .prepare(
                  "SELECT write_hold FROM arr_command_ledger_state WHERE id=1",
                )
                .get().write_hold,
          ),
          1,
        );
      }
    } finally {
      await lease.release();
    }
    if (scenario === "empty") {
      resetRestoredAccess(file);
      assert.deepEqual(
        sql((db) => ({
          ...db
            .prepare(
              "SELECT write_hold,hold_reason FROM arr_command_ledger_state WHERE id=1",
            )
            .get(),
        })),
        { write_hold: 1, hold_reason: "restored" },
      );
      // The old administrative witness is historical only. Restoration
      // revokes sessions and independently holds command dispatch.
      assert.equal(
        sql(
          (db) =>
            db
              .prepare("SELECT count(*) AS n FROM arr_command_migration_review")
              .get().n,
        ),
        1,
      );
    }
  }
});

test("release grab grant is distinct from general/targeted access; exact epoch, revocation and restoration fence durable claims", async (t) => {
  const { readReleaseGrabAccessUnderLease, changeReleaseGrabAccessUnderLease } =
    await import("../dist/arr-active-connection.js");
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-grab-access-")),
    file = join(dir, "active.db");
  const cleanup = [() => rm(dir, { recursive: true, force: true })];
  t.after(async () => {
    for (const work of cleanup.reverse()) await work();
  });
  applyMigrations(file);
  await enableDatabaseWal(file);
  const sql = (work) => {
    const db = new DatabaseSync(file);
    try {
      return work(db);
    } finally {
      db.close();
    }
  };
  const envelope = createSecretEnvelope(
    "fixture",
    new Map([["fixture", Buffer.alloc(32, 32)]]),
  );
  const digest = Buffer.alloc(32, 10),
    now = Date.now();
  sql((db) => {
    const insert = db.prepare(
      "INSERT INTO user_accounts (id,email_normalized,is_active,role_key,created_at) VALUES (?,?,1,?,CURRENT_TIMESTAMP)",
    );
    insert.run("admin", "admin@example.invalid", "administrator");
    insert.run("other", "other@example.invalid", "user");
    db.prepare(
      "INSERT INTO totp_factors VALUES ('factor','admin',?,1,2,0)",
    ).run(
      envelope.seal(Buffer.alloc(20, 12), {
        purpose: "totp",
        ownerId: "admin",
        recordId: "factor",
      }),
    );
    seedFictionalPasswordCredential(db, "admin", now - 2000);
    db.prepare(
      "INSERT INTO web_sessions VALUES ('session','admin',?,?,?, ?,NULL)",
    ).run(digest, now - 1000, now - 500, now + 60000);
    recordFictionalMfaSession(db, "admin", "session");
  });
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  cleanup.push(() => lease.release());
  const baseUrl = "https://radarr.example.invalid/",
    apiKey = "fake-key";
  const draft = await lease.createArrDraft(
    "admin",
    { kind: "radarr", name: "Synthetic", baseUrl, apiKey },
    envelope,
  );
  const draftBinding = await lease.readPrivateArrDraftBinding(
    "admin",
    draft.id,
    baseUrl,
    createHash("sha256").update(apiKey).digest(),
    envelope.open,
  );
  assert.equal(
    await lease.activateArrConnection(
      "admin",
      {
        id: draft.id,
        revision: draftBinding.revision,
        address: "192.168.10.2",
        version: "7.0.3.10918",
        testedAt: now,
      },
      digest,
    ),
    true,
  );
  const read = () =>
    readReleaseGrabAccessUnderLease(file, "admin", draft.id, digest);
  const original = read();
  assert.equal(original.enabled, false);
  assert.equal(original.writeHeld, false);
  const change = (input, who = "admin", token = digest) =>
    changeReleaseGrabAccessUnderLease(file, who, input, token);
  const grant = {
    id: draft.id,
    revision: original.revision,
    expectedEpoch: null,
    enable: true,
  };
  const command = (movieId, operation = "release-grab") => ({
    sourceId: draft.id,
    operationId: randomUUID(),
    operation,
    channel: "web",
    target: { kind: "film", movieId, tmdbId: 400 + movieId },
  });
  const ledger = (action, value) =>
    lease.runArrCommandLedger("admin", action, value);
  const key = (x) => ({ sourceId: x.sourceId, operationId: x.operationId });
  assert.equal((await ledger("reserve", command(8))).state, "not-visible");
  assert.equal(change(grant, "other"), false);
  assert.equal(change(grant, "admin", Buffer.alloc(32)), false);
  assert.equal(change({ ...grant, revision: "a".repeat(64) }), false);
  sql((db) =>
    db
      .prepare(
        "UPDATE arr_command_ledger_state SET write_hold=1,hold_reason='restored' WHERE id=1",
      )
      .run(),
  );
  assert.equal(read().writeHeld, true);
  assert.equal(change(grant), false);
  sql((db) =>
    db
      .prepare(
        "UPDATE arr_command_ledger_state SET write_hold=0,hold_reason='fresh' WHERE id=1",
      )
      .run(),
  );
  assert.equal(change(grant), true);
  const approved = read();
  assert.equal(approved.enabled, true);
  assert.equal(
    (await lease.listActiveArrSources("admin"))[0].releaseGrabEnabled,
    true,
  );
  assert.ok(approved.writeEpoch);
  assert.deepEqual(
    await lease.readReleaseGrabAccess("admin", draft.id, digest),
    approved,
  );
  const nativeKeyDigest = createHash("sha256").update(apiKey).digest();
  const readKey = (
    epoch = approved.writeEpoch,
    rev = approved.revision,
    pin = nativeKeyDigest,
    session = digest,
  ) =>
    lease.readActiveReleaseGrabKey(
      "admin",
      draft.id,
      baseUrl,
      "192.168.10.2",
      pin,
      envelope.open,
      rev,
      approved.activationId,
      epoch,
      session,
    );
  sql((db) =>
    db
      .prepare(
        "UPDATE arr_command_ledger_state SET write_hold=1,hold_reason='restored' WHERE id=1",
      )
      .run(),
  );
  assert.equal(await readKey(), null);
  assert.equal(
    (await lease.listActiveArrSources("admin"))[0].releaseGrabEnabled,
    undefined,
  );
  sql((db) =>
    db
      .prepare(
        "UPDATE arr_command_ledger_state SET write_hold=0,hold_reason='fresh' WHERE id=1",
      )
      .run(),
  );
  const nativeKey = await readKey();
  assert.equal(nativeKey?.toString("ascii"), apiKey);
  nativeKey.fill(0);
  assert.equal(await readKey(randomUUID()), null);
  assert.equal(await readKey(approved.writeEpoch, "a".repeat(64)), null);
  assert.equal(
    await readKey(approved.writeEpoch, approved.revision, Buffer.alloc(32)),
    null,
  );
  assert.equal(
    await readKey(
      approved.writeEpoch,
      approved.revision,
      nativeKeyDigest,
      Buffer.alloc(32),
    ),
    null,
  );

  assert.equal(change(grant), false);
  assert.equal(
    sql(
      (db) =>
        db
          .prepare(
            "SELECT level FROM arr_instance_grants WHERE user_id='admin' AND instance_id=?",
          )
          .get(draft.id).level,
    ),
    "read",
  );
  assert.equal(
    (await ledger("reserve", command(9, "targeted-search"))).state,
    "not-visible",
  );
  const releaseEvidence = {
    activationId: approved.activationId,
    fingerprint: {
      version: 1,
      generation: "12".repeat(32),
      scope: "23".repeat(32),
      reference: "34".repeat(32),
      torrent: "45".repeat(32),
    },
  };
  const done = { ...command(8), releaseEvidence },
    claimed = {
      ...command(9),
      releaseEvidence: {
        ...releaseEvidence,
        fingerprint: { ...releaseEvidence.fingerprint, scope: "67".repeat(32) },
      },
    },
    reserved = command(10);
  assert.equal(
    (
      await ledger("reserve", {
        ...command(7),
        releaseEvidence: { ...releaseEvidence, activationId: randomUUID() },
      })
    ).state,
    "not-visible",
  );
  assert.equal(
    (
      await ledger("reserve", {
        ...command(7, "targeted-search"),
        releaseEvidence,
      })
    ).state,
    "invalid",
  );
  assert.equal(
    (
      await ledger("reserve", {
        ...command(7),
        releaseEvidence: {
          ...releaseEvidence,
          fingerprint: {
            ...releaseEvidence.fingerprint,
            reference: "https://private.invalid",
          },
        },
      })
    ).state,
    "invalid",
  );
  const reservedDone = await ledger("reserve", done);
  assert.equal(reservedDone.state, "recorded");
  assert.equal(reservedDone.releaseEvidenceRecorded, true);
  assert.ok(
    !JSON.stringify(reservedDone).includes(
      releaseEvidence.fingerprint.reference,
    ),
  );
  assert.equal(
    (await ledger("read-release-evidence", key(done))).state,
    "not-visible",
  );
  assert.equal((await ledger("reserve", done)).state, "replayed");
  assert.equal(
    (
      await ledger("reserve", {
        ...done,
        releaseEvidence: {
          ...releaseEvidence,
          fingerprint: {
            ...releaseEvidence.fingerprint,
            reference: "56".repeat(32),
          },
        },
      })
    ).state,
    "conflict",
  );
  const { releaseEvidence: unusedEvidence, ...withoutEvidence } = done;
  assert.ok(unusedEvidence);
  assert.equal((await ledger("reserve", withoutEvidence)).state, "conflict");
  const proof = await ledger("claim", key(done));
  assert.equal(proof.state, "claimed");
  assert.equal(
    (await ledger("admit-dispatch", { ...key(done), claimId: proof.claimId }))
      .state,
    "admitted",
  );
  const accepted = await ledger("settle", {
    ...key(done),
    claimId: proof.claimId,
    outcome: "accepted",
  });
  assert.equal(accepted.receipt.state, "accepted");
  assert.equal(accepted.receipt.nativeCommandId, null);
  assert.ok(
    !JSON.stringify(accepted).includes(releaseEvidence.fingerprint.reference),
  );
  assert.deepEqual(await ledger("read-release-evidence", key(done)), {
    state: "release-evidence",
    activationId: approved.activationId,
    fingerprint: releaseEvidence.fingerprint,
  });
  assert.equal(
    (
      await lease.runArrCommandLedger(
        "member",
        "read-release-evidence",
        key(done),
      )
    ).state,
    "not-visible",
  );
  assert.throws(
    () =>
      sql((db) =>
        db
          .prepare(
            "UPDATE arr_release_grab_evidence SET reference_digest=? WHERE command_id=?",
          )
          .run("56".repeat(32), done.operationId),
      ),
    /immutable release evidence/,
  );
  const stored = sql((db) =>
    db
      .prepare(
        "SELECT release_grab_write_epoch,targeted_write_epoch FROM arr_command_intents WHERE id=?",
      )
      .get(done.operationId),
  );
  assert.equal(stored.release_grab_write_epoch, approved.writeEpoch);
  assert.equal(stored.targeted_write_epoch, null);
  assert.throws(
    () =>
      sql((db) =>
        db
          .prepare(
            "UPDATE arr_command_intents SET release_grab_write_epoch=? WHERE id=?",
          )
          .run(randomUUID(), done.operationId),
      ),
    /immutable release grab provenance/,
  );
  assert.equal((await ledger("reserve", claimed)).state, "recorded");
  const inFlight = await ledger("claim", key(claimed));
  assert.equal(inFlight.state, "claimed");
  assert.equal(
    (
      await ledger("admit-dispatch", {
        ...key(claimed),
        claimId: inFlight.claimId,
      })
    ).state,
    "admitted",
  );
  assert.equal((await ledger("reserve", reserved)).state, "recorded");
  const revoke = {
    ...grant,
    enable: false,
    expectedEpoch: approved.writeEpoch,
  };
  assert.equal(change({ ...revoke, expectedEpoch: randomUUID() }), false);
  assert.equal(change(revoke), true);
  assert.equal(read().enabled, false);
  // Revoking a write approval does not grant writes or erase a prior bounded
  // observation; the unchanged active read binding/owner can still inspect it.
  assert.deepEqual(await ledger("read-release-evidence", key(done)), {
    state: "release-evidence",
    activationId: approved.activationId,
    fingerprint: releaseEvidence.fingerprint,
  });
  assert.equal(
    (await lease.listActiveArrSources("admin"))[0].releaseGrabEnabled,
    undefined,
  );
  assert.equal(await readKey(), null);
  assert.equal(
    (await ledger("read", key(claimed))).receipt.state,
    "outcome-unknown",
  );
  assert.deepEqual(await ledger("read-release-evidence", key(claimed)), {
    state: "release-evidence",
    activationId: approved.activationId,
    fingerprint: claimed.releaseEvidence.fingerprint,
  });
  assert.equal(
    (await ledger("read", key(reserved))).receipt.state,
    "cancelled-before-dispatch",
  );
  assert.equal(
    (
      await ledger("settle", {
        ...key(claimed),
        claimId: inFlight.claimId,
        outcome: "accepted",
      })
    ).state,
    "not-visible",
  );
  assert.equal(change(grant), true);
  assert.notEqual(read().writeEpoch, approved.writeEpoch);
  assert.equal(
    (await ledger("reserve", command(9))).state,
    "target-unresolved",
  );
  assert.equal((await ledger("claim", key(reserved))).state, "not-visible");
  // Anonymizing the intent must also erase the receipt-specific evidence.
  sql((db) =>
    db
      .prepare("UPDATE arr_command_intents SET creator_id=NULL WHERE id=?")
      .run(done.operationId),
  );
  assert.equal(
    sql(
      (db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM arr_release_grab_evidence WHERE command_id=?",
          )
          .get(done.operationId).n,
    ),
    0,
  );
  assert.equal(
    (await ledger("read-release-evidence", key(done))).state,
    "not-visible",
  );
  await lease.release();
  cleanup.pop();
  resetRestoredAccess(file);
  assert.equal(
    sql(
      (db) =>
        db.prepare("SELECT count(*) AS n FROM arr_release_grab_grants").get().n,
    ),
    0,
  );
  assert.equal(read(), null);
  const restoredLease = await acquireStartupDatabase(file);
  assert.equal(restoredLease.status, "verified");
  try {
    assert.equal(
      (
        await restoredLease.runArrCommandLedger(
          "admin",
          "read-release-evidence",
          key(claimed),
        )
      ).state,
      "not-visible",
    );
  } finally {
    await restoredLease.release();
  }
});

test("production native command material is exact operation, actor, pin and grant bound", async (t) => {
  const dir = await mkdtemp(
    join(tmpdir(), "arrpilot-native-command-material-"),
  );
  const file = join(dir, "database.sqlite");
  const cleanup = [() => rm(dir, { recursive: true, force: true })];
  t.after(async () => {
    for (const work of cleanup.reverse()) await work();
  });
  applyMigrations(file);
  await enableDatabaseWal(file);
  const now = Date.now(),
    actor = "admin",
    source = "arr-00000000-0000-0000-0000-000000000022",
    activation = randomUUID(),
    targetEpoch = randomUUID(),
    releaseEpoch = randomUUID();
  const baseUrl = "https://synthetic.invalid/",
    address = "192.168.244.1",
    key = "fictional-key";
  const digest = createHash("sha256").update(key).digest(),
    session = Buffer.alloc(32, 23);
  const envelope = createSecretEnvelope(
    "fixture",
    new Map([["fixture", Buffer.alloc(32, 32)]]),
  );
  const sealed = envelope.seal(Buffer.from(key), {
    purpose: "arr-api-key",
    ownerId: "arrpilot-instance",
    recordId: source,
  });
  const sql = (work) => {
    const db = new DatabaseSync(file);
    try {
      db.exec("PRAGMA foreign_keys=ON");
      return work(db);
    } finally {
      db.close();
    }
  };
  sql((db) => {
    db.prepare(
      "INSERT INTO user_accounts VALUES(?,?,1,'administrator',CURRENT_TIMESTAMP)",
    ).run(actor, "admin@fixture.invalid");
    seedFictionalPasswordCredential(db, actor, now - 2000);
    db.prepare("INSERT INTO totp_factors VALUES('factor',?,?,1,2,0)").run(
      actor,
      envelope.seal(Buffer.alloc(20, 12), {
        purpose: "totp",
        ownerId: actor,
        recordId: "factor",
      }),
    );
    db.prepare("INSERT INTO web_sessions VALUES('session',?,?,?,?,?,NULL)").run(
      actor,
      session,
      now - 1000,
      now - 500,
      now + 60000,
    );
    recordFictionalMfaSession(db, actor, "session");
    db.prepare("INSERT INTO arr_instances VALUES(?,?,?,1)").run(
      source,
      "radarr",
      "Fixture",
    );
    db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,?)").run(
      actor,
      source,
      "write",
    );
    db.prepare(
      "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
    ).run(source, baseUrl, sealed, address, "7.0.3.10918", now, activation);
    db.prepare("INSERT INTO arr_targeted_search_grants VALUES(?,?,?,?,?)").run(
      actor,
      source,
      activation,
      targetEpoch,
      now,
    );
    db.prepare("INSERT INTO arr_release_grab_grants VALUES(?,?,?,?,?)").run(
      actor,
      source,
      activation,
      releaseEpoch,
      now,
    );
  });
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  cleanup.push(() => lease.release());
  const { createSecretKey } = await import("node:crypto");
  const consent = await lease.openProductionOAuthReadGrants({
    issuer: "https://arrpilot.example.com",
    grantKey: createSecretKey(Buffer.alloc(32, 42)),
    enableTargetedSearchWrite: true,
    enableReleaseGrabWrite: true,
  });
  cleanup.push(() => consent.close());
  const targetReview = await consent.commandConsentRevision(
    actor,
    source,
    "targeted-search",
    session,
  );
  const releaseReview = await consent.commandConsentRevision(
    actor,
    source,
    "release-grab",
    session,
  );
  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        source,
        "radarr",
        baseUrl,
        sealed,
        address,
        String(now),
        "7.0.3.10918",
        activation,
      ]),
    )
    .digest("hex");
  const client = "https://chatgpt.com/oauth/client.json",
    grantId = "fixture-grant";
  assert.equal(
    await consent.activate({
      clientId: client,
      grantId,
      accountId: actor,
      sessionDigest: session,
      sources: [source],
      revisions: { [source]: revision },
      commandRevisions: {
        [source]: {
          "targeted-search": targetReview,
          "release-grab": releaseReview,
        },
      },
      scope:
        "library:read quality:read downloads:read releases:search preferences:read downloads:write release:grab",
    }),
    true,
  );
  const signal = new globalThis.AbortController();
  const authority = await consent.nativeCommandAuthority(
    client,
    grantId,
    actor,
    source,
    "targeted-search",
    Math.floor(now / 1000) + 60,
    signal.signal,
  );
  let opened = 0;
  const open = (...args) => {
    opened++;
    return envelope.open(...args);
  };
  const get = (
    operation = "targeted-search",
    pin = address,
    credential = authority,
  ) =>
    lease.readProductionNativeCommandBinding(
      actor,
      source,
      baseUrl,
      pin,
      digest,
      credential,
      operation,
      open,
    );
  assert.equal(await get("release-grab"), null);
  assert.equal(await get("targeted-search", "192.168.244.2"), null);
  assert.equal(await get("targeted-search", address, session), null);
  assert.equal(opened, 0);
  assert.equal((await get()).writeEpoch, targetEpoch);
  assert.equal(opened, 1);
  const readKey = () =>
    lease.readProductionNativeCommandKey(
      actor,
      source,
      baseUrl,
      address,
      digest,
      authority,
      "targeted-search",
      open,
      revision,
      activation,
      targetEpoch,
    );
  const secret = await readKey();
  assert.equal(secret.toString(), key);
  secret.fill(0);
  await consent.revokeGrant(client, grantId, actor);
  const count = opened;
  assert.equal(await get(), null);
  assert.equal(await readKey(), null);
  assert.equal(opened, count);
});
