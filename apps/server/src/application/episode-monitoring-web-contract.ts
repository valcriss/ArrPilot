import { z } from "zod";
import {
  episodeMonitoringInspectQuery,
  episodeMonitoringPrepareQuery,
  episodeMonitoringConfirmQuery,
  episodeMonitoringReceiptQuery,
} from "./active-episode-monitoring-execution.js";
const source = episodeMonitoringInspectQuery.shape.source,
  id = z.int().positive().max(2147483647);
const position = {
  seasonNumber: z.int().min(0).max(999),
  episodeNumber: z.int().min(0).max(999999),
};
const operation = z.enum(["add-only", "remove-only"]);
const identity = { source, seriesId: id, tvdbId: id };
const denied = z.strictObject({ state: z.literal("not-submitted") });
const noEffect = {
  seriesActivationRequested: z.literal(false),
  searchRequested: z.literal(false),
};
const distinctPositions = (
  v: readonly { seasonNumber: number; episodeNumber: number }[],
) =>
  new Set(v.map((x) => x.seasonNumber + ":" + x.episodeNumber)).size ===
  v.length;
export const episodeMonitoringInspectionOutput = z.discriminatedUnion("state", [
  denied,
  z.strictObject({
    state: z.literal("episode-monitoring-inspection"),
    ...identity,
    seriesMonitored: z.boolean(),
    episodes: z
      .array(
        z.strictObject({
          ...position,
          monitored: z.boolean(),
          hasFile: z.boolean(),
        }),
      )
      .max(1500)
      .refine(distinctPositions),
    searchRequested: z.literal(false),
  }),
]);
export const episodeMonitoringReviewOutput = z.discriminatedUnion("state", [
  denied,
  z.strictObject({
    state: z.literal("already-configured"),
    ...identity,
    operation,
  }),
  z
    .strictObject({
      state: z.literal("episode-monitoring-review"),
      ...identity,
      operation,
      proof: z.uuidv4(),
      expiresInMs: z.literal(120000),
      episodes: z
        .array(
          z.strictObject({
            ...position,
            before: z.boolean(),
            after: z.boolean(),
            hasFile: z.boolean(),
          }),
        )
        .min(1)
        .max(100)
        .refine(distinctPositions),
      includeSpecials: z.boolean(),
      ...noEffect,
      seasonFlagsChanged: z.literal(false),
      futurePolicyChanged: z.literal(false),
      authorization: z.literal("confirmation-required"),
    })
    .refine(
      (r) =>
        r.includeSpecials === r.episodes.some((e) => e.seasonNumber === 0) &&
        r.episodes.every((e) => e.after === (r.operation === "add-only")) &&
        r.episodes.some((e) => e.before !== e.after),
    ),
]);
const receipt = z
  .strictObject({
    operationId: z.uuidv4(),
    source: source.nullable(),
    seriesId: id,
    tvdbId: id,
    operation,
    targets: z
      .array(z.strictObject({ id, tvdbId: id.nullable(), ...position }))
      .min(1)
      .max(100)
      .refine(
        (v) =>
          distinctPositions(v) && new Set(v.map((x) => x.id)).size === v.length,
      ),
    changedIds: z
      .array(id)
      .min(1)
      .max(100)
      .refine((v) => new Set(v).size === v.length),
    state: z.enum([
      "reserved",
      "dispatching",
      "reported",
      "outcome-unknown",
      "change-observed",
      "refused",
    ]),
    reason: z.enum([
      "confirmed",
      "claimed",
      "dispatch-admitted",
      "native-reported",
      "transport-unknown",
      "restored-uncertain",
      "restart-uncertain",
      "authorization-changed",
      "change-observed",
      "revoked-before-dispatch",
      "preflight-refused",
      "interrupted-before-dispatch",
    ]),
    createdAtMs: z.int().positive(),
    updatedAtMs: z.int().positive(),
    ...noEffect,
  })
  .refine(
    (r) =>
      r.updatedAtMs >= r.createdAtMs &&
      r.changedIds.every((id) => r.targets.some((t) => t.id === id)),
  );
export const episodeMonitoringExecutionOutput = z.discriminatedUnion("state", [
  denied,
  z.strictObject({ state: z.literal("needs-reconciliation") }),
  z.strictObject({
    state: z.literal("journal-result"),
    result: z.union([
      z.strictObject({ state: z.enum(["recorded", "replayed"]), receipt }),
      z.strictObject({
        state: z.enum(["conflict", "denied", "invalid", "unavailable"]),
      }),
    ]),
  }),
]);
export const episodeMonitoringReceiptOutput = z.discriminatedUnion("state", [
  denied,
  z.strictObject({ state: z.literal("episode-monitoring-receipt"), receipt }),
]);
export const inspectEpisodeMonitoringWebInput = z
  .strictObject({
    action: z.literal("episode-monitoring-inspect"),
    draftId: source,
    query: episodeMonitoringInspectQuery,
  })
  .refine((x) => x.draftId === x.query.source);
export const prepareEpisodeMonitoringWebInput = z
  .strictObject({
    action: z.literal("episode-monitoring-prepare"),
    draftId: source,
    query: episodeMonitoringPrepareQuery,
  })
  .refine((x) => x.draftId === x.query.source);
export const executeEpisodeMonitoringWebInput = z
  .strictObject({
    action: z.literal("episode-monitoring-confirm"),
    draftId: source,
    query: episodeMonitoringConfirmQuery,
  })
  .refine((x) => x.draftId === x.query.source);
export const readEpisodeMonitoringReceiptWebInput = z
  .strictObject({
    action: z.literal("episode-monitoring-receipt"),
    draftId: source,
    query: episodeMonitoringReceiptQuery,
  })
  .refine((x) => x.draftId === x.query.source);
export const reconcileEpisodeMonitoringReceiptWebInput = z
  .strictObject({
    action: z.literal("episode-monitoring-reconcile"),
    draftId: source,
    query: episodeMonitoringReceiptQuery,
  })
  .refine((x) => x.draftId === x.query.source);

export function matchesEpisodeMonitoringReview(
  value: z.infer<typeof episodeMonitoringReviewOutput>,
  query: z.infer<typeof episodeMonitoringPrepareQuery>,
) {
  if (value.state === "not-submitted") return true;
  if (
    value.source !== query.source ||
    value.seriesId !== query.seriesId ||
    value.tvdbId !== query.tvdbId ||
    value.operation !== query.operation
  )
    return false;
  return (
    value.state === "already-configured" ||
    (value.includeSpecials === query.includeSpecials &&
      value.episodes.length === query.positions.length &&
      value.episodes.every((e) =>
        query.positions.some(
          (p) =>
            p.seasonNumber === e.seasonNumber &&
            p.episodeNumber === e.episodeNumber,
        ),
      ))
  );
}
