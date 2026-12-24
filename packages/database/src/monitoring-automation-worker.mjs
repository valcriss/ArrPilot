import { Buffer } from "node:buffer";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import {
  withArrConnectionRead,
  withArrConnectionWrite,
} from "./arr-active-connection.js";
import {
  currentBinding,
  decisionFence,
  gate,
  parseReviewed,
} from "./monitoring-automation-authority.mjs";

const denied = { state: "not-authorized" };
const claimHash = (v) => createHash("sha256").update(v).digest("hex");
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const hex = /^[0-9a-f]{64}$/u;
const valid = (v, re) => typeof v === "string" && re.test(v);
const time = (v) => Number.isSafeInteger(v) && v > 0 && v <= 8640000000000000;
const strict = (v, keys) =>
  v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const min = 60000,
  day = 86400000,
  ttl = 120000;
function operationId(rule, phase) {
  const b = createHash("sha256")
    .update(
      JSON.stringify([
        "monitoring-rule-child-v1",
        rule.ruleId,
        rule.reviewDigest,
        phase,
      ]),
    )
    .digest()
    .subarray(0, 16);
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = b.toString("hex");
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
const table = (rule) =>
  rule.target.kind === "radarr-movie"
    ? "arr_movie_monitoring_intents"
    : "arr_series_policy_intents";
const ledger = (rule) =>
  rule.target.kind === "radarr-movie" ? "movie" : "series";
const native = (rule) =>
  rule.target.kind === "radarr-movie"
    ? rule.target.nativeMovieId
    : rule.target.seriesId;
const external = (rule) =>
  rule.target.kind === "radarr-movie" ? rule.target.tmdbId : rule.target.tvdbId;
function loadRule(db, id) {
  const row = db
    .prepare("SELECT * FROM arr_monitoring_automation_rules WHERE id=?")
    .get(id);
  if (!row) return null;
  let rule;
  try {
    rule = parseReviewed(JSON.parse(row.rule_json));
  } catch {
    return null;
  }
  if (
    !rule ||
    row.id !== rule.ruleId ||
    row.creator_id !== rule.creatorId ||
    row.instance_id !== rule.source ||
    row.activation_id !== rule.activationId ||
    row.write_epoch !== rule.writeEpoch ||
    row.revision !== rule.revision ||
    row.target_kind !== rule.target.kind ||
    row.native_id !== native(rule) ||
    row.external_id !== external(rule) ||
    row.review_digest !== rule.reviewDigest ||
    row.start_at_ms !== rule.startAtMs
  )
    return null;
  return { row, rule };
}
function activeCreator(db, actor) {
  return !!db
    .prepare(
      `SELECT 1 FROM user_accounts u JOIN roles r ON r.key=u.role_key
    JOIN totp_factors f ON f.user_id=u.id AND f.confirmed_at_ms IS NOT NULL
    WHERE u.id=? AND u.is_active=1 AND r.key='administrator' AND r.is_builtin=1 LIMIT 1`,
    )
    .get(actor);
}
function getChild(db, rule, id) {
  if (!id) return null;
  const row = db.prepare(`SELECT * FROM ${table(rule)} WHERE id=?`).get(id);
  if (
    !row ||
    row.creator_id !== rule.creatorId ||
    row.instance_id !== rule.source ||
    row.activation_id !== rule.activationId ||
    row.write_epoch !== rule.writeEpoch ||
    row.revision !== rule.revision ||
    row.channel !== rule.channel ||
    (ledger(rule) === "movie"
      ? row.native_movie_id !== native(rule) || row.tmdb_id !== external(rule)
      : row.series_id !== native(rule) ||
        row.tvdb_id !== external(rule) ||
        row.policy_kind !== "series")
  )
    return null;
  return row;
}
function exactChild(db, rule, phase, childId) {
  if (childId !== operationId(rule, phase)) return null;
  const c = getChild(db, rule, childId);
  if (!c) return null;
  const before =
      phase === "start" ? rule.initialMonitored : rule.desiredMonitored,
    after = phase === "start" ? rule.desiredMonitored : rule.initialMonitored;
  const flags =
    ledger(rule) === "movie"
      ? [c.before_monitored, c.monitored]
      : [c.before_enabled, c.enabled];
  return flags[0] === Number(before) && flags[1] === Number(after) ? c : null;
}
function previousStart(db, rule) {
  const run = db
    .prepare(
      "SELECT * FROM arr_monitoring_automation_runs WHERE rule_id=? AND phase='start' AND state='observed'",
    )
    .get(rule.ruleId);
  if (!run) return null;
  const child = exactChild(db, rule, "start", run.child_id);
  return child?.state === "change-observed" && time(run.finished_at_ms)
    ? { run, child }
    : null;
}
function authority(db, rule, phase, childId = null) {
  if (!gate(db)) return { state: "maintenance" };
  const t = Date.now();
  if (
    db
      .prepare(
        `SELECT 1 FROM arr_scheduler_maintenance_windows WHERE instance_id=? AND cancelled_at_ms IS NULL AND starts_at_ms<=? AND ends_at_ms>?
    AND ((repeat_ms=0 AND ?-starts_at_ms<duration_ms) OR (repeat_ms>0 AND (? - starts_at_ms)%repeat_ms<duration_ms)) LIMIT 1`,
      )
      .get(rule.source, t, t, t, t)
  )
    return { state: "maintenance" };
  if (!activeCreator(db, rule.creatorId)) return { state: "revoked" };
  const binding = currentBinding(db, rule.creatorId, rule);
  if (!binding) return { state: "revoked" };
  const excluded = [];
  if (phase === "restore") {
    const start = previousStart(db, rule);
    if (!start) return { state: "conflict" };
    excluded.push({
      ledger: ledger(rule),
      id: start.child.id,
      state: "change-observed",
    });
  }
  if (childId) {
    const child = exactChild(db, rule, phase, childId);
    if (
      !child ||
      !["reserved", "dispatching", "reported"].includes(child.state)
    )
      return { state: "conflict" };
    excluded.push({ ledger: ledger(rule), id: child.id, state: child.state });
  }
  if (decisionFence(db, rule, excluded) !== rule.decisionFence)
    return { state: "conflict" };
  return { state: "authorized", binding };
}
function getRun(db, request, now) {
  const r = db
    .prepare("SELECT * FROM arr_monitoring_automation_runs WHERE id=?")
    .get(request.runId);
  if (
    !r ||
    r.state !== "claimed" ||
    r.claim_digest !== claimHash(request.claimId) ||
    now < r.claimed_at_ms ||
    now >= r.expires_at_ms
  )
    return null;
  const found = loadRule(db, r.rule_id);
  if (!found || found.row.status !== "scheduled") return null;
  return { ...found, run: r };
}
function finish(db, ctx, state, reason, now, next = null) {
  const { rule, run } = ctx;
  db.prepare(
    "UPDATE arr_monitoring_automation_runs SET state=?,reason=?,finished_at_ms=? WHERE id=? AND state='claimed'",
  ).run(state, reason, Math.max(now, run.claimed_at_ms), run.id);
  if (next !== null && time(next)) {
    db.prepare(
      "UPDATE arr_monitoring_automation_rules SET next_check_ms=?,updated_at_ms=max(updated_at_ms,?) WHERE id=? AND status='scheduled'",
    ).run(next, now, rule.ruleId);
  } else {
    db.prepare(
      "UPDATE arr_monitoring_automation_rules SET status=?,reason='worker',next_check_ms=NULL,updated_at_ms=max(updated_at_ms,?) WHERE id=? AND status='scheduled'",
    ).run(state === "observed" ? "completed" : "suspended", now, rule.ruleId);
  }
  return { state, reason };
}
function recoverChild(db, ctx, now) {
  const { rule, run } = ctx;
  const c = exactChild(db, rule, run.phase, run.child_id);
  if (c && ["reserved", "dispatching", "reported"].includes(c.state)) {
    db.prepare(
      `UPDATE ${table(rule)} SET state=?,reason=?,claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE id=?`,
    ).run(
      c.dispatched_at_ms === null ? "refused" : "outcome-unknown",
      c.dispatched_at_ms === null
        ? "interrupted-before-dispatch"
        : "restart-uncertain",
      now,
      c.id,
    );
  }
  // Even a refused child is never replayed; a new explicit review is required.
  return c?.dispatched_at_ms === null ? "refused" : "unknown";
}
function reap(db, now, all = false) {
  const rows = db
    .prepare(
      `SELECT * FROM arr_monitoring_automation_runs WHERE state='claimed' ${all ? "" : "AND expires_at_ms<=?"} ORDER BY id LIMIT 100`,
    )
    .all(...(all ? [] : [now]));
  for (const run of rows) {
    const found = loadRule(db, run.rule_id);
    if (!found) {
      // Broken identity or deleted owner cannot permit further dispatch.
      db.prepare(
        "UPDATE arr_monitoring_automation_runs SET state=?,reason='invalid-owner',finished_at_ms=max(claimed_at_ms,?) WHERE id=?",
      ).run(run.child_id ? "unknown" : "suspended", now, run.id);
      db.prepare(
        "UPDATE arr_monitoring_automation_rules SET status='suspended',reason='worker',next_check_ms=NULL,updated_at_ms=max(updated_at_ms,?) WHERE id=? AND status='scheduled'",
      ).run(now, run.rule_id);
      continue;
    }
    const ctx = { ...found, run };
    if (run.child_id)
      finish(db, ctx, recoverChild(db, ctx, now), "interrupted", now);
    else
      finish(
        db,
        ctx,
        "deferred",
        "interrupted-before-child",
        now,
        now + 15 * min,
      );
  }
  return rows.length;
}
export function recoverMonitoringAutomationRunsUnderLease(file) {
  if (
    !withArrConnectionRead(
      file,
      (db) =>
        !!db
          .prepare(
            "SELECT 1 FROM arr_monitoring_automation_runs WHERE state='claimed' LIMIT 1",
          )
          .get(),
    )
  )
    return 0;
  return withArrConnectionWrite(file, (db) => {
    const now = Date.now();
    let total = 0,
      n;
    do {
      n = reap(db, now, true);
      total += n;
    } while (n === 100);
    return total;
  });
}
function claimDue(db, now) {
  reap(db, now);
  const due = db
    .prepare(
      `SELECT id FROM arr_monitoring_automation_rules r WHERE status='scheduled' AND next_check_ms<=?
    AND NOT EXISTS(SELECT 1 FROM arr_monitoring_automation_runs x WHERE x.rule_id=r.id AND x.state='claimed')
    ORDER BY next_check_ms,id LIMIT 1`,
    )
    .get(now);
  if (!due) return { state: "idle" };
  const found = loadRule(db, due.id);
  if (!found) {
    db.prepare(
      "UPDATE arr_monitoring_automation_rules SET status='suspended',reason='worker',next_check_ms=NULL,updated_at_ms=max(updated_at_ms,?) WHERE id=?",
    ).run(now, due.id);
    return { state: "suspended", reason: "invalid-rule" };
  }
  const { row, rule } = found;
  const start = previousStart(db, rule);
  const phase = start ? "restore" : "start";
  if (
    db
      .prepare(
        "SELECT 1 FROM arr_monitoring_automation_runs WHERE rule_id=? AND phase=? AND child_id IS NOT NULL",
      )
      .get(rule.ruleId, phase)
  ) {
    db.prepare(
      "UPDATE arr_monitoring_automation_rules SET status='suspended',reason='worker',next_check_ms=NULL,updated_at_ms=max(updated_at_ms,?) WHERE id=?",
    ).run(now, rule.ruleId);
    return { state: "suspended", reason: "previous-child" };
  }
  const runId = randomUUID(),
    claimId = randomUUID();
  db.prepare(
    `INSERT INTO arr_monitoring_automation_runs(id,rule_id,phase,claim_digest,claimed_at_ms,expires_at_ms,state,reason) VALUES(?,?,?,?,?,?,'claimed','claimed')`,
  ).run(runId, rule.ruleId, phase, claimHash(claimId), now, now + ttl);
  const run = db
      .prepare("SELECT * FROM arr_monitoring_automation_runs WHERE id=?")
      .get(runId),
    ctx = { ...found, run };
  const access = authority(db, rule, phase);
  if (access.state === "maintenance")
    return finish(db, ctx, "deferred", access.state, now, now + 15 * min);
  if (access.state !== "authorized")
    return finish(db, ctx, "suspended", access.state, now);
  return {
    state: "claimed",
    runId,
    claimId,
    rule,
    phase:
      phase === "start"
        ? { phase, nextCheckMs: row.next_check_ms }
        : {
            phase,
            nextCheckMs: row.next_check_ms,
            startObservedAtMs: start.run.finished_at_ms,
            priorOperationId: start.child.id,
          },
  };
}
function observationMatches(rule, phase, o, expected) {
  if (
    !strict(o, [
      "source",
      "activationId",
      "writeEpoch",
      "revision",
      "target",
      "monitored",
      "contextDigest",
      "decisionFence",
      "condition",
    ]) ||
    o.source !== rule.source ||
    o.activationId !== rule.activationId ||
    o.writeEpoch !== rule.writeEpoch ||
    o.revision !== rule.revision ||
    JSON.stringify(o.target) !== JSON.stringify(rule.target) ||
    o.contextDigest !== rule.contextDigest ||
    o.decisionFence !== rule.decisionFence ||
    o.monitored !== expected
  )
    return false;
  if (rule.finalPolicy.kind === "condition") {
    return phase === "start"
      ? o.condition === "not-satisfied"
      : o.condition === "satisfied";
  }
  return o.condition === "not-applicable";
}
function dueForWrite(db, ctx, now) {
  const { rule, run } = ctx,
    f = rule.finalPolicy;
  if (now < rule.startAtMs || now < ctx.row.next_check_ms) return false;
  if (run.phase === "start") return f.kind !== "at" || now < f.atMs;
  const start = previousStart(db, rule);
  return (
    !!start &&
    f.kind !== "none" &&
    (f.kind !== "at" || now >= f.atMs) &&
    (f.kind !== "duration" || now >= start.run.finished_at_ms + f.durationMs)
  );
}
function reserve(db, ctx, v, now) {
  const { rule, run } = ctx;
  if (
    run.child_id ||
    !dueForWrite(db, ctx, now) ||
    authority(db, rule, run.phase).state !== "authorized"
  )
    return denied;
  const before =
      run.phase === "start" ? rule.initialMonitored : rule.desiredMonitored,
    after =
      run.phase === "start" ? rule.desiredMonitored : rule.initialMonitored;
  if (!observationMatches(rule, run.phase, v.observation, before))
    return denied;
  // Native exact plan digests come only from the internal complete evidence
  // binder. DB checks independently the rule identity, phase, flags and fence.
  if (!valid(v.evidenceDigest, hex) || !valid(v.expectedObservationDigest, hex))
    return denied;
  const count = db
    .prepare(
      `SELECT count(*) AS n FROM arr_monitoring_automation_runs x
    JOIN arr_monitoring_automation_rules r ON r.id=x.rule_id WHERE r.instance_id=? AND x.child_id IS NOT NULL AND x.claimed_at_ms>?`,
    )
    .get(rule.source, now - day).n;
  if (count >= 100)
    return finish(db, ctx, "deferred", "daily-quota", now, now + 15 * min);
  const childId = operationId(rule, run.phase),
    args = [
      childId,
      rule.creatorId,
      rule.source,
      rule.activationId,
      rule.writeEpoch,
      rule.revision,
      rule.channel,
      native(rule),
      external(rule),
    ];
  if (ledger(rule) === "movie")
    db.prepare(
      `INSERT INTO arr_movie_monitoring_intents
    (id,creator_id,instance_id,activation_id,write_epoch,revision,channel,native_movie_id,tmdb_id,before_monitored,monitored,evidence_digest,expected_observation_digest,state,reason,created_at_ms,updated_at_ms)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'reserved','confirmed',?,?)`,
    ).run(
      ...args,
      Number(before),
      Number(after),
      v.evidenceDigest,
      v.expectedObservationDigest,
      now,
      now,
    );
  else
    db.prepare(
      `INSERT INTO arr_series_policy_intents
    (id,creator_id,instance_id,activation_id,write_epoch,revision,channel,series_id,tvdb_id,policy_kind,before_enabled,enabled,evidence_digest,expected_observation_digest,state,reason,created_at_ms,updated_at_ms)
    VALUES(?,?,?,?,?,?,?,?,?,'series',?,?,?,?,'reserved','confirmed',?,?)`,
    ).run(
      ...args,
      Number(before),
      Number(after),
      v.evidenceDigest,
      v.expectedObservationDigest,
      now,
      now,
    );
  db.prepare(
    "UPDATE arr_monitoring_automation_runs SET child_id=? WHERE id=?",
  ).run(childId, run.id);
  db.prepare(
    `UPDATE ${table(rule)} SET state='dispatching',reason='claimed',claim_digest=?,updated_at_ms=? WHERE id=? AND state='reserved'`,
  ).run(run.claim_digest, now, childId);
  return { state: "reserved", operationId: childId };
}
function admit(db, ctx, v, now) {
  const { rule, run } = ctx,
    child = exactChild(db, rule, run.phase, run.child_id);
  const expected =
    run.phase === "start" ? rule.initialMonitored : rule.desiredMonitored;
  if (
    !child ||
    child.state !== "dispatching" ||
    child.claim_digest !== run.claim_digest ||
    child.dispatched_at_ms !== null ||
    !dueForWrite(db, ctx, now) ||
    authority(db, rule, run.phase, run.child_id).state !== "authorized" ||
    !observationMatches(rule, run.phase, v.observation, expected) ||
    child.evidence_digest !== v.evidenceDigest ||
    child.expected_observation_digest !== v.expectedObservationDigest
  )
    return denied;
  const n = db
    .prepare(
      `UPDATE ${table(rule)} SET reason='dispatch-admitted',dispatched_at_ms=?,updated_at_ms=? WHERE id=? AND state='dispatching' AND dispatched_at_ms IS NULL`,
    )
    .run(now, now, child.id).changes;
  return n === 1 ? { state: "admitted" } : denied;
}
function settle(db, ctx, v, now) {
  const { rule, run } = ctx,
    child = exactChild(db, rule, run.phase, run.child_id);
  if (!child) return denied;
  // Revocation triggers may already have quarantined the native intent.
  if (child.state === "refused")
    return finish(db, ctx, "refused", "preflight-refused", now);
  if (child.state === "outcome-unknown")
    return finish(db, ctx, "unknown", "transport-unknown", now);
  if (child.state !== "dispatching" || child.claim_digest !== run.claim_digest)
    return denied;
  const admitted = child.dispatched_at_ms !== null;
  const reported =
    admitted &&
    v.outcome === "reported" &&
    authority(db, rule, run.phase, run.child_id).state === "authorized";
  db.prepare(
    `UPDATE ${table(rule)} SET state=?,reason=?,claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE id=?`,
  ).run(
    reported ? "reported" : admitted ? "outcome-unknown" : "refused",
    reported
      ? "native-reported"
      : admitted
        ? "transport-unknown"
        : "preflight-refused",
    now,
    child.id,
  );
  return reported
    ? { state: "reported" }
    : finish(
        db,
        ctx,
        admitted ? "unknown" : "refused",
        admitted ? "transport-unknown" : "preflight-refused",
        now,
      );
}
function observe(db, ctx, v, now) {
  const { rule, run } = ctx,
    child = exactChild(db, rule, run.phase, run.child_id);
  if (!child || child.state !== "reported") return denied;
  if (
    authority(db, rule, run.phase, run.child_id).state !== "authorized" ||
    v.observationDigest !== child.expected_observation_digest ||
    !time(v.observedAtMs) ||
    v.observedAtMs < child.updated_at_ms ||
    v.observedAtMs > now ||
    now - v.observedAtMs > 30000
  ) {
    db.prepare(
      `UPDATE ${table(rule)} SET state='outcome-unknown',reason='transport-unknown',updated_at_ms=max(updated_at_ms,?) WHERE id=?`,
    ).run(now, child.id);
    return finish(db, ctx, "unknown", "observation-unverified", now);
  }
  db.prepare(
    `UPDATE ${table(rule)} SET state='change-observed',reason='change-observed',updated_at_ms=max(updated_at_ms,?) WHERE id=?`,
  ).run(now, child.id);
  const f = rule.finalPolicy;
  let next = null;
  if (run.phase === "start" && f.kind !== "none") {
    next =
      f.kind === "at"
        ? Math.max(now, f.atMs)
        : f.kind === "duration"
          ? now + f.durationMs
          : now + f.pollMs;
    if (!time(next)) next = null;
  }
  return finish(db, ctx, "observed", "change-observed", now, next);
}
const reasons = new Set([
  "not-due",
  "maintenance",
  "unavailable",
  "observation-unavailable",
  "condition-pending",
  "condition-unverified",
]);
const suspensions = new Set([
  "invalid-rule",
  "invalid-clock",
  "revoked",
  "source-changed",
  "conflicting-context",
  "conflicting-flag",
  "window-elapsed",
  "invalid-restore",
  "condition-satisfied",
  "preflight-refused",
]);
/** The sole internal claim seam. No Web session, OAuth token, or external
 * command is accepted. Capture JSON before handing to the lease queue. */
export function captureMonitoringAutomationWorkerRequest(action, raw) {
  if (action === "claim-due")
    return strict(raw, []) ? { action, value: {} } : null;
  const base = ["runId", "claimId"];
  if (!raw || !valid(raw.runId, uuid) || !valid(raw.claimId, uuid)) return null;
  let keys;
  if (action === "preflight") keys = base;
  else if (action === "reserve" || action === "admit")
    keys = [
      ...base,
      "observation",
      "evidenceDigest",
      "expectedObservationDigest",
    ];
  else if (action === "settle") keys = [...base, "outcome"];
  else if (action === "observe")
    keys = [...base, "observationDigest", "observedAtMs"];
  else if (action === "defer") keys = [...base, "reason", "nextCheckMs"];
  else if (action === "suspend") keys = [...base, "reason"];
  else return null;
  if (!strict(raw, keys)) return null;
  let data;
  try {
    const encoded = JSON.stringify(raw);
    if (encoded.length > 8192) return null;
    data = JSON.parse(encoded);
  } catch {
    return null;
  }
  if (
    (action === "reserve" || action === "admit") &&
    (!valid(data.evidenceDigest, hex) ||
      !valid(data.expectedObservationDigest, hex))
  )
    return null;
  if (
    action === "settle" &&
    !["reported", "unknown", "refused"].includes(data.outcome)
  )
    return null;
  if (
    action === "observe" &&
    !(data.observationDigest === null && data.observedAtMs === null) &&
    (!valid(data.observationDigest, hex) || !time(data.observedAtMs))
  )
    return null;
  if (
    action === "defer" &&
    (!reasons.has(data.reason) || !time(data.nextCheckMs))
  )
    return null;
  if (action === "suspend" && !suspensions.has(data.reason)) return null;
  return { action, value: data };
}
export function runMonitoringAutomationWorkerUnderLease(file, request) {
  const { action, value: v } = request;
  return withArrConnectionWrite(file, (db) => {
    const now = Date.now();
    if (action === "claim-due") return claimDue(db, now);
    const ctx = getRun(db, v, now);
    if (!ctx) return denied;
    const { rule, run } = ctx;
    if (action === "preflight") {
      const a = authority(db, rule, run.phase, run.child_id);
      return { state: a.state };
    }
    if (action === "reserve") return reserve(db, ctx, v, now);
    if (action === "admit") return admit(db, ctx, v, now);
    if (action === "settle") return settle(db, ctx, v, now);
    if (action === "observe") return observe(db, ctx, v, now);
    if (run.child_id) return denied;
    if (
      action === "defer" &&
      v.nextCheckMs > now &&
      v.nextCheckMs - now <= 366 * day
    )
      return finish(db, ctx, "deferred", v.reason, now, v.nextCheckMs);
    if (action === "suspend")
      return finish(db, ctx, "suspended", v.reason, now);
    return denied;
  });
}
/** Scheduler key read is restricted to the precise unexpired claim and live
 * creator/source/epoch/fence, not a user session. Exact source pin and key
 * fingerprint are checked every time. Never return envelope or metadata. */
export function readMonitoringAutomationWorkerKeyUnderLease(
  file,
  raw,
  baseUrl,
  address,
  keyDigest,
  openEnvelope,
) {
  if (
    !strict(raw, ["runId", "claimId"]) ||
    !valid(raw.runId, uuid) ||
    !valid(raw.claimId, uuid) ||
    typeof baseUrl !== "string" ||
    typeof address !== "string" ||
    !(keyDigest instanceof Uint8Array) ||
    keyDigest.length !== 32 ||
    typeof openEnvelope !== "function"
  )
    return null;
  return withArrConnectionRead(file, (db) => {
    const ctx = getRun(db, raw, Date.now());
    if (!ctx) return null;
    const a = authority(db, ctx.rule, ctx.run.phase, ctx.run.child_id);
    if (
      a.state !== "authorized" ||
      a.binding.base_url !== baseUrl ||
      a.binding.address !== address
    )
      return null;
    const secret = openEnvelope(a.binding.api_key_envelope, {
      purpose: "arr-api-key",
      ownerId: "arrpilot-instance",
      recordId: ctx.rule.source,
    });
    if (!Buffer.isBuffer(secret)) return null;
    const actual = createHash("sha256").update(secret).digest();
    if (!timingSafeEqual(actual, keyDigest)) {
      secret.fill(0);
      return null;
    }
    return secret;
  });
}
