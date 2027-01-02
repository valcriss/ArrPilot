import { timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";
import {
  isProductionNativeReleaseGroupAuthority,
  productionNativeReleaseGroupBinding,
  productionNativeReleaseGroupContext,
  checkProductionNativeReleaseGroupAuthority,
  nativeReleaseGroupLedgerAttribution,
} from "./production-oauth-read-grant.mjs";

const table = "oauth_prod_native_release_group_intents";
const reference = (value) =>
  typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
const equal = (a, b) =>
  reference(a) &&
  reference(b) &&
  timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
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
const exact = (row, revision) => ({
  actor: row.creator_id,
  source: row.instance_id,
  operation: row.operation,
  revision,
  activationId: row.source_activation_id,
  writeEpoch: row.release_grab_write_epoch,
});
const eligible = (row) =>
  !!row &&
  row.channel === "mcp" &&
  row.operation === "release-grab" &&
  row.batch_ref === null &&
  row.scheduler_run_id === null;
function evidence(db, id) {
  const e = db
    .prepare(
      "SELECT version,key_generation,scope_digest,reference_digest,torrent_digest FROM arr_release_grab_evidence WHERE command_id=?",
    )
    .get(id);
  return e
    ? {
        version: e.version,
        generation: e.key_generation,
        scope: e.scope_digest,
        ...(e.reference_digest === null
          ? {}
          : { reference: e.reference_digest }),
        ...(e.torrent_digest === null ? {} : { torrent: e.torrent_digest }),
      }
    : null;
}
const entry = (db, row, c) => ({
  intentId: row.id,
  groupRef: c.group_ref,
  planDigest: c.plan_digest,
  position: c.group_position,
  size: c.group_size,
  target: targetOf(row),
  fingerprint: evidence(db, row.id),
});

export function nativeReleaseGroupActionAllowed(credential, q) {
  const c = productionNativeReleaseGroupContext(credential);
  if (!c || !q || c.stage === "review" || q.operationId !== c.childId)
    return false;
  if (c.stage === "receipt")
    return ["read", "read-release-evidence"].includes(q.action);
  if (q.action === "reserve")
    return (
      q.channel === "mcp" &&
      q.operation === "release-grab" &&
      q.batch === undefined &&
      !!q.releaseEvidence &&
      sameTarget(q.target, c.selection.target)
    );
  return [
    "read",
    "read-release-evidence",
    "claim",
    "cancel",
    "admit-dispatch",
    "settle",
  ].includes(q.action);
}

export function attachNativeReleaseGroupLedgerCredential(
  db,
  credential,
  row,
  now,
) {
  const c = productionNativeReleaseGroupContext(credential),
    binding = productionNativeReleaseGroupBinding(credential);
  if (!db.isTransaction || c?.stage !== "child" || !binding || !row)
    return false;
  const r = db
    .prepare("SELECT * FROM arr_command_intents WHERE id=?")
    .get(row.id);
  if (
    !eligible(r) ||
    r.state !== "reserved" ||
    r.claim_digest !== null ||
    r.dispatch_admitted_at_ms !== null ||
    !checkProductionNativeReleaseGroupAuthority(
      credential,
      db,
      exact(r, binding.revision),
      now,
    )
  )
    return false;
  const a = nativeReleaseGroupLedgerAttribution(
    credential,
    exact(r, binding.revision),
    entry(db, r, {
      group_ref: c.groupRef,
      plan_digest: c.planDigest,
      group_position: c.position,
      group_size: c.size,
    }),
  );
  if (!a) return false;
  // The SQL insert additionally fences foreign grant, plan, source and order.
  const siblings = db
    .prepare("SELECT * FROM " + table + " WHERE group_ref=?")
    .all(c.groupRef);
  if (
    siblings.some(
      (s) =>
        !equal(s.grant_stamp, a.stamp) ||
        !equal(s.group_stamp, a.groupStamp) ||
        s.plan_digest !== c.planDigest ||
        s.group_size !== c.size ||
        s.binding_revision !== binding.revision ||
        s.group_position === c.position,
    )
  )
    return false;
  return (
    db
      .prepare("INSERT INTO " + table + " VALUES(?,?,?,?,?,?,?,?,?)")
      .run(
        r.id,
        binding.revision,
        a.stamp,
        a.groupStamp,
        a.mac,
        c.groupRef,
        c.planDigest,
        c.position,
        c.size,
      ).changes === 1
  );
}

export function matchesNativeReleaseGroupLedgerCredential(db, credential, row) {
  if (!eligible(row) || !isProductionNativeReleaseGroupAuthority(credential))
    return false;
  const s = db
    .prepare("SELECT * FROM " + table + " WHERE intent_id=?")
    .get(row.id);
  if (!s || !reference(s.binding_revision)) return false;
  const a = nativeReleaseGroupLedgerAttribution(
    credential,
    exact(row, s.binding_revision),
    entry(db, row, s),
  );
  return (
    !!a &&
    equal(s.grant_stamp, a.stamp) &&
    equal(s.group_stamp, a.groupStamp) &&
    equal(s.intent_mac, a.mac)
  );
}
