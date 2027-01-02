import {
  checkProductionNativeCommandAuthority,
  checkProductionNativeReleaseGroupAuthority,
  productionNativeReleaseGroupBinding,
  isProductionNativeReleaseGroupAuthority,
  checkProductionNativeTargetedBatchAuthority,
  productionNativeTargetedBatchBinding,
  isProductionNativeTargetedBatchAuthority,
  productionNativeCommandBinding,
  isProductionNativeCommandAuthority,
} from "./production-oauth-read-grant.mjs";
import {
  attachNativeCommandLedgerCredential,
  matchesNativeCommandLedgerCredential,
} from "./native-command-ledger-credential.mjs";
import {
  attachNativeTargetedBatchLedgerCredential,
  matchesNativeTargetedBatchLedgerCredential,
  nativeTargetedBatchActionAllowed,
} from "./native-targeted-batch-ledger-credential.mjs";
import {
  attachNativeReleaseGroupLedgerCredential,
  matchesNativeReleaseGroupLedgerCredential,
  nativeReleaseGroupActionAllowed,
} from "./native-release-group-ledger-credential.mjs";
const isNativeLedgerCredential = (value) =>
  isProductionNativeCommandAuthority(value) ||
  isProductionNativeTargetedBatchAuthority(value) ||
  isProductionNativeReleaseGroupAuthority(value);
const nativeGroupActionAllowed = (value, q) =>
  isProductionNativeTargetedBatchAuthority(value)
    ? nativeTargetedBatchActionAllowed(value, q)
    : isProductionNativeReleaseGroupAuthority(value)
      ? nativeReleaseGroupActionAllowed(value, q)
      : true;
const matchesNativeLedgerCredential = (db, value, row) =>
  isProductionNativeTargetedBatchAuthority(value)
    ? matchesNativeTargetedBatchLedgerCredential(db, value, row)
    : isProductionNativeReleaseGroupAuthority(value)
      ? matchesNativeReleaseGroupLedgerCredential(db, value, row)
      : matchesNativeCommandLedgerCredential(db, value, row);
const attachNativeLedgerCredential = (db, value, row, now) =>
  isProductionNativeTargetedBatchAuthority(value)
    ? attachNativeTargetedBatchLedgerCredential(db, value, row, now)
    : isProductionNativeReleaseGroupAuthority(value)
      ? attachNativeReleaseGroupLedgerCredential(db, value, row, now)
      : attachNativeCommandLedgerCredential(db, value, row, now);
import { readCustomCommandAuthority } from "./custom-native-authority.mjs";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";

// This is an internal repository, not a command transport. The startup lease
// owner authenticates the subject and verifies channel/confirmation before
// invoking it. No URL, raw release, token, adapter, or network callback is accepted.
const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const validId = (v) => typeof v === "string" && idPattern.test(v);
const uuid = (v) => typeof v === "string" && uuidPattern.test(v);
const num = (v, min = 1, max = 2147483647) =>
  Number.isSafeInteger(v) && v >= min && v <= max;
const clock = () => {
  const value = Date.now();
  if (!num(value, 1, 8_640_000_000_000_000))
    throw Error("COMMAND_LEDGER_CLOCK");
  return value;
};
function shape(value, required, optional = []) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null) &&
    required.every((k) => Object.hasOwn(value, k)) &&
    Object.keys(value).every(
      (k) => required.includes(k) || optional.includes(k),
    )
  );
}
function targetOf(value) {
  if (
    shape(value, ["kind", "movieId", "tmdbId"]) &&
    value.kind === "film" &&
    num(value.movieId) &&
    num(value.tmdbId)
  )
    return { kind: "film", movieId: value.movieId, tmdbId: value.tmdbId };
  if (
    shape(value, [
      "kind",
      "seriesId",
      "episodeId",
      "seasonNumber",
      "episodeNumber",
    ]) &&
    value.kind === "episode" &&
    num(value.seriesId) &&
    num(value.episodeId) &&
    num(value.seasonNumber, 0, 9999) &&
    num(value.episodeNumber, 1, 9999)
  )
    return {
      kind: "episode",
      seriesId: value.seriesId,
      episodeId: value.episodeId,
      seasonNumber: value.seasonNumber,
      episodeNumber: value.episodeNumber,
    };
  return null;
}
const evidenceDigest = (v) =>
  typeof v === "string" && /^[0-9a-f]{64}$/u.test(v);
function evidenceOf(value) {
  if (
    !shape(value, ["activationId", "fingerprint"]) ||
    !uuid(value.activationId)
  )
    return null;
  const p = value.fingerprint;
  if (
    !shape(p, ["version", "generation", "scope"], ["reference", "torrent"]) ||
    p.version !== 1 ||
    !evidenceDigest(p.generation) ||
    !evidenceDigest(p.scope) ||
    (p.reference !== undefined && !evidenceDigest(p.reference)) ||
    (p.torrent !== undefined && !evidenceDigest(p.torrent)) ||
    (p.reference === undefined && p.torrent === undefined)
  )
    return null;
  return {
    activationId: value.activationId,
    fingerprint: {
      version: 1,
      generation: p.generation,
      scope: p.scope,
      ...(p.reference === undefined ? {} : { reference: p.reference }),
      ...(p.torrent === undefined ? {} : { torrent: p.torrent }),
    },
  };
}
function storedEvidence(db, id) {
  const row = db
    .prepare(
      "SELECT version,key_generation,scope_digest,reference_digest,torrent_digest FROM arr_release_grab_evidence WHERE command_id=?",
    )
    .get(id);
  return row
    ? {
        version: row.version,
        generation: row.key_generation,
        scope: row.scope_digest,
        ...(row.reference_digest === null
          ? {}
          : { reference: row.reference_digest }),
        ...(row.torrent_digest === null ? {} : { torrent: row.torrent_digest }),
      }
    : null;
}
/** Capture only normalized scalars before scheduling asynchronous lease work. */
export function parseCommandLedgerRequest(action, actor, value) {
  if (
    !validId(actor) ||
    !shape(
      value,
      ["sourceId"],
      [
        "operationId",
        "operation",
        "channel",
        "target",
        "claimId",
        "outcome",
        "nativeCommandId",
        "after",
        "summaryDays",
        "targets",
        "writeEpoch",
        "receiptUpdatedAtMs",
        "queuedAtMs",
        "observedAtMs",
        "terminalStatus",
        "batch",
        "batchRef",
        "releaseEvidence",
      ],
    ) ||
    !validId(value.sourceId)
  )
    return null;
  const sourceId = value.sourceId;
  if (action === "preflight") {
    if (
      !shape(value, ["sourceId", "targets"]) ||
      !Array.isArray(value.targets) ||
      value.targets.length < 1 ||
      value.targets.length > 25
    )
      return null;
    const targets = value.targets.map(targetOf);
    if (targets.some((target) => target === null)) return null;
    if (
      new Set(
        targets.map(
          (target) =>
            target.kind +
            ":" +
            (target.kind === "film" ? target.movieId : target.episodeId),
        ),
      ).size !== targets.length
    )
      return null;
    return { action, actor, sourceId, targets };
  }
  if (action === "list") {
    if (
      !shape(
        value,
        ["sourceId"],
        ["after", "operation", "summaryDays", "batchRef"],
      ) ||
      (value.operation !== undefined &&
        !["release-grab", "targeted-search"].includes(value.operation)) ||
      (value.summaryDays !== undefined &&
        ![7, 30, 90, 365, 730].includes(value.summaryDays)) ||
      (value.batchRef !== undefined &&
        (!uuid(value.batchRef) ||
          value.summaryDays !== undefined ||
          (value.operation !== undefined &&
            value.operation !== "targeted-search")))
    )
      return null;
    const after = value.after;
    if (
      after !== undefined &&
      (!shape(after, ["createdAtMs", "operationId"]) ||
        !num(after.createdAtMs, 1, 8_640_000_000_000_000) ||
        !uuid(after.operationId))
    )
      return null;
    return {
      action,
      actor,
      sourceId,
      ...(value.operation ? { operation: value.operation } : {}),
      ...(value.batchRef ? { batchRef: value.batchRef } : {}),
      ...(value.summaryDays !== undefined
        ? { summaryDays: value.summaryDays }
        : {}),
      ...(after
        ? {
            after: {
              createdAtMs: after.createdAtMs,
              operationId: after.operationId,
            },
          }
        : {}),
    };
  }
  if (!uuid(value.operationId)) return null;
  const common = { actor, sourceId, operationId: value.operationId };
  if (action === "reserve") {
    if (
      !shape(
        value,
        ["sourceId", "operationId", "operation", "channel", "target"],
        ["batch", "releaseEvidence"],
      ) ||
      (value.releaseEvidence !== undefined &&
        (value.operation !== "release-grab" ||
          !evidenceOf(value.releaseEvidence))) ||
      (value.batch !== undefined &&
        (!shape(value.batch, ["reference", "position", "size"]) ||
          !uuid(value.batch.reference) ||
          value.batch.reference === value.operationId ||
          !num(value.batch.size, 2, 25) ||
          !num(value.batch.position, 1, value.batch.size) ||
          value.operation !== "targeted-search")) ||
      !["release-grab", "targeted-search"].includes(value.operation) ||
      !["web", "mcp"].includes(value.channel)
    )
      return null;
    const target = targetOf(value.target);
    return target
      ? {
          action,
          ...common,
          operation: value.operation,
          channel: value.channel,
          target,
          ...(value.releaseEvidence === undefined
            ? {}
            : { releaseEvidence: evidenceOf(value.releaseEvidence) }),
          ...(value.batch
            ? {
                batch: {
                  reference: value.batch.reference,
                  position: value.batch.position,
                  size: value.batch.size,
                },
              }
            : {}),
        }
      : null;
  }
  if (["read", "read-release-evidence", "claim", "cancel"].includes(action)) {
    return shape(value, ["sourceId", "operationId"])
      ? { action, ...common }
      : null;
  }
  if (action === "reconcile-targeted") {
    if (
      !shape(value, [
        "sourceId",
        "operationId",
        "writeEpoch",
        "nativeCommandId",
        "receiptUpdatedAtMs",
        "queuedAtMs",
        "observedAtMs",
        "terminalStatus",
      ]) ||
      !uuid(value.writeEpoch) ||
      !num(value.nativeCommandId) ||
      ![value.receiptUpdatedAtMs, value.queuedAtMs, value.observedAtMs].every(
        (n) => num(n, 1, 8_640_000_000_000_000),
      ) ||
      !terminalNativeStatuses.includes(value.terminalStatus)
    )
      return null;
    return {
      action,
      ...common,
      writeEpoch: value.writeEpoch,
      nativeCommandId: value.nativeCommandId,
      receiptUpdatedAtMs: value.receiptUpdatedAtMs,
      queuedAtMs: value.queuedAtMs,
      observedAtMs: value.observedAtMs,
      terminalStatus: value.terminalStatus,
    };
  }
  if (action === "admit-dispatch")
    return shape(value, ["sourceId", "operationId", "claimId"]) &&
      uuid(value.claimId)
      ? { action, ...common, claimId: value.claimId }
      : null;
  if (action === "settle") {
    if (
      !shape(
        value,
        ["sourceId", "operationId", "claimId", "outcome"],
        ["nativeCommandId"],
      ) ||
      !uuid(value.claimId) ||
      !["accepted", "rejected", "outcome-unknown"].includes(value.outcome) ||
      (value.nativeCommandId !== undefined &&
        (value.outcome !== "accepted" || !num(value.nativeCommandId)))
    )
      return null;
    return {
      action,
      ...common,
      claimId: value.claimId,
      outcome: value.outcome,
      nativeCommandId: value.nativeCommandId ?? null,
    };
  }
  return null;
}
function dbWrite(file, work) {
  const uri = pathToFileURL(file);
  uri.searchParams.set("mode", "rw");
  const db = new DatabaseSync(uri.href, {
    allowExtension: false,
    timeout: 500,
  });
  try {
    db.exec("PRAGMA trusted_schema = OFF; PRAGMA foreign_keys = ON");
    if (
      !isSupportedWalEngine(
        db.prepare("SELECT sqlite_version() AS version").get()?.version,
      ) ||
      db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal"
    )
      throw Error("COMMAND_LEDGER_WAL");
    // Durable dispatch-intent must precede any transport attempt.
    db.exec("PRAGMA synchronous = FULL; BEGIN IMMEDIATE");
    const result = work(db);
    db.exec("COMMIT");
    return result;
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  } finally {
    db.close();
  }
}
function dbRead(file, work) {
  const db = new DatabaseSync(file, {
    readOnly: true,
    allowExtension: false,
    timeout: 500,
  });
  try {
    db.exec("PRAGMA trusted_schema = OFF; BEGIN");
    return work(db);
  } finally {
    db.close();
  }
}
function allowed(db, actor, sourceId, write) {
  const row = db
    .prepare(
      `SELECT source.kind, grant_row.level, role.key AS role, connection.activation_id AS activationId, t.write_epoch AS targetedEpoch, rg.write_epoch AS releaseGrabEpoch
      FROM user_accounts account
      JOIN roles role ON role.key=account.role_key AND role.is_builtin=1
      JOIN arr_instance_grants grant_row ON grant_row.user_id=account.id
      JOIN arr_instances source ON source.id=grant_row.instance_id
      LEFT JOIN arr_instance_connections connection ON connection.instance_id=source.id
      LEFT JOIN arr_targeted_search_grants t ON t.instance_id=source.id AND t.user_id=account.id AND t.activation_id=connection.activation_id
      LEFT JOIN arr_release_grab_grants rg ON rg.instance_id=source.id AND rg.user_id=account.id AND rg.activation_id=connection.activation_id AND ((source.kind='sonarr' AND connection.version='4.0.20.3014') OR (source.kind='radarr' AND connection.version='7.0.3.10918'))
      WHERE account.id=? AND source.id=? AND account.is_active=1
      AND source.is_enabled=1 AND source.kind IN ('radarr','sonarr')
      AND role.key IN ('administrator','user','observer')
      AND grant_row.level IN ('read','write')
      AND NOT EXISTS (SELECT 1 FROM arr_instance_drafts draft WHERE draft.instance_id=source.id)`,
    )
    .get(actor, sourceId);
  return row && (!write || (row.level === "write" && row.role !== "observer"))
    ? row
    : null;
}
function customPermission(db, q, proof, write) {
  const authority = readCustomCommandAuthority(
    db,
    q.actor,
    q.sourceId,
    proof,
    write,
  );
  return authority
    ? {
        kind: authority.kind,
        level: authority.instanceLevel,
        role: authority.roleKey,
        activationId: authority.activationId,
        targetedEpoch:
          proof.operation === "targeted-search" ? authority.writeEpoch : null,
        releaseGrabEpoch:
          proof.operation === "release-grab" ? authority.writeEpoch : null,
        customOperation: proof.operation,
      }
    : null;
}
function nativePermission(db, q, credential, row) {
  const batch = isProductionNativeTargetedBatchAuthority(credential),
    releaseGroup = isProductionNativeReleaseGroupAuthority(credential),
    grouped = batch || releaseGroup;
  const binding = batch
    ? productionNativeTargetedBatchBinding(credential)
    : releaseGroup
      ? productionNativeReleaseGroupBinding(credential)
      : productionNativeCommandBinding(credential);
  if (
    !binding ||
    binding.actor !== q.actor ||
    binding.source !== q.sourceId ||
    !nativeGroupActionAllowed(credential, q) ||
    (!grouped &&
      q.action === "reserve" &&
      (q.channel !== "mcp" ||
        q.batch !== undefined ||
        q.operation !== binding.operation ||
        (q.operation === "release-grab" && !q.releaseEvidence))) ||
    (!grouped &&
      q.action === "preflight" &&
      (binding.operation !== "targeted-search" || q.targets.length !== 1)) ||
    (row && row.operation !== binding.operation) ||
    !(batch
      ? checkProductionNativeTargetedBatchAuthority(
          credential,
          db,
          binding,
          clock(),
        )
      : releaseGroup
        ? checkProductionNativeReleaseGroupAuthority(
            credential,
            db,
            binding,
            clock(),
          )
        : checkProductionNativeCommandAuthority(
            credential,
            db,
            binding,
            clock(),
          ))
  )
    return null;
  const permission = allowed(
    db,
    q.actor,
    q.sourceId,
    binding.operation === "targeted-search",
  );
  if (
    !permission ||
    permission.role !== "administrator" ||
    permission.activationId !== binding.activationId ||
    (binding.operation === "targeted-search"
      ? permission.targetedEpoch
      : permission.releaseGrabEpoch) !== binding.writeEpoch
  )
    return null;
  return { ...permission, nativeOperation: binding.operation };
}
const releaseApproved = (p) =>
  p?.role === "administrator" || p?.customOperation === "release-grab";
const customRowMatches = (row, proof) =>
  !!row && row.channel === "web" && row.operation === proof.operation;
function gate(db) {
  const row = db
    .prepare(
      "SELECT write_hold,hold_reason FROM arr_command_ledger_state WHERE id=1",
    )
    .get();
  if (
    !row ||
    !(
      (row.write_hold === 0 && row.hold_reason === "fresh") ||
      (row.write_hold === 1 &&
        ["migration-review", "restored"].includes(row.hold_reason))
    )
  )
    throw Error("COMMAND_LEDGER_GATE");
  return row;
}
const digestClaim = (id) =>
  createHash("sha256")
    .update("arrpilot-command-claim-v1:" + id)
    .digest("hex");
const hidden = { state: "not-visible" };
const terminalNativeStatuses = ["completed", "failed", "aborted", "cancelled"];
const searchCooldownMs = 24 * 60 * 60_000;
const maxObservationAgeMs = 30_000;
const maxClockSkewMs = 120_000;
function get(db, id) {
  return db.prepare("SELECT * FROM arr_command_intents WHERE id=?").get(id);
}
function owns(row, q) {
  return row?.creator_id === q.actor && row.instance_id === q.sourceId;
}
function storedTarget(r) {
  return r.target_kind === "film"
    ? { kind: "film", movieId: r.media_id, tmdbId: r.tmdb_id }
    : {
        kind: "episode",
        seriesId: r.media_id,
        episodeId: r.item_id,
        seasonNumber: r.season_number,
        episodeNumber: r.episode_number,
      };
}
function validEvents(row, events) {
  if (events.length < 1 || events.length > 3) return false;
  const [first, second, third] = events;
  const intentOrigin = row.channel === "scheduler" ? "scheduler" : "actor";
  if (
    first.state !== "reserved" ||
    first.reason !== "confirmed-intent" ||
    first.origin !== intentOrigin ||
    first.observed_at_ms !== row.created_at_ms
  )
    return false;
  if (second) {
    if (second.state === "dispatching") {
      if (second.reason !== "dispatch-intent" || second.origin !== intentOrigin)
        return false;
      if (third) {
        const valid =
          (third.state === "accepted" &&
            third.reason === "adapter-accepted" &&
            third.origin === "adapter") ||
          (third.state === "rejected" &&
            third.reason === "adapter-rejected" &&
            third.origin === "adapter") ||
          (third.state === "outcome-unknown" &&
            ((third.reason === "ambiguous-response" &&
              third.origin === "adapter") ||
              ([
                "startup-interrupted",
                "authorization-changed",
                "restored-uncertain",
              ].includes(third.reason) &&
                third.origin === "system")));
        if (!valid) return false;
      }
    } else {
      if (
        third ||
        !(
          (second.state === "cancelled-before-dispatch" &&
            ((second.reason === "actor-cancelled" &&
              second.origin === "actor") ||
              (second.reason === "startup-reservation" &&
                second.origin === "system"))) ||
          (second.state === "outcome-unknown" &&
            second.reason === "restored-uncertain" &&
            second.origin === "system")
        )
      )
        return false;
    }
  }
  return (
    events.at(-1)?.state === row.state && events.at(-1)?.reason === row.reason
  );
}
function receipt(db, row) {
  const events = db
    .prepare(
      "SELECT id,observed_at_ms,state,reason,origin FROM arr_command_events WHERE command_id=? ORDER BY id LIMIT 6",
    )
    .all(row.id);
  if (!validEvents(row, events)) throw Error("COMMAND_LEDGER_HISTORY");
  const active = db
    .prepare(
      "SELECT activation_id FROM arr_instance_connections WHERE instance_id=?",
    )
    .get(row.instance_id);
  const sourceBinding =
    row.source_activation_id === null
      ? "unknown"
      : active?.activation_id === row.source_activation_id
        ? "current-activation"
        : "changed";
  return {
    operationId: row.id,
    sourceBinding,
    sourceId: row.instance_id,
    operation: row.operation,
    channel: row.channel,
    ...(row.scheduler_run_id == null
      ? {}
      : { schedulerRunId: row.scheduler_run_id }),
    target: storedTarget(row),
    state: row.state,
    reason: row.reason,
    createdAt: new Date(row.created_at_ms).toISOString(),
    updatedAt: new Date(row.updated_at_ms).toISOString(),
    dispatchAdmittedAt:
      row.dispatch_admitted_at_ms === null
        ? null
        : new Date(row.dispatch_admitted_at_ms).toISOString(),
    nativeCommandId: row.native_command_id,
    ...(row.batch_ref === null
      ? {}
      : {
          batch: {
            reference: row.batch_ref,
            position: row.batch_position,
            size: row.batch_size,
          },
        }),
    ...(row.reconciled_at_ms === null
      ? {}
      : {
          reconciliation: {
            status: row.reconciled_status,
            queuedAt: new Date(row.reconciled_queued_at_ms).toISOString(),
            observedAt: new Date(row.reconciled_observed_at_ms).toISOString(),
            recordedAt: new Date(row.reconciled_at_ms).toISOString(),
            evidence: "current-activation-terminal-native-command",
          },
        }),
    // These are journal states, never transfer/file observations.
    transfer: "not-checked",
    file: "not-checked",
    events: events.map((e) => ({
      sequence: e.id,
      state: e.state,
      reason: e.reason,
      origin: e.origin,
      observedAt: new Date(e.observed_at_ms).toISOString(),
    })),
  };
}
function recorded(db, row, state = "recorded") {
  return { state, receipt: receipt(db, row) };
}
function append(db, id, state, reason, origin, at) {
  db.prepare(
    "INSERT INTO arr_command_events (command_id,observed_at_ms,state,reason,origin) VALUES (?,?,?,?,?)",
  ).run(id, at, state, reason, origin);
}
function transition(
  db,
  row,
  state,
  reason,
  origin,
  { claimDigest = row.claim_digest, nativeId = null } = {},
) {
  const t = clock();
  const changed = db
    .prepare(
      "UPDATE arr_command_intents SET state=?,reason=?,updated_at_ms=?,claim_digest=?,native_command_id=? WHERE id=? AND state=?",
    )
    .run(state, reason, t, claimDigest, nativeId, row.id, row.state);
  if (changed.changes !== 1) throw Error("COMMAND_LEDGER_TRANSITION");
  append(db, row.id, state, reason, origin, t);
  return get(db, row.id);
}
function reserve(db, q, permission, nativeCredential) {
  if (
    (q.batch && !uuid(permission.activationId)) ||
    (permission.activationId !== null &&
      (q.operation === "targeted-search"
        ? !uuid(permission.targetedEpoch)
        : q.operation !== "release-grab" ||
          !releaseApproved(permission) ||
          !uuid(permission.releaseGrabEpoch)))
  )
    return hidden;
  if (
    q.releaseEvidence &&
    (permission.activationId === null ||
      permission.activationId !== q.releaseEvidence.activationId ||
      q.operation !== "release-grab" ||
      !releaseApproved(permission) ||
      !uuid(permission.releaseGrabEpoch))
  )
    return hidden;
  if (permission.kind !== (q.target.kind === "film" ? "radarr" : "sonarr"))
    return { state: "invalid-target" };
  const existing = get(db, q.operationId);
  if (existing) {
    if (
      !owns(existing, q) ||
      !matchesNativeLedgerCredential(db, nativeCredential, existing)
    )
      return hidden;
    if (
      permission.customOperation &&
      (existing.source_activation_id !== permission.activationId ||
        (q.operation === "targeted-search"
          ? existing.targeted_write_epoch !== permission.targetedEpoch
          : existing.release_grab_write_epoch !== permission.releaseGrabEpoch))
    )
      return hidden;
    if (
      existing.operation !== q.operation ||
      JSON.stringify(storedEvidence(db, existing.id)) !==
        JSON.stringify(q.releaseEvidence?.fingerprint ?? null) ||
      existing.channel !== q.channel ||
      (existing.scheduler_run_id ?? null) !== (q.schedulerRunId ?? null) ||
      JSON.stringify(storedTarget(existing)) !== JSON.stringify(q.target) ||
      JSON.stringify(
        existing.batch_ref === null
          ? null
          : {
              reference: existing.batch_ref,
              position: existing.batch_position,
              size: existing.batch_size,
            },
      ) !== JSON.stringify(q.batch ?? null)
    )
      return { state: "conflict" };
    return recorded(db, existing, "replayed");
  }
  const hold = gate(db);
  if (hold.write_hold !== 0) return { state: "held", reason: hold.hold_reason };
  if (
    q.batch &&
    !isProductionNativeTargetedBatchAuthority(nativeCredential) &&
    db
      .prepare(
        `SELECT 1 FROM arr_command_intents i JOIN oauth_prod_native_targeted_batch_intents a
      ON a.intent_id=i.id WHERE i.creator_id=? AND i.instance_id=? AND i.batch_ref=? LIMIT 1`,
      )
      .get(q.actor, q.sourceId, q.batch.reference)
  )
    return hidden;
  if (
    q.batch &&
    db
      .prepare(
        `SELECT 1 FROM arr_command_intents WHERE creator_id=? AND instance_id=? AND batch_ref=?
  AND (batch_position=? OR batch_size<>?) LIMIT 1`,
      )
      .get(
        q.actor,
        q.sourceId,
        q.batch.reference,
        q.batch.position,
        q.batch.size,
      )
  )
    return { state: "conflict" };
  const film = q.target.kind === "film",
    mediaId = film ? q.target.movieId : q.target.seriesId,
    itemId = film ? q.target.movieId : q.target.episodeId;
  // Across actors and operation kinds, an unresolved same target is unsafe.
  if (
    db
      .prepare(
        `SELECT 1 FROM arr_command_intents WHERE instance_id=? AND target_kind=? AND item_id=?
         AND state IN ('reserved','dispatching','accepted','outcome-unknown')
         AND (reconciled_at_ms IS NULL OR (operation='targeted-search' AND updated_at_ms>?)) LIMIT 1`,
      )
      .get(q.sourceId, q.target.kind, itemId, clock() - searchCooldownMs)
  )
    return { state: "target-unresolved" };
  const at = clock();
  db.prepare(
    `INSERT INTO arr_command_intents (id,creator_id,instance_id,operation,channel,target_kind,media_id,item_id,tmdb_id,season_number,episode_number,state,reason,created_at_ms,updated_at_ms,source_activation_id,targeted_write_epoch,release_grab_write_epoch,batch_ref,batch_position,batch_size,scheduler_run_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,'reserved','confirmed-intent',?,?,?,?,?,?,?,?,?)`,
  ).run(
    q.operationId,
    q.actor,
    q.sourceId,
    q.operation,
    q.channel,
    q.target.kind,
    mediaId,
    itemId,
    film ? q.target.tmdbId : null,
    film ? null : q.target.seasonNumber,
    film ? null : q.target.episodeNumber,
    at,
    at,
    permission.activationId ?? null,
    q.operation === "targeted-search"
      ? (permission.targetedEpoch ?? null)
      : null,
    q.operation === "release-grab"
      ? (permission.releaseGrabEpoch ?? null)
      : null,
    q.batch?.reference ?? null,
    q.batch?.position ?? null,
    q.batch?.size ?? null,
    q.schedulerRunId ?? null,
  );
  if (q.releaseEvidence) {
    const p = q.releaseEvidence.fingerprint;
    db.prepare(
      "INSERT INTO arr_release_grab_evidence(command_id,version,key_generation,scope_digest,reference_digest,torrent_digest) VALUES(?,?,?,?,?,?)",
    ).run(
      q.operationId,
      p.version,
      p.generation,
      p.scope,
      p.reference ?? null,
      p.torrent ?? null,
    );
  }
  if (
    nativeCredential !== undefined &&
    !attachNativeLedgerCredential(
      db,
      nativeCredential,
      get(db, q.operationId),
      at,
    )
  )
    throw Error("COMMAND_LEDGER_NATIVE_ATTRIBUTION");
  append(
    db,
    q.operationId,
    "reserved",
    "confirmed-intent",
    q.channel === "scheduler" ? "scheduler" : "actor",
    at,
  );
  const result = recorded(db, get(db, q.operationId));
  return q.releaseEvidence
    ? { ...result, releaseEvidenceRecorded: true }
    : result;
}
const journalStates = [
  "reserved",
  "dispatching",
  "accepted",
  "rejected",
  "outcome-unknown",
  "cancelled-before-dispatch",
];
const sourceBindings = ["unknown", "changed", "current-activation"];
function journalCounters() {
  return {
    total: 0,
    dispatchAdmitted: 0,
    states: Object.fromEntries(journalStates.map((s) => [s, 0])),
    sourceBindings: Object.fromEntries(sourceBindings.map((s) => [s, 0])),
  };
}
/** A bounded cohort of the owner's locally persisted intents, grouped by the
 * UTC creation date and *current* recorded state. Admission is not evidence
 * that a request reached the adapter; acceptance is not transfer/file success.
 * No reconstruction before existing records and no native contact. */
function journalSummary(db, q, permission) {
  const end = clock(),
    start = Math.max(1, end - q.summaryDays * 86_400_000);
  const grouping = q.summaryDays <= 90 ? "day" : "month";
  const rows = db
    .prepare(
      `SELECT strftime(?,created_at_ms / 1000,'unixepoch') AS bucket,
    state,CASE WHEN source_activation_id IS NULL THEN 'unknown' WHEN source_activation_id=? THEN 'current-activation' ELSE 'changed' END AS binding,
    COUNT(*) AS n,SUM(CASE WHEN dispatch_admitted_at_ms IS NOT NULL THEN 1 ELSE 0 END) AS admitted
    FROM arr_command_intents WHERE creator_id=? AND instance_id=? AND target_kind=?
    AND (? IS NULL OR source_activation_id=?) AND (?=0 OR channel='web')
    AND created_at_ms>=? AND created_at_ms<=? AND (? IS NULL OR operation=?)
    GROUP BY bucket,state,binding ORDER BY bucket,state,binding`,
    )
    .all(
      grouping === "day" ? "%Y-%m-%d" : "%Y-%m",
      permission.activationId ?? null,
      q.actor,
      q.sourceId,
      permission.kind === "radarr" ? "film" : "episode",
      permission.customOperation || permission.currentOnly
        ? permission.activationId
        : null,
      permission.customOperation || permission.currentOnly
        ? permission.activationId
        : null,
      permission.customOperation ? 1 : 0,
      start,
      end,
      q.operation ?? null,
      q.operation ?? null,
    );
  const summary = journalCounters(),
    buckets = new Map();
  const pattern =
    grouping === "day" ? /^\d{4}-\d{2}-\d{2}$/u : /^\d{4}-\d{2}$/u;
  const add = (target, row) => {
    target.total += row.n;
    target.dispatchAdmitted += row.admitted;
    target.states[row.state] += row.n;
    target.sourceBindings[row.binding] += row.n;
    if (
      !num(target.total, 0, Number.MAX_SAFE_INTEGER) ||
      !num(target.dispatchAdmitted, 0, target.total)
    )
      throw Error("COMMAND_JOURNAL_SUMMARY");
  };
  for (const row of rows) {
    if (
      typeof row.bucket !== "string" ||
      !pattern.test(row.bucket) ||
      !journalStates.includes(row.state) ||
      !sourceBindings.includes(row.binding) ||
      !num(row.n, 1, Number.MAX_SAFE_INTEGER) ||
      !num(row.admitted, 0, row.n) ||
      (["accepted", "rejected"].includes(row.state) &&
        row.admitted !== row.n) ||
      (["reserved", "cancelled-before-dispatch"].includes(row.state) &&
        row.admitted !== 0)
    )
      throw Error("COMMAND_JOURNAL_SUMMARY");
    if (!buckets.has(row.bucket)) buckets.set(row.bucket, journalCounters());
    add(summary, row);
    add(buckets.get(row.bucket), row);
  }
  // 90 rolling days can touch 91 UTC dates; 730 days at most 25 UTC months.
  if (buckets.size > (grouping === "day" ? 91 : 25))
    throw Error("COMMAND_JOURNAL_SUMMARY");
  return {
    scope: "owned-source-intents-created-in-window",
    operation: q.operation ?? "all",
    days: q.summaryDays,
    from: new Date(start).toISOString(),
    through: new Date(end).toISOString(),
    grouping,
    ...summary,
    buckets: [...buckets].map(([period, counts]) => ({ period, ...counts })),
    transfer: "not-checked",
    file: "not-checked",
  };
}
function list(db, q, permission) {
  const after = q.after;
  // A filtered cursor must identify the last visible receipt of that same
  // operation, not a cursor from another filter/owner/source.
  if (
    (q.operation || q.batchRef || permission.currentOnly) &&
    after &&
    !db
      .prepare(
        "SELECT 1 FROM arr_command_intents WHERE id=? AND creator_id=? AND instance_id=? AND target_kind=? AND (? IS NULL OR source_activation_id=?) AND (?=0 OR channel='web') AND (? IS NULL OR operation=?) AND (? IS NULL OR batch_ref=?) AND created_at_ms=?",
      )
      .get(
        after.operationId,
        q.actor,
        q.sourceId,
        permission.kind === "radarr" ? "film" : "episode",
        permission.customOperation || permission.currentOnly
          ? permission.activationId
          : null,
        permission.customOperation || permission.currentOnly
          ? permission.activationId
          : null,
        permission.customOperation ? 1 : 0,
        q.operation ?? null,
        q.operation ?? null,
        q.batchRef ?? null,
        q.batchRef ?? null,
        after.createdAtMs,
      )
  )
    return hidden;
  const rows = db
    .prepare(
      `SELECT * FROM arr_command_intents WHERE creator_id=? AND instance_id=? AND target_kind=?
    AND (? IS NULL OR source_activation_id=?) AND (?=0 OR channel='web') AND (? IS NULL OR operation=?) AND (? IS NULL OR batch_ref=?) AND (? IS NULL OR (created_at_ms,id) > (?,?)) ORDER BY created_at_ms,id LIMIT 21`,
    )
    .all(
      q.actor,
      q.sourceId,
      permission.kind === "radarr" ? "film" : "episode",
      permission.customOperation || permission.currentOnly
        ? permission.activationId
        : null,
      permission.customOperation || permission.currentOnly
        ? permission.activationId
        : null,
      permission.customOperation ? 1 : 0,
      q.operation ?? null,
      q.operation ?? null,
      q.batchRef ?? null,
      q.batchRef ?? null,
      after?.createdAtMs ?? null,
      after?.createdAtMs ?? null,
      after?.operationId ?? null,
    );
  const last = rows.length > 20 ? rows[19] : null;
  return {
    state: "listed",
    next: last
      ? { createdAtMs: last.created_at_ms, operationId: last.id }
      : null,
    receipts: rows.slice(0, 20).map((row) => receipt(db, row)),
    ...(q.summaryDays !== undefined
      ? { summary: journalSummary(db, q, permission) }
      : {}),
  };
}
/** Trusted application supplies only freshly verified native identity and
 * terminal status. This persists independent evidence without rewriting
 * acceptance, inventing a transfer/file, or sending a new command. */
function reconcileTargeted(db, q, row, permission) {
  if (
    !permission ||
    permission.role !== "administrator" ||
    !uuid(permission.activationId) ||
    permission.activationId !== row.source_activation_id ||
    permission.targetedEpoch !== q.writeEpoch ||
    permission.kind !== (row.target_kind === "film" ? "radarr" : "sonarr")
  )
    return hidden;
  if (
    row.operation !== "targeted-search" ||
    row.state !== "accepted" ||
    row.native_command_id !== q.nativeCommandId ||
    row.updated_at_ms !== q.receiptUpdatedAtMs ||
    row.dispatch_admitted_at_ms === null
  )
    return { state: "invalid-result" };
  if (row.reconciled_at_ms !== null) return recorded(db, row, "replayed");
  const hold = gate(db);
  if (hold.write_hold !== 0) return { state: "held", reason: hold.hold_reason };
  const now = clock();
  if (
    q.observedAtMs > now ||
    now - q.observedAtMs > maxObservationAgeMs ||
    q.observedAtMs < row.updated_at_ms ||
    q.queuedAtMs < row.dispatch_admitted_at_ms - maxClockSkewMs ||
    q.queuedAtMs > row.updated_at_ms + maxClockSkewMs ||
    q.queuedAtMs > q.observedAtMs + maxClockSkewMs
  )
    return { state: "invalid-result" };
  const changed = db
    .prepare(
      `UPDATE arr_command_intents SET reconciled_status=?,reconciled_queued_at_ms=?,
    reconciled_observed_at_ms=?,reconciled_at_ms=?
    WHERE id=? AND state='accepted' AND reconciled_at_ms IS NULL AND updated_at_ms=?`,
    )
    .run(
      q.terminalStatus,
      q.queuedAtMs,
      q.observedAtMs,
      now,
      row.id,
      q.receiptUpdatedAtMs,
    );
  if (changed.changes !== 1) throw Error("COMMAND_LEDGER_RECONCILIATION");
  return recorded(db, get(db, row.id));
}
function mutate(db, q, scheduler, customProof, nativeCredential) {
  const rowForOperation =
    q.action === "reserve" ? null : get(db, q.operationId);
  if (
    nativeCredential !== undefined &&
    (!isNativeLedgerCredential(nativeCredential) ||
      !nativeGroupActionAllowed(nativeCredential, q) ||
      scheduler !== undefined ||
      customProof !== undefined)
  )
    return hidden;
  if (
    rowForOperation &&
    !matchesNativeLedgerCredential(db, nativeCredential, rowForOperation)
  )
    return hidden;
  if (
    customProof !== undefined &&
    (!customProof ||
      scheduler !== undefined ||
      customProof.channel !== "web" ||
      customProof.sourceId !== q.sourceId ||
      !uuid(customProof.expectedEpoch) ||
      (q.action === "reserve"
        ? q.channel !== "web" || q.operation !== customProof.operation
        : !customRowMatches(rowForOperation, customProof) ||
          !owns(rowForOperation, q)))
  )
    return hidden;
  const write =
    customProof === undefined
      ? allowed(db, q.actor, q.sourceId, true)
      : customPermission(db, q, customProof, true);
  // A dedicated release approval can be used without broadening the base
  // source grant. Legacy fixture rows still require the existing write access.
  const release =
    q.action === "reserve"
      ? q.operation === "release-grab"
      : rowForOperation?.operation === "release-grab";
  const read =
    release && !scheduler && customProof === undefined
      ? allowed(db, q.actor, q.sourceId, false)
      : null;
  const current =
    read &&
    read.activationId !== null &&
    read.role === "administrator" &&
    uuid(read.releaseGrabEpoch)
      ? read
      : write;
  const permission =
    nativeCredential !== undefined
      ? nativePermission(db, q, nativeCredential, rowForOperation)
      : scheduler === undefined
        ? current
        : scheduler.authorized &&
            current &&
            current.activationId === scheduler.activationId &&
            current.targetedEpoch === scheduler.writeEpoch
          ? current
          : null;
  if (
    q.action === "reserve" &&
    (q.channel === "scheduler") !== (scheduler !== undefined)
  )
    return hidden;

  if (q.action === "reserve")
    return permission ? reserve(db, q, permission, nativeCredential) : hidden;
  const row = get(db, q.operationId);
  if (!owns(row, q)) return hidden;
  if (q.action === "reconcile-targeted") {
    if (
      scheduler &&
      (row.channel !== "scheduler" ||
        row.scheduler_run_id !== scheduler.runId ||
        row.targeted_write_epoch !== scheduler.writeEpoch)
    )
      return hidden;
    return reconcileTargeted(db, q, row, permission);
  }
  // Interactive claim/admit/settle cannot drive scheduler receipts even if
  // the user owns them. The internal worker must present the exact run claim.
  if (
    (row.channel === "scheduler") !== (scheduler !== undefined) ||
    (scheduler && row.scheduler_run_id !== scheduler.runId)
  )
    return hidden;

  // A transport result after access is revoked must never be shown or
  // re-authorize work. Preserve uncertainty under the exact outstanding claim.
  const exactKind =
    permission?.kind === (row.target_kind === "film" ? "radarr" : "sonarr");
  if (
    !permission ||
    !exactKind ||
    // Once bound, a receipt can never be dispatched through another activation.
    // Legacy/fixture rows without an activation are not upgraded retroactively.
    row.source_activation_id !== (permission?.activationId ?? null) ||
    (row.source_activation_id !== null &&
      (row.operation === "targeted-search"
        ? !uuid(permission?.targetedEpoch) ||
          row.targeted_write_epoch !== permission?.targetedEpoch
        : row.operation !== "release-grab" ||
          !releaseApproved(permission) ||
          !uuid(permission?.releaseGrabEpoch) ||
          row.release_grab_write_epoch !== permission?.releaseGrabEpoch)) ||
    (["settle", "admit-dispatch"].includes(q.action) &&
      gate(db).write_hold !== 0)
  ) {
    if (
      ["settle", "admit-dispatch"].includes(q.action) &&
      row.state === "dispatching" &&
      row.claim_digest === digestClaim(q.claimId)
    )
      transition(db, row, "outcome-unknown", "authorization-changed", "system");
    return hidden;
  }
  if (q.action === "cancel") {
    return row.state === "reserved"
      ? recorded(
          db,
          transition(
            db,
            row,
            "cancelled-before-dispatch",
            "actor-cancelled",
            "actor",
          ),
        )
      : { state: "not-claimable" };
  }
  if (gate(db).write_hold !== 0)
    return { state: "held", reason: gate(db).hold_reason };
  if (q.action === "claim") {
    if (row.state !== "reserved") return { state: "not-claimable" };
    const claimId = randomUUID();
    const updated = transition(
      db,
      row,
      "dispatching",
      "dispatch-intent",
      scheduler ? "scheduler" : "actor",
      { claimDigest: digestClaim(claimId) },
    );
    return { state: "claimed", claimId, receipt: receipt(db, updated) };
  }
  if (row.claim_digest !== digestClaim(q.claimId))
    return { state: "not-claimable" };
  if (q.action === "admit-dispatch") {
    if (row.state !== "dispatching" || row.dispatch_admitted_at_ms !== null)
      return { state: "not-claimable" };
    const at = clock();
    const changed = db
      .prepare(
        "UPDATE arr_command_intents SET dispatch_admitted_at_ms=?,updated_at_ms=? WHERE id=? AND state='dispatching' AND dispatch_admitted_at_ms IS NULL AND claim_digest=?",
      )
      .run(at, at, row.id, digestClaim(q.claimId));
    return changed.changes === 1
      ? { state: "admitted" }
      : { state: "not-claimable" };
  }
  if (q.action === "settle") {
    if (
      q.outcome === "accepted" &&
      (row.operation === "targeted-search") !== (q.nativeCommandId !== null)
    )
      return { state: "invalid-result" };
    if (
      row.state === "dispatching" &&
      row.dispatch_admitted_at_ms === null &&
      q.outcome !== "outcome-unknown"
    )
      return { state: "invalid-result" };
    if (row.state !== "dispatching") {
      return row.state === q.outcome &&
        row.native_command_id === q.nativeCommandId
        ? recorded(db, row, "replayed")
        : { state: "conflict" };
    }
    const reason =
      q.outcome === "accepted"
        ? "adapter-accepted"
        : q.outcome === "rejected"
          ? "adapter-rejected"
          : "ambiguous-response";
    return recorded(
      db,
      transition(db, row, q.outcome, reason, "adapter", {
        nativeId: q.nativeCommandId,
      }),
    );
  }
  return { state: "invalid" };
}
/** Advisory owner-only lookup. A no-match result never replaces the atomic
 * cross-owner conflict check in reserve. No receipt or command is created. */
function preflight(db, q, permission) {
  if (
    q.targets.some(
      (target) =>
        permission.kind !== (target.kind === "film" ? "radarr" : "sonarr"),
    )
  ) {
    return { state: "invalid-target" };
  }
  const lookup = db.prepare(
    `SELECT CASE WHEN reconciled_at_ms IS NULL THEN 'own-unresolved'
         ELSE 'own-recent' END AS conflict FROM arr_command_intents WHERE creator_id=? AND instance_id=?
      AND target_kind=? AND item_id=?
      AND state IN ('reserved','dispatching','accepted','outcome-unknown')
      AND (reconciled_at_ms IS NULL OR (operation='targeted-search' AND updated_at_ms>?))
      ORDER BY reconciled_at_ms IS NOT NULL LIMIT 1`,
  );
  const threshold = clock() - searchCooldownMs;
  return {
    state: "preflight",
    entries: q.targets.map((target) => ({
      target,
      conflict:
        lookup.get(
          q.actor,
          q.sourceId,
          target.kind,
          target.kind === "film" ? target.movieId : target.episodeId,
          threshold,
        )?.conflict ?? "none-observed",
    })),
  };
}
/** Internal worker-only transaction composition. The caller must own the
 * BEGIN IMMEDIATE transaction and have validated the exact persistent run
 * claim and scheduler admission. Never expose this to HTTP or MCP. */
export function runSchedulerCommandMutationInSnapshot(db, request, scheduler) {
  if (
    !scheduler ||
    !uuid(scheduler.runId) ||
    request.schedulerRunId !== scheduler.runId ||
    ![
      "reserve",
      "claim",
      "admit-dispatch",
      "settle",
      "reconcile-targeted",
    ].includes(request.action)
  )
    return hidden;
  return mutate(db, request, scheduler);
}
export function readSchedulerReceiptInSnapshot(
  db,
  actor,
  sourceId,
  operationId,
  runId,
) {
  const q = { actor, sourceId, operationId };
  const permission = allowed(db, actor, sourceId, true);
  const row = get(db, operationId);
  return permission &&
    permission.role === "administrator" &&
    owns(row, q) &&
    row.channel === "scheduler" &&
    row.scheduler_run_id === runId &&
    row.state === "accepted" &&
    row.reconciled_at_ms === null &&
    row.source_activation_id === permission.activationId &&
    row.targeted_write_epoch === permission.targetedEpoch &&
    permission.kind === (row.target_kind === "film" ? "radarr" : "sonarr")
    ? receipt(db, row)
    : null;
}
export function runCommandLedgerUnderLease(
  file,
  request,
  customProof,
  nativeCredential,
) {
  if (!request) return { state: "invalid" };
  if (
    nativeCredential !== undefined &&
    (!isNativeLedgerCredential(nativeCredential) ||
      !nativeGroupActionAllowed(nativeCredential, request) ||
      customProof !== undefined ||
      request.action === "list")
  )
    return hidden;
  if (
    ["read", "read-release-evidence", "list", "preflight"].includes(
      request.action,
    )
  )
    return dbRead(file, (db) => {
      if (
        customProof !== undefined &&
        (!customProof ||
          customProof.channel !== "web" ||
          (request.action === "list" &&
            request.operation !== customProof.operation) ||
          (request.action === "preflight" &&
            customProof.operation !== "targeted-search") ||
          (request.action === "read-release-evidence" &&
            customProof.operation !== "release-grab"))
      )
        return hidden;
      const permission =
        nativeCredential !== undefined
          ? nativePermission(
              db,
              request,
              nativeCredential,
              request.operationId ? get(db, request.operationId) : null,
            )
          : customProof === undefined
            ? allowed(db, request.actor, request.sourceId, false)
            : customPermission(
                db,
                request,
                customProof,
                request.action === "preflight",
              );
      if (!permission) return hidden;
      if (request.action === "list") return list(db, request, permission);
      if (request.action === "preflight")
        return preflight(db, request, permission);
      const row = get(db, request.operationId);
      if (
        customProof !== undefined &&
        (!customRowMatches(row, customProof) ||
          row.source_activation_id !== permission.activationId)
      )
        return hidden;
      if (
        nativeCredential !== undefined &&
        !matchesNativeLedgerCredential(db, nativeCredential, row)
      )
        return hidden;
      if (request.action === "read-release-evidence") {
        if (!matchesNativeLedgerCredential(db, nativeCredential, row))
          return hidden;
        if (
          !owns(row, request) ||
          row.operation !== "release-grab" ||
          row.source_activation_id === null ||
          row.source_activation_id !== permission.activationId ||
          permission.kind !==
            (row.target_kind === "film" ? "radarr" : "sonarr") ||
          row.dispatch_admitted_at_ms === null ||
          !["accepted", "outcome-unknown"].includes(row.state)
        )
          return hidden;
        const fingerprint = storedEvidence(db, row.id);
        return fingerprint
          ? {
              state: "release-evidence",
              activationId: row.source_activation_id,
              fingerprint,
            }
          : { state: "evidence-unavailable" };
      }
      return owns(row, request) &&
        permission.kind === (row.target_kind === "film" ? "radarr" : "sonarr")
        ? recorded(db, row, "visible")
        : hidden;
    });
  return dbWrite(file, (db) =>
    mutate(db, request, undefined, customProof, nativeCredential),
  );
}
/** Production owner journal: only persisted receipts of the current source
 * activation, across their actual origin channels. Never grant command write
 * authority merely because the owner can read a receipt. */
export async function readOwnedCommandJournalUnderLease(
  file,
  actor,
  value,
  digest,
  custom,
) {
  const request = parseCommandLedgerRequest("list", actor, value);
  if (!request || !(digest instanceof Uint8Array) || digest.length !== 32)
    return hidden;
  const { readWebBusinessRoleProof, readCustomSourceProofUnderSnapshot } =
    await import("./web-business-role.js");
  return dbRead(file, (db) => {
    const identity = readWebBusinessRoleProof(db, actor, digest, Date.now());
    if (!identity) return hidden;
    let permission;
    if (identity.kind === "builtin" && custom === undefined) {
      permission = allowed(db, actor, request.sourceId, false);
    } else if (
      identity.kind === "custom" &&
      custom &&
      !("channel" in custom) &&
      custom.sessionDigest instanceof Uint8Array &&
      custom.sessionDigest.length === 32 &&
      custom.sessionDigest.every((v, i) => v === digest[i])
    ) {
      const proof = readCustomSourceProofUnderSnapshot(
        db,
        actor,
        request.sourceId,
        custom,
        ["library:read", "history:read", "supervision:read"],
      );
      if (proof)
        permission = {
          kind: proof.authority.kind,
          activationId: proof.authority.activationId,
        };
    }
    if (!permission || !uuid(permission.activationId)) return hidden;
    return list(db, request, { ...permission, currentOnly: true });
  });
}
/** Startup never sends or retries a command. A prior reserved intent was not
 * claimed; a prior durable dispatch intent may have reached Arr. */
export function recoverInterruptedCommandsUnderLease(file) {
  const hasScheduler = (db) =>
    !!db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE name='arr_scheduled_search_runs' AND type='table'",
      )
      .get();
  const pending = dbRead(file, (db) => {
    const commands = db
      .prepare(
        "SELECT count(*) AS n FROM arr_command_intents WHERE state IN ('reserved','dispatching')",
      )
      .get().n;
    const runs = hasScheduler(db)
      ? db
          .prepare(
            "SELECT count(*) AS n FROM arr_scheduled_search_runs WHERE state='claimed'",
          )
          .get().n
      : 0;
    return commands + runs;
  });
  if (!pending) return { recovered: 0 };
  return dbWrite(file, (db) => {
    const t = clock();
    db.prepare(
      `INSERT INTO arr_command_events (command_id,observed_at_ms,state,reason,origin)
      SELECT id,?,CASE state WHEN 'reserved' THEN 'cancelled-before-dispatch' ELSE 'outcome-unknown' END,
      CASE state WHEN 'reserved' THEN 'startup-reservation' ELSE 'startup-interrupted' END,'system'
      FROM arr_command_intents WHERE state IN ('reserved','dispatching')`,
    ).run(t);
    const updated = db
      .prepare(
        `UPDATE arr_command_intents SET
      reason=CASE state WHEN 'reserved' THEN 'startup-reservation' ELSE 'startup-interrupted' END,
      state=CASE state WHEN 'reserved' THEN 'cancelled-before-dispatch' ELSE 'outcome-unknown' END,
      updated_at_ms=? WHERE state IN ('reserved','dispatching')`,
      )
      .run(t);
    if (hasScheduler(db)) {
      db.prepare(
        `INSERT INTO arr_scheduled_search_rule_events(rule_id,observed_at_ms,status,reason,origin)
        SELECT id,?,'suspended','interrupted','system' FROM arr_scheduled_search_rules
        WHERE status='enabled' AND EXISTS(SELECT 1 FROM arr_scheduled_search_runs run WHERE run.rule_id=arr_scheduled_search_rules.id AND run.state='claimed')`,
      ).run(t);
      db.prepare(
        `UPDATE arr_scheduled_search_rules SET status='suspended',reason='interrupted',next_run_ms=NULL,updated_at_ms=?
        WHERE status='enabled' AND EXISTS(SELECT 1 FROM arr_scheduled_search_runs run WHERE run.rule_id=arr_scheduled_search_rules.id AND run.state='claimed')`,
      ).run(t);
      db.prepare(
        "UPDATE arr_scheduled_search_runs SET state='uncertain',reason='interrupted',finished_at_ms=? WHERE state='claimed'",
      ).run(t);
    }
    return { recovered: Number(updated.changes) };
  });
}
