import {
  seedFictionalPasswordCredential,
  recordFictionalMfaSession,
} from "../test/fictional-mfa-session.mjs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { randomUUID, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSecretEnvelope } from "@arrpilot/security";
import {
  createScheduledSearchDraftUnderLease,
  cancelScheduledSearchDraftUnderLease,
  readTargetedSearchAccessUnderLease,
  changeTargetedSearchAccessUnderLease,
} from "./arr-active-connection.js";
import {
  readSchedulerApprovalUnderLease as preview,
  readSchedulerInventoryUnderLease as inventory,
  listSchedulerRulesUnderLease as listRules,
  listSchedulerMaintenanceUnderLease as listMaintenance,
  listSchedulerReceiptsUnderLease as listReceipts,
  readSchedulerReceiptUnderLease as readReceipt,
  reconcileSchedulerReceiptUnderLease as reconcileReceipt,
  readSchedulerHealthBindingUnderLease as health,
  createSchedulerMaintenanceUnderLease as maintenance,
  cancelSchedulerMaintenanceUnderLease as cancelMaintenance,
  approveSchedulerRuleUnderLease as approve,
  cancelSchedulerRuleUnderLease as cancel,
  listDueSchedulerRulesUnderLease as due,
  claimSchedulerRunUnderLease as claim,
  readSchedulerRunUnderLease as readRun,
  runSchedulerCommandUnderLease as command,
  finishSchedulerRunUnderLease as finish,
  type SchedulerObservation,
} from "./scheduled-search-runtime.js";
import {
  parseCommandLedgerRequest,
  runCommandLedgerUnderLease,
  recoverInterruptedCommandsUnderLease,
} from "./arr-command-ledger.mjs";
import {
  resetRestoredAccess,
  previewRestoreImpact,
} from "./local-recovery-impact.mjs";
const day = 86_400_000,
  start = 1_800_000_000_000;
const migrationRoot = new URL("../prisma/migrations/", import.meta.url);
const migrations = readdirSync(migrationRoot, { withFileTypes: true })
  .filter((x) => x.isDirectory())
  .sort((a, b) => a.name.localeCompare(b.name))
  .map((x) => x.name);
function migrate(db: DatabaseSync, names = migrations) {
  for (const name of names)
    db.exec(
      readFileSync(new URL(name + "/migration.sql", migrationRoot), "utf8"),
    );
}
const envelope = createSecretEnvelope(
  "fixture",
  new Map([["fixture", Buffer.alloc(32, 32)]]),
);
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "arrpilot-scheduler-vt-")),
    file = join(dir, "test.db");
  const db = new DatabaseSync(file, { allowExtension: false });
  db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
  migrate(db);
  let at = start;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => at);
  const admin = (actor: string) => {
    const token = randomBytes(32),
      factor = randomUUID();
    db.prepare(
      "INSERT INTO user_accounts VALUES (?,?,1,'administrator',CURRENT_TIMESTAMP)",
    ).run(actor, actor + "@fixture.invalid");
    db.prepare("INSERT INTO totp_factors VALUES (?,?,?,1,2,0)").run(
      factor,
      actor,
      envelope.seal(Buffer.alloc(20, 12), {
        purpose: "totp",
        ownerId: actor,
        recordId: factor,
      }),
    );
    // This is a fictional local MFA session, valid only during rule approval.
    seedFictionalPasswordCredential(db, actor, at - 2000);
    const fixtureSessionId = randomUUID();
    db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
      fixtureSessionId,
      actor,
      token,
      at - 1000,
      at - 500,
      at + 60000,
    );
    recordFictionalMfaSession(db, actor, fixtureSessionId);
    return token;
  };
  const token = admin("owner"),
    other = admin("other");
  const source = "arr-" + randomUUID(),
    activation = randomUUID(),
    epoch = randomUUID(),
    otherEpoch = randomUUID();
  db.prepare("INSERT INTO arr_instances VALUES (?,'radarr','Fixture',1)").run(
    source,
  );
  db.prepare("INSERT INTO arr_instance_connections VALUES (?,?,?,?,?,?,?)").run(
    source,
    "https://fixture.invalid/",
    "fixture",
    "192.168.10.2",
    "7.0.3.10918",
    at,
    activation,
  );
  for (const [actor, e] of [
    ["owner", epoch],
    ["other", otherEpoch],
  ]) {
    db.prepare("INSERT INTO arr_instance_grants VALUES (?,?,'write')").run(
      actor!,
      source,
    );
    db.prepare("INSERT INTO arr_targeted_search_grants VALUES (?,?,?,?,?)").run(
      actor!,
      source,
      activation,
      e!,
      at,
    );
  }
  const obs = (
    state: SchedulerObservation["state"] = "ready",
  ): SchedulerObservation => ({
    sourceId: source,
    activationId: activation,
    observedAtMs: at,
    state,
  });
  const draft = (actor = "owner", ids = [1, 2], perRun = 1, perDay = 50) => {
    const d = createScheduledSearchDraftUnderLease(
      file,
      actor,
      {
        sourceId: source,
        activationId: activation,
        writeEpoch: actor === "owner" ? epoch : otherEpoch,
        mode: "missing",
        nextRunMs: at + day,
        intervalMs: day,
        perRun,
        perDay,
        cooldownMs: day,
        targets: ids.map((movieId) => ({
          target: { kind: "film", movieId, tmdbId: movieId + 100 },
          profileRevision: "a".repeat(64),
          priority: 50,
        })),
      },
      actor === "owner" ? token : other,
    );
    if (!d) throw Error("draft fixture");
    return d;
  };
  const rule = (actor = "owner", ids = [1, 2], perRun = 1, perDay = 50) => {
    const d = draft(actor, ids, perRun, perDay),
      p = preview(file, actor, d.id, actor === "owner" ? token : other);
    if (!p) throw Error("preview fixture");
    const r = approve(
      file,
      actor,
      d.id,
      p.configurationDigest,
      actor === "owner" ? token : other,
    );
    if (!r) throw Error("rule fixture");
    return { d, r };
  };
  function close() {
    clock.mockRestore();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
  return {
    db,
    file,
    token,
    other,
    source,
    activation,
    epoch,
    otherEpoch,
    obs,
    draft,
    rule,
    close,
    advance: (ms: number) => (at += ms),
    at: () => at,
    refresh: (actor: string) => {
      const t = randomBytes(32);
      const fixtureSessionId = randomUUID();
      db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
        fixtureSessionId,
        actor,
        t,
        at - 1000,
        at - 500,
        at + 60000,
      );
      recordFictionalMfaSession(db, actor, fixtureSessionId);
      return t;
    },
  };
}
test("a separate durable scheduler consent, one worker run per source, exact shared ledger provenance and no interactive replay", () => {
  const f = fixture();
  try {
    const d = f.draft(),
      p = preview(f.file, "owner", d.id, f.token)!;
    expect(p.effect).toBe("separate-durable-scheduler-consent");
    expect(preview(f.file, "other", d.id, f.other)).toBeNull();
    expect(approve(f.file, "owner", d.id, "b".repeat(64), f.token)).toBeNull();
    expect(
      approve(f.file, "owner", d.id, p.configurationDigest, f.other),
    ).toBeNull();
    expect(due(f.file)).toEqual([]);
    const r = approve(f.file, "owner", d.id, p.configurationDigest, f.token)!;
    expect(r.status).toBe("enabled");
    expect(
      approve(f.file, "owner", d.id, p.configurationDigest, f.token),
    ).toBeNull();
    expect(
      cancelScheduledSearchDraftUnderLease(f.file, "owner", d.id, f.token),
    ).toBe(false);
    const second = f.rule("other", [1, 3], 2);
    expect(claim(f.file, r.ruleId, f.obs()).state).toBe("not-due");
    f.advance(day); // all Web sessions are now expired
    expect(
      due(f.file)
        .map((x) => x.ruleId)
        .sort(),
    ).toEqual([r.ruleId, second.r.ruleId].sort());
    expect(
      claim(f.file, r.ruleId, { ...f.obs(), activationId: randomUUID() }).state,
    ).toBe("blocked");
    const run = claim(f.file, r.ruleId, f.obs());
    expect(run.state).toBe("claimed");
    if (run.state !== "claimed") throw Error("claim");
    expect(claim(f.file, second.r.ruleId, f.obs()).state).toBe("deferred");
    expect(readRun(f.file, run.runId, randomUUID())).toBeNull();
    expect(readRun(f.file, run.runId, run.claimId)?.draft.id).toBe(d.id);
    const key = d.targets[0]!.key,
      otherKey = d.targets[1]!.key;
    expect(
      command(f.file, run.runId, run.claimId, "reserve", { targetKey: key })
        .state,
    ).toBe("not-visible");
    expect(
      command(
        f.file,
        run.runId,
        run.claimId,
        "reserve",
        { targetKey: "b".repeat(64) },
        f.obs(),
      ).state,
    ).toBe("not-visible");
    expect(
      command(
        f.file,
        run.runId,
        randomUUID(),
        "reserve",
        { targetKey: key },
        f.obs(),
      ).state,
    ).toBe("not-visible");
    expect(
      parseCommandLedgerRequest("reserve", "owner", {
        sourceId: f.source,
        operationId: randomUUID(),
        operation: "targeted-search",
        channel: "scheduler",
        target: d.targets[0]!.target,
      }),
    ).toBeNull();
    const reserved = command(
      f.file,
      run.runId,
      run.claimId,
      "reserve",
      { targetKey: key },
      f.obs(),
    );
    expect(reserved).toMatchObject({
      state: "recorded",
      receipt: {
        channel: "scheduler",
        schedulerRunId: run.runId,
        state: "reserved",
        events: [{ origin: "scheduler" }],
      },
    });
    if (reserved.state !== "recorded") throw Error("reserve");
    expect(
      command(
        f.file,
        run.runId,
        run.claimId,
        "reserve",
        { targetKey: otherKey },
        f.obs(),
      ).state,
    ).toBe("not-visible");
    const manual = (action: string, actor: string, input: unknown) =>
      runCommandLedgerUnderLease(
        f.file,
        parseCommandLedgerRequest(action, actor, input),
      );
    expect(
      manual("claim", "owner", {
        sourceId: f.source,
        operationId: reserved.receipt.operationId,
      }).state,
    ).toBe("not-visible");
    expect(
      manual("reserve", "other", {
        sourceId: f.source,
        operationId: randomUUID(),
        operation: "targeted-search",
        channel: "web",
        target: d.targets[0]!.target,
      }).state,
    ).toBe("target-unresolved");
    const claimed = command(
      f.file,
      run.runId,
      run.claimId,
      "claim",
      { targetKey: key },
      f.obs(),
    );
    expect(claimed).toMatchObject({
      state: "claimed",
      receipt: { events: [{ origin: "scheduler" }, { origin: "scheduler" }] },
    });
    if (claimed.state !== "claimed") throw Error("claim command");
    const req = { targetKey: key, commandClaimId: claimed.claimId };
    expect(
      manual("admit-dispatch", "owner", {
        sourceId: f.source,
        operationId: reserved.receipt.operationId,
        claimId: claimed.claimId,
      }).state,
    ).toBe("not-visible");
    expect(
      command(f.file, run.runId, run.claimId, "admit-dispatch", req, f.obs())
        .state,
    ).toBe("admitted");
    expect(
      command(f.file, run.runId, run.claimId, "admit-dispatch", req, f.obs())
        .state,
    ).toBe("not-claimable");
    // Pure receipt evidence fixture; there is no native transport in this test.
    const settled = command(f.file, run.runId, run.claimId, "settle", {
      ...req,
      outcome: "accepted",
      nativeCommandId: 71,
    });
    expect(settled).toMatchObject({
      state: "recorded",
      receipt: { channel: "scheduler", nativeCommandId: 71, state: "accepted" },
    });
    expect(listReceipts(f.file, null)).toEqual([]);
    expect(finish(f.file, run.runId, run.claimId, "cycle-finished")).toBe(true);
    expect(readRun(f.file, run.runId, run.claimId)).toBeNull();
    const op = reserved.receipt.operationId;
    expect(listReceipts(f.file, null)).toEqual([op]);
    expect(readReceipt(f.file, op)).toMatchObject({
      ruleId: r.ruleId,
      runId: run.runId,
      receipt: { operationId: op, channel: "scheduler", nativeCommandId: 71 },
    });
    const evidence = {
      ruleId: r.ruleId,
      runId: run.runId,
      operationId: op,
      nativeCommandId: 71,
      receiptUpdatedAtMs: f.at(),
      queuedAtMs: f.at(),
      observedAtMs: f.at(),
      terminalStatus: "completed" as const,
    };
    expect(
      reconcileReceipt(f.file, { ...evidence, runId: randomUUID() }).state,
    ).toBe("not-visible");
    expect(
      reconcileReceipt(f.file, { ...evidence, nativeCommandId: 72 }).state,
    ).toBe("invalid-result");
    expect(reconcileReceipt(f.file, evidence)).toMatchObject({
      state: "recorded",
      receipt: {
        state: "accepted",
        reconciliation: { status: "completed" },
        transfer: "not-checked",
        file: "not-checked",
      },
    });
    expect(reconcileReceipt(f.file, evidence).state).toBe("not-visible");
    expect(listReceipts(f.file, null)).toEqual([]);
    const next = claim(f.file, second.r.ruleId, f.obs());
    expect(next.state).toBe("claimed");
    if (next.state !== "claimed") throw Error("second");
    expect(
      command(
        f.file,
        next.runId,
        next.claimId,
        "reserve",
        { targetKey: second.d.targets[0]!.key },
        f.obs(),
      ).state,
    ).toBe("not-visible");
    expect(
      command(
        f.file,
        next.runId,
        next.claimId,
        "reserve",
        { targetKey: second.d.targets[1]!.key },
        f.obs(),
      ).state,
    ).toBe("recorded");
    expect(finish(f.file, next.runId, next.claimId, "cycle-finished")).toBe(
      true,
    );
    expect(
      f.db
        .prepare(
          "SELECT status,reason FROM arr_scheduled_search_rules WHERE id=?",
        )
        .get(second.r.ruleId),
    ).toMatchObject({ status: "suspended", reason: "uncertain" });
    expect(due(f.file)).toEqual([]);
  } finally {
    f.close();
  }
});
test("maintenance backoff, permanent authorization suspension, interrupted runs and restoration never resume blindly", () => {
  const f = fixture();
  try {
    const a = f.rule("owner", [1], 1),
      b = f.rule("other", [2], 1);
    f.advance(day);
    expect(claim(f.file, a.r.ruleId, f.obs("maintenance")).state).toBe(
      "deferred",
    );
    expect(
      f.db
        .prepare(
          "SELECT status,reason,next_run_ms FROM arr_scheduled_search_rules WHERE id=?",
        )
        .get(a.r.ruleId),
    ).toMatchObject({
      status: "suspended",
      reason: "maintenance",
      next_run_ms: f.at() + 900000,
    });
    expect(claim(f.file, a.r.ruleId, f.obs()).state).toBe("not-due");
    f.db
      .prepare("DELETE FROM arr_targeted_search_grants WHERE user_id='other'")
      .run();
    expect(claim(f.file, b.r.ruleId, f.obs()).state).toBe("blocked");
    expect(
      f.db
        .prepare(
          "SELECT status,reason,next_run_ms FROM arr_scheduled_search_rules WHERE id=?",
        )
        .get(b.r.ruleId),
    ).toMatchObject({
      status: "suspended",
      reason: "authorization-changed",
      next_run_ms: null,
    });
    f.advance(900000);
    const run = claim(f.file, a.r.ruleId, f.obs());
    expect(run.state).toBe("claimed");
    if (run.state !== "claimed") throw Error("run");
    const key = a.d.targets[0]!.key;
    expect(
      command(
        f.file,
        run.runId,
        run.claimId,
        "reserve",
        { targetKey: key },
        f.obs(),
      ).state,
    ).toBe("recorded");
    const cl = command(
      f.file,
      run.runId,
      run.claimId,
      "claim",
      { targetKey: key },
      f.obs(),
    );
    if (cl.state !== "claimed") throw Error("cmd");
    f.advance(120000);
    expect(readRun(f.file, run.runId, run.claimId)).toBeNull();
    expect(claim(f.file, a.r.ruleId, f.obs()).state).toBe("deferred");
    expect(
      f.db
        .prepare(
          "SELECT state FROM arr_command_intents WHERE scheduler_run_id=?",
        )
        .get(run.runId)?.state,
    ).toBe("outcome-unknown");
    expect(
      f.db
        .prepare(
          "SELECT status,reason FROM arr_scheduled_search_rules WHERE id=?",
        )
        .get(a.r.ruleId),
    ).toMatchObject({ status: "suspended", reason: "interrupted" });
    expect(due(f.file)).toEqual([]);
    expect(cancel(f.file, "owner", a.r.ruleId, f.token)).toBe(false);
    const current = f.refresh("owner");
    expect(cancel(f.file, "owner", a.r.ruleId, current)).toBe(true);
    const restored = previewRestoreImpact(
      f.file,
      "fixture",
      "plain",
      "fixture",
    );
    expect(restored.reset).toMatchObject({
      scheduledRulesSuspended: 1,
      schedulerRunsQuarantined: 0,
    });
    resetRestoredAccess(f.file, f.at);
    expect(
      f.db
        .prepare(
          "SELECT status,reason FROM arr_scheduled_search_rules WHERE id=?",
        )
        .get(b.r.ruleId),
    ).toMatchObject({ status: "suspended", reason: "restored" });
    expect(due(f.file)).toEqual([]);
  } finally {
    f.close();
  }
});
test("a startup interruption quarantines an admitted scheduler run and keeps the accepted history distinct from transfer", () => {
  const f = fixture();
  try {
    const a = f.rule("owner", [9], 1);
    f.advance(day);
    const run = claim(f.file, a.r.ruleId, f.obs());
    if (run.state !== "claimed") throw Error("run");
    const key = a.d.targets[0]!.key;
    expect(
      command(
        f.file,
        run.runId,
        run.claimId,
        "reserve",
        { targetKey: key },
        f.obs(),
      ).state,
    ).toBe("recorded");
    const cl = command(
      f.file,
      run.runId,
      run.claimId,
      "claim",
      { targetKey: key },
      f.obs(),
    );
    if (cl.state !== "claimed") throw Error("claim");
    expect(
      command(
        f.file,
        run.runId,
        run.claimId,
        "admit-dispatch",
        { targetKey: key, commandClaimId: cl.claimId },
        f.obs(),
      ).state,
    ).toBe("admitted");
    expect(recoverInterruptedCommandsUnderLease(f.file).recovered).toBe(1);
    expect(
      f.db
        .prepare(
          "SELECT state FROM arr_command_intents WHERE scheduler_run_id=?",
        )
        .get(run.runId)?.state,
    ).toBe("outcome-unknown");
    expect(
      f.db
        .prepare(
          "SELECT state,reason FROM arr_scheduled_search_runs WHERE id=?",
        )
        .get(run.runId),
    ).toMatchObject({ state: "uncertain", reason: "interrupted" });
    expect(due(f.file)).toEqual([]);
    expect(
      command(f.file, run.runId, run.claimId, "settle", {
        targetKey: key,
        commandClaimId: cl.claimId,
        outcome: "accepted",
        nativeCommandId: 71,
      }).state,
    ).toBe("not-visible");
  } finally {
    f.close();
  }
});

// This correctness stress case performs 50 durable admissions across six
// rules, with hundreds of real SQLite transactions. It is not a request
// latency benchmark: retain every assertion, but bound this one case
// independently of the ordinary 5 s unit-test timeout.
describe("rolling global quota fixture", () => {
  let f: ReturnType<typeof fixture>;
  beforeEach(() => {
    f = fixture();
  });
  afterEach(() => {
    f.close();
  });
  test("rolling global quota is reserved atomically across distinct rules, not reset by actor or completion", () => {
    const rules = Array.from({ length: 6 }, (_, i) =>
      f.rule(
        i % 2 ? "other" : "owner",
        Array.from({ length: 10 }, (_, j) => 100 + i * 10 + j),
        10,
      ),
    );
    f.advance(day);
    for (const entry of rules.slice(0, 5)) {
      const run = claim(f.file, entry.r.ruleId, f.obs());
      if (run.state !== "claimed") throw Error("run");
      for (const target of entry.d.targets) {
        const q = { targetKey: target.key };
        expect(
          command(f.file, run.runId, run.claimId, "reserve", q, f.obs()).state,
        ).toBe("recorded");
        const cl = command(f.file, run.runId, run.claimId, "claim", q, f.obs());
        if (cl.state !== "claimed") throw Error("claim");
        const req = { ...q, commandClaimId: cl.claimId };
        expect(
          command(
            f.file,
            run.runId,
            run.claimId,
            "admit-dispatch",
            req,
            f.obs(),
          ).state,
        ).toBe("admitted");
        expect(
          command(f.file, run.runId, run.claimId, "settle", {
            ...req,
            outcome: "rejected",
          }).state,
        ).toBe("recorded");
      }
      expect(finish(f.file, run.runId, run.claimId, "cycle-finished")).toBe(
        true,
      );
    }
    const last = rules[5]!;
    expect(claim(f.file, last.r.ruleId, f.obs()).state).toBe("deferred");
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM arr_command_intents WHERE channel='scheduler'",
        )
        .get()?.n,
    ).toBe(50);
    expect(
      f.db
        .prepare(
          "SELECT status,reason FROM arr_scheduled_search_rules WHERE id=?",
        )
        .get(last.r.ruleId),
    ).toMatchObject({ status: "enabled", reason: "quota" });
    f.advance(day);
    expect(claim(f.file, last.r.ruleId, f.obs()).state).toBe("claimed");
  }, 15_000);
});

test("provenance migration preserves interactive receipts/events, monotonic event sequences and global conflict index", () => {
  const db = new DatabaseSync(":memory:", { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON");
    const schedulerMigration = "20261223122000_arr_scheduler_provenance";
    expect(migrations).toContain(schedulerMigration);
    migrate(
      db,
      migrations.filter((name) => name < schedulerMigration),
    );
    db.prepare(
      "INSERT INTO user_accounts VALUES ('owner','owner@fixture.invalid',1,'administrator',CURRENT_TIMESTAMP)",
    ).run();
    const id = randomUUID(),
      source = "arr-" + randomUUID();
    db.prepare("INSERT INTO arr_instances VALUES (?,'radarr','Fixture',1)").run(
      source,
    );
    db.prepare(
      `INSERT INTO arr_command_intents(id,creator_id,instance_id,operation,channel,target_kind,media_id,item_id,tmdb_id,state,reason,created_at_ms,updated_at_ms)
      VALUES(?,'owner',?,'targeted-search','web','film',7,7,107,'reserved','confirmed-intent',?,?)`,
    ).run(id, source, start, start);
    db.prepare(
      "INSERT INTO arr_command_events(id,command_id,observed_at_ms,state,reason,origin) VALUES(15,?,?,'reserved','confirmed-intent','actor')",
    ).run(id, start);
    const prior = db
      .prepare("SELECT * FROM arr_command_intents WHERE id=?")
      .get(id);
    const event = db
      .prepare("SELECT * FROM arr_command_events WHERE command_id=?")
      .get(id);
    db.prepare(
      "UPDATE sqlite_sequence SET seq=100 WHERE name='arr_command_events'",
    ).run();
    migrate(db, [schedulerMigration]);
    expect(
      db.prepare("SELECT * FROM arr_command_intents WHERE id=?").get(id),
    ).toEqual({ ...prior, scheduler_run_id: null });
    expect(
      db.prepare("SELECT * FROM arr_command_events WHERE command_id=?").get(id),
    ).toEqual(event);
    expect(
      db
        .prepare(
          "SELECT seq FROM sqlite_sequence WHERE name='arr_command_events'",
        )
        .get()?.seq,
    ).toBe(100);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(() =>
      db
        .prepare(
          "UPDATE arr_command_intents SET channel='scheduler' WHERE id=?",
        )
        .run(id),
    ).toThrow();
    expect(() =>
      db
        .prepare(
          `INSERT INTO arr_command_intents(id,creator_id,instance_id,operation,channel,target_kind,media_id,item_id,tmdb_id,state,reason,created_at_ms,updated_at_ms)
      VALUES(?,'owner',?,'targeted-search','web','film',7,7,107,'reserved','confirmed-intent',?,?)`,
        )
        .run(randomUUID(), source, start, start),
    ).toThrow();
  } finally {
    db.close();
  }
});

test("explicit targeted write revocation atomically quarantines an admitted scheduler run", () => {
  const f = fixture();
  try {
    const a = f.rule("owner", [1], 1);
    f.advance(day);
    const run = claim(f.file, a.r.ruleId, f.obs());
    if (run.state !== "claimed") throw Error("run");
    const key = a.d.targets[0]!.key;
    expect(
      command(
        f.file,
        run.runId,
        run.claimId,
        "reserve",
        { targetKey: key },
        f.obs(),
      ).state,
    ).toBe("recorded");
    const cl = command(
      f.file,
      run.runId,
      run.claimId,
      "claim",
      { targetKey: key },
      f.obs(),
    );
    if (cl.state !== "claimed") throw Error("command");
    expect(
      command(
        f.file,
        run.runId,
        run.claimId,
        "admit-dispatch",
        { targetKey: key, commandClaimId: cl.claimId },
        f.obs(),
      ).state,
    ).toBe("admitted");
    const access = readTargetedSearchAccessUnderLease(
      f.file,
      "owner",
      f.source,
    )!;
    expect(
      changeTargetedSearchAccessUnderLease(
        f.file,
        "owner",
        {
          id: f.source,
          revision: access.revision,
          expectedEpoch: access.writeEpoch,
          enable: false,
        },
        f.refresh("owner"),
      ),
    ).toBe(true);
    expect(
      f.db
        .prepare(
          "SELECT state,reason FROM arr_scheduled_search_runs WHERE id=?",
        )
        .get(run.runId),
    ).toMatchObject({ state: "uncertain", reason: "authorization-changed" });
    expect(
      f.db
        .prepare(
          "SELECT status,reason,next_run_ms FROM arr_scheduled_search_rules WHERE id=?",
        )
        .get(a.r.ruleId),
    ).toMatchObject({
      status: "suspended",
      reason: "authorization-changed",
      next_run_ms: null,
    });
    expect(
      f.db
        .prepare(
          "SELECT state,reason FROM arr_command_intents WHERE scheduler_run_id=?",
        )
        .get(run.runId),
    ).toMatchObject({
      state: "outcome-unknown",
      reason: "authorization-changed",
    });
    expect(readRun(f.file, run.runId, run.claimId)).toBeNull();
    expect(
      command(f.file, run.runId, run.claimId, "settle", {
        targetKey: key,
        commandClaimId: cl.claimId,
        outcome: "accepted",
        nativeCommandId: 71,
      }).state,
    ).toBe("not-visible");
  } finally {
    f.close();
  }
});

test("persistent admin maintenance atomically blocks due claim and admission despite stale ready health", () => {
  const f = fixture();
  try {
    const { d, r } = f.rule();
    const starts = f.at() + day;
    const i = {
      sourceId: f.source,
      startsAtMs: starts,
      durationMs: 60000,
      repeatMs: day as 86400000,
      endsAtMs: starts + 3 * day,
    };
    expect(maintenance(f.file, "owner", i, f.other)).toBeNull();
    expect(
      maintenance(f.file, "owner", { ...i, durationMs: day }, f.token),
    ).toBeNull();
    const id = maintenance(f.file, "owner", i, f.token)!;
    expect(id).toBeTruthy();
    expect(listRules(f.file, "owner", f.source, f.token)).toMatchObject([
      { ruleId: r.ruleId, status: "enabled" },
    ]);
    expect(listRules(f.file, "other", f.source, f.other)).toEqual([]);
    expect(listRules(f.file, "owner", f.source, f.other)).toBeNull();
    expect(listMaintenance(f.file, "owner", f.source, f.token)).toMatchObject([
      { id, active: false, cancelledAtMs: null },
    ]);
    expect(listMaintenance(f.file, "owner", f.source, f.other)).toBeNull();
    expect(
      cancelMaintenance(f.file, "owner", id, f.token, "other-source"),
    ).toBe(false);
    expect(health(f.file, r.ruleId)).toMatchObject({
      sourceId: f.source,
      writeEpoch: f.epoch,
      maintenance: false,
      nativeVersion: "7.0.3.10918",
    });
    f.advance(day);
    expect(health(f.file, r.ruleId)?.maintenance).toBe(true);
    expect(claim(f.file, r.ruleId, f.obs()).state).toBe("deferred");
    f.advance(15 * 60000);
    expect(health(f.file, r.ruleId)?.maintenance).toBe(false);
    const run = claim(f.file, r.ruleId, f.obs());
    if (run.state !== "claimed") throw Error("claim");
    const next = maintenance(
      f.file,
      "owner",
      { ...i, startsAtMs: f.at(), repeatMs: 0, endsAtMs: f.at() + 60000 },
      f.refresh("owner"),
    )!;
    expect(next).toBeTruthy();
    expect(health(f.file, r.ruleId)?.maintenance).toBe(true);
    expect(
      command(
        f.file,
        run.runId,
        run.claimId,
        "reserve",
        { targetKey: d.targets[0]!.key },
        f.obs(),
      ).state,
    ).not.toBe("recorded");
    expect(cancelMaintenance(f.file, "owner", next, f.other)).toBe(false);
    expect(cancelMaintenance(f.file, "owner", next, f.refresh("owner"))).toBe(
      true,
    );
    expect(health(f.file, r.ruleId)?.maintenance).toBe(false);
    expect(
      command(
        f.file,
        run.runId,
        run.claimId,
        "reserve",
        { targetKey: d.targets[0]!.key },
        f.obs(),
      ).state,
    ).toBe("recorded");
    f.advance(day - 15 * 60000);
    expect(health(f.file, r.ruleId)?.maintenance).toBe(true);
    expect(cancelMaintenance(f.file, "owner", id, f.refresh("owner"))).toBe(
      true,
    );
    expect(health(f.file, r.ruleId)?.maintenance).toBe(false);
  } finally {
    f.close();
  }
});

test("read-only inventory requires a current active source grant, exposes only actor-owned rules and source-local windows and no bindings or claim secrets", () => {
  const f = fixture();
  try {
    const { r } = f.rule();
    const window = maintenance(
      f.file,
      "owner",
      {
        sourceId: f.source,
        startsAtMs: f.at() + day + 60000,
        durationMs: 60000,
        repeatMs: 0,
        endsAtMs: f.at() + day + 120000,
      },
      f.token,
    );
    expect(window).toBeTruthy();
    expect(inventory(f.file, "owner", f.source)).toMatchObject({
      rules: [{ ruleId: r.ruleId, binding: "current", latestRun: null }],
      windows: [{ id: window, active: false }],
      rulesTruncated: false,
      windowsTruncated: false,
    });
    expect(inventory(f.file, "other", f.source)).toMatchObject({
      rules: [],
      windows: [{ id: window }],
    });
    expect(inventory(f.file, "owner", "arr-" + randomUUID())).toBeNull();
    f.advance(day);
    const run = claim(f.file, r.ruleId, f.obs());
    if (run.state !== "claimed") throw Error("claim");
    expect(
      inventory(f.file, "owner", f.source)?.rules[0]?.latestRun,
    ).toMatchObject({ id: run.runId, state: "claimed", durationMs: null });
    expect(JSON.stringify(inventory(f.file, "owner", f.source))).not.toMatch(
      /claimId|claimDigest|activationId|writeEpoch|configurationDigest|profileRevision|creatorId|fixture.invalid/u,
    );
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
      )
      .run("other", f.source);
    expect(inventory(f.file, "other", f.source)).toBeNull();
    f.db
      .prepare("UPDATE arr_instances SET is_enabled=0 WHERE id=?")
      .run(f.source);
    expect(inventory(f.file, "owner", f.source)).toBeNull();
  } finally {
    f.close();
  }
});

test("production consent is separate from historical rules and bound to administrator identity and MFA", () => {
  const f = fixture();
  try {
    const local = f.rule("owner", [1]).r;
    const d = f.draft("owner", [2]);
    const localPreview = preview(f.file, "owner", d.id, f.token)!;
    const productionPreview = preview(
      f.file,
      "owner",
      d.id,
      f.token,
      "production",
    )!;
    expect(productionPreview.configurationDigest).not.toBe(
      localPreview.configurationDigest,
    );
    expect(
      approve(
        f.file,
        "owner",
        d.id,
        localPreview.configurationDigest,
        f.token,
        "production",
      ),
    ).toBeNull();
    expect(
      approve(
        f.file,
        "owner",
        d.id,
        productionPreview.configurationDigest,
        f.token,
      ),
    ).toBeNull();
    const prod = approve(
      f.file,
      "owner",
      d.id,
      productionPreview.configurationDigest,
      f.token,
      "production",
    )!;
    expect(prod.status).toBe("enabled");
    expect(listRules(f.file, "owner", f.source, f.token)).toEqual([local]);
    expect(listRules(f.file, "owner", f.source, f.token, "production")).toEqual(
      [prod],
    );
    f.advance(day);
    expect(due(f.file)).toEqual([
      expect.objectContaining({ ruleId: local.ruleId }),
    ]);
    expect(due(f.file, "production")).toEqual([
      expect.objectContaining({ ruleId: prod.ruleId }),
    ]);
    expect(health(f.file, local.ruleId, "production")).toBeNull();
    expect(health(f.file, prod.ruleId)).toBeNull();
    expect(claim(f.file, local.ruleId, f.obs(), "production").state).toBe(
      "not-due",
    );
    expect(claim(f.file, prod.ruleId, f.obs()).state).toBe("not-due");
    const run = claim(f.file, prod.ruleId, f.obs(), "production");
    if (run.state !== "claimed") throw Error("production fixture claim");
    expect(readRun(f.file, run.runId, run.claimId)).toBeNull();
    expect(readRun(f.file, run.runId, run.claimId, "production")?.ruleId).toBe(
      prod.ruleId,
    );
    const targetKey = run.draft.targets[0]!.key;
    expect(
      command(f.file, run.runId, run.claimId, "reserve", { targetKey }, f.obs())
        .state,
    ).toBe("not-visible");
    // Simulate the durable revision change caused by an authorization change.
    f.db
      .prepare(
        "UPDATE account_role_assignment_revisions SET revision=revision+1 WHERE user_id=?",
      )
      .run("owner");
    expect(readRun(f.file, run.runId, run.claimId, "production")).toBeNull();
    expect(
      command(
        f.file,
        run.runId,
        run.claimId,
        "reserve",
        { targetKey },
        f.obs(),
        "production",
      ).state,
    ).toBe("not-visible");
    expect(
      finish(f.file, run.runId, run.claimId, "invalid-evidence", "production"),
    ).toBe(true);
    expect(
      f.db
        .prepare(
          "SELECT status,reason FROM arr_scheduled_search_rules WHERE id=?",
        )
        .get(prod.ruleId),
    ).toMatchObject({ status: "suspended", reason: "authorization-changed" });
    expect(due(f.file, "production")).toEqual([]);
  } finally {
    f.close();
  }
});

test("production due selection permanently suspends a revoked MFA binding before native observation", () => {
  const f = fixture();
  try {
    const d = f.draft();
    const p = preview(f.file, "owner", d.id, f.token, "production")!;
    const rule = approve(
      f.file,
      "owner",
      d.id,
      p.configurationDigest,
      f.token,
      "production",
    )!;
    f.db
      .prepare("UPDATE totp_factors SET confirmed_at_ms=3 WHERE user_id=?")
      .run("owner");
    f.advance(day);
    expect(due(f.file, "production")).toEqual([]);
    expect(health(f.file, rule.ruleId, "production")).toBeNull();
    expect(
      f.db
        .prepare(
          "SELECT status,reason,next_run_ms FROM arr_scheduled_search_rules WHERE id=?",
        )
        .get(rule.ruleId),
    ).toMatchObject({
      status: "suspended",
      reason: "authorization-changed",
      next_run_ms: null,
    });
    expect(claim(f.file, rule.ruleId, f.obs(), "production").state).toBe(
      "not-due",
    );
  } finally {
    f.close();
  }
});
