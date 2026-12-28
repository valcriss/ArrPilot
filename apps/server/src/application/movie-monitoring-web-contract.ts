import { z } from "zod";
import {
  movieMonitoringInspectQuery,
  movieMonitoringPrepareQuery,
  movieMonitoringConfirmQuery,
  movieMonitoringReceiptQuery,
  movieMonitoringHistoryQuery,
  movieMonitoringUndoQuery,
} from "./active-movie-monitoring-execution.js";
const source = movieMonitoringInspectQuery.shape.source;
const id = z.int().positive().max(2147483647);
const identity = { source, tmdbId: id, nativeMovieId: id };
const title = z.string().min(1).max(200);
const year = z.int().min(1800).max(9999).nullable();
const denied = z.strictObject({ state: z.literal("not-submitted") });
const noSearch = z.literal(false);
export const movieMonitoringInspectionOutput = z.discriminatedUnion("state", [
  denied,
  z
    .strictObject({
      state: z.literal("movie-monitoring-inspection"),
      ...identity,
      title,
      year,
      monitored: z.boolean(),
      effectiveMonitored: z.boolean(),
      hasFile: z.boolean().nullable(),
      searchRequested: noSearch,
    })
    .refine((v) => v.monitored === v.effectiveMonitored),
]);
export const movieMonitoringReviewOutput = z.discriminatedUnion("state", [
  denied,
  z.strictObject({
    state: z.literal("already-configured"),
    ...identity,
    monitored: z.boolean(),
  }),
  z
    .strictObject({
      state: z.literal("movie-monitoring-review"),
      ...identity,
      title,
      year,
      proof: z.uuidv4(),
      expiresInMs: z.literal(120000),
      before: z.boolean(),
      after: z.boolean(),
      hasFile: z.boolean().nullable(),
      futureAutomaticSearchPossible: z.boolean(),
      searchRequested: noSearch,
      otherSettingsChanged: z.literal(false),
      authorization: z.literal("confirmation-required"),
    })
    .refine(
      (v) =>
        v.before !== v.after && v.futureAutomaticSearchPossible === v.after,
    ),
]);
export const movieMonitoringReceipt = z
  .strictObject({
    operationId: z.uuidv4(),
    source: source.nullable(),
    tmdbId: id,
    nativeMovieId: id,
    channel: z.enum(["web", "mcp"]),
    beforeMonitored: z.boolean(),
    monitored: z.boolean(),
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
    searchRequested: noSearch,
    download: z.literal("not-verified"),
  })
  .refine(
    (v) => v.beforeMonitored !== v.monitored && v.updatedAtMs >= v.createdAtMs,
  );
export const movieMonitoringExecutionOutput = z.discriminatedUnion("state", [
  denied,
  z.strictObject({ state: z.literal("needs-reconciliation") }),
  z.strictObject({
    state: z.literal("journal-result"),
    result: z.union([
      z.strictObject({
        state: z.enum(["recorded", "replayed"]),
        receipt: movieMonitoringReceipt,
      }),
      z.strictObject({
        state: z.enum(["conflict", "denied", "invalid", "unavailable"]),
      }),
    ]),
  }),
]);
export const movieMonitoringReceiptOutput = z.discriminatedUnion("state", [
  denied,
  z.strictObject({
    state: z.literal("movie-monitoring-receipt"),
    receipt: movieMonitoringReceipt,
  }),
]);
export const movieMonitoringUndoReviewOutput = z.discriminatedUnion("state", [
  denied,
  z
    .strictObject({
      state: z.literal("movie-monitoring-undo-review"),
      ...identity,
      title,
      year,
      proof: z.uuidv4(),
      undoOf: z.uuidv4(),
      expiresInMs: z.literal(120000),
      before: z.boolean(),
      after: z.boolean(),
      hasFile: z.boolean().nullable(),
      futureAutomaticSearchPossible: z.boolean(),
      searchRequested: noSearch,
      otherSettingsChanged: z.literal(false),
      authorization: z.literal("confirmation-required"),
      downloadCancellation: z.literal(false),
    })
    .refine(
      (v) =>
        v.before !== v.after &&
        v.futureAutomaticSearchPossible === v.after &&
        v.proof !== v.undoOf,
    ),
]);
export const movieMonitoringHistoryOutput = z.discriminatedUnion("state", [
  denied,
  z
    .strictObject({
      state: z.literal("movie-monitoring-history"),
      source,
      entries: z
        .array(
          z.strictObject({
            actor: z.string().min(1).max(128),
            receipt: movieMonitoringReceipt,
            undoOf: z.uuidv4().nullable(),
            events: z
              .array(
                z.strictObject({
                  observedAtMs: z.int().positive(),
                  state: movieMonitoringReceipt.shape.state,
                  reason: movieMonitoringReceipt.shape.reason,
                }),
              )
              .min(1)
              .max(8),
          }),
        )
        .max(50),
      next: movieMonitoringHistoryQuery.shape.before,
    })
    .refine(
      (v) =>
        v.entries.every(
          (e) =>
            e.receipt.source === v.source && e.undoOf !== e.receipt.operationId,
        ) &&
        new Set(v.entries.map((e) => e.receipt.operationId)).size ===
          v.entries.length &&
        (!v.next ||
          (v.entries.at(-1)?.receipt.operationId === v.next.operationId &&
            v.entries.at(-1)?.receipt.createdAtMs === v.next.createdAtMs)),
    ),
]);
export const prepareMovieMonitoringUndoWebInput = z
  .strictObject({
    action: z.literal("movie-monitoring-undo-prepare"),
    draftId: source,
    query: movieMonitoringUndoQuery,
  })
  .refine((v) => v.draftId === v.query.source);
export const movieMonitoringHistoryWebInput = z
  .strictObject({
    action: z.literal("movie-monitoring-history"),
    draftId: source,
    query: movieMonitoringHistoryQuery,
  })
  .refine((v) => v.draftId === v.query.source);
export const inspectMovieMonitoringWebInput = z
  .strictObject({
    action: z.literal("movie-monitoring-inspect"),
    draftId: source,
    query: movieMonitoringInspectQuery,
  })
  .refine((v) => v.draftId === v.query.source);
export const prepareMovieMonitoringWebInput = z
  .strictObject({
    action: z.literal("movie-monitoring-prepare"),
    draftId: source,
    query: movieMonitoringPrepareQuery,
  })
  .refine((v) => v.draftId === v.query.source);
export const executeMovieMonitoringWebInput = z
  .strictObject({
    action: z.literal("movie-monitoring-confirm"),
    draftId: source,
    query: movieMonitoringConfirmQuery,
  })
  .refine((v) => v.draftId === v.query.source);
export const readMovieMonitoringReceiptWebInput = z
  .strictObject({
    action: z.literal("movie-monitoring-receipt"),
    draftId: source,
    query: movieMonitoringReceiptQuery,
  })
  .refine((v) => v.draftId === v.query.source);
export const reconcileMovieMonitoringReceiptWebInput = z
  .strictObject({
    action: z.literal("movie-monitoring-reconcile"),
    draftId: source,
    query: movieMonitoringReceiptQuery,
  })
  .refine((v) => v.draftId === v.query.source);
export function matchesMovieMonitoringReview(raw: unknown, query: unknown) {
  const r = movieMonitoringReviewOutput.safeParse(raw),
    q = movieMonitoringPrepareQuery.safeParse(query);
  if (!r.success || !q.success) return false;
  const v = r.data;
  if (v.state === "not-submitted") return true;
  return (
    v.source === q.data.source &&
    v.tmdbId === q.data.tmdbId &&
    v.nativeMovieId === q.data.nativeMovieId &&
    (v.state === "already-configured"
      ? v.monitored === q.data.monitored
      : v.after === q.data.monitored)
  );
}
