import {
  readCustomNativeWriteAuthority,
  readCustomNativeReceiptAuthority,
  customNativeRevisionSuffix,
} from "./custom-native-authority.mjs";
import {
  isProductionNativeMonitoringAuthority,
  checkProductionNativeMonitoringAuthority,
} from "./production-oauth-read-grant.mjs";
import {
  attachNativeMonitoringLedgerCredential,
  matchesNativeMonitoringLedgerCredential,
} from "./native-monitoring-ledger-credential.mjs";
import { readLiveSessionAssurance } from "./mfa-policy-store.mjs";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";
import { recordAccountSecurityNotification } from "./local-account-security-events.js";
// Internal movie monitoring repository. Caller must own startup lease, authenticate exact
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
const credential = (v) =>
  session(v) || isProductionNativeMonitoringAuthority(v);
const operation = "movie-monitoring";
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
    "nativeMovieId",
    "tmdbId",
    "monitored",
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
    !number(v.nativeMovieId) ||
    !number(v.tmdbId) ||
    typeof v.monitored !== "boolean" ||
    !correctDigest(v.evidenceDigest)
  )
    return null;
  return Object.freeze({ ...v });
}
function parseUndo(v) {
  return strict(v, ["originalOperationId", "currentObservationDigest"]) &&
    uuid(v.originalOperationId) &&
    correctDigest(v.currentObservationDigest)
    ? Object.freeze({ ...v })
    : null;
}
function parsePlan(v) {
  const ordinary = strict(v, [
    "intent",
    "expectedObservationDigest",
    "beforeMonitored",
  ]);
  const reversal = strict(v, [
    "intent",
    "expectedObservationDigest",
    "beforeMonitored",
    "undo",
  ]);
  if (
    (!ordinary && !reversal) ||
    !correctDigest(v.expectedObservationDigest) ||
    typeof v.beforeMonitored !== "boolean"
  )
    return null;
  const intent = parseIntent(v.intent);
  const undo = reversal ? parseUndo(v.undo) : null;
  if (
    !intent ||
    v.beforeMonitored === intent.monitored ||
    (reversal && (!undo || undo.originalOperationId === intent.operationId))
  )
    return null;
  return Object.freeze({
    intent,
    expectedObservationDigest: v.expectedObservationDigest,
    beforeMonitored: v.beforeMonitored,
    ...(undo ? { undo } : {}),
  });
}
function parseHistory(v) {
  if (
    !strict(v, ["source", "limit", "before"]) ||
    !source(v.source) ||
    !Number.isInteger(v.limit) ||
    v.limit < 1 ||
    v.limit > 50 ||
    !(
      v.before === null ||
      (strict(v.before, ["createdAtMs", "operationId"]) &&
        Number.isSafeInteger(v.before.createdAtMs) &&
        v.before.createdAtMs > 0 &&
        uuid(v.before.operationId))
    )
  )
    return null;
  return Object.freeze({
    ...v,
    before: v.before === null ? null : Object.freeze({ ...v.before }),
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
      throw Error("MOVIE_MONITORING_WAL_REQUIRED");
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
      `SELECT s.id AS session_id,s.created_at_ms AS created,s.last_activity_at_ms AS last,s.absolute_expires_at_ms AS expiry FROM web_sessions s JOIN user_accounts u ON u.id=s.user_id JOIN roles r ON r.key=u.role_key JOIN totp_factors f ON f.user_id=u.id AND f.confirmed_at_ms IS NOT NULL WHERE s.token_digest=? AND s.user_id=? AND s.revoked_at_ms IS NULL AND u.is_active=1 AND r.key='administrator' AND r.is_builtin=1 LIMIT 1`,
    )
    .get(token, actor);
  return (
    !!r &&
    typeof r.session_id === "string" &&
    readLiveSessionAssurance(db, r.session_id, actor, now) === "mfa" &&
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
  channel,
) {
  if (requireGate && !gate(db)) return null;
  const nativeOAuth = isProductionNativeMonitoringAuthority(token);
  if (nativeOAuth && (!grant || !requireGate || channel !== "mcp")) return null;
  const isAdmin = !nativeOAuth && admin(db, actor, token, now);
  const custom =
    !nativeOAuth && !isAdmin && channel === "web"
      ? (grant
          ? readCustomNativeWriteAuthority
          : readCustomNativeReceiptAuthority)(db, {
          actorId: actor,
          sessionDigest: token,
          sourceId: instanceId,
          operation: "movie-monitoring",
          channel,
          now,
        })
      : null;
  if (!nativeOAuth && !isAdmin && !custom) return null;
  const base = `SELECT i.id,c.activation_id,c.version,c.address,c.base_url,c.api_key_envelope,c.activated_at_ms${grant ? ",a.write_epoch" : ""} FROM arr_instances i JOIN arr_instance_connections c ON c.instance_id=i.id JOIN arr_instance_grants g ON g.instance_id=i.id AND g.user_id=? ${grant ? "JOIN arr_movie_monitoring_grants a ON a.user_id=g.user_id AND a.instance_id=g.instance_id AND a.activation_id=c.activation_id" : ""} WHERE i.id=? AND i.kind='radarr' AND c.version='7.0.3.10918' AND i.is_enabled=1 AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)`;
  const r = db.prepare(base).get(actor, instanceId);
  const binding =
    r && uuid(r.activation_id) && (!grant || uuid(r.write_epoch))
      ? {
          activationId: r.activation_id,
          writeEpoch: r.write_epoch ?? null,
          revision: hash(
            JSON.stringify([
              r.id,
              "radarr",
              r.base_url,
              r.api_key_envelope,
              r.address,
              String(r.activated_at_ms),
              r.version,
              r.activation_id,
              ...(custom ? customNativeRevisionSuffix(custom) : []),
            ]),
          ),
        }
      : null;
  if (
    nativeOAuth &&
    (!binding ||
      !checkProductionNativeMonitoringAuthority(
        token,
        db,
        { actor, source: instanceId, operation, ...binding },
        now,
      ))
  )
    return null;
  return binding;
}
function current(db, actor, token, i, now) {
  const a = active(db, actor, token, i.source, now, true, true, i.channel);
  return (
    a &&
    a.activationId === i.activationId &&
    a.writeEpoch === i.writeEpoch &&
    a.revision === i.revision
  );
}

const select = (db, id) =>
  db.prepare("SELECT * FROM arr_movie_monitoring_intents WHERE id=?").get(id);
const reversalOf = (db, id) =>
  db
    .prepare(
      "SELECT original_intent_id FROM arr_movie_monitoring_reversals WHERE undo_intent_id=?",
    )
    .get(id)?.original_intent_id ?? null;
const owned = (db, r, actor, p) => {
  const i = p.intent;
  return (
    r &&
    r.creator_id === actor &&
    r.instance_id === i.source &&
    r.activation_id === i.activationId &&
    r.write_epoch === i.writeEpoch &&
    r.revision === i.revision &&
    r.channel === i.channel &&
    r.native_movie_id === i.nativeMovieId &&
    r.tmdb_id === i.tmdbId &&
    r.monitored === Number(i.monitored) &&
    r.before_monitored === Number(p.beforeMonitored) &&
    r.evidence_digest === i.evidenceDigest &&
    r.expected_observation_digest === p.expectedObservationDigest &&
    reversalOf(db, r.id) === (p.undo?.originalOperationId ?? null) &&
    (!p.undo ||
      select(db, p.undo.originalOperationId)?.expected_observation_digest ===
        p.undo.currentObservationDigest)
  );
};
const receipt = (r) => ({
  operationId: r.id,
  source: r.instance_id,
  nativeMovieId: r.native_movie_id,
  tmdbId: r.tmdb_id,
  channel: r.channel,
  beforeMonitored: !!r.before_monitored,
  monitored: !!r.monitored,
  state: r.state,
  reason: r.reason,
  createdAtMs: r.created_at_ms,
  updatedAtMs: r.updated_at_ms,
  searchRequested: false,
  download: "not-verified",
});
const denied = { state: "denied" };
const undoWindowMs = 30 * 86400000;
function undoCandidate(db, actor, token, q, now, exclude = null) {
  const nativeOAuth = isProductionNativeMonitoringAuthority(token);
  const a = active(
    db,
    actor,
    token,
    q.source,
    now,
    true,
    true,
    nativeOAuth ? "mcp" : undefined,
  );
  const r = select(db, q.operationId);
  if (
    !a ||
    !r ||
    r.creator_id !== actor ||
    (nativeOAuth &&
      !matchesNativeMonitoringLedgerCredential(db, token, r, operation)) ||
    r.instance_id !== q.source ||
    r.activation_id !== a.activationId ||
    r.write_epoch !== a.writeEpoch ||
    r.revision !== a.revision ||
    r.state !== "change-observed" ||
    r.dispatched_at_ms === null ||
    r.created_at_ms > now ||
    now - r.created_at_ms > undoWindowMs
  )
    return null;
  // Even a newer refused review is a later intent. Fail closed on timestamp ties.
  if (
    db
      .prepare(
        "SELECT 1 FROM arr_movie_monitoring_intents WHERE instance_id=? AND (tmdb_id=? OR native_movie_id=?) AND created_at_ms>=? AND id<>? AND (? IS NULL OR id<>?) LIMIT 1",
      )
      .get(
        q.source,
        r.tmdb_id,
        r.native_movie_id,
        r.created_at_ms,
        r.id,
        exclude,
        exclude,
      )
  )
    return null;
  return r;
}
function validUndo(db, actor, token, p, now) {
  if (!p.undo) return true;
  const r = undoCandidate(
    db,
    actor,
    token,
    { source: p.intent.source, operationId: p.undo.originalOperationId },
    now,
    p.intent.operationId,
  );
  return (
    !!r &&
    r.native_movie_id === p.intent.nativeMovieId &&
    r.tmdb_id === p.intent.tmdbId &&
    r.monitored === Number(p.beforeMonitored) &&
    r.before_monitored === Number(p.intent.monitored) &&
    r.expected_observation_digest === p.undo.currentObservationDigest
  );
}

export function readMovieMonitoringAccessUnderLease(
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
        "SELECT activation_id,write_epoch FROM arr_movie_monitoring_grants WHERE user_id=? AND instance_id=?",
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
export function approveMovieMonitoringGrantUnderLease(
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
          "SELECT 1 FROM arr_movie_monitoring_grants WHERE user_id=? AND instance_id=?",
        )
        .get(actor, instanceId)
    )
      return denied;
    const epoch = randomUUID();
    db.prepare("INSERT INTO arr_movie_monitoring_grants VALUES(?,?,?,?,?)").run(
      actor,
      instanceId,
      a.activationId,
      epoch,
      now,
    );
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
export function revokeMovieMonitoringGrantUnderLease(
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
        "DELETE FROM arr_movie_monitoring_grants WHERE user_id=? AND instance_id=? AND activation_id=? AND write_epoch=?",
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
export function reserveMovieMonitoringUnderLease(file, actor, token, value) {
  const p = parsePlan(value);
  if (!p || !actorId(actor) || !credential(token)) return denied;
  const i = p.intent;
  return transact(file, (db) => {
    const now = Date.now();
    if (!current(db, actor, token, i, now)) return denied;
    const previous = select(db, i.operationId);
    if (previous)
      return owned(db, previous, actor, p) &&
        matchesNativeMonitoringLedgerCredential(db, token, previous, operation)
        ? { state: "replayed", receipt: receipt(previous) }
        : denied;
    if (!validUndo(db, actor, token, p, now)) return denied;
    if (
      db
        .prepare(
          "SELECT 1 FROM arr_movie_monitoring_intents WHERE instance_id=? AND (tmdb_id=? OR native_movie_id=?) AND state IN ('reserved','dispatching','reported','outcome-unknown')",
        )
        .get(i.source, i.tmdbId, i.nativeMovieId)
    )
      return { state: "conflict" };
    db.prepare(
      `INSERT INTO arr_movie_monitoring_intents(id,creator_id,instance_id,activation_id,write_epoch,revision,channel,native_movie_id,tmdb_id,before_monitored,monitored,evidence_digest,expected_observation_digest,state,reason,created_at_ms,updated_at_ms)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'reserved','confirmed',?,?)`,
    ).run(
      i.operationId,
      actor,
      i.source,
      i.activationId,
      i.writeEpoch,
      i.revision,
      i.channel,
      i.nativeMovieId,
      i.tmdbId,
      Number(p.beforeMonitored),
      Number(i.monitored),
      i.evidenceDigest,
      p.expectedObservationDigest,
      now,
      now,
    );
    if (
      isProductionNativeMonitoringAuthority(token) &&
      !attachNativeMonitoringLedgerCredential(
        db,
        token,
        select(db, i.operationId),
        operation,
        now,
      )
    )
      throw new Error("NATIVE_MONITORING_ATTRIBUTION_UNAVAILABLE");
    if (p.undo)
      db.prepare("INSERT INTO arr_movie_monitoring_reversals VALUES (?,?)").run(
        i.operationId,
        p.undo.originalOperationId,
      );
    return { state: "reserved", receipt: receipt(select(db, i.operationId)) };
  });
}
export function claimMovieMonitoringUnderLease(file, actor, token, value) {
  const p = parsePlan(value);
  if (!p || !actorId(actor) || !credential(token)) return denied;
  const i = p.intent;
  return transact(file, (db) => {
    const now = Date.now(),
      r = select(db, i.operationId);
    if (
      !owned(db, r, actor, p) ||
      !matchesNativeMonitoringLedgerCredential(db, token, r, operation) ||
      r.state !== "reserved" ||
      !current(db, actor, token, i, now)
    )
      return denied;
    const claimId = randomUUID();
    const update = db
      .prepare(
        "UPDATE arr_movie_monitoring_intents SET state='dispatching',reason='claimed',claim_digest=?,updated_at_ms=? WHERE id=? AND state='reserved'",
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
export function admitMovieMonitoringUnderLease(
  file,
  actor,
  token,
  value,
  claim,
) {
  const p = parsePlan(value);
  if (!p || !actorId(actor) || !credential(token) || !uuid(claim))
    return denied;
  const i = p.intent;
  return transact(file, (db) => {
    const now = Date.now(),
      r = select(db, i.operationId);
    if (
      !owned(db, r, actor, p) ||
      !matchesNativeMonitoringLedgerCredential(db, token, r, operation) ||
      r.state !== "dispatching" ||
      r.claim_digest !== hash(claim) ||
      r.dispatched_at_ms !== null ||
      !current(db, actor, token, i, now) ||
      !validUndo(db, actor, token, p, now)
    )
      return denied;
    const at = Math.max(now, r.updated_at_ms);
    const update = db
      .prepare(
        "UPDATE arr_movie_monitoring_intents SET reason='dispatch-admitted',dispatched_at_ms=?,updated_at_ms=? WHERE id=? AND state='dispatching' AND dispatched_at_ms IS NULL",
      )
      .run(at, at, i.operationId);
    return update.changes === 1 ? { state: "admitted" } : denied;
  });
}
/** A 200 alone is only reported. An admitted lost response is unknown.
 * If durable admission never happened, refusal can release the lock. */
export function settleMovieMonitoringUnderLease(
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
    !credential(token) ||
    !uuid(claim) ||
    !["reported", "unknown", "refused"].includes(outcome)
  )
    return denied;
  const i = p.intent;
  return transact(file, (db) => {
    const now = Date.now(),
      r = select(db, i.operationId);
    if (
      !owned(db, r, actor, p) ||
      !matchesNativeMonitoringLedgerCredential(db, token, r, operation) ||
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
      "UPDATE arr_movie_monitoring_intents SET state=?,reason=?,claim_digest=NULL,updated_at_ms=? WHERE id=?",
    ).run(state, reason, Math.max(now, r.updated_at_ms), i.operationId);
    return { state: "recorded", receipt: receipt(select(db, i.operationId)) };
  });
}
export function quarantineMovieMonitoringUnderLease(file, restored = false) {
  const required = read(
    file,
    (db) =>
      !!db
        .prepare(
          "SELECT 1 FROM arr_movie_monitoring_intents WHERE state IN ('reserved','dispatching','reported') LIMIT 1",
        )
        .get() ||
      (restored &&
        !!db
          .prepare("SELECT 1 FROM arr_movie_monitoring_grants LIMIT 1")
          .get()),
  );
  if (!required) return 0;
  return transact(file, (db) => {
    const now = Date.now();
    const r = db
      .prepare(
        `UPDATE arr_movie_monitoring_intents SET state=CASE WHEN dispatched_at_ms IS NULL THEN 'refused' ELSE 'outcome-unknown' END,
      reason=CASE WHEN dispatched_at_ms IS NULL THEN 'interrupted-before-dispatch' ELSE ? END,
      claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE state IN ('reserved','dispatching','reported')`,
      )
      .run(restored ? "restored-uncertain" : "restart-uncertain", now);
    if (restored) db.exec("DELETE FROM arr_movie_monitoring_grants");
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
export function readMovieMonitoringReceiptUnderLease(
  file,
  actor,
  token,
  operationId,
) {
  if (!actorId(actor) || !credential(token) || !uuid(operationId))
    return denied;
  return read(file, (db) => {
    const now = Date.now(),
      r = select(db, operationId);
    if (r?.creator_id !== actor) return denied;
    if (isProductionNativeMonitoringAuthority(token)) {
      const a = active(db, actor, token, r.instance_id, now, true, true, "mcp");
      return a &&
        a.activationId === r.activation_id &&
        a.writeEpoch === r.write_epoch &&
        a.revision === r.revision &&
        matchesNativeMonitoringLedgerCredential(db, token, r, operation)
        ? { state: "observed", receipt: receipt(r) }
        : denied;
    }
    if (
      !admin(db, actor, token, now) &&
      !readCustomNativeReceiptAuthority(db, {
        actorId: actor,
        sessionDigest: token,
        sourceId: r.instance_id,
        operation: "movie-monitoring",
        channel: r.channel,
        expectedActivation: r.activation_id,
        now,
      })
    )
      return denied;
    return { state: "observed", receipt: receipt(r) };
  });
}
/** Owner's audit history, bounded keyset pagination. No source keys, paths,
 * observation hashes or other users' entries are returned. */
export function readMovieMonitoringHistoryUnderLease(file, actor, token, raw) {
  const q = parseHistory(raw);
  if (!actorId(actor) || !session(token) || !q) return denied;
  return read(file, (db) => {
    if (!active(db, actor, token, q.source, Date.now(), false, false))
      return denied;
    const rows =
      q.before === null
        ? db
            .prepare(
              "SELECT * FROM arr_movie_monitoring_intents WHERE creator_id=? AND instance_id=? ORDER BY created_at_ms DESC,id DESC LIMIT ?",
            )
            .all(actor, q.source, q.limit + 1)
        : db
            .prepare(
              "SELECT * FROM arr_movie_monitoring_intents WHERE creator_id=? AND instance_id=? AND (created_at_ms<? OR (created_at_ms=? AND id<?)) ORDER BY created_at_ms DESC,id DESC LIMIT ?",
            )
            .all(
              actor,
              q.source,
              q.before.createdAtMs,
              q.before.createdAtMs,
              q.before.operationId,
              q.limit + 1,
            );
    const page = rows.slice(0, q.limit),
      last = page.at(-1);
    return {
      state: "history",
      source: q.source,
      entries: page.map((r) => ({
        actor: r.creator_id,
        receipt: receipt(r),
        undoOf: reversalOf(db, r.id),
        events: db
          .prepare(
            "SELECT observed_at_ms AS observedAtMs,state,reason FROM arr_movie_monitoring_events WHERE intent_id=? ORDER BY id LIMIT 8",
          )
          .all(r.id),
      })),
      next:
        rows.length > q.limit && last
          ? { createdAtMs: last.created_at_ms, operationId: last.id }
          : null,
    };
  });
}
export function readMovieMonitoringUndoUnderLease(file, actor, token, q) {
  if (
    !actorId(actor) ||
    !credential(token) ||
    !strict(q, ["source", "operationId"]) ||
    !source(q.source) ||
    !uuid(q.operationId)
  )
    return denied;
  return read(file, (db) => {
    const r = undoCandidate(db, actor, token, q, Date.now());
    return r
      ? {
          state: "undo-ready",
          receipt: receipt(r),
          expectedObservationDigest: r.expected_observation_digest,
        }
      : denied;
  });
}
function eligibleObservation(db, actor, token, q, now) {
  const nativeOAuth = isProductionNativeMonitoringAuthority(token);
  const r = select(db, q.operationId),
    a = active(
      db,
      actor,
      token,
      q.source,
      now,
      nativeOAuth,
      nativeOAuth,
      r?.channel,
    );
  return a &&
    r &&
    r.instance_id === q.source &&
    r.creator_id === actor &&
    (!nativeOAuth ||
      (a.writeEpoch === r.write_epoch &&
        matchesNativeMonitoringLedgerCredential(db, token, r, operation))) &&
    r.activation_id === a.activationId &&
    r.revision === a.revision &&
    r.dispatched_at_ms !== null &&
    ["reported", "outcome-unknown"].includes(r.state)
    ? r
    : null;
}
/** Internal-only GET eligibility after the action, even after withdrawal of
 * its write grant (the original active readable binding must still match). */
export function readMovieMonitoringObservationBindingUnderLease(
  file,
  actor,
  token,
  q,
) {
  if (
    !actorId(actor) ||
    !credential(token) ||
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
        nativeMovieId: r.native_movie_id,
        tmdbId: r.tmdb_id,
        monitored: !!r.monitored,
        evidenceDigest: r.evidence_digest,
      },
      expectedObservationDigest: r.expected_observation_digest,
    };
  });
}
/** Only the trusted observation reader supplies a digest of a complete
 * fresh native snapshot; it must match the immutable expected result. The
 * receipt deliberately states observation, not causal execution certainty. */
export function reconcileMovieMonitoringUnderLease(file, actor, token, q) {
  if (
    !actorId(actor) ||
    !credential(token) ||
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
      "UPDATE arr_movie_monitoring_intents SET state='change-observed',reason='change-observed',updated_at_ms=? WHERE id=?",
    ).run(Math.max(now, r.updated_at_ms), r.id);
    return { state: "recorded", receipt: receipt(select(db, r.id)) };
  });
}

/** Capture and validate a request before handing it to the startup-lease
 * queue. Never let a mutable caller object change the admitted operation. */
export function captureMovieMonitoringRequest(actor, action, raw, token) {
  const nativeOAuth = isProductionNativeMonitoringAuthority(token);
  if (
    !actorId(actor) ||
    !credential(token) ||
    (nativeOAuth &&
      ![
        "reserve",
        "claim",
        "admit",
        "settle",
        "read",
        "undo-check",
        "reconcile-check",
        "reconcile",
      ].includes(action))
  )
    return null;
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
    case "history":
      value = parseHistory(raw);
      if (!value) return null;
      break;
    case "undo-check":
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
  return {
    actor,
    action,
    value,
    token: nativeOAuth ? token : new Uint8Array(token),
  };
}
export function runMovieMonitoringLedgerUnderLease(
  file,
  { actor, action, value, token },
) {
  switch (action) {
    case "access":
      return readMovieMonitoringAccessUnderLease(file, actor, token, value);
    case "grant":
      return approveMovieMonitoringGrantUnderLease(
        file,
        actor,
        token,
        value.source,
        value.activationId,
        value.revision,
        value.expectedEpoch,
      );
    case "revoke":
      return revokeMovieMonitoringGrantUnderLease(
        file,
        actor,
        token,
        value.source,
        value.activationId,
        value.revision,
        value.expectedEpoch,
      );
    case "reserve":
      return reserveMovieMonitoringUnderLease(file, actor, token, value);
    case "claim":
      return claimMovieMonitoringUnderLease(file, actor, token, value);
    case "admit":
      return admitMovieMonitoringUnderLease(
        file,
        actor,
        token,
        value.plan,
        value.claimId,
      );
    case "settle":
      return settleMovieMonitoringUnderLease(
        file,
        actor,
        token,
        value.plan,
        value.claimId,
        value.outcome,
      );
    case "read":
      return readMovieMonitoringReceiptUnderLease(file, actor, token, value);
    case "history":
      return readMovieMonitoringHistoryUnderLease(file, actor, token, value);
    case "undo-check":
      return readMovieMonitoringUndoUnderLease(file, actor, token, value);
    case "reconcile-check":
      return readMovieMonitoringObservationBindingUnderLease(
        file,
        actor,
        token,
        value,
      );
    case "reconcile":
      return reconcileMovieMonitoringUnderLease(file, actor, token, value);
    default:
      return denied;
  }
}
