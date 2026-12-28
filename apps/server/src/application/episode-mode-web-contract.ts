import { z } from "zod";
import {
  episodeModeReviewQuery,
  episodeModeConfirmQuery,
} from "./active-episode-monitoring-execution.js";
import { sonarrModeChildId } from "./sonarr-episode-mode-execution.js";
const source = episodeModeReviewQuery.shape.source,
  ref = z.uuidv4(),
  digest = z.string().regex(/^[a-f0-9]{64}$/u);
const noSubmit = z.strictObject({ state: z.literal("not-submitted") });
const counts = z.int().min(0).max(1500);
const summary = z
  .strictObject({
    configured: counts,
    eligible: counts,
    selected: counts,
    additions: counts,
    removals: counts,
    untouchedSpecials: counts,
    eligibleUndated: counts,
    seriesMonitored: z.boolean(),
  })
  .refine(
    (s) =>
      s.selected <= s.eligible &&
      s.additions <= s.selected &&
      s.removals <= s.eligible - s.selected &&
      s.eligibleUndated <= s.eligible &&
      s.configured <= s.eligible + s.untouchedSpecials,
  );
const visibleIdentity = {
  ...episodeModeReviewQuery.shape,
  asOfMs: z.int().positive(),
  summary,
};
const position = {
  seasonNumber: z.int().min(0).max(999),
  episodeNumber: z.int().min(0).max(999999),
};
const changed = z
  .strictObject({
    ...position,
    hasFile: z.boolean(),
    before: z.boolean(),
    after: z.boolean(),
    beforeEffective: z.boolean(),
    afterEffective: z.boolean(),
  })
  .refine((c) => c.before !== c.after);
const operation = z.enum(["remove-only", "add-only"]);
const changePosition = (c: { seasonNumber: number; episodeNumber: number }) =>
  c.seasonNumber + ":" + c.episodeNumber;
export const episodeModeReviewOutput = z.discriminatedUnion("state", [
  noSubmit,
  z
    .strictObject({
      state: z.enum([
        "series-disabled",
        "too-many-changes",
        "already-configured",
      ]),
      ...visibleIdentity,
    })
    .refine((r) =>
      r.state === "already-configured"
        ? r.summary.additions + r.summary.removals === 0
        : r.state === "too-many-changes"
          ? r.summary.additions + r.summary.removals > 100
          : !r.summary.seriesMonitored &&
            r.summary.additions > 0 &&
            r.summary.additions + r.summary.removals <= 100,
    ),
  z
    .strictObject({
      state: z.literal("episode-mode-review"),
      ...visibleIdentity,
      reviewId: ref,
      planDigest: digest,
      expiresInMs: z.literal(120000),
      changes: z.array(changed).min(1).max(100),
      steps: z
        .array(
          z.strictObject({
            operation,
            operationId: ref,
            count: z.int().min(1).max(100),
          }),
        )
        .min(1)
        .max(2),
      authorization: z.literal("confirmation-required"),
      atomic: z.literal(false),
      searchRequested: z.literal(false),
      seriesActivationRequested: z.literal(false),
      seasonFlagsChanged: z.literal(false),
      futurePolicyChanged: z.literal(false),
      fileMoveRequested: z.literal(false),
      downloadCancellation: z.literal(false),
    })
    .refine((r) => {
      const adds = r.changes.filter((x) => x.after).length,
        removes = r.changes.length - adds;
      const steps = [
        ...(removes ? [{ operation: "remove-only", count: removes }] : []),
        ...(adds ? [{ operation: "add-only", count: adds }] : []),
      ];
      return (
        r.summary.additions === adds &&
        r.summary.removals === removes &&
        (!adds || r.summary.seriesMonitored) &&
        (r.strategy !== "additive" || removes === 0) &&
        (r.includeSpecials || r.changes.every((c) => c.seasonNumber !== 0)) &&
        new Set(r.changes.map(changePosition)).size === r.changes.length &&
        r.changes.every(
          (c) =>
            c.beforeEffective === (r.summary.seriesMonitored && c.before) &&
            c.afterEffective === (r.summary.seriesMonitored && c.after),
        ) &&
        r.steps.length === steps.length &&
        r.steps.every(
          (s, i) =>
            s.operation === steps[i]!.operation &&
            s.count === steps[i]!.count &&
            s.operationId === sonarrModeChildId(r.reviewId, r.planDigest, i),
        )
      );
    }),
]);
export const episodeModeExecutionOutput = z.discriminatedUnion("state", [
  noSubmit,
  z.strictObject({
    state: z.literal("needs-reconciliation"),
    source,
    reviewId: ref,
    planDigest: digest,
  }),
  z
    .strictObject({
      state: z.literal("mode-execution"),
      source,
      seriesId: episodeModeReviewQuery.shape.seriesId,
      tvdbId: episodeModeReviewQuery.shape.tvdbId,
      reviewId: ref,
      planDigest: digest,
      atomic: z.literal(false),
      searchRequested: z.literal(false),
      finalObservation: z.enum([
        "matched",
        "changed-or-unavailable",
        "not-complete",
      ]),
      steps: z
        .array(
          z.strictObject({
            operation,
            operationId: ref,
            outcome: z.enum([
              "not-submitted",
              "not-attempted",
              "needs-reconciliation",
              "change-observed",
            ]),
          }),
        )
        .min(1)
        .max(2),
    })
    .refine((r) => {
      const observed = r.steps.every((s) => s.outcome === "change-observed");
      return (
        (r.finalObservation !== "matched" || observed) &&
        (r.steps.length !== 2 ||
          (r.steps[0]!.operation === "remove-only" &&
            r.steps[1]!.operation === "add-only" &&
            (r.steps[0]!.outcome === "change-observed" ||
              r.steps[1]!.outcome === "not-attempted"))) &&
        r.steps.every(
          (s, i) =>
            s.operationId === sonarrModeChildId(r.reviewId, r.planDigest, i),
        )
      );
    }),
]);
export const episodeModeCancelQuery = episodeModeConfirmQuery.omit({
  confirmedByUser: true,
});
export const episodeModeCancelOutput = z.discriminatedUnion("state", [
  noSubmit,
  z.strictObject({
    state: z.literal("review-cancelled"),
    source,
    reviewId: ref,
  }),
]);
export const prepareEpisodeModeWebInput = z
  .strictObject({
    action: z.literal("episode-mode-prepare"),
    draftId: source,
    query: episodeModeReviewQuery,
  })
  .refine((x) => x.draftId === x.query.source);
export const executeEpisodeModeWebInput = z
  .strictObject({
    action: z.literal("episode-mode-confirm"),
    draftId: source,
    query: episodeModeConfirmQuery,
  })
  .refine((x) => x.draftId === x.query.source);
export const cancelEpisodeModeWebInput = z
  .strictObject({
    action: z.literal("episode-mode-cancel"),
    draftId: source,
    query: episodeModeCancelQuery,
  })
  .refine((x) => x.draftId === x.query.source);
export function matchesEpisodeModeReview(
  r: z.infer<typeof episodeModeReviewOutput>,
  q: z.infer<typeof episodeModeReviewQuery>,
) {
  if (r.state === "not-submitted") return true;
  return (
    r.source === q.source &&
    r.seriesId === q.seriesId &&
    r.tvdbId === q.tvdbId &&
    r.strategy === q.strategy &&
    r.includeSpecials === q.includeSpecials &&
    JSON.stringify(r.mode) === JSON.stringify(q.mode)
  );
}
export function matchesEpisodeModeExecution(
  r: z.infer<typeof episodeModeExecutionOutput>,
  q: z.infer<typeof episodeModeConfirmQuery>,
) {
  return (
    r.state === "not-submitted" ||
    (r.source === q.source &&
      r.reviewId === q.reviewId &&
      r.planDigest === q.planDigest)
  );
}
