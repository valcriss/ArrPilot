import { createHash } from "node:crypto";
import {
  withArrConnectionRead,
  withArrConnectionWrite,
  signedInAdministrator,
} from "./arr-active-connection.js";

const source = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const hex = /^[0-9a-f]{64}$/u;
const id = (v) => Number.isSafeInteger(v) && v > 0 && v <= 2147483647;
const valid = (v, re) => typeof v === "string" && re.test(v);
const strict = (v, keys) =>
  v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const denied = { state: "not-authorized" };
const hash = (v) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
function parse(raw) {
  if (
    !strict(raw, [
      "source",
      "activationId",
      "writeEpoch",
      "revision",
      "target",
    ]) ||
    !valid(raw.source, source) ||
    !valid(raw.activationId, uuid) ||
    !valid(raw.writeEpoch, uuid) ||
    !valid(raw.revision, hex)
  )
    return null;
  const t = raw.target;
  const movie =
    strict(t, ["kind", "nativeMovieId", "tmdbId"]) &&
    t.kind === "radarr-movie" &&
    id(t.nativeMovieId) &&
    id(t.tmdbId);
  const series =
    strict(t, ["kind", "seriesId", "tvdbId"]) &&
    t.kind === "sonarr-series" &&
    id(t.seriesId) &&
    id(t.tvdbId);
  return movie || series
    ? Object.freeze({ ...raw, target: Object.freeze({ ...t }) })
    : null;
}
export function gate(db) {
  const g = db
    .prepare(
      "SELECT write_hold,hold_reason FROM arr_command_ledger_state WHERE id=1",
    )
    .get();
  return g?.write_hold === 0 && g.hold_reason === "fresh";
}
/** No session or transport capability is manufactured here. The exact
 * active MFA owner and independently authorized source grant are read in
 * the same SQLite snapshot as the decision fence. Before worker admission,
 * a later phase must also check an immutable persisted rule and its claim. */
export function currentBinding(db, actor, q) {
  const movie = q.target.kind === "radarr-movie";
  const table = movie
    ? "arr_movie_monitoring_grants"
    : "arr_series_policy_grants";
  const kind = movie ? "radarr" : "sonarr",
    version = movie ? "7.0.3.10918" : "4.0.20.3014";
  if (!gate(db)) return null;
  const r = db
    .prepare(
      `SELECT i.id,c.activation_id,c.version,c.address,c.base_url,c.api_key_envelope,c.activated_at_ms,a.write_epoch
  FROM arr_instances i JOIN arr_instance_connections c ON c.instance_id=i.id
  JOIN arr_instance_grants g ON g.instance_id=i.id AND g.user_id=?
  JOIN ${table} a ON a.user_id=g.user_id AND a.instance_id=g.instance_id AND a.activation_id=c.activation_id
  WHERE i.id=? AND i.kind=? AND c.version=? AND i.is_enabled=1 AND g.level IN ('read','write')
  AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)`,
    )
    .get(actor, q.source, kind, version);
  return r &&
    r.activation_id === q.activationId &&
    r.write_epoch === q.writeEpoch &&
    hash([
      r.id,
      kind,
      r.base_url,
      r.api_key_envelope,
      r.address,
      String(r.activated_at_ms),
      r.version,
      r.activation_id,
    ]) === q.revision
    ? r
    : null;
}
export function decisionFence(db, q, excluded = []) {
  const movie = q.target.kind === "radarr-movie",
    external = movie ? q.target.tmdbId : q.target.tvdbId,
    native = movie ? q.target.nativeMovieId : q.target.seriesId;
  const domain = JSON.stringify([
    "monitoring-rule-decision-fence-v1",
    q.source,
    q.target.kind,
    external,
    native,
  ]);
  const digest = createHash("sha256").update(domain);
  const rows = movie
    ? db
        .prepare(
          "SELECT 'movie' AS ledger,id,state FROM arr_movie_monitoring_intents WHERE instance_id=? AND (tmdb_id=? OR native_movie_id=?) ORDER BY id LIMIT 10001",
        )
        .iterate(q.source, external, native)
    : db
        .prepare(
          `
    SELECT 'episode' AS ledger,id,state FROM arr_episode_monitoring_intents WHERE instance_id=? AND (tvdb_id=? OR series_id=?)
    UNION ALL SELECT 'series',id,state FROM arr_series_policy_intents WHERE instance_id=? AND (tvdb_id=? OR series_id=?)
    UNION ALL SELECT 'season',id,state FROM arr_season_policy_intents WHERE instance_id=? AND (tvdb_id=? OR series_id=?)
    ORDER BY ledger,id LIMIT 10001
    `,
        )
        .iterate(
          q.source,
          external,
          native,
          q.source,
          external,
          native,
          q.source,
          external,
          native,
        );
  let count = 0;
  for (const row of rows) {
    if (++count > 10000) return null;
    if (
      excluded.some(
        (x) =>
          x.ledger === row.ledger && x.id === row.id && x.state === row.state,
      )
    )
      continue;
    if (
      ["reserved", "dispatching", "reported", "outcome-unknown"].includes(
        row.state,
      )
    )
      return null;
    digest.update(JSON.stringify([row.ledger, row.id, row.state]));
  }
  return digest.digest("hex");
}
export function readMonitoringRuleReviewAuthorityUnderLease(
  file,
  actor,
  raw,
  token,
) {
  const q = parse(raw);
  if (
    !q ||
    typeof actor !== "string" ||
    !actor ||
    actor.length > 128 ||
    !(token instanceof Uint8Array) ||
    token.length !== 32
  )
    return denied;
  return withArrConnectionRead(file, (db) => {
    if (
      !signedInAdministrator(db, actor, token, Date.now()) ||
      !currentBinding(db, actor, q)
    )
      return denied;
    const fence = decisionFence(db, q);
    return fence === null
      ? denied
      : { state: "review-authorized", decisionFence: fence };
  });
}

const day = 86400000,
  minute = 60000;
const time = (v) => Number.isSafeInteger(v) && v > 0 && v <= 8640000000000000;
const bounded = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
function parsePolicy(raw, target) {
  const k = raw?.kind;
  if (k === "none" && strict(raw, ["kind"])) return { kind: k };
  if (k === "at" && strict(raw, ["kind", "atMs"]) && time(raw.atMs))
    return { kind: k, atMs: raw.atMs };
  if (
    k === "duration" &&
    strict(raw, ["kind", "durationMs"]) &&
    bounded(raw.durationMs, minute, 365 * day)
  )
    return { kind: k, durationMs: raw.durationMs };
  if (
    k !== "condition" ||
    !strict(raw, ["kind", "condition", "pollMs"]) ||
    !bounded(raw.pollMs, 15 * minute, day)
  )
    return null;
  const c = raw.condition;
  if (target.kind === "radarr-movie") {
    if (
      !strict(c, ["kind"]) ||
      !["movie-file-present", "movie-profile-cutoff"].includes(c.kind)
    )
      return null;
    return { kind: k, condition: { kind: c.kind }, pollMs: raw.pollMs };
  }
  if (
    !strict(c, ["kind", "positions", "includeSpecials"]) ||
    !["episode-files-present", "episode-profile-cutoff"].includes(c.kind) ||
    typeof c.includeSpecials !== "boolean" ||
    !Array.isArray(c.positions) ||
    c.positions.length < 1 ||
    c.positions.length > 20 ||
    c.positions.some(
      (p) =>
        !strict(p, ["seasonNumber", "episodeNumber"]) ||
        !bounded(p.seasonNumber, 0, 999) ||
        !bounded(p.episodeNumber, 0, 999999),
    ) ||
    new Set(c.positions.map((p) => p.seasonNumber + ":" + p.episodeNumber))
      .size !== c.positions.length ||
    c.includeSpecials !== c.positions.some((p) => p.seasonNumber === 0)
  )
    return null;
  return {
    kind: k,
    condition: {
      kind: c.kind,
      positions: c.positions.map((p) => ({
        seasonNumber: p.seasonNumber,
        episodeNumber: p.episodeNumber,
      })),
      includeSpecials: c.includeSpecials,
    },
    pollMs: raw.pollMs,
  };
}
/** Independently validate the immutable approved payload; never persist a
 * client-provided arbitrary script, URL, native body or unrecognized scope.
 * Canonical ordering matches the pure server review contract. */
export function parseReviewed(raw) {
  if (
    !strict(raw, [
      "ruleId",
      "creatorId",
      "channel",
      "source",
      "activationId",
      "writeEpoch",
      "revision",
      "target",
      "reviewedAtMs",
      "startAtMs",
      "desiredMonitored",
      "finalPolicy",
      "initialMonitored",
      "contextDigest",
      "decisionFence",
      "reviewDigest",
    ]) ||
    !valid(raw.ruleId, uuid) ||
    typeof raw.creatorId !== "string" ||
    !raw.creatorId ||
    raw.creatorId.length > 128 ||
    !["web", "mcp"].includes(raw.channel) ||
    !time(raw.reviewedAtMs) ||
    !time(raw.startAtMs) ||
    raw.startAtMs < raw.reviewedAtMs ||
    raw.startAtMs - raw.reviewedAtMs > 365 * day ||
    typeof raw.desiredMonitored !== "boolean" ||
    typeof raw.initialMonitored !== "boolean" ||
    raw.desiredMonitored === raw.initialMonitored ||
    !valid(raw.contextDigest, hex) ||
    !valid(raw.decisionFence, hex) ||
    !valid(raw.reviewDigest, hex)
  )
    return null;
  const q = parse({
    source: raw.source,
    activationId: raw.activationId,
    writeEpoch: raw.writeEpoch,
    revision: raw.revision,
    target: raw.target,
  });
  if (!q) return null;
  const target =
    q.target.kind === "radarr-movie"
      ? {
          kind: q.target.kind,
          nativeMovieId: q.target.nativeMovieId,
          tmdbId: q.target.tmdbId,
        }
      : {
          kind: q.target.kind,
          seriesId: q.target.seriesId,
          tvdbId: q.target.tvdbId,
        };
  const policy = parsePolicy(raw.finalPolicy, target);
  if (
    !policy ||
    (policy.kind === "at" &&
      (policy.atMs <= raw.startAtMs || policy.atMs - raw.startAtMs > 365 * day))
  )
    return null;
  const base = {
    ruleId: raw.ruleId,
    creatorId: raw.creatorId,
    channel: raw.channel,
    source: q.source,
    activationId: q.activationId,
    writeEpoch: q.writeEpoch,
    revision: q.revision,
    target,
    reviewedAtMs: raw.reviewedAtMs,
    startAtMs: raw.startAtMs,
    desiredMonitored: raw.desiredMonitored,
    finalPolicy: policy,
    initialMonitored: raw.initialMonitored,
    contextDigest: raw.contextDigest,
    decisionFence: raw.decisionFence,
  };
  return hash(["monitoring-rule-v1", base]) === raw.reviewDigest
    ? Object.freeze({ ...base, reviewDigest: raw.reviewDigest })
    : null;
}
const currentSession = (actor, token) =>
  typeof actor === "string" &&
  actor.length > 0 &&
  actor.length <= 128 &&
  token instanceof Uint8Array &&
  token.length === 32;
function summary(db, row) {
  if (!row) return denied;
  const rule = parseReviewed(JSON.parse(row.rule_json));
  if (
    !rule ||
    row.id !== rule.ruleId ||
    row.creator_id !== rule.creatorId ||
    row.instance_id !== rule.source ||
    row.review_digest !== rule.reviewDigest
  )
    return denied;
  const runs = db
    .prepare(
      "SELECT phase,child_id,state,reason,claimed_at_ms,finished_at_ms FROM arr_monitoring_automation_runs WHERE rule_id=? ORDER BY claimed_at_ms DESC,id DESC LIMIT 21",
    )
    .all(rule.ruleId);
  const predecessor = db
    .prepare(
      "SELECT old_rule_id FROM arr_monitoring_automation_revisions WHERE new_rule_id=?",
    )
    .get(row.id);
  const successor = db
    .prepare(
      "SELECT new_rule_id FROM arr_monitoring_automation_revisions WHERE old_rule_id=?",
    )
    .get(row.id);
  return {
    state: "rule-recorded",
    ...(predecessor ? { supersedes: predecessor.old_rule_id } : {}),
    ...(successor ? { supersededBy: successor.new_rule_id } : {}),
    runs: runs.slice(0, 20).map((x) => ({
      phase: x.phase,
      operationId: x.child_id,
      state: x.state,
      reason: x.reason,
      claimedAtMs: x.claimed_at_ms,
      finishedAtMs: x.finished_at_ms,
      origin: "scheduler",
    })),
    runsTruncated: runs.length > 20,
    ruleId: rule.ruleId,
    source: rule.source,
    target: rule.target,
    channel: rule.channel,
    status: row.status,
    reason: row.reason,
    initialMonitored: rule.initialMonitored,
    desiredMonitored: rule.desiredMonitored,
    startAtMs: rule.startAtMs,
    finalPolicy: rule.finalPolicy,
    nextCheckMs: row.next_check_ms,
    approvedAtMs: row.approved_at_ms,
    updatedAtMs: row.updated_at_ms,
  };
}
function insertConfirmedRule(db, actor, rule, now) {
  const native =
    rule.target.kind === "radarr-movie"
      ? rule.target.nativeMovieId
      : rule.target.seriesId;
  const external =
    rule.target.kind === "radarr-movie"
      ? rule.target.tmdbId
      : rule.target.tvdbId;
  db.prepare(
    `INSERT INTO arr_monitoring_automation_rules
      (id,creator_id,instance_id,activation_id,write_epoch,revision,target_kind,native_id,external_id,review_digest,rule_json,approved_at_ms,start_at_ms,updated_at_ms,status,reason,next_check_ms)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'scheduled','confirmed',?)`,
  ).run(
    rule.ruleId,
    actor,
    rule.source,
    rule.activationId,
    rule.writeEpoch,
    rule.revision,
    rule.target.kind,
    native,
    external,
    rule.reviewDigest,
    JSON.stringify(rule),
    now,
    rule.startAtMs,
    now,
    rule.startAtMs,
  );
}

const revisionRef = (raw) =>
  strict(raw, ["ruleId", "updatedAtMs", "status"]) &&
  valid(raw.ruleId, uuid) &&
  time(raw.updatedAtMs) &&
  ["scheduled", "suspended"].includes(raw.status);
function eligiblePredecessor(db, actor, expected, now) {
  const row = db
    .prepare(
      "SELECT * FROM arr_monitoring_automation_rules WHERE id=? AND creator_id=?",
    )
    .get(expected.ruleId, actor);
  if (
    !row ||
    row.status !== expected.status ||
    row.updated_at_ms !== expected.updatedAtMs ||
    now < row.updated_at_ms ||
    (row.status === "scheduled"
      ? row.start_at_ms <= now
      : row.reason !== "operator-pause") ||
    db
      .prepare(
        "SELECT 1 FROM arr_monitoring_automation_runs WHERE rule_id=? LIMIT 1",
      )
      .get(row.id)
  )
    return null;
  let previous;
  try {
    previous = parseReviewed(JSON.parse(row.rule_json));
  } catch {
    return null;
  }
  if (
    !previous ||
    previous.ruleId !== row.id ||
    previous.creatorId !== actor ||
    previous.reviewDigest !== row.review_digest ||
    previous.source !== row.instance_id ||
    previous.activationId !== row.activation_id ||
    previous.writeEpoch !== row.write_epoch ||
    previous.revision !== row.revision ||
    previous.startAtMs !== row.start_at_ms ||
    previous.target.kind !== row.target_kind ||
    (previous.target.kind === "radarr-movie"
      ? previous.target.nativeMovieId !== row.native_id ||
        previous.target.tmdbId !== row.external_id
      : previous.target.seriesId !== row.native_id ||
        previous.target.tvdbId !== row.external_id)
  )
    return null;
  return { row, previous };
}
/** A revision can replace only an untouched schedule. The old rule, new
 * immutable proposal and durable link commit atomically; any worker attempt
 * (including a deferred check) blocks replacement. No native command is
 * admitted by this transaction and no started monitoring is restored. */
export function replaceConfirmedMonitoringRuleUnderLease(
  file,
  actor,
  raw,
  token,
) {
  if (
    !currentSession(actor, token) ||
    !strict(raw, ["rule", "previous", "confirmedByUser"]) ||
    raw.confirmedByUser !== true ||
    !revisionRef(raw.previous)
  )
    return denied;
  const rule = parseReviewed(raw.rule);
  if (!rule || rule.creatorId !== actor || rule.ruleId === raw.previous.ruleId)
    return denied;
  const captured = new Uint8Array(token);
  try {
    return withArrConnectionWrite(file, (db) => {
      const now = Date.now();
      if (
        now < rule.reviewedAtMs ||
        now - rule.reviewedAtMs > 120000 ||
        (rule.finalPolicy.kind === "at" && rule.finalPolicy.atMs <= now) ||
        !signedInAdministrator(db, actor, captured, now) ||
        !currentBinding(db, actor, rule) ||
        decisionFence(db, rule) !== rule.decisionFence
      )
        return denied;
      const predecessor = eligiblePredecessor(db, actor, raw.previous, now);
      if (!predecessor) return { state: "conflict" };
      const previous = predecessor.previous;
      if (
        previous.source !== rule.source ||
        previous.activationId !== rule.activationId ||
        previous.writeEpoch !== rule.writeEpoch ||
        previous.revision !== rule.revision ||
        JSON.stringify(previous.target) !== JSON.stringify(rule.target) ||
        db
          .prepare("SELECT 1 FROM arr_monitoring_automation_rules WHERE id=?")
          .get(rule.ruleId)
      )
        return { state: "conflict" };
      const changed = db
        .prepare(
          "UPDATE arr_monitoring_automation_rules SET status='cancelled',reason='operator',next_check_ms=NULL,updated_at_ms=? WHERE id=? AND creator_id=? AND status=? AND updated_at_ms=? AND NOT EXISTS(SELECT 1 FROM arr_monitoring_automation_runs WHERE rule_id=?)",
        )
        .run(
          now,
          previous.ruleId,
          actor,
          raw.previous.status,
          raw.previous.updatedAtMs,
          previous.ruleId,
        );
      if (changed.changes !== 1) return { state: "conflict" };
      insertConfirmedRule(db, actor, rule, now);
      db.prepare(
        "INSERT INTO arr_monitoring_automation_revisions(old_rule_id,new_rule_id,revised_at_ms) VALUES(?,?,?)",
      ).run(previous.ruleId, rule.ruleId, now);
      const result = summary(
        db,
        db
          .prepare("SELECT * FROM arr_monitoring_automation_rules WHERE id=?")
          .get(rule.ruleId),
      );
      if (result.state !== "rule-recorded")
        throw Error("MONITORING_RULE_REVISION_RECEIPT");
      return result;
    });
  } finally {
    captured.fill(0);
  }
}

/** Internal confirmed registration only. No Web/MCP route or scheduler
 * worker calls this seam yet. Durable review is not an execution claim.
 * Current authorization and the ledger-wide fence are rechecked atomically
 * while reserving the rule, never from a cached UI result. */
export function registerConfirmedMonitoringRuleUnderLease(
  file,
  actor,
  raw,
  token,
) {
  if (
    !currentSession(actor, token) ||
    !strict(raw, ["rule", "confirmedByUser"]) ||
    raw.confirmedByUser !== true
  )
    return denied;
  const rule = parseReviewed(raw.rule);
  if (!rule || rule.creatorId !== actor) return denied;
  const captured = new Uint8Array(token);
  try {
    return withArrConnectionWrite(file, (db) => {
      const now = Date.now();
      if (
        now < rule.reviewedAtMs ||
        now - rule.reviewedAtMs > 120000 ||
        (rule.finalPolicy.kind === "at" && rule.finalPolicy.atMs <= now) ||
        !signedInAdministrator(db, actor, captured, now) ||
        !currentBinding(db, actor, rule) ||
        decisionFence(db, rule) !== rule.decisionFence
      )
        return denied;
      const native =
        rule.target.kind === "radarr-movie"
          ? rule.target.nativeMovieId
          : rule.target.seriesId;
      const external =
        rule.target.kind === "radarr-movie"
          ? rule.target.tmdbId
          : rule.target.tvdbId;
      if (
        db
          .prepare(
            "SELECT 1 FROM arr_monitoring_automation_rules WHERE id=? OR (instance_id=? AND target_kind=? AND (native_id=? OR external_id=?) AND status IN ('scheduled','suspended'))",
          )
          .get(rule.ruleId, rule.source, rule.target.kind, native, external)
      )
        return { state: "conflict" };
      insertConfirmedRule(db, actor, rule, now);
      return summary(
        db,
        db
          .prepare("SELECT * FROM arr_monitoring_automation_rules WHERE id=?")
          .get(rule.ruleId),
      );
    });
  } finally {
    captured.fill(0);
  }
}
export function readMonitoringAutomationRuleUnderLease(
  file,
  actor,
  ruleId,
  token,
) {
  if (!currentSession(actor, token) || !valid(ruleId, uuid)) return denied;
  return withArrConnectionRead(file, (db) =>
    signedInAdministrator(db, actor, token, Date.now())
      ? summary(
          db,
          db
            .prepare(
              "SELECT * FROM arr_monitoring_automation_rules WHERE id=? AND creator_id=?",
            )
            .get(ruleId, actor),
        )
      : denied,
  );
}
/** Cancelling an approved rule does not restore any monitoring flag. An
 * owner may cancel after source write access was revoked; no native I/O. */
export function cancelMonitoringAutomationRuleUnderLease(
  file,
  actor,
  ruleId,
  token,
) {
  if (!currentSession(actor, token) || !valid(ruleId, uuid)) return denied;
  const captured = new Uint8Array(token);
  try {
    return withArrConnectionWrite(file, (db) => {
      const now = Date.now();
      if (!signedInAdministrator(db, actor, captured, now)) return denied;
      const row = db
        .prepare(
          "SELECT * FROM arr_monitoring_automation_rules WHERE id=? AND creator_id=?",
        )
        .get(ruleId, actor);
      if (!row || row.status === "cancelled" || now < row.updated_at_ms)
        return denied;
      const updated = db
        .prepare(
          "UPDATE arr_monitoring_automation_rules SET status='cancelled',reason='operator',next_check_ms=NULL,updated_at_ms=? WHERE id=? AND creator_id=? AND status IN ('scheduled','suspended') AND NOT EXISTS(SELECT 1 FROM arr_monitoring_automation_runs WHERE rule_id=? AND state='claimed')",
        )
        .run(now, ruleId, actor, ruleId);
      return updated.changes === 1
        ? summary(
            db,
            db
              .prepare(
                "SELECT * FROM arr_monitoring_automation_rules WHERE id=?",
              )
              .get(ruleId),
          )
        : denied;
    });
  } finally {
    captured.fill(0);
  }
}

export function listMonitoringAutomationRulesUnderLease(
  file,
  actor,
  raw,
  token,
) {
  if (
    !currentSession(actor, token) ||
    !strict(raw, ["source", "targetKind", "limit", "before"]) ||
    !valid(raw.source, source) ||
    !["radarr-movie", "sonarr-series"].includes(raw.targetKind) ||
    !bounded(raw.limit, 1, 50) ||
    (raw.before !== null &&
      (!strict(raw.before, ["approvedAtMs", "ruleId"]) ||
        !time(raw.before.approvedAtMs) ||
        !valid(raw.before.ruleId, uuid)))
  )
    return denied;
  return withArrConnectionRead(file, (db) => {
    if (!signedInAdministrator(db, actor, token, Date.now())) return denied;
    const rows = db
      .prepare(
        `SELECT * FROM arr_monitoring_automation_rules WHERE creator_id=? AND instance_id=? AND target_kind=?
      ${raw.before ? "AND (approved_at_ms<? OR (approved_at_ms=? AND id<?))" : ""} ORDER BY approved_at_ms DESC,id DESC LIMIT ?`,
      )
      .all(
        actor,
        raw.source,
        raw.targetKind,
        ...(raw.before
          ? [
              raw.before.approvedAtMs,
              raw.before.approvedAtMs,
              raw.before.ruleId,
            ]
          : []),
        raw.limit + 1,
      );
    const entries = rows.slice(0, raw.limit).map((row) => summary(db, row));
    if (entries.some((r) => r.state !== "rule-recorded")) return denied;
    const counts = { scheduled: 0, suspended: 0, completed: 0, cancelled: 0 };
    const grouped = db
      .prepare(
        "SELECT status, count(*) AS total FROM arr_monitoring_automation_rules WHERE creator_id=? AND instance_id=? AND target_kind=? GROUP BY status",
      )
      .all(actor, raw.source, raw.targetKind);
    for (const row of grouped) {
      if (
        !Object.hasOwn(counts, row.status) ||
        !Number.isSafeInteger(row.total) ||
        row.total < 0
      )
        return denied;
      counts[row.status] = row.total;
    }
    const tail = entries.at(-1);
    return {
      state: "rule-list",
      counts,
      source: raw.source,
      targetKind: raw.targetKind,
      entries,
      next:
        rows.length > raw.limit && tail
          ? { approvedAtMs: tail.approvedAtMs, ruleId: tail.ruleId }
          : null,
    };
  });
}
export function pauseMonitoringAutomationRuleUnderLease(
  file,
  actor,
  ruleId,
  token,
) {
  if (!currentSession(actor, token) || !valid(ruleId, uuid)) return denied;
  return withArrConnectionWrite(file, (db) => {
    const now = Date.now();
    if (!signedInAdministrator(db, actor, token, now)) return denied;
    const changed = db
      .prepare(
        "UPDATE arr_monitoring_automation_rules SET status='suspended',reason='operator-pause',next_check_ms=NULL,updated_at_ms=? WHERE id=? AND creator_id=? AND updated_at_ms<=? AND status='scheduled' AND NOT EXISTS(SELECT 1 FROM arr_monitoring_automation_runs WHERE rule_id=? AND state='claimed')",
      )
      .run(now, ruleId, actor, now, ruleId);
    return changed.changes === 1
      ? summary(
          db,
          db
            .prepare("SELECT * FROM arr_monitoring_automation_rules WHERE id=?")
            .get(ruleId),
        )
      : denied;
  });
}
/** Queue under the startup lease only after freezing a strict snapshot of the
 * request. No worker action or native dispatch operation exists here yet. */
export function captureMonitoringAutomationRequest(actor, action, raw, token) {
  if (!currentSession(actor, token)) return null;
  let value;
  if (action === "review-authority") value = parse(raw);
  else if (action === "register") {
    if (
      !strict(raw, ["rule", "confirmedByUser"]) ||
      raw.confirmedByUser !== true
    )
      return null;
    const r = parseReviewed(raw.rule);
    value = r ? Object.freeze({ rule: r, confirmedByUser: true }) : null;
  } else if (action === "replace") {
    if (
      !strict(raw, ["rule", "previous", "confirmedByUser"]) ||
      raw.confirmedByUser !== true ||
      !revisionRef(raw.previous)
    )
      return null;
    const r = parseReviewed(raw.rule);
    value = r
      ? Object.freeze({
          rule: r,
          previous: Object.freeze({ ...raw.previous }),
          confirmedByUser: true,
        })
      : null;
  } else if (action === "read" || action === "cancel" || action === "pause") {
    value =
      strict(raw, ["ruleId"]) && valid(raw.ruleId, uuid)
        ? Object.freeze({ ruleId: raw.ruleId })
        : null;
  } else if (action === "list") {
    if (
      !strict(raw, ["source", "targetKind", "limit", "before"]) ||
      !valid(raw.source, source) ||
      !["radarr-movie", "sonarr-series"].includes(raw.targetKind) ||
      !bounded(raw.limit, 1, 50) ||
      (raw.before !== null &&
        (!strict(raw.before, ["approvedAtMs", "ruleId"]) ||
          !time(raw.before.approvedAtMs) ||
          !valid(raw.before.ruleId, uuid)))
    )
      return null;
    value = Object.freeze({
      ...raw,
      before: raw.before ? Object.freeze({ ...raw.before }) : null,
    });
  } else return null;
  return value ? { actor, action, value, token: new Uint8Array(token) } : null;
}
export function runMonitoringAutomationUnderLease(file, request) {
  const { actor, action, value, token } = request;
  if (action === "review-authority")
    return readMonitoringRuleReviewAuthorityUnderLease(
      file,
      actor,
      value,
      token,
    );
  if (action === "register")
    return registerConfirmedMonitoringRuleUnderLease(file, actor, value, token);
  if (action === "replace")
    return replaceConfirmedMonitoringRuleUnderLease(file, actor, value, token);
  if (action === "read")
    return readMonitoringAutomationRuleUnderLease(
      file,
      actor,
      value.ruleId,
      token,
    );
  if (action === "cancel")
    return cancelMonitoringAutomationRuleUnderLease(
      file,
      actor,
      value.ruleId,
      token,
    );
  if (action === "list")
    return listMonitoringAutomationRulesUnderLease(file, actor, value, token);
  if (action === "pause")
    return pauseMonitoringAutomationRuleUnderLease(
      file,
      actor,
      value.ruleId,
      token,
    );
  return denied;
}
