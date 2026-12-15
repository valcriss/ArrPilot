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
