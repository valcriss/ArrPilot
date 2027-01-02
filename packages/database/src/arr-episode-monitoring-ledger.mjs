import {
  readCustomNativeWriteAuthority,
  readCustomNativeReceiptAuthority,
  customNativeRevisionSuffix,
} from "./custom-native-authority.mjs";
import {
  isProductionNativeMonitoringAuthority,
  checkProductionNativeMonitoringAuthority,
  isProductionNativeEpisodeModeAuthority,
  productionNativeEpisodeModeContext,
  checkProductionNativeEpisodeModeAuthority,
} from "./production-oauth-read-grant.mjs";
import {
  attachNativeMonitoringLedgerCredential,
  matchesNativeMonitoringLedgerCredential,
} from "./native-monitoring-ledger-credential.mjs";
import {
  nativeEpisodeModePlanAllowed,
  nativeEpisodeModePredecessorMatches,
  attachNativeEpisodeModeLedgerCredential,
  matchesNativeEpisodeModeLedgerCredential,
  hasNativeEpisodeModeAttribution,
} from "./native-episode-mode-ledger-credential.mjs";
import { readLiveSessionAssurance } from "./mfa-policy-store.mjs";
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
const nativeCredential = (v) =>
  isProductionNativeMonitoringAuthority(v) ||
  isProductionNativeEpisodeModeAuthority(v);
const credential = (v) => session(v) || nativeCredential(v);
const operation = "episode-monitoring";
const nativePlanAllowed = (token, p) =>
  isProductionNativeEpisodeModeAuthority(token)
    ? nativeEpisodeModePlanAllowed(token, p)
    : !isProductionNativeMonitoringAuthority(token) ||
      (!!p &&
        p.intent.channel === "mcp" &&
        p.intent.targets.length === 1 &&
        p.changedIds.length === 1 &&
        !p.modeStep);
const matchesLedgerCredential = (db, token, r) =>
  isProductionNativeEpisodeModeAuthority(token)
    ? matchesNativeEpisodeModeLedgerCredential(db, token, r)
    : !hasNativeEpisodeModeAttribution(db, r) &&
      matchesNativeMonitoringLedgerCredential(db, token, r, operation);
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
function parseUndo(v) {
  return strict(v, ["originalOperationId", "currentObservationDigest"]) &&
    uuid(v.originalOperationId) &&
    correctDigest(v.currentObservationDigest)
    ? Object.freeze({ ...v })
    : null;
}
function parseModeStep(v) {
  return strict(v, [
    "reviewId",
    "step",
    "decisionDigest",
    "beforeObservationDigest",
    "priorOperationId",
  ]) &&
    uuid(v.reviewId) &&
    correctDigest(v.decisionDigest) &&
    correctDigest(v.beforeObservationDigest) &&
    ((v.step === 1 && v.priorOperationId === null) ||
      (v.step === 2 && uuid(v.priorOperationId)))
    ? Object.freeze({ ...v })
    : null;
}
function parsePlan(v) {
  const ordinary = strict(v, [
    "intent",
    "expectedObservationDigest",
    "changedIds",
  ]);
  const reversal = strict(v, [
    "intent",
    "expectedObservationDigest",
    "changedIds",
    "undo",
  ]);
  const mode = strict(v, [
    "intent",
    "expectedObservationDigest",
    "changedIds",
    "modeStep",
  ]);
  if (
    (!ordinary && !reversal && !mode) ||
    !correctDigest(v.expectedObservationDigest) ||
    !Array.isArray(v.changedIds) ||
    v.changedIds.length < 1 ||
    v.changedIds.length > 100 ||
    !v.changedIds.every(number) ||
    new Set(v.changedIds).size !== v.changedIds.length
  )
    return null;
  const intent = parseIntent(v.intent);
  const undo = reversal ? parseUndo(v.undo) : null;
  const modeStep = mode ? parseModeStep(v.modeStep) : null;
  if (
    !intent ||
    (reversal && (!undo || undo.originalOperationId === intent.operationId)) ||
    (mode &&
      (!modeStep ||
        modeStep.reviewId === intent.operationId ||
        modeStep.priorOperationId === intent.operationId ||
        (modeStep.step === 2 && intent.operation !== "add-only"))) ||
    v.changedIds.some((id) => !intent.targets.some((t) => t.id === id))
  )
    return null;
  return Object.freeze({
    intent,
    expectedObservationDigest: v.expectedObservationDigest,
    changedIds: Object.freeze([...v.changedIds].sort((a, b) => a - b)),
    ...(undo ? { undo } : {}),
    ...(modeStep ? { modeStep } : {}),
  });
}
// A mode intentionally changes one series in at most two separate native
// commands. A later *decision*, even if refused without changing flags,
// invalidates a reviewed plan. Include all actors and all three monitoring
// ledgers; no timestamp ordering assumption and no actor IDs leave this seam.
function parseModeFenceQuery(v) {
  return strict(v, [
    "source",
    "activationId",
    "writeEpoch",
    "revision",
    "seriesId",
    "tvdbId",
  ]) &&
    source(v.source) &&
    uuid(v.activationId) &&
    uuid(v.writeEpoch) &&
    correctDigest(v.revision) &&
    number(v.seriesId) &&
    number(v.tvdbId)
    ? Object.freeze({ ...v })
    : null;
}
function modeDecisionFence(
  db,
  i,
  { priorOperationId = null, currentOperationId = null } = {},
) {
  const digest = createHash("sha256").update(
    JSON.stringify([
      "sonarr-mode-decision-fence-v1",
      i.source,
      i.seriesId,
      i.tvdbId,
    ]),
  );
  const rows = db
    .prepare(
      `
    SELECT 'episode' AS ledger,id,state FROM arr_episode_monitoring_intents
      WHERE instance_id=? AND (tvdb_id=? OR series_id=?) AND (? IS NULL OR id<>?) AND (? IS NULL OR id<>?)
    UNION ALL
    SELECT 'series',id,state FROM arr_series_policy_intents
      WHERE instance_id=? AND (tvdb_id=? OR series_id=?)
    UNION ALL
    SELECT 'season',id,state FROM arr_season_policy_intents
      WHERE instance_id=? AND (tvdb_id=? OR series_id=?)
    ORDER BY ledger,id
    LIMIT 10001`,
    )
    .iterate(
      i.source,
      i.tvdbId,
      i.seriesId,
      priorOperationId,
      priorOperationId,
      currentOperationId,
      currentOperationId,
      i.source,
      i.tvdbId,
      i.seriesId,
      i.source,
      i.tvdbId,
      i.seriesId,
    );
  let count = 0;
  for (const row of rows) {
    // Refuse to prepare on unresolved state, or an oversized audit history;
    // a truncated digest would make a later decision invisible.
    if (
      ++count > 10000 ||
      ["reserved", "dispatching", "reported", "outcome-unknown"].includes(
        row.state,
      )
    )
      return null;
    digest.update(JSON.stringify([row.ledger, row.id, row.state]));
  }
  return digest.digest("hex");
}
export function readEpisodeModeDecisionFenceUnderLease(
  file,
  actor,
  token,
  raw,
) {
  const i = parseModeFenceQuery(raw);
  const mode = productionNativeEpisodeModeContext(token);
  if (!i || !actorId(actor) || !(session(token) || mode?.stage === "review"))
    return denied;
  return read(file, (db) => {
    if (!current(db, actor, token, i, Date.now())) return denied;
    const digest = modeDecisionFence(db, i);
    return digest === null ? denied : { state: "mode-fence", digest };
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
  const nativeOAuth = nativeCredential(token);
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
          operation: "episode-monitoring",
          channel,
          now,
        })
      : null;
  if (!nativeOAuth && !isAdmin && !custom) return null;
  const base = `SELECT i.id,c.activation_id,c.version,c.address,c.base_url,c.api_key_envelope,c.activated_at_ms${grant ? ",a.write_epoch" : ""} FROM arr_instances i JOIN arr_instance_connections c ON c.instance_id=i.id JOIN arr_instance_grants g ON g.instance_id=i.id AND g.user_id=? ${grant ? "JOIN arr_episode_monitoring_grants a ON a.user_id=g.user_id AND a.instance_id=g.instance_id AND a.activation_id=c.activation_id" : ""} WHERE i.id=? AND i.kind='sonarr' AND c.version='4.0.20.3014' AND i.is_enabled=1 AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)`;
  const r = db.prepare(base).get(actor, instanceId);
  const binding =
    r && uuid(r.activation_id) && (!grant || uuid(r.write_epoch))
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
              ...(custom ? customNativeRevisionSuffix(custom) : []),
            ]),
          ),
        }
      : null;
  if (
    nativeOAuth &&
    (!binding ||
      !(
        isProductionNativeEpisodeModeAuthority(token)
          ? checkProductionNativeEpisodeModeAuthority
          : checkProductionNativeMonitoringAuthority
      )(token, db, { actor, source: instanceId, operation, ...binding }, now))
  )
    return null;
  return binding;
}
function current(db, actor, token, i, now) {
  const mode = productionNativeEpisodeModeContext(token);
  if (mode && (i.seriesId !== mode.seriesId || i.tvdbId !== mode.tvdbId))
    return false;
  const a = active(
    db,
    actor,
    token,
    i.source,
    now,
    true,
    true,
    mode ? "mcp" : i.channel,
  );
  return (
    a &&
    a.activationId === i.activationId &&
    a.writeEpoch === i.writeEpoch &&
    a.revision === i.revision
  );
}

const select = (db, id) =>
  db.prepare("SELECT * FROM arr_episode_monitoring_intents WHERE id=?").get(id);
const reversalOf = (db, id) =>
  db
    .prepare(
      "SELECT original_intent_id FROM arr_episode_monitoring_reversals WHERE undo_intent_id=?",
    )
    .get(id)?.original_intent_id ?? null;
const modeStepOf = (db, id) =>
  db.prepare("SELECT * FROM arr_episode_mode_steps WHERE intent_id=?").get(id);
function sameModeStep(db, id, expected) {
  const row = modeStepOf(db, id);
  if (!expected) return !row;
  return (
    !!row &&
    row.review_id === expected.reviewId &&
    row.step === expected.step &&
    row.decision_digest === expected.decisionDigest &&
    row.before_observation_digest === expected.beforeObservationDigest &&
    row.prior_intent_id === expected.priorOperationId
  );
}
function validModeStep(db, actor, token, p, excludeCurrent = false) {
  const m = p.modeStep,
    i = p.intent;
  if (!m) return true;
  if (!nativeEpisodeModePredecessorMatches(db, token, p)) return false;
  if (m.step === 2) {
    const prior = select(db, m.priorOperationId),
      step = modeStepOf(db, m.priorOperationId);
    if (
      !prior ||
      !step ||
      step.step !== 1 ||
      step.review_id !== m.reviewId ||
      step.decision_digest !== m.decisionDigest ||
      prior.state !== "change-observed" ||
      prior.operation !== "remove-only" ||
      prior.creator_id !== actor ||
      prior.instance_id !== i.source ||
      prior.activation_id !== i.activationId ||
      prior.write_epoch !== i.writeEpoch ||
      prior.revision !== i.revision ||
      prior.channel !== i.channel ||
      prior.series_id !== i.seriesId ||
      prior.tvdb_id !== i.tvdbId ||
      prior.expected_observation_digest !== m.beforeObservationDigest
    )
      return false;
  }
  return (
    modeDecisionFence(db, i, {
      priorOperationId: m.priorOperationId,
      currentOperationId: excludeCurrent ? i.operationId : null,
    }) === m.decisionDigest
  );
}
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
    r.series_id === i.seriesId &&
    r.tvdb_id === i.tvdbId &&
    r.operation === i.operation &&
    r.include_specials === Number(i.includeSpecials) &&
    r.targets_json === JSON.stringify(i.targets) &&
    r.evidence_digest === i.evidenceDigest &&
    r.expected_observation_digest === p.expectedObservationDigest &&
    r.changed_ids_json === JSON.stringify(p.changedIds) &&
    reversalOf(db, r.id) === (p.undo?.originalOperationId ?? null) &&
    sameModeStep(db, r.id, p.modeStep) &&
    (!p.undo ||
      select(db, p.undo.originalOperationId)?.expected_observation_digest ===
        p.undo.currentObservationDigest)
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
const undoWindowMs = 30 * 86400000;
function undoCandidate(db, actor, token, q, now, exclude = null) {
  const nativeOAuth = nativeCredential(token);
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
    isProductionNativeEpisodeModeAuthority(token) ||
    hasNativeEpisodeModeAttribution(db, r) ||
    (nativeOAuth && !matchesLedgerCredential(db, token, r)) ||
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
        "SELECT 1 FROM arr_episode_monitoring_intents WHERE instance_id=? AND (tvdb_id=? OR series_id=?) AND created_at_ms>=? AND id<>? AND (? IS NULL OR id<>?) LIMIT 1",
      )
      .get(
        q.source,
        r.tvdb_id,
        r.series_id,
        r.created_at_ms,
        r.id,
        exclude,
        exclude,
      ) ||
    db
      .prepare(
        "SELECT 1 FROM arr_series_policy_intents WHERE instance_id=? AND (tvdb_id=? OR series_id=?) AND created_at_ms>=? LIMIT 1",
      )
      .get(q.source, r.tvdb_id, r.series_id, r.created_at_ms) ||
    db
      .prepare(
        "SELECT 1 FROM arr_season_policy_intents WHERE instance_id=? AND (tvdb_id=? OR series_id=?) AND created_at_ms>=? LIMIT 1",
      )
      .get(q.source, r.tvdb_id, r.series_id, r.created_at_ms)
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
  if (
    !r ||
    r.series_id !== p.intent.seriesId ||
    r.tvdb_id !== p.intent.tvdbId ||
    r.operation === p.intent.operation ||
    r.expected_observation_digest !== p.undo.currentObservationDigest ||
    r.changed_ids_json !== JSON.stringify(p.changedIds)
  )
    return false;
  const changed = JSON.parse(r.changed_ids_json);
  const oldTargets = JSON.parse(r.targets_json).filter((t) =>
    changed.includes(t.id),
  );
  // Reverse exactly those positions actually changed by the original action.
  return JSON.stringify(oldTargets) === JSON.stringify(p.intent.targets);
}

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
  if (
    !p ||
    !nativePlanAllowed(token, p) ||
    !actorId(actor) ||
    !credential(token)
  )
    return denied;
  const i = p.intent;
  return transact(file, (db) => {
    const now = Date.now();
    if (!current(db, actor, token, i, now)) return denied;
    const previous = select(db, i.operationId);
    if (previous)
      return owned(db, previous, actor, p) &&
        matchesLedgerCredential(db, token, previous)
        ? { state: "replayed", receipt: receipt(previous) }
        : denied;
    if (
      !validUndo(db, actor, token, p, now) ||
      !validModeStep(db, actor, token, p)
    )
      return denied;
    if (
      p.modeStep &&
      db
        .prepare(
          "SELECT 1 FROM arr_episode_mode_steps WHERE review_id=? AND step=?",
        )
        .get(p.modeStep.reviewId, p.modeStep.step)
    )
      return denied;
    if (
      db
        .prepare(
          "SELECT 1 FROM arr_episode_monitoring_intents WHERE instance_id=? AND (tvdb_id=? OR series_id=?) AND state IN ('reserved','dispatching','reported','outcome-unknown')",
        )
        .get(i.source, i.tvdbId, i.seriesId) ||
      db
        .prepare(
          "SELECT 1 FROM arr_series_policy_intents WHERE instance_id=? AND (tvdb_id=? OR series_id=?) AND state IN ('reserved','dispatching','reported','outcome-unknown')",
        )
        .get(i.source, i.tvdbId, i.seriesId) ||
      db
        .prepare(
          "SELECT 1 FROM arr_season_policy_intents WHERE instance_id=? AND (tvdb_id=? OR series_id=?) AND state IN ('reserved','dispatching','reported','outcome-unknown')",
        )
        .get(i.source, i.tvdbId, i.seriesId)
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
      db.prepare(
        "INSERT INTO arr_episode_monitoring_reversals VALUES (?,?)",
      ).run(i.operationId, p.undo.originalOperationId);
    if (p.modeStep) {
      const m = p.modeStep;
      db.prepare("INSERT INTO arr_episode_mode_steps VALUES(?,?,?,?,?,?)").run(
        i.operationId,
        m.reviewId,
        m.step,
        m.decisionDigest,
        m.beforeObservationDigest,
        m.priorOperationId,
      );
    }
    if (
      isProductionNativeEpisodeModeAuthority(token) &&
      !attachNativeEpisodeModeLedgerCredential(
        db,
        token,
        select(db, i.operationId),
        now,
      )
    )
      throw new Error("NATIVE_EPISODE_MODE_ATTRIBUTION_UNAVAILABLE");
    return { state: "reserved", receipt: receipt(select(db, i.operationId)) };
  });
}
export function claimEpisodeMonitoringUnderLease(file, actor, token, value) {
  const p = parsePlan(value);
  if (
    !p ||
    !nativePlanAllowed(token, p) ||
    !actorId(actor) ||
    !credential(token)
  )
    return denied;
  const i = p.intent;
  return transact(file, (db) => {
    const now = Date.now(),
      r = select(db, i.operationId);
    if (
      !owned(db, r, actor, p) ||
      !matchesLedgerCredential(db, token, r) ||
      r.state !== "reserved" ||
      !current(db, actor, token, i, now) ||
      !validModeStep(db, actor, token, p, true)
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
  if (
    !p ||
    !nativePlanAllowed(token, p) ||
    !actorId(actor) ||
    !credential(token) ||
    !uuid(claim)
  )
    return denied;
  const i = p.intent;
  return transact(file, (db) => {
    const now = Date.now(),
      r = select(db, i.operationId);
    if (
      !owned(db, r, actor, p) ||
      !matchesLedgerCredential(db, token, r) ||
      r.state !== "dispatching" ||
      r.claim_digest !== hash(claim) ||
      r.dispatched_at_ms !== null ||
      !current(db, actor, token, i, now) ||
      !validUndo(db, actor, token, p, now) ||
      !validModeStep(db, actor, token, p, true)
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
    !nativePlanAllowed(token, p) ||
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
      !matchesLedgerCredential(db, token, r) ||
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
  if (!actorId(actor) || !credential(token) || !uuid(operationId))
    return denied;
  return read(file, (db) => {
    const now = Date.now(),
      r = select(db, operationId);
    if (r?.creator_id !== actor) return denied;
    if (nativeCredential(token)) {
      const a = active(db, actor, token, r.instance_id, now, true, true, "mcp");
      return a &&
        a.activationId === r.activation_id &&
        a.writeEpoch === r.write_epoch &&
        a.revision === r.revision &&
        matchesLedgerCredential(db, token, r)
        ? { state: "observed", receipt: receipt(r) }
        : denied;
    }
    if (
      !admin(db, actor, token, now) &&
      !readCustomNativeReceiptAuthority(db, {
        actorId: actor,
        sessionDigest: token,
        sourceId: r.instance_id,
        operation: "episode-monitoring",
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
export function readEpisodeMonitoringHistoryUnderLease(
  file,
  actor,
  token,
  raw,
) {
  const q = parseHistory(raw);
  if (!actorId(actor) || !session(token) || !q) return denied;
  return read(file, (db) => {
    if (!active(db, actor, token, q.source, Date.now(), false, false))
      return denied;
    const rows =
      q.before === null
        ? db
            .prepare(
              "SELECT * FROM arr_episode_monitoring_intents WHERE creator_id=? AND instance_id=? ORDER BY created_at_ms DESC,id DESC LIMIT ?",
            )
            .all(actor, q.source, q.limit + 1)
        : db
            .prepare(
              "SELECT * FROM arr_episode_monitoring_intents WHERE creator_id=? AND instance_id=? AND (created_at_ms<? OR (created_at_ms=? AND id<?)) ORDER BY created_at_ms DESC,id DESC LIMIT ?",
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
        channel: r.channel,
        receipt: receipt(r),
        undoOf: reversalOf(db, r.id),
        events: db
          .prepare(
            "SELECT observed_at_ms AS observedAtMs,state,reason FROM arr_episode_monitoring_events WHERE intent_id=? ORDER BY id LIMIT 8",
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
export function readEpisodeMonitoringUndoUnderLease(file, actor, token, q) {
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
  const nativeOAuth = nativeCredential(token);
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
    (!hasNativeEpisodeModeAttribution(db, r) ||
      isProductionNativeEpisodeModeAuthority(token)) &&
    (!nativeOAuth ||
      (a.writeEpoch === r.write_epoch &&
        matchesLedgerCredential(db, token, r))) &&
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
      "UPDATE arr_episode_monitoring_intents SET state='change-observed',reason='change-observed',updated_at_ms=? WHERE id=?",
    ).run(Math.max(now, r.updated_at_ms), r.id);
    return { state: "recorded", receipt: receipt(select(db, r.id)) };
  });
}

/** Capture and validate a request before handing it to the startup-lease
 * queue. Never let a mutable caller object change the admitted operation. */
export function captureEpisodeMonitoringRequest(actor, action, raw, token) {
  const nativeOAuth = nativeCredential(token);
  const mode = productionNativeEpisodeModeContext(token);
  if (
    mode &&
    !{
      review: ["mode-fence"],
      child: [
        "reserve",
        "claim",
        "admit",
        "settle",
        "read",
        "reconcile-check",
        "reconcile",
      ],
      receipt: ["read", "reconcile-check", "reconcile"],
    }[mode.stage].includes(action)
  )
    return null;
  if (
    !actorId(actor) ||
    !credential(token) ||
    (nativeOAuth &&
      !mode &&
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
      if (!value || !nativePlanAllowed(token, value)) return null;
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
        !nativePlanAllowed(token, plan) ||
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
    case "mode-fence":
      value = parseModeFenceQuery(raw);
      if (!value) return null;
      break;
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
export function runEpisodeMonitoringLedgerUnderLease(
  file,
  { actor, action, value, token },
) {
  switch (action) {
    case "access":
      return readEpisodeMonitoringAccessUnderLease(file, actor, token, value);
    case "mode-fence":
      return readEpisodeModeDecisionFenceUnderLease(file, actor, token, value);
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
    case "history":
      return readEpisodeMonitoringHistoryUnderLease(file, actor, token, value);
    case "undo-check":
      return readEpisodeMonitoringUndoUnderLease(file, actor, token, value);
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
