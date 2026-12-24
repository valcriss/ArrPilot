import { z } from "zod";
import { privateHistoryOutput } from "./private-arr-history.js";
import { privateReleaseLifecycle } from "./private-release-lifecycle.js";
import { privateReleaseEvidenceObservation } from "./private-release-evidence-observation.js";
import {
  privateCommandReceipt,
  privateCommandJournalInput,
} from "./private-command-journal.js";

export const privateCommandStatusInput = z.strictObject({
  source: privateCommandJournalInput.shape.source,
  operationId: privateCommandReceipt.shape.operationId,
});
const status = z.enum([
  "queued",
  "started",
  "completed",
  "failed",
  "aborted",
  "cancelled",
  "orphaned",
]);
const common = {
  source: privateCommandStatusInput.shape.source,
  operationId: privateCommandStatusInput.shape.operationId,
  transfer: z.literal("not-checked"),
  file: z.literal("not-checked"),
};
const firstPageCount = z.int().min(0).max(25);
const releaseHistoryContext = z
  .strictObject({
    ...common,
    state: z.literal("release-history-context"),
    receiptState: z.enum(["accepted", "outcome-unknown"]),
    observedAt: z.iso.datetime(),
    windowStart: z.iso.datetime(),
    timeToleranceSeconds: z.literal(120),
    identity: z.literal("current-activation-target-only"),
    receiptCorrelation: z.literal("not-established"),
    releaseEvidence: privateReleaseEvidenceObservation.optional(),
    lifecycle: privateReleaseLifecycle.optional(),
    history: z
      .strictObject({
        coverage: z.enum(["complete-first-page", "partial-first-page"]),
        totalRecords: z.int().min(0).max(2_147_483_647),
        examined: firstPageCount,
        grabRecordedInWindow: firstPageCount,
        importRecordedInWindow: firstPageCount,
        failureRecordedInWindow: firstPageCount,
        otherEventsInWindow: firstPageCount,
        beforeWindow: firstPageCount,
        timeUnverified: firstPageCount,
      })
      .refine(
        (h) =>
          h.examined === Math.min(25, h.totalRecords) &&
          h.coverage ===
            (h.totalRecords > 25
              ? "partial-first-page"
              : "complete-first-page") &&
          h.examined ===
            h.grabRecordedInWindow +
              h.importRecordedInWindow +
              h.failureRecordedInWindow +
              h.otherEventsInWindow +
              h.beforeWindow +
              h.timeUnverified,
      ),
  })
  .refine(
    (value) =>
      Date.parse(value.windowStart) <= Date.parse(value.observedAt) &&
      (value.releaseEvidence?.state !== "observed" ||
        value.releaseEvidence.examinedGrabEvents ===
          value.history.grabRecordedInWindow) &&
      (value.lifecycle?.state !== "observed" ||
        (value.history.coverage === "complete-first-page" &&
          value.history.timeUnverified === 0 &&
          value.releaseEvidence?.state === "observed" &&
          value.releaseEvidence.torrentMatches +
            value.releaseEvidence.referenceMatches ===
            1 &&
          value.releaseEvidence.conflicting === 0 &&
          value.releaseEvidence.unverifiable === 0)),
  );
export const privateCommandStatusOutput = z.discriminatedUnion("state", [
  z.strictObject({
    ...common,
    state: z.literal("unverified"),
    reason: z.enum([
      "not-accepted-search",
      "source-binding-unknown",
      "source-binding-changed",
      "native-command-unverified",
      "not-admitted-grab",
      "native-history-unverified",
    ]),
  }),
  z.strictObject({
    ...common,
    state: z.literal("observed"),
    nativeCommandId: z.number().int().min(1).max(2147483647),
    status,
    queuedAt: z.iso.datetime(),
    observedAt: z.iso.datetime(),
    identity: z.literal("current-activation-command-target"),
  }),
  releaseHistoryContext,
]);
export type CommandStatusQuery = z.infer<typeof privateCommandStatusInput>;
export type CommandStatusOutput = z.infer<typeof privateCommandStatusOutput>;
export type LocalCommandReceipt = z.infer<typeof privateCommandReceipt>;
const maxSkewMs = 120_000;
const rawCommand = z.object({
  id: z.number().int().positive().max(2147483647),
  name: z.enum(["MoviesSearch", "EpisodeSearch"]),
  body: z.object({
    movieIds: z
      .array(z.number().int().positive().max(2147483647))
      .max(1)
      .optional(),
    episodeIds: z
      .array(z.number().int().positive().max(2147483647))
      .max(1)
      .optional(),
  }),
  status,
  queued: z.iso.datetime({ offset: true }),
});
export function commandEvidenceEligibility(receipt: LocalCommandReceipt) {
  if (
    receipt.operation !== "targeted-search" ||
    receipt.state !== "accepted" ||
    receipt.nativeCommandId === null ||
    receipt.dispatchAdmittedAt === null
  )
    return "not-accepted-search" as const;
  if (receipt.sourceBinding !== "current-activation")
    return receipt.sourceBinding === "changed"
      ? ("source-binding-changed" as const)
      : ("source-binding-unknown" as const);
  return null;
}
export function commandStatusUnknown(
  query: CommandStatusQuery,
  reason: Extract<CommandStatusOutput, { state: "unverified" }>["reason"],
): CommandStatusOutput {
  return {
    state: "unverified",
    ...query,
    reason,
    transfer: "not-checked",
    file: "not-checked",
  };
}
/** Exact native command ID, type, singleton target and bounded queue time.
 * Native command completion is still not transfer/import/file evidence. */
export function projectPrivateCommandStatus(
  receipt: LocalCommandReceipt,
  raw: unknown,
  now = new Date(),
): CommandStatusOutput | null {
  if (
    commandEvidenceEligibility(receipt) !== null ||
    receipt.dispatchAdmittedAt === null
  )
    return null;
  const parsed = rawCommand.safeParse(raw);
  if (!parsed.success || parsed.data.id !== receipt.nativeCommandId)
    return null;
  const { name, body, queued, status } = parsed.data;
  const target = receipt.target;
  const exact =
    target.kind === "film"
      ? name === "MoviesSearch" &&
        body.movieIds?.length === 1 &&
        body.movieIds[0] === target.movieId &&
        body.episodeIds === undefined
      : name === "EpisodeSearch" &&
        body.episodeIds?.length === 1 &&
        body.episodeIds[0] === target.episodeId &&
        body.movieIds === undefined;
  const time = Date.parse(queued),
    admitted = Date.parse(receipt.dispatchAdmittedAt),
    settled = Date.parse(receipt.updatedAt);
  if (
    !exact ||
    ![time, admitted, settled, now.valueOf()].every(Number.isFinite) ||
    settled < admitted ||
    time < admitted - maxSkewMs ||
    time > settled + maxSkewMs ||
    time > now.valueOf() + maxSkewMs
  )
    return null;
  return {
    state: "observed",
    source: receipt.sourceId,
    operationId: receipt.operationId,
    nativeCommandId: parsed.data.id,
    status,
    queuedAt: new Date(time).toISOString(),
    observedAt: now.toISOString(),
    identity: "current-activation-command-target",
    transfer: "not-checked",
    file: "not-checked",
  };
}

/** A released grab has no native command ID; an exact target history is useful
 * context but not evidence that that receipt caused any of its events. */
export function releaseHistoryEligibility(receipt: LocalCommandReceipt) {
  if (
    receipt.operation !== "release-grab" ||
    (receipt.state !== "accepted" && receipt.state !== "outcome-unknown") ||
    receipt.nativeCommandId !== null ||
    receipt.dispatchAdmittedAt === null
  )
    return "not-admitted-grab" as const;
  if (receipt.sourceBinding !== "current-activation")
    return receipt.sourceBinding === "changed"
      ? ("source-binding-changed" as const)
      : ("source-binding-unknown" as const);
  return null;
}

/** Read-only target-time context. No raw native reference, event IDs, or
 * inference of receipt causality, transfer state, import/file availability.
 * Unknown dates and unexamined pages remain explicit. */
export function projectPrivateReleaseHistoryContext(
  receipt: LocalCommandReceipt,
  raw: unknown,
  now = new Date(),
): CommandStatusOutput | null {
  if (
    releaseHistoryEligibility(receipt) !== null ||
    receipt.dispatchAdmittedAt === null ||
    (receipt.state !== "accepted" && receipt.state !== "outcome-unknown")
  )
    return null;
  const parsed = privateHistoryOutput.safeParse(raw);
  if (
    !parsed.success ||
    parsed.data.state !== "observed" ||
    parsed.data.page !== 1 ||
    parsed.data.appliedFilters !== undefined ||
    parsed.data.relatedHistory !== undefined
  )
    return null;
  const value = parsed.data,
    target = receipt.target;
  if (
    value.kind !== (target.kind === "film" ? "radarr" : "sonarr") ||
    value.rows.some((row) =>
      target.kind === "film"
        ? row.media.kind !== "movie" || row.media.movieId !== target.movieId
        : row.media.kind !== "episode" ||
          row.media.seriesId !== target.seriesId ||
          row.media.episodeId !== target.episodeId,
    )
  )
    return null;
  const admitted = Date.parse(receipt.dispatchAdmittedAt),
    settled = Date.parse(receipt.updatedAt),
    observed = Date.parse(value.observedAt),
    clock = now.valueOf();
  if (
    ![admitted, settled, observed, clock].every(Number.isFinite) ||
    settled < admitted ||
    observed < admitted - maxSkewMs ||
    observed > clock + maxSkewMs ||
    settled > observed + maxSkewMs
  )
    return null;
  const start = admitted - maxSkewMs;
  if (start < 0 || !Number.isFinite(new Date(start).valueOf())) return null;
  const history = {
    coverage:
      value.totalRecords > 25
        ? ("partial-first-page" as const)
        : ("complete-first-page" as const),
    totalRecords: value.totalRecords,
    examined: value.rows.length,
    grabRecordedInWindow: 0,
    importRecordedInWindow: 0,
    failureRecordedInWindow: 0,
    otherEventsInWindow: 0,
    beforeWindow: 0,
    timeUnverified: 0,
  };
  for (const entry of value.rows) {
    const time = entry.occurredAt === null ? NaN : Date.parse(entry.occurredAt);
    if (!Number.isFinite(time) || time > observed + maxSkewMs)
      history.timeUnverified++;
    else if (time < start) history.beforeWindow++;
    else if (entry.event === "grab-recorded") history.grabRecordedInWindow++;
    else if (entry.event === "import-recorded")
      history.importRecordedInWindow++;
    else if (entry.event === "failure-recorded")
      history.failureRecordedInWindow++;
    else history.otherEventsInWindow++;
  }
  const result = releaseHistoryContext.safeParse({
    state: "release-history-context",
    source: receipt.sourceId,
    operationId: receipt.operationId,
    receiptState: receipt.state,
    observedAt: value.observedAt,
    windowStart: new Date(start).toISOString(),
    timeToleranceSeconds: 120,
    identity: "current-activation-target-only",
    receiptCorrelation: "not-established",
    transfer: "not-checked",
    file: "not-checked",
    history,
  });
  return result.success ? result.data : null;
}
