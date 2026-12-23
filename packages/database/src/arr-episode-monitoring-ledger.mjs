import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";
import { recordAccountSecurityNotification } from "./local-account-security-events.js";
// Internal episode monitoring repository. Caller must own startup lease, authenticate exact
// Web review or OAuth consent and verify native preflight. No transport here.
const idPattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const digestPattern = /^[0-9a-f]{64}$/u;
const uuid = (v) => typeof v === "string" && uuidPattern.test(v),
  source = (v) => typeof v === "string" && idPattern.test(v),
  number = (v) => Number.isSafeInteger(v) && v > 0 && v <= 2147483647;
const hash = (v) => createHash("sha256").update(v).digest("hex");
const correctDigest = (v) => typeof v === "string" && digestPattern.test(v);
const session = (v) => v instanceof Uint8Array && v.byteLength === 32;
const actorId = (v) => typeof v === "string" && v.length > 0 && v.length <= 128;
function strict(v, keys) {
  return (
    v &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((k) => Object.hasOwn(v, k))
  );
}

function parseIntent(v) {
  const keys = [
    "operationId",
    "source",
    "activationId",
    "writeEpoch",
    "revision",
    "channel",
    "seriesId",
    "tvdbId",
    "operation",
    "includeSpecials",
    "targets",
    "evidenceDigest",
  ];
  if (
    !strict(v, keys) ||
    !uuid(v.operationId) ||
    !source(v.source) ||
    !uuid(v.activationId) ||
    !uuid(v.writeEpoch) ||
    !correctDigest(v.revision) ||
    !["web", "mcp"].includes(v.channel) ||
    !number(v.seriesId) ||
    !number(v.tvdbId) ||
    !["add-only", "remove-only"].includes(v.operation) ||
    typeof v.includeSpecials !== "boolean" ||
    !correctDigest(v.evidenceDigest) ||
    !Array.isArray(v.targets) ||
    v.targets.length < 1 ||
    v.targets.length > 100
  )
    return null;
  const ids = new Set(),
    positions = new Set();
  for (const t of v.targets) {
    if (
      !strict(t, ["id", "tvdbId", "seasonNumber", "episodeNumber"]) ||
      !number(t.id) ||
      !(t.tvdbId === null || number(t.tvdbId)) ||
      !Number.isInteger(t.seasonNumber) ||
      t.seasonNumber < 0 ||
      t.seasonNumber > 999 ||
      !Number.isInteger(t.episodeNumber) ||
      t.episodeNumber < 0 ||
      t.episodeNumber > 999999 ||
      ids.has(t.id) ||
      positions.has(t.seasonNumber + ":" + t.episodeNumber)
    )
      return null;
    ids.add(t.id);
    positions.add(t.seasonNumber + ":" + t.episodeNumber);
  }
  if (v.includeSpecials !== v.targets.some((t) => t.seasonNumber === 0))
    return null;
  return Object.freeze({
    ...v,
    targets: Object.freeze(
      v.targets
        .map((t) =>
          Object.freeze({
            id: t.id,
            tvdbId: t.tvdbId,
            seasonNumber: t.seasonNumber,
            episodeNumber: t.episodeNumber,
          }),
        )
        .sort((a, b) => a.id - b.id),
    ),
  });
}
function parsePlan(v) {
  if (
    !strict(v, ["intent", "expectedObservationDigest", "changedIds"]) ||
    !correctDigest(v.expectedObservationDigest) ||
    !Array.isArray(v.changedIds) ||
    v.changedIds.length < 1 ||
    v.changedIds.length > 100 ||
    !v.changedIds.every(number) ||
    new Set(v.changedIds).size !== v.changedIds.length
  )
    return null;
  const intent = parseIntent(v.intent);
  if (
    !intent ||
    v.changedIds.some((id) => !intent.targets.some((t) => t.id === id))
  )
    return null;
  return Object.freeze({
    intent,
    expectedObservationDigest: v.expectedObservationDigest,
    changedIds: Object.freeze([...v.changedIds].sort((a, b) => a - b)),
  });
}
function transact(file, run) {
  const uri = pathToFileURL(file);
  uri.searchParams.set("mode", "rw");
  const db = new DatabaseSync(uri.href, {
    allowExtension: false,
    timeout: 500,
  });
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON");
    const mode = db.prepare("PRAGMA journal_mode").get()?.journal_mode;
    if (
      mode !== "wal" ||
      !isSupportedWalEngine(
        db.prepare("SELECT sqlite_version() AS version").get()?.version,
      )
    )
      throw Error("EPISODE_MONITORING_WAL_REQUIRED");
    db.exec("PRAGMA synchronous=FULL; BEGIN IMMEDIATE");
    const result = run(db);
    db.exec("COMMIT");
    return result;
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  } finally {
    db.close();
  }
}
function admin(db, actor, token, now) {
  const r = db
    .prepare(
      `SELECT s.created_at_ms AS created,s.last_activity_at_ms AS last,s.absolute_expires_at_ms AS expiry FROM web_sessions s JOIN user_accounts u ON u.id=s.user_id JOIN roles r ON r.key=u.role_key JOIN totp_factors f ON f.user_id=u.id AND f.confirmed_at_ms IS NOT NULL WHERE s.token_digest=? AND s.user_id=? AND s.revoked_at_ms IS NULL AND u.is_active=1 AND r.key='administrator' AND r.is_builtin=1 LIMIT 1`,
    )
    .get(token, actor);
  return (
    !!r &&
    Number.isSafeInteger(r.created) &&
    Number.isSafeInteger(r.last) &&
    Number.isSafeInteger(r.expiry) &&
    r.created > 0 &&
    r.last >= r.created &&
    r.last <= now &&
    r.expiry > now &&
    r.expiry - r.created <= 30 * 86400000 &&
    now - r.last < 86400000
  );
}
function gate(db) {
  const r = db
    .prepare("SELECT write_hold FROM arr_command_ledger_state WHERE id=1")
    .get();
  return r?.write_hold === 0;
}
function active(
  db,
  actor,
  token,
  instanceId,
  now,
  grant = true,
  requireGate = true,
) {
  if (!admin(db, actor, token, now) || (requireGate && !gate(db))) return null;
  const base = `SELECT i.id,c.activation_id,c.version,c.address,c.base_url,c.api_key_envelope,c.activated_at_ms${grant ? ",a.write_epoch" : ""} FROM arr_instances i JOIN arr_instance_connections c ON c.instance_id=i.id JOIN arr_instance_grants g ON g.instance_id=i.id AND g.user_id=? ${grant ? "JOIN arr_episode_monitoring_grants a ON a.user_id=g.user_id AND a.instance_id=g.instance_id AND a.activation_id=c.activation_id" : ""} WHERE i.id=? AND i.kind='sonarr' AND c.version='4.0.20.3014' AND i.is_enabled=1 AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)`;
  const r = db.prepare(base).get(actor, instanceId);
  return r && uuid(r.activation_id) && (!grant || uuid(r.write_epoch))
    ? {
        activationId: r.activation_id,
        writeEpoch: r.write_epoch ?? null,
        revision: hash(
          JSON.stringify([
            r.id,
            "sonarr",
            r.base_url,
            r.api_key_envelope,
            r.address,
            String(r.activated_at_ms),
            r.version,
            r.activation_id,
          ]),
        ),
      }
    : null;
}
function current(db, actor, token, i, now) {
  const a = active(db, actor, token, i.source, now);
  return (
    a &&
    a.activationId === i.activationId &&
    a.writeEpoch === i.writeEpoch &&
    a.revision === i.revision
  );
}

const select = (db, id) =>
  db.prepare("SELECT * FROM arr_episode_monitoring_intents WHERE id=?").get(id);
const owned = (r, actor, p) => {
  const i = p.intent;
  return (
    r &&
    r.creator_id === actor &&
    r.instance_id === i.source &&
    r.activation_id === i.activationId &&
    r.write_epoch === i.writeEpoch &&
    r.revision === i.revision &&
    r.channel === i.channel &&
    r.series_id === i.seriesId &&
    r.tvdb_id === i.tvdbId &&
    r.operation === i.operation &&
    r.include_specials === Number(i.includeSpecials) &&
    r.targets_json === JSON.stringify(i.targets) &&
    r.evidence_digest === i.evidenceDigest &&
    r.expected_observation_digest === p.expectedObservationDigest &&
    r.changed_ids_json === JSON.stringify(p.changedIds)
  );
};
const receipt = (r) => ({
  operationId: r.id,
  source: r.instance_id,
  seriesId: r.series_id,
  tvdbId: r.tvdb_id,
  operation: r.operation,
  targets: JSON.parse(r.targets_json),
  changedIds: JSON.parse(r.changed_ids_json),
  state: r.state,
  reason: r.reason,
  createdAtMs: r.created_at_ms,
  updatedAtMs: r.updated_at_ms,
  searchRequested: false,
  seriesActivationRequested: false,
});
const denied = { state: "denied" };
export function readEpisodeMonitoringAccessUnderLease(
  file,
  actor,
  token,
  instanceId,
) {
  if (!actorId(actor) || !session(token) || !source(instanceId)) return denied;
  const db = new DatabaseSync(file, {
    readOnly: true,
    allowExtension: false,
    timeout: 500,
  });
  try {
    db.exec("PRAGMA trusted_schema=OFF; BEGIN");
    const a = active(db, actor, token, instanceId, Date.now(), false, false);
    if (!a) return denied;
    const row = db
      .prepare(
        "SELECT activation_id,write_epoch FROM arr_episode_monitoring_grants WHERE user_id=? AND instance_id=?",
      )
      .get(actor, instanceId);
    if (row && (row.activation_id !== a.activationId || !uuid(row.write_epoch)))
      return denied;
    return {
      state: "access",
      enabled: !!row,
      activationId: a.activationId,
      revision: a.revision,
      writeEpoch: row?.write_epoch ?? null,
      writeHeld: !gate(db),
    };
  } finally {
    db.close();
  }
}
export function approveEpisodeMonitoringGrantUnderLease(
  file,
  actor,
  token,
  instanceId,
  expectedActivation,
  expectedRevision,
  expectedEpoch,
) {
  if (
    !actorId(actor) ||
    !session(token) ||
    !source(instanceId) ||
    !uuid(expectedActivation) ||
    !correctDigest(expectedRevision) ||
    expectedEpoch !== null
  )
    return denied;
  return transact(file, (db) => {
    const now = Date.now(),
      a = active(db, actor, token, instanceId, now, false);
    if (
      !a ||
      a.activationId !== expectedActivation ||
      a.revision !== expectedRevision
    )
      return denied;
    if (
      db
        .prepare(
          "SELECT 1 FROM arr_episode_monitoring_grants WHERE user_id=? AND instance_id=?",
        )
        .get(actor, instanceId)
    )
      return denied;
    const epoch = randomUUID();
    db.prepare(
      "INSERT INTO arr_episode_monitoring_grants VALUES(?,?,?,?,?)",
    ).run(actor, instanceId, a.activationId, epoch, now);
    recordAccountSecurityNotification(
      db,
      actor,
      "arr-write-grant-activated",
      now,
    );
    return {
      state: "granted",
      activationId: a.activationId,
      writeEpoch: epoch,
    };
  });
}
export function revokeEpisodeMonitoringGrantUnderLease(
  file,
  actor,
  token,
  instanceId,
  expectedActivation,
  expectedRevision,
  expectedEpoch,
) {
  if (
    !actorId(actor) ||
    !session(token) ||
    !source(instanceId) ||
    !uuid(expectedActivation) ||
    !correctDigest(expectedRevision) ||
    !uuid(expectedEpoch)
  )
    return denied;
  return transact(file, (db) => {
    const now = Date.now(),
      a = active(db, actor, token, instanceId, now, false, false);
    if (
      !a ||
      a.activationId !== expectedActivation ||
      a.revision !== expectedRevision
    )
      return denied;
    const changed = db
      .prepare(
        "DELETE FROM arr_episode_monitoring_grants WHERE user_id=? AND instance_id=? AND activation_id=? AND write_epoch=?",
      )
      .run(actor, instanceId, a.activationId, expectedEpoch);
    if (changed.changes !== 1) return denied;
    recordAccountSecurityNotification(
      db,
      actor,
      "arr-write-grant-revoked",
      now,
    );
    return { state: "revoked" };
  });
}
/** Durable reserve. Only an explicitly confirmed review reaches this seam. */
export function reserveEpisodeMonitoringUnderLease(file, actor, token, value) {
  const p = parsePlan(value);
  if (!p || !actorId(actor) || !session(token)) return denied;
  const i = p.intent;
  return transact(file, (db) => {
    const now = Date.now();
    if (!current(db, actor, token, i, now)) return denied;
    const previous = select(db, i.operationId);
    if (previous)
      return owned(previous, actor, p)
        ? { state: "replayed", receipt: receipt(previous) }
        : denied;
    if (
      db
        .prepare(
          "SELECT 1 FROM arr_episode_monitoring_intents WHERE instance_id=? AND tvdb_id=? AND state IN ('reserved','dispatching','reported','outcome-unknown')",
        )
        .get(i.source, i.tvdbId)
    )
      return { state: "conflict" };
    db.prepare(
      `INSERT INTO arr_episode_monitoring_intents(id,creator_id,instance_id,activation_id,write_epoch,revision,channel,series_id,tvdb_id,operation,include_specials,targets_json,changed_ids_json,evidence_digest,expected_observation_digest,state,reason,created_at_ms,updated_at_ms)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'reserved','confirmed',?,?)`,
    ).run(
      i.operationId,
      actor,
      i.source,
      i.activationId,
      i.writeEpoch,
      i.revision,
      i.channel,
      i.seriesId,
      i.tvdbId,
      i.operation,
      Number(i.includeSpecials),
      JSON.stringify(i.targets),
      JSON.stringify(p.changedIds),
      i.evidenceDigest,
      p.expectedObservationDigest,
      now,
      now,
    );
    return { state: "reserved", receipt: receipt(select(db, i.operationId)) };
  });
}
export function claimEpisodeMonitoringUnderLease(file, actor, token, value) {
  const p = parsePlan(value);
  if (!p || !actorId(actor) || !session(token)) return denied;
  const i = p.intent;
  return transact(file, (db) => {
    const now = Date.now(),
      r = select(db, i.operationId);
    if (
      !owned(r, actor, p) ||
      r.state !== "reserved" ||
      !current(db, actor, token, i, now)
    )
      return denied;
    const claimId = randomUUID();
    const update = db
      .prepare(
        "UPDATE arr_episode_monitoring_intents SET state='dispatching',reason='claimed',claim_digest=?,updated_at_ms=? WHERE id=? AND state='reserved'",
      )
      .run(hash(claimId), Math.max(now, r.updated_at_ms), i.operationId);
    return update.changes === 1
      ? {
          state: "claimed",
          claimId,
          receipt: receipt(select(db, i.operationId)),
        }
      : denied;
  });
}
export function admitEpisodeMonitoringUnderLease(
  file,
  actor,
  token,
  value,
  claim,
) {
  const p = parsePlan(value);
  if (!p || !actorId(actor) || !session(token) || !uuid(claim)) return denied;
  const i = p.intent;
  return transact(file, (db) => {
    const now = Date.now(),
      r = select(db, i.operationId);
    if (
      !owned(r, actor, p) ||
      r.state !== "dispatching" ||
      r.claim_digest !== hash(claim) ||
      r.dispatched_at_ms !== null ||
      !current(db, actor, token, i, now)
    )
      return denied;
    const at = Math.max(now, r.updated_at_ms);
    const update = db
      .prepare(
        "UPDATE arr_episode_monitoring_intents SET reason='dispatch-admitted',dispatched_at_ms=?,updated_at_ms=? WHERE id=? AND state='dispatching' AND dispatched_at_ms IS NULL",
      )
      .run(at, at, i.operationId);
    return update.changes === 1 ? { state: "admitted" } : denied;
  });
}
/** A 202 alone is only reported. An admitted lost response is unknown.
 * If durable admission never happened, refusal can release the lock. */
export function settleEpisodeMonitoringUnderLease(
  file,
  actor,
  token,
  value,
  claim,
  outcome,
) {
  const p = parsePlan(value);
  if (
    !p ||
    !actorId(actor) ||
    !session(token) ||
    !uuid(claim) ||
    !["reported", "unknown", "refused"].includes(outcome)
  )
    return denied;
  const i = p.intent;
  return transact(file, (db) => {
    const now = Date.now(),
      r = select(db, i.operationId);
    if (
      !owned(r, actor, p) ||
      r.state !== "dispatching" ||
      r.claim_digest !== hash(claim)
    )
      return denied;
    const admitted = r.dispatched_at_ms !== null;
    const reported =
      admitted && outcome === "reported" && current(db, actor, token, i, now);
    const state = reported
      ? "reported"
      : admitted
        ? "outcome-unknown"
        : "refused";
    const reason = reported
      ? "native-reported"
      : admitted
        ? "transport-unknown"
        : "preflight-refused";
    db.prepare(
      "UPDATE arr_episode_monitoring_intents SET state=?,reason=?,claim_digest=NULL,updated_at_ms=? WHERE id=?",
    ).run(state, reason, Math.max(now, r.updated_at_ms), i.operationId);
    return { state: "recorded", receipt: receipt(select(db, i.operationId)) };
  });
}
export function quarantineEpisodeMonitoringUnderLease(file, restored = false) {
  const required = read(
    file,
    (db) =>
      !!db
        .prepare(
          "SELECT 1 FROM arr_episode_monitoring_intents WHERE state IN ('reserved','dispatching','reported') LIMIT 1",
        )
        .get() ||
      (restored &&
        !!db
          .prepare("SELECT 1 FROM arr_episode_monitoring_grants LIMIT 1")
          .get()),
  );
  if (!required) return 0;
  return transact(file, (db) => {
    const now = Date.now();
    const r = db
      .prepare(
        `UPDATE arr_episode_monitoring_intents SET state=CASE WHEN dispatched_at_ms IS NULL THEN 'refused' ELSE 'outcome-unknown' END,
      reason=CASE WHEN dispatched_at_ms IS NULL THEN 'interrupted-before-dispatch' ELSE ? END,
      claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE state IN ('reserved','dispatching','reported')`,
      )
      .run(restored ? "restored-uncertain" : "restart-uncertain", now);
    if (restored) db.exec("DELETE FROM arr_episode_monitoring_grants");
    return r.changes;
  });
}
function read(file, run) {
  const db = new DatabaseSync(file, {
    readOnly: true,
    allowExtension: false,
    timeout: 500,
  });
  try {
    db.exec("PRAGMA trusted_schema=OFF; BEGIN");
    return run(db);
  } finally {
    db.close();
  }
}
export function readEpisodeMonitoringReceiptUnderLease(
  file,
  actor,
  token,
  operationId,
) {
  if (!actorId(actor) || !session(token) || !uuid(operationId)) return denied;
  return read(file, (db) => {
    if (!admin(db, actor, token, Date.now())) return denied;
    const r = select(db, operationId);
    return r?.creator_id === actor
      ? { state: "observed", receipt: receipt(r) }
      : denied;
  });
}
function eligibleObservation(db, actor, token, q, now) {
  const a = active(db, actor, token, q.source, now, false, false),
    r = select(db, q.operationId);
  return a &&
    r &&
    r.instance_id === q.source &&
    r.creator_id === actor &&
    r.activation_id === a.activationId &&
    r.revision === a.revision &&
    r.dispatched_at_ms !== null &&
    ["reported", "outcome-unknown"].includes(r.state)
    ? r
    : null;
}
/** Internal-only GET eligibility after the action, even after withdrawal of
 * its write grant (the original active readable binding must still match). */
export function readEpisodeMonitoringObservationBindingUnderLease(
  file,
  actor,
  token,
  q,
) {
  if (
    !actorId(actor) ||
    !session(token) ||
    !strict(q, ["source", "operationId"]) ||
    !source(q.source) ||
    !uuid(q.operationId)
  )
    return denied;
  return read(file, (db) => {
    const r = eligibleObservation(db, actor, token, q, Date.now());
    if (!r) return denied;
    return {
      state: "observation-ready",
      intent: {
        operationId: r.id,
        source: r.instance_id,
        activationId: r.activation_id,
        writeEpoch: r.write_epoch,
        revision: r.revision,
        channel: r.channel,
        seriesId: r.series_id,
        tvdbId: r.tvdb_id,
        operation: r.operation,
        includeSpecials: !!r.include_specials,
        targets: JSON.parse(r.targets_json),
        evidenceDigest: r.evidence_digest,
      },
      expectedObservationDigest: r.expected_observation_digest,
    };
  });
}
/** Only the trusted observation reader supplies a digest of a complete
 * fresh native snapshot; it must match the immutable expected result. The
 * receipt deliberately states observation, not causal execution certainty. */
export function reconcileEpisodeMonitoringUnderLease(file, actor, token, q) {
  if (
    !actorId(actor) ||
    !session(token) ||
    !strict(q, [
      "source",
      "operationId",
      "revision",
      "observationDigest",
      "observedAtMs",
    ]) ||
    !source(q.source) ||
    !uuid(q.operationId) ||
    !correctDigest(q.revision) ||
    !correctDigest(q.observationDigest) ||
    !Number.isSafeInteger(q.observedAtMs)
  )
    return denied;
  return transact(file, (db) => {
    const now = Date.now(),
      r = eligibleObservation(db, actor, token, q, now);
    if (
      !r ||
      r.revision !== q.revision ||
      r.expected_observation_digest !== q.observationDigest ||
      q.observedAtMs < r.dispatched_at_ms ||
      q.observedAtMs < r.updated_at_ms ||
      q.observedAtMs > now ||
      now - q.observedAtMs > 30000
    )
      return denied;
    db.prepare(
      "UPDATE arr_episode_monitoring_intents SET state='change-observed',reason='change-observed',updated_at_ms=? WHERE id=?",
    ).run(Math.max(now, r.updated_at_ms), r.id);
    return { state: "recorded", receipt: receipt(select(db, r.id)) };
  });
}

/** Capture and validate a request before handing it to the startup-lease
 * queue. Never let a mutable caller object change the admitted operation. */
export function captureEpisodeMonitoringRequest(actor, action, raw, token) {
  if (!actorId(actor) || !session(token)) return null;
  let value;
  switch (action) {
    case "access":
      if (!strict(raw, ["source"]) || !source(raw.source)) return null;
      value = raw.source;
      break;
    case "read":
      if (!strict(raw, ["operationId"]) || !uuid(raw.operationId)) return null;
      value = raw.operationId;
      break;
    case "grant":
    case "revoke":
      if (
        !strict(raw, ["source", "activationId", "revision", "expectedEpoch"]) ||
        !source(raw.source) ||
        !uuid(raw.activationId) ||
        !correctDigest(raw.revision) ||
        (action === "grant"
          ? raw.expectedEpoch !== null
          : !uuid(raw.expectedEpoch))
      )
        return null;
      value = { ...raw };
      break;
    case "reserve":
    case "claim":
      value = parsePlan(raw);
      if (!value) return null;
      break;
    case "admit":
    case "settle": {
      if (
        !strict(
          raw,
          action === "admit"
            ? ["plan", "claimId"]
            : ["plan", "claimId", "outcome"],
        ) ||
        !uuid(raw.claimId)
      )
        return null;
      const plan = parsePlan(raw.plan);
      if (
        !plan ||
        (action === "settle" &&
          !["reported", "unknown", "refused"].includes(raw.outcome))
      )
        return null;
      value = {
        plan,
        claimId: raw.claimId,
        ...(action === "settle" ? { outcome: raw.outcome } : {}),
      };
      break;
    }
    case "reconcile-check":
      if (
        !strict(raw, ["source", "operationId"]) ||
        !source(raw.source) ||
        !uuid(raw.operationId)
      )
        return null;
      value = { ...raw };
      break;
    case "reconcile":
      if (
        !strict(raw, [
          "source",
          "operationId",
          "revision",
          "observationDigest",
          "observedAtMs",
        ]) ||
        !source(raw.source) ||
        !uuid(raw.operationId) ||
        !correctDigest(raw.revision) ||
        !correctDigest(raw.observationDigest) ||
        !Number.isSafeInteger(raw.observedAtMs)
      )
        return null;
      value = { ...raw };
      break;
    default:
      return null;
  }
  return { actor, action, value, token: new Uint8Array(token) };
}
export function runEpisodeMonitoringLedgerUnderLease(
  file,
  { actor, action, value, token },
) {
  switch (action) {
    case "access":
      return readEpisodeMonitoringAccessUnderLease(file, actor, token, value);
    case "grant":
      return approveEpisodeMonitoringGrantUnderLease(
        file,
        actor,
        token,
        value.source,
        value.activationId,
        value.revision,
        value.expectedEpoch,
      );
    case "revoke":
      return revokeEpisodeMonitoringGrantUnderLease(
        file,
        actor,
        token,
        value.source,
        value.activationId,
        value.revision,
        value.expectedEpoch,
      );
    case "reserve":
      return reserveEpisodeMonitoringUnderLease(file, actor, token, value);
    case "claim":
      return claimEpisodeMonitoringUnderLease(file, actor, token, value);
    case "admit":
      return admitEpisodeMonitoringUnderLease(
        file,
        actor,
        token,
        value.plan,
        value.claimId,
      );
    case "settle":
      return settleEpisodeMonitoringUnderLease(
        file,
        actor,
        token,
        value.plan,
        value.claimId,
        value.outcome,
      );
    case "read":
      return readEpisodeMonitoringReceiptUnderLease(file, actor, token, value);
    case "reconcile-check":
      return readEpisodeMonitoringObservationBindingUnderLease(
        file,
        actor,
        token,
        value,
      );
    case "reconcile":
      return reconcileEpisodeMonitoringUnderLease(file, actor, token, value);
    default:
      return denied;
  }
}
