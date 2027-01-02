import { createHash, timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";
import {
  isProductionNativeEpisodeModeAuthority,
  productionNativeEpisodeModeContext,
  productionNativeEpisodeModePlanStamp,
  checkProductionNativeEpisodeModeAuthority,
  nativeEpisodeModeLedgerAttribution,
} from "./production-oauth-read-grant.mjs";
const reference = (v) => typeof v === "string" && /^[a-f0-9]{64}$/u.test(v);
const equal = (a, b) =>
  reference(a) &&
  reference(b) &&
  timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
const table = "oauth_prod_native_episode_mode_intents";
const operation = "episode-monitoring";

// Canonical immutable plan digest, distinct from the user-visible mode
// planDigest. Covers the exact child write, its expected independent
// observation and the cross-ledger decision fence. Both the trusted
// coordinator and transactional ledger use this deterministic encoding.
export function nativeEpisodeModePlanHash(plan) {
  const i = plan?.intent,
    m = plan?.modeStep;
  if (!i || !m || !Array.isArray(i.targets) || !Array.isArray(plan.changedIds))
    return null;
  try {
    const values = [
      "arrpilot-episode-mode-ledger-plan-v1",
      i.operationId,
      i.source,
      i.activationId,
      i.writeEpoch,
      i.revision,
      i.channel,
      i.seriesId,
      i.tvdbId,
      i.operation,
      i.includeSpecials,
      i.evidenceDigest,
      [...i.targets]
        .sort((a, b) => a.id - b.id)
        .map((t) => [t.id, t.tvdbId, t.seasonNumber, t.episodeNumber]),
      [...plan.changedIds].sort((a, b) => a - b),
      plan.expectedObservationDigest,
      m.reviewId,
      m.step,
      m.decisionDigest,
      m.beforeObservationDigest,
      m.priorOperationId,
    ];
    if (values.some((v) => v === undefined) || plan.undo !== undefined)
      return null;
    return createHash("sha256").update(JSON.stringify(values)).digest("hex");
  } catch {
    return null;
  }
}
export function nativeEpisodeModePlanAllowed(token, plan) {
  const c = productionNativeEpisodeModeContext(token),
    i = plan?.intent,
    m = plan?.modeStep;
  return (
    !!c &&
    c.stage === "child" &&
    !!i &&
    !!m &&
    i.channel === "mcp" &&
    i.seriesId === c.seriesId &&
    i.tvdbId === c.tvdbId &&
    i.operationId === c.childId &&
    m.reviewId === c.reviewId &&
    m.step === c.step &&
    i.targets.length === plan.changedIds.length &&
    i.targets.length <= 100 &&
    nativeEpisodeModePlanHash(plan) === c.planHash
  );
}
const rowFor = (db, id) =>
  db.prepare("SELECT * FROM arr_episode_monitoring_intents WHERE id=?").get(id);
const stepFor = (db, id) =>
  db.prepare("SELECT * FROM arr_episode_mode_steps WHERE intent_id=?").get(id);
const attributionRow = (db, id) =>
  db.prepare("SELECT * FROM " + table + " WHERE intent_id=?").get(id);
const exact = (row) => ({
  actor: row.creator_id,
  source: row.instance_id,
  operation,
  revision: row.revision,
  activationId: row.activation_id,
  writeEpoch: row.write_epoch,
});
function entry(row, step, planDigest) {
  if (!row || !step || !reference(planDigest)) return null;
  try {
    const planHash = nativeEpisodeModePlanHash({
      intent: {
        operationId: row.id,
        source: row.instance_id,
        activationId: row.activation_id,
        writeEpoch: row.write_epoch,
        revision: row.revision,
        channel: row.channel,
        seriesId: row.series_id,
        tvdbId: row.tvdb_id,
        operation: row.operation,
        includeSpecials: !!row.include_specials,
        evidenceDigest: row.evidence_digest,
        targets: JSON.parse(row.targets_json),
      },
      changedIds: JSON.parse(row.changed_ids_json),
      expectedObservationDigest: row.expected_observation_digest,
      modeStep: {
        reviewId: step.review_id,
        step: step.step,
        decisionDigest: step.decision_digest,
        beforeObservationDigest: step.before_observation_digest,
        priorOperationId: step.prior_intent_id,
      },
    });
    return planHash
      ? {
          seriesId: row.series_id,
          tvdbId: row.tvdb_id,
          intentId: row.id,
          reviewId: step.review_id,
          planDigest,
          step: step.step,
          planHash,
        }
      : null;
  } catch {
    return null;
  }
}
export function hasNativeEpisodeModeAttribution(db, row) {
  return !!row && !!attributionRow(db, row.id);
}
export function nativeEpisodeModePredecessorMatches(db, token, plan) {
  if (!isProductionNativeEpisodeModeAuthority(token)) return true;
  if (!nativeEpisodeModePlanAllowed(token, plan)) return false;
  const m = plan.modeStep,
    c = productionNativeEpisodeModeContext(token);
  if (m.step === 1) return true;
  const prior = attributionRow(db, m.priorOperationId);
  return (
    !!prior &&
    prior.review_id === c.reviewId &&
    prior.plan_digest === c.planDigest &&
    prior.step === 1 &&
    equal(prior.plan_stamp, productionNativeEpisodeModePlanStamp(token))
  );
}
export function attachNativeEpisodeModeLedgerCredential(db, token, row, now) {
  const c = productionNativeEpisodeModeContext(token);
  if (!db.isTransaction || c?.stage !== "child" || !row) return false;
  const stored = rowFor(db, row.id),
    step = stepFor(db, row.id);
  if (
    !stored ||
    stored.channel !== "mcp" ||
    stored.state !== "reserved" ||
    !step ||
    !checkProductionNativeEpisodeModeAuthority(token, db, exact(stored), now)
  )
    return false;
  const evidence = entry(stored, step, c.planDigest);
  const a =
    evidence &&
    nativeEpisodeModeLedgerAttribution(token, exact(stored), evidence);
  return (
    !!a &&
    db
      .prepare(
        "INSERT INTO " +
          table +
          "(intent_id,grant_stamp,plan_stamp,intent_mac,review_id,plan_digest,step) VALUES(?,?,?,?,?,?,?)",
      )
      .run(
        stored.id,
        a.stamp,
        a.planStamp,
        a.mac,
        c.reviewId,
        c.planDigest,
        c.step,
      ).changes === 1
  );
}
export function matchesNativeEpisodeModeLedgerCredential(db, token, row) {
  if (!row) return false;
  const stored = attributionRow(db, row.id);
  if (!isProductionNativeEpisodeModeAuthority(token)) return !stored;
  if (!stored) return false;
  const r = rowFor(db, row.id),
    step = stepFor(db, row.id),
    e = entry(r, step, stored.plan_digest);
  if (
    !r ||
    !step ||
    !e ||
    r.channel !== "mcp" ||
    stored.review_id !== e.reviewId ||
    stored.step !== e.step
  )
    return false;
  const a = nativeEpisodeModeLedgerAttribution(token, exact(r), e);
  return (
    !!a &&
    equal(a.stamp, stored.grant_stamp) &&
    equal(a.planStamp, stored.plan_stamp) &&
    equal(a.mac, stored.intent_mac)
  );
}
