import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import {
  withArrConnectionRead as read,
  withArrConnectionWrite as write,
  signedInAdministrator,
  readScheduledSearchDraftSnapshot,
} from "./arr-active-connection.js";
import {
  runSchedulerCommandMutationInSnapshot,
  readSchedulerReceiptInSnapshot,
  parseCommandLedgerRequest,
} from "./arr-command-ledger.mjs";
import type { CommandLedgerResult, CommandReceipt } from "./startup-check.mjs";
import type { ScheduledSearchDraft } from "./scheduled-search-draft.js";
import type {
  RuleStatus,
  Reason,
  RunOutcome,
  ScheduledRuleApprovalPreview,
  ScheduledRuleSummary,
  ScheduledRunClaim,
  SchedulerRunBinding,
  SchedulerObservation,
  WorkerAction,
  WorkerRequest,
  SchedulerHealthBinding,
  SchedulerMaintenanceInput,
  SchedulerMaintenanceSummary,
  SchedulerReceiptBinding,
  SchedulerTerminalEvidence,
  SchedulerInventory,
} from "./scheduled-search-runtime-types.js";
export type { SchedulerObservation } from "./scheduled-search-runtime-types.js";

const day = 86_400_000,
  minDelay = 15 * 60_000,
  maxTime = 8_640_000_000_000_000;
const maxRunAgeMs = 120000;
const maxRules = 20;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const hex = /^[0-9a-f]{64}$/u;
const validUuid = (v: unknown): v is string =>
  typeof v === "string" && uuid.test(v);
const validTime = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= maxTime;
const validDigest = (v: unknown): v is string =>
  typeof v === "string" && hex.test(v);
const session = (v: unknown): v is Uint8Array =>
  v instanceof Uint8Array && v.length === 32;
function nowMs() {
  const n = Date.now();
  if (!validTime(n)) throw Error("SCHEDULER_CLOCK");
  return n;
}
function future(t: number, delta: number) {
  const n = t + delta;
  if (!validTime(n)) throw Error("SCHEDULER_CLOCK");
  return n;
}
function hash(v: unknown) {
  return createHash("sha256").update(JSON.stringify(v)).digest("hex");
}
function claimHash(value: string) {
  return hash(["arrpilot-scheduler-run-v1", value]);
}
function fingerprint(d: ScheduledSearchDraft) {
  return hash([
    "arrpilot-scheduler-consent-v1",
    d.id,
    d.creatorId,
    d.sourceId,
    d.activationId,
    d.writeEpoch,
    d.version,
    d.mode,
    d.nextRunMs,
    d.intervalMs,
    d.perRun,
    d.perDay,
    d.cooldownMs,
    d.targets.map((t) => [t.key, t.profileRevision, t.priority]),
  ]);
}
type Row = Record<string, SQLOutputValue>;
function event(
  db: DatabaseSync,
  id: string,
  t: number,
  status: RuleStatus,
  reason: Reason,
  origin: "actor" | "scheduler" | "system",
) {
  db.prepare(
    "INSERT INTO arr_scheduled_search_rule_events(rule_id,observed_at_ms,status,reason,origin) VALUES(?,?,?,?,?)",
  ).run(id, t, status, reason, origin);
}
function getRule(db: DatabaseSync, id: string) {
  return db
    .prepare("SELECT * FROM arr_scheduled_search_rules WHERE id=?")
    .get(id);
}
function gateOpen(db: DatabaseSync) {
  const g = db
    .prepare(
      "SELECT write_hold,hold_reason FROM arr_command_ledger_state WHERE id=1",
    )
    .get();
  return g?.write_hold === 0 && g.hold_reason === "fresh";
}
/** Realm comes only from the trusted process, never request JSON. */
type SchedulerRealm = "local" | "production";
function productionAuthority(db: DatabaseSync, actor: string) {
  const row = db
    .prepare(
      `SELECT ar.revision,f.id AS factor_id,f.confirmed_at_ms
     FROM user_accounts u JOIN roles r ON r.key=u.role_key AND r.is_builtin=1
     JOIN account_role_assignment_revisions ar ON ar.user_id=u.id
     JOIN totp_factors f ON f.user_id=u.id
     WHERE u.id=? AND u.is_active=1 AND r.key='administrator' AND f.confirmed_at_ms IS NOT NULL`,
    )
    .get(actor);
  return row &&
    typeof row.revision === "number" &&
    Number.isSafeInteger(row.revision) &&
    row.revision > 0 &&
    typeof row.factor_id === "string" &&
    row.factor_id.length > 0 &&
    row.factor_id.length <= 128 &&
    validTime(row.confirmed_at_ms)
    ? {
        revision: row.revision,
        factorId: row.factor_id,
        confirmedAtMs: row.confirmed_at_ms,
      }
    : null;
}
function productionConsent(db: DatabaseSync, ruleId: string) {
  return db
    .prepare("SELECT * FROM arr_production_scheduler_consents WHERE rule_id=?")
    .get(ruleId);
}
function realmMatches(db: DatabaseSync, r: Row, realm: SchedulerRealm) {
  if (!validUuid(r.id)) return false;
  const bound = productionConsent(db, r.id);
  return realm === "production" ? !!bound : realm === "local" && !bound;
}
function currentDraft(
  db: DatabaseSync,
  r: Row,
  realm: SchedulerRealm = "local",
): ScheduledSearchDraft | null {
  if (
    typeof r.creator_id !== "string" ||
    typeof r.instance_id !== "string" ||
    !validUuid(r.draft_id) ||
    !validDigest(r.configuration_digest)
  )
    return null;
  if (
    !db
      .prepare(
        `SELECT 1 FROM user_accounts u JOIN roles role ON role.key=u.role_key AND role.is_builtin=1
    JOIN totp_factors f ON f.user_id=u.id AND f.confirmed_at_ms IS NOT NULL
    WHERE u.id=? AND u.is_active=1 AND role.key IN ('administrator','user') LIMIT 1`,
      )
      .get(r.creator_id)
  )
    return null;
  if (!realmMatches(db, r, realm)) return null;
  if (realm === "production") {
    const authority = productionAuthority(db, r.creator_id);
    const consent = productionConsent(db, String(r.id));
    if (
      !authority ||
      !consent ||
      consent.configuration_digest !== r.configuration_digest ||
      consent.assignment_revision !== authority.revision ||
      consent.factor_id !== authority.factorId ||
      consent.factor_confirmed_at_ms !== authority.confirmedAtMs
    )
      return null;
  }
  const d = readScheduledSearchDraftSnapshot(db, r.creator_id, r.draft_id);
  return d &&
    d.sourceId === r.instance_id &&
    d.activationId === r.activation_id &&
    d.writeEpoch === r.write_epoch &&
    d.version === r.draft_version &&
    fingerprint(d) === r.configuration_digest
    ? d
    : null;
}
function summary(r: Row): ScheduledRuleSummary | null {
  if (
    !validUuid(r.id) ||
    !validUuid(r.draft_id) ||
    typeof r.instance_id !== "string" ||
    !["enabled", "suspended", "cancelled", "completed"].includes(
      String(r.status),
    ) ||
    typeof r.reason !== "string" ||
    (r.next_run_ms !== null && !validTime(r.next_run_ms))
  )
    return null;
  return {
    ruleId: r.id,
    draftId: r.draft_id,
    sourceId: r.instance_id,
    status: r.status as RuleStatus,
    reason: r.reason as Reason,
    nextRunMs: r.next_run_ms,
  };
}
function transition(
  db: DatabaseSync,
  r: Row,
  t: number,
  status: RuleStatus,
  reason: Reason,
  next: number | null,
  failures: number,
  origin: "actor" | "scheduler" | "system",
) {
  if (
    typeof r.id !== "string" ||
    !validTime(r.updated_at_ms) ||
    r.updated_at_ms > t
  )
    throw Error("SCHEDULER_STALE_CLOCK");
  const changed = db
    .prepare(
      "UPDATE arr_scheduled_search_rules SET status=?,reason=?,next_run_ms=?,failure_count=?,updated_at_ms=? WHERE id=? AND updated_at_ms=? AND status=? AND reason=?",
    )
    .run(
      status,
      reason,
      next,
      failures,
      t,
      r.id,
      r.updated_at_ms,
      r.status!,
      r.reason!,
    );
  if (changed.changes !== 1) throw Error("SCHEDULER_RULE_CHANGED");
  event(db, r.id, t, status, reason, origin);
}
function defer(
  db: DatabaseSync,
  r: Row,
  t: number,
  reason: "maintenance" | "source-unavailable",
) {
  const failures = Math.min(12, Number(r.failure_count) + 1),
    delay = Math.min(day, minDelay * 2 ** Math.min(7, failures - 1));
  transition(
    db,
    r,
    t,
    "suspended",
    reason,
    future(t, delay),
    failures,
    "scheduler",
  );
}
function suspend(
  db: DatabaseSync,
  r: Row,
  t: number,
  reason: Exclude<
    Reason,
    | "approved"
    | "cycle-finished"
    | "quota"
    | "operator-cancelled"
    | "maintenance"
    | "source-unavailable"
  >,
  origin: "scheduler" | "system" = "scheduler",
) {
  transition(
    db,
    r,
    t,
    "suspended",
    reason,
    null,
    Number(r.failure_count),
    origin,
  );
}
/** A maintenance window is authoritative in the same SQLite transaction
 * that admits commands. Recurrences are fixed UTC intervals, never local
 * wall-clock approximations. The end instant is exclusive. */
function inMaintenance(db: DatabaseSync, sourceId: string, t: number) {
  return !!db
    .prepare(
      `SELECT 1 FROM arr_scheduler_maintenance_windows
    WHERE instance_id=? AND cancelled_at_ms IS NULL AND starts_at_ms<=? AND ends_at_ms>?
    AND ((repeat_ms=0 AND ?-starts_at_ms<duration_ms) OR
      (repeat_ms>0 AND (? - starts_at_ms)%repeat_ms<duration_ms)) LIMIT 1`,
    )
    .get(sourceId, t, t, t, t);
}
export function createSchedulerMaintenanceUnderLease(
  file: string,
  actor: string,
  input: SchedulerMaintenanceInput,
  digest: Uint8Array,
): string | null {
  if (
    typeof actor !== "string" ||
    !session(digest) ||
    !input ||
    typeof input.sourceId !== "string" ||
    !validTime(input.startsAtMs) ||
    !validTime(input.endsAtMs) ||
    !Number.isSafeInteger(input.durationMs) ||
    input.durationMs < 60000 ||
    input.durationMs > day ||
    ![0, day, 7 * day].includes(input.repeatMs) ||
    (input.repeatMs !== 0 && input.durationMs >= input.repeatMs) ||
    input.endsAtMs < input.startsAtMs + input.durationMs ||
    input.endsAtMs > input.startsAtMs + 366 * day ||
    (input.repeatMs === 0 &&
      input.endsAtMs !== input.startsAtMs + input.durationMs)
  )
    return null;
  return write(file, (db) => {
    const t = nowMs();
    if (
      !signedInAdministrator(db, actor, digest, t) ||
      input.startsAtMs < t ||
      !db
        .prepare("SELECT 1 FROM arr_instances WHERE id=? AND is_enabled=1")
        .get(input.sourceId)
    )
      return null;
    const count = db
      .prepare(
        "SELECT count(*) AS n FROM arr_scheduler_maintenance_windows WHERE instance_id=? AND cancelled_at_ms IS NULL AND ends_at_ms>?",
      )
      .get(input.sourceId, t)?.n;
    if (typeof count !== "number" || count >= 64) return null;
    const id = randomUUID();
    db.prepare(
      "INSERT INTO arr_scheduler_maintenance_windows(id,instance_id,creator_id,created_at_ms,starts_at_ms,duration_ms,repeat_ms,ends_at_ms) VALUES(?,?,?,?,?,?,?,?)",
    ).run(
      id,
      input.sourceId,
      actor,
      t,
      input.startsAtMs,
      input.durationMs,
      input.repeatMs,
      input.endsAtMs,
    );
    return id;
  });
}
export function cancelSchedulerMaintenanceUnderLease(
  file: string,
  actor: string,
  id: string,
  digest: Uint8Array,
  expectedSource?: string,
): boolean {
  if (typeof actor !== "string" || !validUuid(id) || !session(digest))
    return false;
  return write(file, (db) => {
    const t = nowMs();
    if (!signedInAdministrator(db, actor, digest, t)) return false;
    return (
      db
        .prepare(
          "UPDATE arr_scheduler_maintenance_windows SET cancelled_at_ms=? WHERE id=? AND cancelled_at_ms IS NULL AND ends_at_ms>? AND (? IS NULL OR instance_id=?)",
        )
        .run(t, id, t, expectedSource ?? null, expectedSource ?? null)
        .changes === 1
    );
  });
}
export function listSchedulerMaintenanceUnderLease(
  file: string,
  actor: string,
  sourceId: string,
  digest: Uint8Array,
): readonly SchedulerMaintenanceSummary[] | null {
  if (
    typeof actor !== "string" ||
    typeof sourceId !== "string" ||
    !session(digest)
  )
    return null;
  return read(file, (db) => {
    const t = nowMs();
    if (!signedInAdministrator(db, actor, digest, t)) return null;
    return maintenanceSnapshot(db, sourceId, t);
  });
}
function maintenanceSnapshot(
  db: DatabaseSync,
  sourceId: string,
  t: number,
): readonly SchedulerMaintenanceSummary[] {
  return db
    .prepare(
      "SELECT id,starts_at_ms,duration_ms,repeat_ms,ends_at_ms,cancelled_at_ms FROM arr_scheduler_maintenance_windows WHERE instance_id=? ORDER BY starts_at_ms DESC,id LIMIT 100",
    )
    .all(sourceId)
    .flatMap((r) => {
      if (
        !validUuid(r.id) ||
        !validTime(r.starts_at_ms) ||
        !validTime(r.duration_ms) ||
        !validTime(r.ends_at_ms) ||
        !(
          r.repeat_ms === 0 ||
          r.repeat_ms === day ||
          r.repeat_ms === 7 * day
        ) ||
        !(r.cancelled_at_ms === null || validTime(r.cancelled_at_ms))
      )
        return [];
      const elapsed = t - r.starts_at_ms;
      return [
        {
          id: r.id,
          sourceId,
          startsAtMs: r.starts_at_ms,
          durationMs: r.duration_ms,
          repeatMs: r.repeat_ms as 0 | 86400000 | 604800000,
          endsAtMs: r.ends_at_ms,
          cancelledAtMs: r.cancelled_at_ms,
          active:
            r.cancelled_at_ms === null &&
            elapsed >= 0 &&
            t < r.ends_at_ms &&
            (r.repeat_ms === 0
              ? elapsed < r.duration_ms
              : elapsed % r.repeat_ms < r.duration_ms),
        },
      ];
    });
}

/** Server-only snapshot before a native read. No secret or reusable session
 * is returned; the current exact persistent consent is independently checked. */
export function readSchedulerHealthBindingUnderLease(
  file: string,
  ruleId: string,
  realm: SchedulerRealm = "local",
): SchedulerHealthBinding | null {
  if (!validUuid(ruleId)) return null;
  return read(file, (db) => {
    const r = getRule(db, ruleId);
    if (
      !r ||
      !gateOpen(db) ||
      !(
        r.status === "enabled" ||
        (r.status === "suspended" &&
          ["maintenance", "source-unavailable"].includes(String(r.reason)))
      )
    )
      return null;
    const d = currentDraft(db, r, realm);
    if (!d) return null;
    const nativeVersion = db
      .prepare(
        "SELECT version FROM arr_instance_connections WHERE instance_id=? AND activation_id=?",
      )
      .get(d.sourceId, d.activationId)?.version;
    if (
      typeof nativeVersion !== "string" ||
      !/^(?:\d{1,5}\.){3}\d{1,5}$/u.test(nativeVersion)
    )
      return null;
    return {
      ruleId,
      sourceId: d.sourceId,
      activationId: d.activationId,
      creatorId: d.creatorId,
      writeEpoch: d.writeEpoch,
      nativeVersion,
      maintenance: inMaintenance(db, d.sourceId, nowMs()),
    };
  });
}
function usage(db: DatabaseSync, ruleId: string, t: number) {
  const cutoff = t - day;
  const global = db
    .prepare(
      "SELECT count(*) AS n FROM arr_command_intents WHERE channel='scheduler' AND created_at_ms>?",
    )
    .get(cutoff)?.n;
  const rule = db
    .prepare(
      `SELECT count(*) AS n FROM arr_command_intents c JOIN arr_scheduled_search_runs run ON run.id=c.scheduler_run_id
    WHERE run.rule_id=? AND c.channel='scheduler' AND c.created_at_ms>?`,
    )
    .get(ruleId, cutoff)?.n;
  if (typeof global !== "number" || typeof rule !== "number")
    throw Error("SCHEDULER_QUOTA");
  return { global, rule };
}
/** A durable scheduler consent is distinct from a saved draft and from a
 * targeted interactive write grant. This internal boundary is only invoked
 * after a separate one-use Web review; the worker never receives a session. */
function consentPreviewDigest(
  db: DatabaseSync,
  d: ScheduledSearchDraft,
  realm: SchedulerRealm,
) {
  if (realm === "local") return fingerprint(d);
  const authority =
    realm === "production" ? productionAuthority(db, d.creatorId) : null;
  return authority
    ? hash([
        "arrpilot-production-scheduler-consent-v1",
        fingerprint(d),
        authority,
      ])
    : null;
}
export function readSchedulerApprovalUnderLease(
  file: string,
  actor: string,
  draftId: string,
  digest: Uint8Array,
  realm: SchedulerRealm = "local",
): ScheduledRuleApprovalPreview | null {
  if (typeof actor !== "string" || !validUuid(draftId) || !session(digest))
    return null;
  return read(file, (db) => {
    if (!signedInAdministrator(db, actor, digest, nowMs()) || !gateOpen(db))
      return null;
    const d = readScheduledSearchDraftSnapshot(db, actor, draftId);
    if (
      !d ||
      d.nextRunMs <= nowMs() ||
      db
        .prepare("SELECT 1 FROM arr_scheduled_search_rules WHERE draft_id=?")
        .get(draftId)
    )
      return null;
    const configurationDigest = consentPreviewDigest(db, d, realm);
    if (!configurationDigest) return null;
    return {
      draftId,
      configurationDigest,
      sourceId: d.sourceId,
      nextRunMs: d.nextRunMs,
      perRun: d.perRun,
      perDay: d.perDay,
      cooldownMs: d.cooldownMs,
      effect: "separate-durable-scheduler-consent",
    };
  });
}
export function approveSchedulerRuleUnderLease(
  file: string,
  actor: string,
  draftId: string,
  expectedDigest: string,
  digest: Uint8Array,
  realm: SchedulerRealm = "local",
): ScheduledRuleSummary | null {
  if (
    typeof actor !== "string" ||
    !validUuid(draftId) ||
    !validDigest(expectedDigest) ||
    !session(digest)
  )
    return null;
  return write(file, (db) => {
    const t = nowMs();
    if (!signedInAdministrator(db, actor, digest, t) || !gateOpen(db))
      return null;
    const d = readScheduledSearchDraftSnapshot(db, actor, draftId);
    if (
      !d ||
      d.nextRunMs <= t ||
      consentPreviewDigest(db, d, realm) !== expectedDigest ||
      db
        .prepare("SELECT 1 FROM arr_scheduled_search_rules WHERE draft_id=?")
        .get(draftId)
    )
      return null;
    const count = db
      .prepare(
        "SELECT count(*) AS n FROM arr_scheduled_search_rules WHERE creator_id=? AND instance_id=? AND status IN ('enabled','suspended')",
      )
      .get(actor, d.sourceId)?.n;
    if (typeof count !== "number" || count >= maxRules) return null;
    const authority =
      realm === "production" ? productionAuthority(db, actor) : null;
    if (realm === "production" && !authority) return null;
    const id = randomUUID();
    db.prepare(
      `INSERT INTO arr_scheduled_search_rules(id,draft_id,creator_id,instance_id,activation_id,write_epoch,draft_version,configuration_digest,approved_at_ms,updated_at_ms,next_run_ms,status,reason)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,'enabled','approved')`,
    ).run(
      id,
      d.id,
      actor,
      d.sourceId,
      d.activationId,
      d.writeEpoch,
      d.version,
      fingerprint(d),
      t,
      t,
      d.nextRunMs,
    );
    if (authority)
      db.prepare(
        "INSERT INTO arr_production_scheduler_consents(rule_id,configuration_digest,assignment_revision,factor_id,factor_confirmed_at_ms) VALUES(?,?,?,?,?)",
      ).run(
        id,
        fingerprint(d),
        authority.revision,
        authority.factorId,
        authority.confirmedAtMs,
      );
    event(db, id, t, "enabled", "approved", "actor");
    return summary(getRule(db, id)!);
  });
}
/** Redacted rule summaries remain visible to the owning administrator
 * even if the native authorization has since changed. No target, key or
 * configuration digest is exposed. */
export function listSchedulerRulesUnderLease(
  file: string,
  actor: string,
  sourceId: string,
  digest: Uint8Array,
  realm: SchedulerRealm = "local",
): readonly ScheduledRuleSummary[] | null {
  if (
    typeof actor !== "string" ||
    typeof sourceId !== "string" ||
    !session(digest)
  )
    return null;
  return read(file, (db) => {
    if (!signedInAdministrator(db, actor, digest, nowMs())) return null;
    return db
      .prepare(
        "SELECT * FROM arr_scheduled_search_rules WHERE creator_id=? AND instance_id=? AND (EXISTS(SELECT 1 FROM arr_production_scheduler_consents p WHERE p.rule_id=arr_scheduled_search_rules.id))=? ORDER BY approved_at_ms DESC,id LIMIT 100",
      )
      .all(actor, sourceId, realm === "production" ? 1 : 0)
      .flatMap((r) => {
        const s = summary(r);
        return s ? [s] : [];
      });
  });
}
/** Local read snapshot, called only after independent OAuth consent and
 * again checked against the current source grant. No Web session or native
 * credentials are minted, and no work is admitted by this query. */
export function readSchedulerInventoryUnderLease(
  file: string,
  actor: string,
  sourceId: string,
  realm: SchedulerRealm = "local",
): SchedulerInventory | null {
  if (
    typeof actor !== "string" ||
    typeof sourceId !== "string" ||
    !/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(sourceId)
  )
    return null;
  return read(file, (db) => {
    const t = nowMs();
    const allowed = db
      .prepare(
        `SELECT 1 FROM user_accounts u
      JOIN roles r ON r.key=u.role_key AND r.is_builtin=1
      JOIN arr_instance_grants g ON g.user_id=u.id
      JOIN arr_instances i ON i.id=g.instance_id
      JOIN arr_instance_connections c ON c.instance_id=i.id
      WHERE u.id=? AND i.id=? AND u.is_active=1 AND i.is_enabled=1
      AND r.key IN ('administrator','user','observer')
      AND i.kind IN ('sonarr','radarr') AND g.level IN ('read','write')
      AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)`,
      )
      .get(actor, sourceId);
    if (!allowed) return null;
    const rows = db
      .prepare(
        `SELECT * FROM arr_scheduled_search_rules
      WHERE creator_id=? AND instance_id=? AND (EXISTS(SELECT 1 FROM arr_production_scheduler_consents p WHERE p.rule_id=arr_scheduled_search_rules.id))=? ORDER BY approved_at_ms DESC,id LIMIT 101`,
      )
      .all(actor, sourceId, realm === "production" ? 1 : 0);
    const rules = rows.slice(0, 100).flatMap((r) => {
      const row = summary(r);
      if (!row) return [];
      const run = db
        .prepare(
          `SELECT id,state,reason,started_at_ms,finished_at_ms
        FROM arr_scheduled_search_runs WHERE rule_id=? AND creator_id=? AND instance_id=?
        ORDER BY started_at_ms DESC,id LIMIT 1`,
        )
        .get(row.ruleId, actor, sourceId);
      const latestRun =
        run &&
        validUuid(run.id) &&
        validTime(run.started_at_ms) &&
        (run.finished_at_ms === null ||
          (validTime(run.finished_at_ms) &&
            run.finished_at_ms >= run.started_at_ms))
          ? {
              id: run.id,
              state: run.state as NonNullable<
                SchedulerInventory["rules"][number]["latestRun"]
              >["state"],
              reason: run.reason as NonNullable<
                SchedulerInventory["rules"][number]["latestRun"]
              >["reason"],
              startedAtMs: run.started_at_ms,
              finishedAtMs: run.finished_at_ms,
              durationMs:
                run.finished_at_ms === null
                  ? null
                  : run.finished_at_ms - run.started_at_ms,
            }
          : null;
      return [
        {
          ...row,
          binding: currentDraft(db, r, realm)
            ? ("current" as const)
            : ("changed" as const),
          latestRun,
        },
      ];
    });
    const windowCount = db
      .prepare(
        "SELECT COUNT(*) AS count FROM arr_scheduler_maintenance_windows WHERE instance_id=?",
      )
      .get(sourceId);
    return {
      source: sourceId,
      observedAtMs: t,
      rules,
      rulesTruncated: rows.length > 100,
      windows: maintenanceSnapshot(db, sourceId, t),
      windowsTruncated: Number(windowCount?.count) > 100,
    };
  });
}
/** Read only bounded rule IDs due for a fresh worker health observation. No
 * token, key, URL, native selection or grant is emitted from this inventory. */
export function listDueSchedulerRulesUnderLease(
  file: string,
  realm: SchedulerRealm = "local",
): readonly Readonly<{
  ruleId: string;
  sourceId: string;
  activationId: string;
}>[] {
  const query = (db: DatabaseSync) => {
    const t = nowMs();
    return db
      .prepare(
        `SELECT * FROM arr_scheduled_search_rules
    WHERE next_run_ms<=? AND instance_id IS NOT NULL AND creator_id IS NOT NULL AND
    (status='enabled' OR (status='suspended' AND reason IN ('maintenance','source-unavailable')))
    AND (EXISTS(SELECT 1 FROM arr_production_scheduler_consents p WHERE p.rule_id=arr_scheduled_search_rules.id))=?
    ORDER BY next_run_ms,id LIMIT 20`,
      )
      .all(t, realm === "production" ? 1 : 0)
      .flatMap((r) => {
        if (
          !validUuid(r.id) ||
          typeof r.instance_id !== "string" ||
          !validUuid(r.activation_id)
        )
          return [];
        // Persist revocation before any production worker requests native
        // evidence. Local preview retains its previous read-only due listing.
        if (realm === "production" && !currentDraft(db, r, realm)) {
          abortOwnedRuns(db, r.id, t, "authorization-changed");
          suspend(db, r, t, "authorization-changed", "system");
          return [];
        }
        return [
          {
            ruleId: r.id,
            sourceId: r.instance_id,
            activationId: r.activation_id,
          },
        ];
      });
  };
  return realm === "production" ? write(file, query) : read(file, query);
}
/** Under the same exclusive transaction as command reservation, claim one
 * due run per instance. A health observation is server-produced, never Web
 * or MCP JSON. It cannot confer permission or bypass the stored consent. */
export function claimSchedulerRunUnderLease(
  file: string,
  ruleId: string,
  observation: SchedulerObservation,
  realm: SchedulerRealm = "local",
): ScheduledRunClaim | { state: "not-due" | "blocked" | "deferred" } {
  if (
    !validUuid(ruleId) ||
    !observation ||
    !validTime(observation.observedAtMs) ||
    !validUuid(observation.activationId) ||
    typeof observation.sourceId !== "string" ||
    !["ready", "maintenance", "unavailable"].includes(observation.state)
  )
    return { state: "blocked" };
  return write(file, (db) => {
    const t = nowMs(),
      r = getRule(db, ruleId);
    if (
      !r ||
      !realmMatches(db, r, realm) ||
      !validTime(r.next_run_ms) ||
      r.next_run_ms > t ||
      !(
        r.status === "enabled" ||
        (r.status === "suspended" &&
          ["maintenance", "source-unavailable"].includes(String(r.reason)))
      )
    )
      return { state: "not-due" };
    const d = currentDraft(db, r, realm);
    if (!d) {
      abortOwnedRuns(db, ruleId, t, "authorization-changed");
      suspend(db, r, t, "authorization-changed");
      return { state: "blocked" };
    }
    if (!gateOpen(db)) {
      abortOwnedRuns(db, ruleId, t, "command-hold");
      suspend(db, r, t, "command-hold");
      return { state: "blocked" };
    }
    if (
      observation.sourceId !== d.sourceId ||
      observation.activationId !== d.activationId ||
      observation.observedAtMs > t ||
      t - observation.observedAtMs > 30_000
    )
      return { state: "blocked" };
    const activeRun = db
      .prepare(
        "SELECT * FROM arr_scheduled_search_runs WHERE instance_id=? AND state='claimed'",
      )
      .get(d.sourceId);
    if (activeRun) {
      if (
        validTime(activeRun.started_at_ms) &&
        t - activeRun.started_at_ms >= maxRunAgeMs
      ) {
        const owner =
          typeof activeRun.rule_id === "string"
            ? getRule(db, activeRun.rule_id)
            : null;
        quarantineRunCommands(
          db,
          String(activeRun.id),
          t,
          "startup-interrupted",
        );
        completeRun(db, activeRun, t, "uncertain", "interrupted");
        if (owner?.status === "enabled")
          suspend(db, owner, t, "interrupted", "system");
      }
      return { state: "deferred" };
    }
    if (inMaintenance(db, d.sourceId, t) || observation.state !== "ready") {
      defer(
        db,
        r,
        t,
        inMaintenance(db, d.sourceId, t) || observation.state === "maintenance"
          ? "maintenance"
          : "source-unavailable",
      );
      return { state: "deferred" };
    }
    const quota = usage(db, ruleId, t);
    if (quota.global >= 50 || quota.rule >= d.perDay) {
      transition(
        db,
        r,
        t,
        "enabled",
        "quota",
        future(t, minDelay),
        0,
        "scheduler",
      );
      return { state: "deferred" };
    }
    const due = r.next_run_ms;
    if (r.status === "suspended")
      transition(db, r, t, "enabled", "cycle-finished", due, 0, "scheduler");
    const id = randomUUID(),
      claimId = randomUUID();
    db.prepare(
      `INSERT INTO arr_scheduled_search_runs(id,rule_id,creator_id,instance_id,due_at_ms,started_at_ms,claim_digest,state,reason)
      VALUES(?,?,?,?,?,?,?,'claimed','admitted')`,
    ).run(id, ruleId, d.creatorId, d.sourceId, due, t, claimHash(claimId));
    return {
      state: "claimed",
      ruleId,
      runId: id,
      claimId,
      dueAtMs: due,
      draft: d,
    };
  });
}
/** Internal worker-only current run proof. Not a permission to issue a native
 * POST: a source/target must independently be observed and the shared ledger
 * must reserve/admit it atomically under this exact run. */
export function schedulerRunSnapshot(
  db: DatabaseSync,
  runId: string,
  claimId: string,
  realm: SchedulerRealm = "local",
): SchedulerRunBinding | null {
  if (!validUuid(runId) || !validUuid(claimId)) return null;
  const run = db
    .prepare(
      "SELECT * FROM arr_scheduled_search_runs WHERE id=? AND state='claimed' AND claim_digest=?",
    )
    .get(runId, claimHash(claimId));
  if (
    !run ||
    !validUuid(run.rule_id) ||
    !validTime(run.started_at_ms) ||
    nowMs() < run.started_at_ms ||
    nowMs() - run.started_at_ms >= maxRunAgeMs ||
    !gateOpen(db)
  )
    return null;
  const r = getRule(db, run.rule_id);
  if (!r || r.status !== "enabled" || r.next_run_ms !== run.due_at_ms)
    return null;
  const d = currentDraft(db, r, realm);
  if (!d || d.creatorId !== run.creator_id || d.sourceId !== run.instance_id)
    return null;
  return {
    ruleId: run.rule_id,
    runId,
    draft: d,
    startedAtMs: run.started_at_ms,
  };
}
export function readSchedulerRunUnderLease(
  file: string,
  runId: string,
  claimId: string,
  realm: SchedulerRealm = "local",
): SchedulerRunBinding | null {
  return read(file, (db) => schedulerRunSnapshot(db, runId, claimId, realm));
}
/** Shared ledger write admission invokes this while holding BEGIN IMMEDIATE.
 * Counts reservations conservatively, across all owners/rules and native
 * sources, and checks prior interactive attempts as well. */
export function schedulerTargetAdmission(
  db: DatabaseSync,
  runId: string,
  claimId: string,
  key: string,
  t: number,
  realm: SchedulerRealm = "local",
): SchedulerRunBinding | null {
  if (!validDigest(key) || !validTime(t)) return null;
  const binding = schedulerRunSnapshot(db, runId, claimId, realm);
  if (!binding || t < binding.startedAtMs) return null;
  const d = binding.draft,
    target = d.targets.find((x) => x.key === key)?.target;
  if (!target) return null;
  const q = usage(db, binding.ruleId, t);
  const perRun = db
    .prepare(
      "SELECT count(*) AS n FROM arr_command_intents WHERE scheduler_run_id=?",
    )
    .get(runId)?.n;
  if (
    typeof perRun !== "number" ||
    perRun >= d.perRun ||
    q.global >= 50 ||
    q.rule >= d.perDay
  )
    return null;
  const itemId = target.kind === "film" ? target.movieId : target.episodeId;
  if (
    db
      .prepare(
        `SELECT 1 FROM arr_command_intents WHERE instance_id=? AND target_kind=? AND item_id=?
    AND ((state IN ('reserved','dispatching','accepted','outcome-unknown') AND reconciled_at_ms IS NULL)
      OR dispatch_admitted_at_ms>? OR (channel='scheduler' AND created_at_ms>?)) LIMIT 1`,
      )
      .get(d.sourceId, target.kind, itemId, t - d.cooldownMs, t - d.cooldownMs)
  )
    return null;
  return binding;
}
function completeRun(
  db: DatabaseSync,
  run: Row,
  t: number,
  state: "completed" | "deferred" | "suspended" | "uncertain",
  reason: Reason,
) {
  if (
    typeof run.id !== "string" ||
    !validTime(run.started_at_ms) ||
    run.started_at_ms > t
  )
    throw Error("SCHEDULER_RUN_CLOCK");
  if (
    db
      .prepare(
        "UPDATE arr_scheduled_search_runs SET state=?,reason=?,finished_at_ms=? WHERE id=? AND state='claimed'",
      )
      .run(state, reason, t, run.id).changes !== 1
  )
    throw Error("SCHEDULER_RUN_CHANGED");
}
function quarantineRunCommands(
  db: DatabaseSync,
  runId: string,
  t: number,
  reason:
    "authorization-changed" | "restored-uncertain" | "startup-interrupted",
) {
  // A reserved command was not dispatched. A durable dispatch intent is
  // uncertain even if the worker has not had time to observe the response.
  db.prepare(
    `INSERT INTO arr_command_events(command_id,observed_at_ms,state,reason,origin)
    SELECT id,?,CASE WHEN state='reserved' AND ?<>'restored-uncertain' THEN 'cancelled-before-dispatch' ELSE 'outcome-unknown' END,
      CASE WHEN state='reserved' AND ?<>'restored-uncertain' THEN 'startup-reservation' ELSE ? END,'system'
    FROM arr_command_intents WHERE scheduler_run_id=? AND state IN ('reserved','dispatching')`,
  ).run(t, reason, reason, reason, runId);
  db.prepare(
    `UPDATE arr_command_intents SET state=CASE WHEN state='reserved' AND ?<>'restored-uncertain' THEN 'cancelled-before-dispatch' ELSE 'outcome-unknown' END,
    reason=CASE WHEN state='reserved' AND ?<>'restored-uncertain' THEN 'startup-reservation' ELSE ? END,updated_at_ms=?
    WHERE scheduler_run_id=? AND state IN ('reserved','dispatching')`,
  ).run(reason, reason, reason, t, runId);
}
function abortOwnedRuns(
  db: DatabaseSync,
  ruleId: string,
  t: number,
  reason: "authorization-changed" | "command-hold",
) {
  for (const run of db
    .prepare(
      "SELECT * FROM arr_scheduled_search_runs WHERE rule_id=? AND state='claimed'",
    )
    .all(ruleId)) {
    quarantineRunCommands(db, String(run.id), t, "authorization-changed");
    completeRun(db, run, t, "uncertain", reason);
  }
}
export function finishSchedulerRunUnderLease(
  file: string,
  runId: string,
  claimId: string,
  outcome: RunOutcome,
  realm: SchedulerRealm = "local",
): boolean {
  if (
    !validUuid(runId) ||
    !validUuid(claimId) ||
    ![
      "cycle-finished",
      "quota",
      "maintenance",
      "source-unavailable",
      "profile-changed",
      "command-hold",
      "uncertain",
      "target-achieved",
      "invalid-evidence",
    ].includes(outcome)
  )
    return false;
  return write(file, (db) => {
    const t = nowMs(),
      run = db
        .prepare(
          "SELECT * FROM arr_scheduled_search_runs WHERE id=? AND state='claimed' AND claim_digest=?",
        )
        .get(runId, claimHash(claimId));
    if (!run || !validUuid(run.rule_id)) return false;
    const r = getRule(db, run.rule_id);
    if (!r || !realmMatches(db, r, realm) || r.status !== "enabled")
      return false;
    const d = currentDraft(db, r, realm);
    const pending = db
      .prepare(
        "SELECT 1 FROM arr_command_intents WHERE scheduler_run_id=? AND state IN ('reserved','dispatching','outcome-unknown') LIMIT 1",
      )
      .get(runId);
    if (pending || outcome === "uncertain") {
      quarantineRunCommands(db, runId, t, "authorization-changed");
      completeRun(db, run, t, "uncertain", "uncertain");
      suspend(db, r, t, "uncertain");
      return true;
    }
    if (!d) {
      completeRun(db, run, t, "suspended", "authorization-changed");
      suspend(db, r, t, "authorization-changed");
      return true;
    }
    if (!gateOpen(db) || outcome === "command-hold") {
      completeRun(db, run, t, "suspended", "command-hold");
      suspend(db, r, t, "command-hold");
      return true;
    }
    if (outcome === "maintenance" || outcome === "source-unavailable") {
      completeRun(db, run, t, "deferred", outcome);
      defer(db, r, t, outcome);
      return true;
    }
    if (outcome === "profile-changed" || outcome === "invalid-evidence") {
      completeRun(db, run, t, "suspended", outcome);
      suspend(db, r, t, outcome);
      return true;
    }
    if (outcome === "target-achieved") {
      completeRun(db, run, t, "completed", "target-achieved");
      transition(
        db,
        r,
        t,
        d.mode === "missing" ? "completed" : "suspended",
        "target-achieved",
        null,
        0,
        "scheduler",
      );
      return true;
    }
    completeRun(
      db,
      run,
      t,
      outcome === "quota" ? "deferred" : "completed",
      outcome,
    );
    transition(
      db,
      r,
      t,
      "enabled",
      outcome,
      future(t, outcome === "quota" ? minDelay : d.intervalMs),
      0,
      "scheduler",
    );
    return true;
  });
}
export function cancelSchedulerRuleUnderLease(
  file: string,
  actor: string,
  ruleId: string,
  digest: Uint8Array,
  realm: SchedulerRealm = "local",
): boolean {
  if (typeof actor !== "string" || !validUuid(ruleId) || !session(digest))
    return false;
  return write(file, (db) => {
    const t = nowMs(),
      r = getRule(db, ruleId);
    if (
      !r ||
      !realmMatches(db, r, realm) ||
      r.creator_id !== actor ||
      !["enabled", "suspended"].includes(String(r.status)) ||
      !signedInAdministrator(db, actor, digest, t)
    )
      return false;
    for (const run of db
      .prepare(
        "SELECT * FROM arr_scheduled_search_runs WHERE rule_id=? AND state='claimed'",
      )
      .all(ruleId)) {
      quarantineRunCommands(db, String(run.id), t, "authorization-changed");
      completeRun(db, run, t, "suspended", "operator-cancelled");
    }
    transition(
      db,
      r,
      t,
      "cancelled",
      "operator-cancelled",
      null,
      Number(r.failure_count),
      "actor",
    );
    return true;
  });
}

function operationFor(runId: string, targetKey: string) {
  const bytes = createHash("sha256")
    .update(JSON.stringify(["arrpilot-scheduler-command-v1", runId, targetKey]))
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const h = bytes.toString("hex");
  return (
    h.slice(0, 8) +
    "-" +
    h.slice(8, 12) +
    "-" +
    h.slice(12, 16) +
    "-" +
    h.slice(16, 20) +
    "-" +
    h.slice(20)
  );
}
function exactWorkerRequest(
  action: WorkerAction,
  value: WorkerRequest,
): boolean {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    !validDigest(value.targetKey)
  )
    return false;
  const keys = Object.keys(value),
    has = (name: string) => Object.hasOwn(value, name);
  if (action === "reserve" || action === "claim") return keys.length === 1;
  if (!validUuid(value.commandClaimId)) return false;
  if (action === "admit-dispatch")
    return keys.length === 2 && has("commandClaimId");
  return (
    ["accepted", "rejected", "outcome-unknown"].includes(
      String(value.outcome),
    ) &&
    (value.outcome === "accepted"
      ? keys.length === 4 &&
        has("nativeCommandId") &&
        Number.isSafeInteger(value.nativeCommandId) &&
        value.nativeCommandId! > 0 &&
        value.nativeCommandId! <= 2147483647
      : keys.length === 3 && value.nativeCommandId === undefined)
  );
}
/** Worker-only ledger composition. Reservation and current authorization,
 * per-run and rolling quotas, cross-owner cooldown and the global unresolved
 * target index all share the immediate SQLite transaction. No generic Web/MCP
 * action accepts a scheduler channel or run claim. No network callback here. */
export function runSchedulerCommandUnderLease(
  file: string,
  runId: string,
  runClaimId: string,
  action: WorkerAction,
  request: WorkerRequest,
  observation?: SchedulerObservation,
  realm: SchedulerRealm = "local",
): CommandLedgerResult {
  const blocked = { state: "not-visible" } as const;
  if (
    !validUuid(runId) ||
    !validUuid(runClaimId) ||
    !["reserve", "claim", "admit-dispatch", "settle"].includes(action) ||
    !exactWorkerRequest(action, request)
  )
    return { state: "invalid" };
  return write(file, (db) => {
    const t = nowMs();
    const run = db
      .prepare(
        "SELECT * FROM arr_scheduled_search_runs WHERE id=? AND claim_digest=?",
      )
      .get(runId, claimHash(runClaimId));
    if (
      !run ||
      typeof run.creator_id !== "string" ||
      typeof run.instance_id !== "string"
    )
      return blocked;
    const rule =
      typeof run.rule_id === "string" ? getRule(db, run.rule_id) : null;
    if (!rule || !realmMatches(db, rule, realm)) return blocked;
    const binding =
      action === "reserve"
        ? schedulerTargetAdmission(
            db,
            runId,
            runClaimId,
            request.targetKey,
            t,
            realm,
          )
        : schedulerRunSnapshot(db, runId, runClaimId, realm);
    const target = binding?.draft.targets.find(
      (x) => x.key === request.targetKey,
    )?.target;
    const health =
      action === "settle" ||
      !!(
        binding &&
        !inMaintenance(db, binding.draft.sourceId, t) &&
        observation &&
        observation.state === "ready" &&
        observation.sourceId === binding.draft.sourceId &&
        observation.activationId === binding.draft.activationId &&
        validTime(observation.observedAtMs) &&
        observation.observedAtMs <= t &&
        t - observation.observedAtMs <= 30000
      );
    const authorized = !!(binding && target && health);
    const operationId = operationFor(runId, request.targetKey);
    if (action === "reserve" && !authorized) return blocked;
    const q = {
      action,
      actor: run.creator_id,
      sourceId: run.instance_id,
      operationId,
      schedulerRunId: runId,
      ...(action === "reserve"
        ? { operation: "targeted-search", channel: "scheduler", target }
        : {}),
      ...(request.commandClaimId ? { claimId: request.commandClaimId } : {}),
      ...(action === "settle"
        ? {
            outcome: request.outcome,
            nativeCommandId: request.nativeCommandId ?? null,
          }
        : {}),
    };
    // For an exact outstanding settlement after revoked/expired consent, the
    // common ledger records uncertainty, not a successful transport result.
    return runSchedulerCommandMutationInSnapshot(db, q, {
      runId,
      authorized,
      activationId: binding?.draft.activationId ?? null,
      writeEpoch: binding?.draft.writeEpoch ?? null,
    }) as CommandLedgerResult;
  });
}

/** Accepted scheduler receipts may be independently reconciled by the
 * still-current durable rule, even after its run claim has ended. A cancelled
 * rule or changed epoch cannot authorize further native reads. Unknown
 * outcomes are deliberately excluded and never replayed. */
function receiptBinding(
  db: DatabaseSync,
  operationId: string,
  realm: SchedulerRealm,
): SchedulerReceiptBinding | null {
  if (!validUuid(operationId) || !gateOpen(db)) return null;
  const row = db
    .prepare(
      `SELECT c.id,c.creator_id,c.instance_id,c.scheduler_run_id,run.rule_id FROM arr_command_intents c JOIN arr_scheduled_search_runs run ON run.id=c.scheduler_run_id
    WHERE c.id=? AND c.channel='scheduler' AND c.state='accepted' AND c.reconciled_at_ms IS NULL AND run.state<>'claimed'`,
    )
    .get(operationId);
  if (!row || !validUuid(row.rule_id) || !validUuid(row.scheduler_run_id))
    return null;
  const r = getRule(db, row.rule_id);
  if (
    !r ||
    !["enabled", "suspended", "completed"].includes(String(r.status)) ||
    [
      "restored",
      "authorization-changed",
      "interrupted",
      "uncertain",
      "command-hold",
      "invalid-evidence",
      "profile-changed",
    ].includes(String(r.reason))
  )
    return null;
  const d = currentDraft(db, r, realm);
  if (!d || d.creatorId !== row.creator_id || d.sourceId !== row.instance_id)
    return null;
  const receipt = readSchedulerReceiptInSnapshot(
    db,
    d.creatorId,
    d.sourceId,
    operationId,
    row.scheduler_run_id,
  ) as CommandReceipt | null;
  if (!receipt || receipt.sourceBinding !== "current-activation") return null;
  return {
    ruleId: row.rule_id,
    runId: row.scheduler_run_id,
    creatorId: d.creatorId,
    activationId: d.activationId,
    writeEpoch: d.writeEpoch,
    receipt,
  };
}
export function readSchedulerReceiptUnderLease(
  file: string,
  operationId: string,
  realm: SchedulerRealm = "local",
): SchedulerReceiptBinding | null {
  return read(file, (db) => receiptBinding(db, operationId, realm));
}
/** Opaque lexicographic pagination continues past unavailable receipts rather
 * than letting one old native command starve the others. */
export function listSchedulerReceiptsUnderLease(
  file: string,
  after: string | null,
  realm: SchedulerRealm = "local",
): readonly string[] {
  if (after !== null && !validUuid(after)) return [];
  return read(file, (db) =>
    db
      .prepare(
        `SELECT c.id FROM arr_command_intents c JOIN arr_scheduled_search_runs run ON run.id=c.scheduler_run_id
    WHERE c.channel='scheduler' AND c.state='accepted' AND c.reconciled_at_ms IS NULL AND run.state<>'claimed' AND (EXISTS(SELECT 1 FROM arr_production_scheduler_consents p WHERE p.rule_id=run.rule_id))=? AND (? IS NULL OR c.id>?) ORDER BY c.id LIMIT 20`,
      )
      .all(realm === "production" ? 1 : 0, after, after)
      .flatMap((r) => (validUuid(r.id) ? [r.id] : [])),
  );
}
export function reconcileSchedulerReceiptUnderLease(
  file: string,
  e: SchedulerTerminalEvidence,
  realm: SchedulerRealm = "local",
): CommandLedgerResult {
  if (
    !e ||
    !validUuid(e.operationId) ||
    !validUuid(e.runId) ||
    !validUuid(e.ruleId)
  )
    return { state: "invalid" };
  return write(file, (db) => {
    const b = receiptBinding(db, e.operationId, realm);
    if (!b || b.ruleId !== e.ruleId || b.runId !== e.runId)
      return { state: "not-visible" };
    const q = parseCommandLedgerRequest("reconcile-targeted", b.creatorId, {
      sourceId: b.receipt.sourceId,
      operationId: e.operationId,
      writeEpoch: b.writeEpoch,
      nativeCommandId: e.nativeCommandId,
      receiptUpdatedAtMs: e.receiptUpdatedAtMs,
      queuedAtMs: e.queuedAtMs,
      observedAtMs: e.observedAtMs,
      terminalStatus: e.terminalStatus,
    });
    if (!q) return { state: "invalid" };
    return runSchedulerCommandMutationInSnapshot(
      db,
      { ...q, schedulerRunId: b.runId },
      {
        runId: b.runId,
        authorized: true,
        activationId: b.activationId,
        writeEpoch: b.writeEpoch,
      },
    ) as CommandLedgerResult;
  });
}
