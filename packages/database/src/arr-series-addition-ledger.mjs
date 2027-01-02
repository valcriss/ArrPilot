import {
  checkProductionNativeAdditionAuthority,
  isProductionNativeAdditionAuthority,
} from "./production-oauth-read-grant.mjs";
import {
  attachNativeAdditionLedgerCredential,
  matchesNativeAdditionLedgerCredential,
} from "./native-addition-ledger-credential.mjs";
import {
  readCustomNativeWriteAuthority,
  readCustomNativeReceiptAuthority,
  customNativeRevisionSuffix,
} from "./custom-native-authority.mjs";
import { readLiveSessionAssurance } from "./mfa-policy-store.mjs";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";
import { recordAccountSecurityNotification } from "./local-account-security-events.js";
// Draft internal repository; caller must own startup lease, authenticate exact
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
const operation = "series-addition";
const credential = (v) => session(v) || isProductionNativeAdditionAuthority(v);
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
    "tvdbId",
    "selection",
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
    !number(v.tvdbId) ||
    !correctDigest(v.evidenceDigest)
  )
    return null;
  const s = v.selection;
  if (
    !strict(s, [
      "profileId",
      "folderId",
      "tagIds",
      "seriesType",
      "seasonFolder",
      "mode",
      "seasonSelection",
      "includeSpecials",
      "futureSeasons",
    ]) ||
    ![s.profileId, s.folderId].every(number) ||
    !Array.isArray(s.tagIds) ||
    s.tagIds.length > 30 ||
    !s.tagIds.every(number) ||
    new Set(s.tagIds).size !== s.tagIds.length ||
    !["standard", "anime", "daily"].includes(s.seriesType) ||
    typeof s.seasonFolder !== "boolean" ||
    s.mode !== "unmonitored" ||
    !strict(s.seasonSelection, ["kind"]) ||
    s.seasonSelection.kind !== "none" ||
    s.includeSpecials !== false ||
    s.futureSeasons !== false
  )
    return null;
  return Object.freeze({
    ...v,
    selection: Object.freeze({
      ...s,
      tagIds: Object.freeze([...s.tagIds].sort((a, b) => a - b)),
      seasonSelection: Object.freeze({ kind: "none" }),
    }),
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
      throw Error("SERIES_ADDITION_WAL_REQUIRED");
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
  const nativeOAuth = isProductionNativeAdditionAuthority(token);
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
          operation: "series-addition",
          channel,
          now,
        })
      : null;
  if (!nativeOAuth && !isAdmin && !custom) return null;
  const base = `SELECT i.id,c.activation_id,c.version,c.address,c.base_url,c.api_key_envelope,c.activated_at_ms${grant ? ",a.write_epoch" : ""} FROM arr_instances i JOIN arr_instance_connections c ON c.instance_id=i.id JOIN arr_instance_grants g ON g.instance_id=i.id AND g.user_id=? ${grant ? "JOIN arr_series_addition_grants a ON a.user_id=g.user_id AND a.instance_id=g.instance_id AND a.activation_id=c.activation_id" : ""} WHERE i.id=? AND i.kind='sonarr' AND c.version='4.0.20.3014' AND i.is_enabled=1 AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)`;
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
      !checkProductionNativeAdditionAuthority(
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
  db.prepare("SELECT * FROM arr_series_addition_intents WHERE id=?").get(id);
const owned = (r, actor, i) =>
  r &&
  r.creator_id === actor &&
  r.instance_id === i.source &&
  r.activation_id === i.activationId &&
  r.write_epoch === i.writeEpoch &&
  r.channel === i.channel &&
  r.tvdb_id === i.tvdbId &&
  r.profile_id === i.selection.profileId &&
  r.folder_id === i.selection.folderId &&
  r.tags_json === JSON.stringify(i.selection.tagIds) &&
  r.series_type === i.selection.seriesType &&
  r.season_folder === Number(i.selection.seasonFolder) &&
  r.revision === i.revision &&
  r.addition_mode === i.selection.mode &&
  r.evidence_digest === i.evidenceDigest;
const receipt = (r) => ({
  operationId: r.id,
  source: r.instance_id,
  tvdbId: r.tvdb_id,
  state: r.state,
  reason: r.reason,
  nativeSeriesId: r.native_series_id,
  createdAtMs: r.created_at_ms,
  updatedAtMs: r.updated_at_ms,
  monitoring:
    r.state === "accepted" ? "series-reported-unmonitored" : "not-verified",
  episodes: "not-verified",
  searchRequested: false,
  download: "not-verified",
});
const denied = { state: "denied" };
/** Only invoked after a fresh explicit administrator grant review. Existing
 * grants never get a new epoch automatically. */
export function readSeriesAdditionAccessUnderLease(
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
        "SELECT activation_id,write_epoch FROM arr_series_addition_grants WHERE user_id=? AND instance_id=?",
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
export function approveSeriesAdditionGrantUnderLease(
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
          "SELECT 1 FROM arr_series_addition_grants WHERE user_id=? AND instance_id=?",
        )
        .get(actor, instanceId)
    )
      return denied;
    const epoch = randomUUID();
    db.prepare("INSERT INTO arr_series_addition_grants VALUES(?,?,?,?,?)").run(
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
export function revokeSeriesAdditionGrantUnderLease(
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
        "DELETE FROM arr_series_addition_grants WHERE user_id=? AND instance_id=? AND activation_id=? AND write_epoch=?",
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
/** Caller must only reserve an explicitly confirmed review/evidence digest.
 * Replay reports prior receipt; it never creates another claim or dispatch. */
export function reserveSeriesAdditionUnderLease(file, actor, token, value) {
  const i = parseIntent(value);
  if (!i || !actorId(actor) || !credential(token)) return denied;
  return transact(file, (db) => {
    const now = Date.now();
    if (!current(db, actor, token, i, now)) return denied;
    const previous = select(db, i.operationId);
    if (previous)
      return owned(previous, actor, i) &&
        matchesNativeAdditionLedgerCredential(db, token, previous, operation)
        ? { state: "replayed", receipt: receipt(previous) }
        : denied;
    const duplicate = db
      .prepare(
        "SELECT 1 FROM arr_series_addition_intents WHERE instance_id=? AND tvdb_id=? AND state IN ('reserved','dispatching','accepted','outcome-unknown','registration-observed')",
      )
      .get(i.source, i.tvdbId);
    if (duplicate) return { state: "conflict" };
    db.prepare(
      `INSERT INTO arr_series_addition_intents(id,creator_id,instance_id,activation_id,write_epoch,channel,tvdb_id,profile_id,folder_id,tags_json,series_type,season_folder,revision,addition_mode,evidence_digest,state,reason,created_at_ms,updated_at_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'reserved','confirmed',?,?)`,
    ).run(
      i.operationId,
      actor,
      i.source,
      i.activationId,
      i.writeEpoch,
      i.channel,
      i.tvdbId,
      i.selection.profileId,
      i.selection.folderId,
      JSON.stringify(i.selection.tagIds),
      i.selection.seriesType,
      Number(i.selection.seasonFolder),
      i.revision,
      i.selection.mode,
      i.evidenceDigest,
      now,
      now,
    );
    if (isProductionNativeAdditionAuthority(token)) {
      const bound = active(
        db,
        actor,
        token,
        i.source,
        now,
        true,
        true,
        i.channel,
      );
      if (
        !bound ||
        !attachNativeAdditionLedgerCredential(
          db,
          token,
          select(db, i.operationId),
          operation,
          now,
          bound.revision,
        )
      )
        throw new Error("NATIVE_ADDITION_ATTRIBUTION_UNAVAILABLE");
    }
    return { state: "reserved", receipt: receipt(select(db, i.operationId)) };
  });
}
export function claimSeriesAdditionUnderLease(file, actor, token, value) {
  const i = parseIntent(value);
  if (!i || !actorId(actor) || !credential(token)) return denied;
  return transact(file, (db) => {
    const now = Date.now(),
      r = select(db, i.operationId);
    if (
      !owned(r, actor, i) ||
      !matchesNativeAdditionLedgerCredential(db, token, r, operation) ||
      !current(db, actor, token, i, now) ||
      r.state !== "reserved"
    )
      return denied;
    const claim = randomUUID();
    const update = db
      .prepare(
        "UPDATE arr_series_addition_intents SET state='dispatching',reason='claimed',claim_digest=?,updated_at_ms=? WHERE id=? AND state='reserved'",
      )
      .run(hash(claim), Math.max(now, r.updated_at_ms), i.operationId);
    if (update.changes !== 1) return denied;
    return {
      state: "claimed",
      claimId: claim,
      receipt: receipt(select(db, i.operationId)),
    };
  });
}
/** Recheck grant and exact intent under WAL transaction; one admission only. */
export function admitSeriesAdditionUnderLease(
  file,
  actor,
  token,
  value,
  claim,
) {
  const i = parseIntent(value);
  if (!i || !actorId(actor) || !credential(token) || !uuid(claim))
    return denied;
  return transact(file, (db) => {
    const now = Date.now(),
      r = select(db, i.operationId);
    if (
      !owned(r, actor, i) ||
      !matchesNativeAdditionLedgerCredential(db, token, r, operation) ||
      !current(db, actor, token, i, now) ||
      r.state !== "dispatching" ||
      r.claim_digest !== hash(claim) ||
      r.dispatched_at_ms !== null
    )
      return denied;
    const at = Math.max(now, r.updated_at_ms);
    const update = db
      .prepare(
        "UPDATE arr_series_addition_intents SET reason='dispatch-admitted',dispatched_at_ms=?,updated_at_ms=? WHERE id=? AND state='dispatching' AND dispatched_at_ms IS NULL",
      )
      .run(at, at, i.operationId);
    return update.changes === 1 ? { state: "admitted" } : denied;
  });
}
/** Only the owner of the recorded claim may settle. After grant withdrawal or
 * ambiguous transport never report accepted. A native ID is accepted only from
 * the separately qualified transport's exact 201 response. */
export function settleSeriesAdditionUnderLease(
  file,
  actor,
  token,
  value,
  claim,
  outcome,
) {
  const i = parseIntent(value);
  if (
    !i ||
    !actorId(actor) ||
    !credential(token) ||
    !uuid(claim) ||
    !strict(outcome, ["state", "nativeSeriesId"]) ||
    !["accepted", "unknown", "refused"].includes(outcome.state) ||
    (outcome.state === "accepted"
      ? !number(outcome.nativeSeriesId)
      : outcome.nativeSeriesId !== null)
  )
    return denied;
  return transact(file, (db) => {
    const now = Date.now(),
      r = select(db, i.operationId);
    if (
      !owned(r, actor, i) ||
      !matchesNativeAdditionLedgerCredential(db, token, r, operation) ||
      r.state !== "dispatching" ||
      r.claim_digest !== hash(claim)
    )
      return denied;
    const accepted =
      outcome.state === "accepted" &&
      r.dispatched_at_ms !== null &&
      current(db, actor, token, i, now);
    const refused = outcome.state === "refused" && r.dispatched_at_ms === null;
    const state = accepted
        ? "accepted"
        : refused
          ? "refused"
          : "outcome-unknown",
      reason = accepted
        ? "native-accepted"
        : refused
          ? "preflight-refused"
          : "transport-unknown";
    db.prepare(
      "UPDATE arr_series_addition_intents SET state=?,reason=?,claim_digest=NULL,native_series_id=?,updated_at_ms=? WHERE id=?",
    ).run(
      state,
      reason,
      accepted ? outcome.nativeSeriesId : null,
      Math.max(now, r.updated_at_ms),
      i.operationId,
    );
    return { state: "recorded", receipt: receipt(select(db, i.operationId)) };
  });
}
/** Startup/recovery only, before serving clients. Never replays a reserved or
 * dispatching intent after a process interruption. */
export function quarantineSeriesAdditionsUnderLease(file, restored = false) {
  const check = new DatabaseSync(file, {
    readOnly: true,
    allowExtension: false,
  });
  let required;
  try {
    check.exec("PRAGMA trusted_schema=OFF; BEGIN");
    required =
      !!check
        .prepare(
          "SELECT 1 FROM arr_series_addition_intents WHERE state IN ('reserved','dispatching') LIMIT 1",
        )
        .get() ||
      (restored &&
        !!check
          .prepare("SELECT 1 FROM arr_series_addition_grants LIMIT 1")
          .get());
  } finally {
    check.close();
  }
  if (!required) return 0;
  return transact(file, (db) => {
    const now = Date.now(),
      reason = restored ? "restored-uncertain" : "restart-uncertain";
    const r = db
      .prepare(
        "UPDATE arr_series_addition_intents SET state='outcome-unknown',reason=?,claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE state IN ('reserved','dispatching')",
      )
      .run(reason, now);
    if (restored) db.exec("DELETE FROM arr_series_addition_grants");
    return r.changes;
  });
}

/** Only owner-owned history. Reading a receipt after revocation is not a
 * source read or a write grant and discloses no foreign owner's operation. */
export function readSeriesAdditionReceiptUnderLease(
  file,
  actor,
  token,
  operationId,
) {
  if (!actorId(actor) || !credential(token) || !uuid(operationId))
    return denied;
  const db = new DatabaseSync(file, {
    readOnly: true,
    allowExtension: false,
    timeout: 500,
  });
  try {
    db.exec("PRAGMA trusted_schema=OFF; BEGIN");
    const now = Date.now(),
      r = select(db, operationId);
    if (r?.creator_id !== actor) return denied;
    if (isProductionNativeAdditionAuthority(token)) {
      const a = active(db, actor, token, r.instance_id, now, true, true, "mcp");
      return a &&
        a.activationId === r.activation_id &&
        a.writeEpoch === r.write_epoch &&
        matchesNativeAdditionLedgerCredential(db, token, r, operation)
        ? { state: "observed", receipt: receipt(r) }
        : denied;
    }
    if (
      !admin(db, actor, token, now) &&
      !readCustomNativeReceiptAuthority(db, {
        actorId: actor,
        sessionDigest: token,
        sourceId: r.instance_id,
        operation: "series-addition",
        channel: r.channel,
        expectedActivation: r.activation_id,
        now,
      })
    )
      return denied;
    return { state: "observed", receipt: receipt(r) };
  } finally {
    db.close();
  }
}
/** Internal positive eligibility before a read-only reconciliation GET.
 * The original activation must remain current; do not require a write grant.
 * No external caller receives the revision or activation identifier. */
export function readSeriesAdditionReconciliationBindingUnderLease(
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
  const db = new DatabaseSync(file, {
    readOnly: true,
    allowExtension: false,
    timeout: 500,
  });
  try {
    db.exec("PRAGMA trusted_schema=OFF; BEGIN");
    const r = select(db, q.operationId);
    const nativeOAuth = isProductionNativeAdditionAuthority(token);
    // Only the original Web owner's receipt may admit a custom read.
    const a = active(
      db,
      actor,
      token,
      q.source,
      Date.now(),
      nativeOAuth,
      nativeOAuth,
      r?.channel,
    );
    if (
      !a ||
      !r ||
      r.creator_id !== actor ||
      r.instance_id !== q.source ||
      r.activation_id !== a.activationId ||
      (nativeOAuth &&
        (a.writeEpoch !== r.write_epoch ||
          !matchesNativeAdditionLedgerCredential(db, token, r, operation))) ||
      r.state !== "outcome-unknown"
    )
      return denied;
    return {
      state: "reconcile-ready",
      tvdbId: r.tvdb_id,
      activationId: a.activationId,
      revision: a.revision,
    };
  } finally {
    db.close();
  }
}
/** An exact native registration observed under the original active binding
 * may reconcile an unknown receipt. It is not proof of causal attribution,
 * command execution, search or download, and never enables a retry. */
export function reconcileSeriesAdditionUnderLease(file, actor, token, q) {
  if (
    !actorId(actor) ||
    !credential(token) ||
    !strict(q, [
      "source",
      "operationId",
      "tvdbId",
      "nativeSeriesId",
      "observedAtMs",
      "revision",
    ]) ||
    !source(q.source) ||
    !uuid(q.operationId) ||
    !number(q.tvdbId) ||
    !number(q.nativeSeriesId) ||
    !correctDigest(q.revision) ||
    !Number.isSafeInteger(q.observedAtMs)
  )
    return denied;
  return transact(file, (db) => {
    const now = Date.now(),
      nativeOAuth = isProductionNativeAdditionAuthority(token),
      r = select(db, q.operationId),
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
    if (
      !a ||
      !r ||
      r.creator_id !== actor ||
      r.instance_id !== q.source ||
      r.activation_id !== a.activationId ||
      (nativeOAuth &&
        (a.writeEpoch !== r.write_epoch ||
          !matchesNativeAdditionLedgerCredential(db, token, r, operation))) ||
      q.revision !== a.revision ||
      r.tvdb_id !== q.tvdbId ||
      q.observedAtMs > now ||
      now - q.observedAtMs > 60000 ||
      q.observedAtMs < r.updated_at_ms
    )
      return denied;
    if (r.state === "registration-observed")
      return r.native_series_id === q.nativeSeriesId
        ? { state: "replayed", receipt: receipt(r) }
        : denied;
    if (r.state !== "outcome-unknown") return denied;
    db.prepare(
      "UPDATE arr_series_addition_intents SET state='registration-observed',reason='registration-observed',native_series_id=?,updated_at_ms=? WHERE id=? AND state='outcome-unknown'",
    ).run(q.nativeSeriesId, Math.max(now, r.updated_at_ms), r.id);
    return { state: "recorded", receipt: receipt(select(db, r.id)) };
  });
}
/** Snapshot the internal command before asynchronous startup-lease work. The
 * caller authenticates exact approval and origin; no raw request or transport. */
export function captureSeriesAdditionRequest(actor, action, raw, token) {
  const nativeOAuth = isProductionNativeAdditionAuthority(token);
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
        "reconcile-check",
        "reconcile",
      ].includes(action))
  )
    return null;
  if (action === "read") {
    if (!strict(raw, ["operationId"]) || !uuid(raw.operationId)) return null;
    return {
      actor,
      action,
      token: nativeOAuth ? token : new Uint8Array(token),
      operationId: raw.operationId,
    };
  }
  if (action === "reconcile-check") {
    if (
      !strict(raw, ["source", "operationId"]) ||
      !source(raw.source) ||
      !uuid(raw.operationId)
    )
      return null;
    return {
      actor,
      action,
      token: nativeOAuth ? token : new Uint8Array(token),
      evidence: { ...raw },
    };
  }
  if (action === "reconcile") {
    if (
      !strict(raw, [
        "source",
        "operationId",
        "tvdbId",
        "nativeSeriesId",
        "observedAtMs",
        "revision",
      ]) ||
      !source(raw.source) ||
      !uuid(raw.operationId) ||
      !number(raw.tvdbId) ||
      !number(raw.nativeSeriesId) ||
      !correctDigest(raw.revision) ||
      !Number.isSafeInteger(raw.observedAtMs)
    )
      return null;
    return {
      actor,
      action,
      token: nativeOAuth ? token : new Uint8Array(token),
      evidence: { ...raw },
    };
  }
  if (action === "access") {
    if (!strict(raw, ["source"]) || !source(raw.source)) return null;
    return {
      actor,
      action,
      token: nativeOAuth ? token : new Uint8Array(token),
      source: raw.source,
    };
  }
  if (action === "grant" || action === "revoke") {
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
    return {
      actor,
      action,
      token: nativeOAuth ? token : new Uint8Array(token),
      source: raw.source,
      activationId: raw.activationId,
      revision: raw.revision,
      expectedEpoch: raw.expectedEpoch,
    };
  }
  if (action === "reserve" || action === "claim") {
    const intent = parseIntent(raw);
    return intent
      ? {
          actor,
          action,
          token: nativeOAuth ? token : new Uint8Array(token),
          intent,
        }
      : null;
  }
  if (action === "admit" || action === "settle") {
    if (
      !strict(
        raw,
        action === "admit"
          ? ["intent", "claimId"]
          : ["intent", "claimId", "outcome"],
      ) ||
      !uuid(raw.claimId)
    )
      return null;
    const intent = parseIntent(raw.intent);
    if (!intent) return null;
    const outcome = raw.outcome;
    if (
      action === "settle" &&
      (!strict(outcome, ["state", "nativeSeriesId"]) ||
        !["accepted", "unknown", "refused"].includes(outcome.state) ||
        (outcome.state === "accepted"
          ? !number(outcome.nativeSeriesId)
          : outcome.nativeSeriesId !== null))
    )
      return null;
    return {
      actor,
      action,
      token: nativeOAuth ? token : new Uint8Array(token),
      intent,
      claimId: raw.claimId,
      ...(action === "settle"
        ? {
            outcome: {
              state: outcome.state,
              nativeSeriesId: outcome.nativeSeriesId,
            },
          }
        : {}),
    };
  }
  return null;
}
export function runSeriesAdditionLedgerUnderLease(file, request) {
  const {
    actor,
    action,
    token,
    source,
    activationId,
    revision,
    expectedEpoch,
    intent,
    claimId,
    outcome,
    operationId,
    evidence,
  } = request;
  switch (action) {
    case "read":
      return readSeriesAdditionReceiptUnderLease(
        file,
        actor,
        token,
        operationId,
      );
    case "reconcile-check":
      return readSeriesAdditionReconciliationBindingUnderLease(
        file,
        actor,
        token,
        evidence,
      );
    case "reconcile":
      return reconcileSeriesAdditionUnderLease(file, actor, token, evidence);
    case "access":
      return readSeriesAdditionAccessUnderLease(file, actor, token, source);
    case "grant":
      return approveSeriesAdditionGrantUnderLease(
        file,
        actor,
        token,
        source,
        activationId,
        revision,
        expectedEpoch,
      );
    case "revoke":
      return revokeSeriesAdditionGrantUnderLease(
        file,
        actor,
        token,
        source,
        activationId,
        revision,
        expectedEpoch,
      );
    case "reserve":
      return reserveSeriesAdditionUnderLease(file, actor, token, intent);
    case "claim":
      return claimSeriesAdditionUnderLease(file, actor, token, intent);
    case "admit":
      return admitSeriesAdditionUnderLease(file, actor, token, intent, claimId);
    case "settle":
      return settleSeriesAdditionUnderLease(
        file,
        actor,
        token,
        intent,
        claimId,
        outcome,
      );
    default:
      return denied;
  }
}
