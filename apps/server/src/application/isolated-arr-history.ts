import { z } from "zod";
import { isolatedReleaseComparisonRequest } from "./isolated-arr-release-projection.js";

export const nativeHistoryPageSize = 25;
const nativeId = z.int().min(1).max(2_147_483_647);
export const nativeHistoryTarget = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("film"), movieId: nativeId }),
  z.strictObject({
    kind: z.literal("episode"),
    seriesId: nativeId,
    episodeId: nativeId,
  }),
]);
export type NativeHistoryTarget = z.infer<typeof nativeHistoryTarget>;

const page = z.object({
  page: z.literal(1),
  pageSize: z.literal(nativeHistoryPageSize),
  totalRecords: z.int().min(0).max(2_147_483_647),
  records: z.array(z.unknown()).max(nativeHistoryPageSize),
});
const filmRow = z.object({
  id: nativeId,
  movieId: nativeId,
  eventType: z.string().max(40),
});
const episodeRow = z.object({
  id: nativeId,
  seriesId: nativeId,
  episodeId: nativeId,
  eventType: z.string().max(40),
});

const kinds = ["grabbed", "downloadFolderImported", "downloadFailed"] as const;
const labels = {
  grabbed: "grab-recorded",
  downloadFolderImported: "import-recorded",
  downloadFailed: "failure-recorded",
} as const;
export const isolatedNativeHistoryRequest = isolatedReleaseComparisonRequest;
export type IsolatedNativeHistoryRequest = z.infer<
  typeof isolatedNativeHistoryRequest
>;
const historyObservation = z.strictObject({
  status: z.enum(["empty", "observed", "unverified"]),
  evidence: z
    .array(
      z.enum([
        "grab-recorded",
        "import-recorded",
        "failure-recorded",
        "other-event-recorded",
      ]),
    )
    .max(4),
  receiptCorrelation: z.literal("not-established"),
  fileEvidence: z.literal("not-checked"),
});
export const isolatedNativeHistoryResult = z.union([
  historyObservation,
  z.strictObject({ status: z.literal("unavailable") }),
]);
type HistoryObservation = z.infer<typeof historyObservation>;
export type IsolatedNativeHistoryResult = z.infer<
  typeof isolatedNativeHistoryResult
>;
const limits = {
  receiptCorrelation: "not-established",
  fileEvidence: "not-checked",
} as const;
const unverified: HistoryObservation = {
  ...limits,
  status: "unverified",
  evidence: [],
};

/** Native history describes events for a catalogue item only. It never
 * establishes which ArrPilot receipt (if any) caused them or verifies a file. */
export function projectIsolatedArrHistory(
  target: NativeHistoryTarget,
  raw: unknown,
): HistoryObservation {
  const inspected = page.safeParse(raw);
  if (
    !inspected.success ||
    inspected.data.totalRecords !== inspected.data.records.length
  )
    return unverified;
  const { records } = inspected.data;
  if (records.length === 0) return { ...limits, status: "empty", evidence: [] };
  const ids = new Set<number>();
  const events = new Set<string>();
  for (const rawRow of records) {
    if (target.kind === "film") {
      const row = filmRow.safeParse(rawRow);
      if (
        !row.success ||
        row.data.movieId !== target.movieId ||
        ids.has(row.data.id)
      )
        return unverified;
      ids.add(row.data.id);
      events.add(row.data.eventType);
    } else {
      const row = episodeRow.safeParse(rawRow);
      if (
        !row.success ||
        row.data.seriesId !== target.seriesId ||
        row.data.episodeId !== target.episodeId ||
        ids.has(row.data.id)
      )
        return unverified;
      ids.add(row.data.id);
      events.add(row.data.eventType);
    }
  }
  const evidence: HistoryObservation["evidence"] = kinds
    .filter((kind) => events.delete(kind))
    .map((kind) => labels[kind]);
  if (events.size > 0) evidence.push("other-event-recorded");
  return { ...limits, status: "observed", evidence };
}

// This identity must come from an accepted request, not from a title or a
// user's free-form search. It must stay on the server and is not projected.
const nativeDownloadId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

type BoundHistory = Readonly<{
  source: string;
  payload: unknown;
}>;
export type AcceptedNativeRequest = Readonly<{
  source: string;
  target: NativeHistoryTarget;
  downloadId: string;
}>;

const nativeRequestEvidence = z.strictObject({
  status: z.enum(["unverified", "not-observed", "correlated"]),
  grabRecorded: z.boolean(),
  importRecorded: z.boolean(),
  failureRecorded: z.boolean(),
  fileEvidence: z.literal("not-checked"),
});
export type NativeRequestHistoryEvidence = z.infer<
  typeof nativeRequestEvidence
>;
export const isolatedReceiptHistoryResult = z.union([
  nativeRequestEvidence.extend({
    fixtureFileObservation: z
      .enum(["fixture-file-missing", "fixture-file-verified", "unverified"])
      .optional(),
  }),
  z.strictObject({ status: z.literal("unavailable") }),
]);
export type IsolatedReceiptHistoryResult = z.infer<
  typeof isolatedReceiptHistoryResult
>;
export const isolatedReceiptHistoryRequest = z.strictObject({
  source: isolatedNativeHistoryRequest.shape.source,
  receiptRef: z.string().regex(/^[A-Za-z0-9_-]{32,64}$/),
});
export type IsolatedReceiptHistoryRequest = z.infer<
  typeof isolatedReceiptHistoryRequest
>;

/** Keep event evidence separate from acceptance, transfer and file presence.
 * The caller supplies the identity of the source actually read. */
export function correlateNativeRequestHistory(
  request: AcceptedNativeRequest,
  observed: BoundHistory,
): NativeRequestHistoryEvidence {
  const absent = {
    grabRecorded: false,
    importRecorded: false,
    failureRecorded: false,
    fileEvidence: "not-checked",
  } as const;
  const target = nativeHistoryTarget.safeParse(request.target);
  if (
    !target.success ||
    request.source.length === 0 ||
    request.source !== observed.source ||
    !nativeDownloadId.safeParse(request.downloadId).success ||
    projectIsolatedArrHistory(target.data, observed.payload).status ===
      "unverified"
  )
    return { ...absent, status: "unverified" };

  const rows = page.parse(observed.payload).records;
  const matching = new Set<string>();
  const rowIdentity = z.object({
    eventType: z.string().max(40),
    downloadId: z.unknown().optional(),
  });
  for (const rawRow of rows) {
    const row = rowIdentity.parse(rawRow);
    if (row.downloadId === request.downloadId) matching.add(row.eventType);
  }
  const grabRecorded = matching.has("grabbed");
  const importRecorded = matching.has("downloadFolderImported");
  const failureRecorded = matching.has("downloadFailed");
  return {
    ...absent,
    status:
      grabRecorded || importRecorded || failureRecorded
        ? "correlated"
        : "not-observed",
    grabRecorded,
    importRecorded,
    failureRecorded,
  };
}
