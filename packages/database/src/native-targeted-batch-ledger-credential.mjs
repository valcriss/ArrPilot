import { timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";
import {
  isProductionNativeTargetedBatchAuthority,
  productionNativeTargetedBatchBinding,
  productionNativeTargetedBatchContext,
  checkProductionNativeTargetedBatchAuthority,
  nativeTargetedBatchLedgerAttribution,
} from "./production-oauth-read-grant.mjs";

const reference = (value) =>
  typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
const equal = (a, b) =>
  reference(a) &&
  reference(b) &&
  timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
const table = "oauth_prod_native_targeted_batch_intents";
const targetOf = (row) =>
  row.target_kind === "film"
    ? { kind: "film", movieId: row.media_id, tmdbId: row.tmdb_id }
    : row.target_kind === "episode"
      ? {
          kind: "episode",
          seriesId: row.media_id,
          episodeId: row.item_id,
          seasonNumber: row.season_number,
          episodeNumber: row.episode_number,
        }
      : null;
const exact = (row, revision) => ({
  actor: row.creator_id,
  source: row.instance_id,
  operation: row.operation,
  revision,
  activationId: row.source_activation_id,
  writeEpoch: row.targeted_write_epoch,
});
const batch = (row) =>
  !!row &&
  row.channel === "mcp" &&
  row.operation === "targeted-search" &&
  row.batch_ref !== null &&
  row.scheduler_run_id === null;
const entry = (row, planDigest) => ({
  intentId: row.id,
  batchRef: row.batch_ref,
  planDigest,
  position: row.batch_position,
  size: row.batch_size,
  target: targetOf(row),
});
const sameTarget = (a, b) =>
  !!a &&
  !!b &&
  a.kind === b.kind &&
  (a.kind === "film"
    ? a.movieId === b.movieId && a.tmdbId === b.tmdbId
    : a.seriesId === b.seriesId &&
      a.episodeId === b.episodeId &&
      a.seasonNumber === b.seasonNumber &&
      a.episodeNumber === b.episodeNumber);

export function nativeTargetedBatchActionAllowed(credential, q) {
  const c = productionNativeTargetedBatchContext(credential);
  if (!c || !q) return false;
  if (c.stage === "review") return q.action === "preflight";
  if (q.action === "preflight")
    return (
      c.stage === "child" &&
      q.targets.length === 1 &&
      sameTarget(q.targets[0], c.target)
    );
  if (q.operationId !== c.childId) return false;
  if (c.stage === "receipt")
    return ["read", "reconcile-targeted"].includes(q.action);
  if (q.action === "reserve")
    return (
      q.channel === "mcp" &&
      q.operation === "targeted-search" &&
      q.releaseEvidence === undefined &&
      q.batch?.reference === c.batchRef &&
      q.batch.position === c.position &&
      q.batch.size === c.size &&
      sameTarget(q.target, c.target)
    );
  return ["read", "claim", "cancel", "admit-dispatch", "settle"].includes(
    q.action,
  );
}

export function hasNativeTargetedBatchAttribution(db, row) {
  return (
    !!row &&
    !!db.prepare("SELECT 1 FROM " + table + " WHERE intent_id=?").get(row.id)
  );
}

export function attachNativeTargetedBatchLedgerCredential(
  db,
  credential,
  row,
  now,
) {
  const c = productionNativeTargetedBatchContext(credential),
    binding = productionNativeTargetedBatchBinding(credential);
  if (!db.isTransaction || c?.stage !== "child" || !binding || !row)
    return false;
  const r = db
    .prepare("SELECT * FROM arr_command_intents WHERE id=?")
    .get(row.id);
  if (
    !batch(r) ||
    r.state !== "reserved" ||
    r.claim_digest !== null ||
    r.dispatch_admitted_at_ms !== null ||
    !checkProductionNativeTargetedBatchAuthority(
      credential,
      db,
      exact(r, binding.revision),
      now,
    )
  )
    return false;
  const a = nativeTargetedBatchLedgerAttribution(
    credential,
    exact(r, binding.revision),
    entry(r, c.planDigest),
  );
  if (!a) return false;
  // All previously persisted siblings must belong to this exact plan and
  // grant. A Web batch or another grant cannot be spliced into this one.
  const siblings = db
    .prepare(
      `SELECT a.* FROM arr_command_intents i
    LEFT JOIN ${table} a ON a.intent_id=i.id
    WHERE i.creator_id=? AND i.instance_id=? AND i.batch_ref=? AND i.id<>?`,
    )
    .all(r.creator_id, r.instance_id, r.batch_ref, r.id);
  if (
    siblings.some(
      (s) =>
        !equal(s.group_stamp, a.groupStamp) ||
        s.plan_digest !== c.planDigest ||
        s.batch_size !== c.size ||
        s.binding_revision !== binding.revision,
    )
  )
    return false;
  return (
    db
      .prepare(
        `INSERT INTO ${table}
    (intent_id,binding_revision,grant_stamp,group_stamp,intent_mac,batch_ref,plan_digest,batch_position,batch_size)
    VALUES(?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        r.id,
        binding.revision,
        a.stamp,
        a.groupStamp,
        a.mac,
        c.batchRef,
        c.planDigest,
        c.position,
        c.size,
      ).changes === 1
  );
}

export function matchesNativeTargetedBatchLedgerCredential(
  db,
  credential,
  row,
) {
  if (!batch(row) || !isProductionNativeTargetedBatchAuthority(credential))
    return false;
  const s = db
    .prepare("SELECT * FROM " + table + " WHERE intent_id=?")
    .get(row.id);
  if (
    !s ||
    s.batch_ref !== row.batch_ref ||
    s.batch_position !== row.batch_position ||
    s.batch_size !== row.batch_size ||
    !reference(s.binding_revision)
  )
    return false;
  const a = nativeTargetedBatchLedgerAttribution(
    credential,
    exact(row, s.binding_revision),
    entry(row, s.plan_digest),
  );
  return (
    !!a &&
    equal(a.stamp, s.grant_stamp) &&
    equal(a.groupStamp, s.group_stamp) &&
    equal(a.mac, s.intent_mac)
  );
}
