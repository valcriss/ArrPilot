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
    db.prepare(
      "INSERT INTO web_sessions VALUES ('session','admin',?,?,?, ?,NULL)",
    ).run(sessionDigest, now - 1000, now - 500, now + 60000);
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
      db.prepare(
        "INSERT INTO web_sessions VALUES('session','admin',?,?,?, ?,NULL)",
      ).run(digest, now - 1000, now - 500, now + 60000);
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
