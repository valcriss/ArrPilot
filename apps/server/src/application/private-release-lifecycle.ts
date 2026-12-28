import { z } from "zod";
import {
  privateQueueLifecycleState,
  privateQueueOutput,
} from "./private-arr-queue.js";
import type { privateHistoryOutput } from "./private-arr-history.js";
import type { ObservedReleaseTransfer } from "./private-release-evidence-observation.js";

const count = z.int().min(0).max(25);
const unknown = { state: "unverified" as const };
const coverage = z.enum(["complete-first-page", "partial-first-page"]);
const queue = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("unverified") }),
  z.strictObject({
    state: z.literal("partial-first-page"),
    observedAt: z.iso.datetime(),
  }),
  z.strictObject({
    state: z.literal("not-observed"),
    observedAt: z.iso.datetime(),
  }),
  z.strictObject({
    state: z.literal("ambiguous"),
    observedAt: z.iso.datetime(),
  }),
  z.strictObject({
    state: z.literal("observed"),
    observedAt: z.iso.datetime(),
    reportedState: privateQueueLifecycleState,
    progress: z.int().min(0).max(100).nullable(),
  }),
]);
const history = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("unverified") }),
  z
    .strictObject({
      state: z.literal("observed"),
      coverage,
      observedAt: z.iso.datetime(),
      examined: count,
      totalRecords: z.int().min(0).max(2147483647),
      grabs: count,
      imports: count,
      failures: count,
      other: count,
      datesUnverified: count,
    })
    .refine(
      (h) =>
        h.examined === Math.min(25, h.totalRecords) &&
        h.coverage ===
          (h.totalRecords > 25
            ? "partial-first-page"
            : "complete-first-page") &&
        h.examined ===
          h.grabs + h.imports + h.failures + h.other + h.datesUnverified,
    ),
]);
export const privateReleaseLifecycle = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("unverified") }),
  z
    .strictObject({
      state: z.literal("observed"),
      basis: z.literal("reported-transfer-and-target-not-receipt"),
      queue,
      history,
      // These describe the target only, not the transfer or actual disk contents.
      targetFile: z.enum([
        "none-declared",
        "native-record-verified",
        "shared",
        "unverified",
      ]),
      diskFileVerified: z.literal(false),
    })
    .refine((v) => v.history.state === "observed" && v.history.grabs === 1),
]);
type Lifecycle = Extract<
  z.infer<typeof privateReleaseLifecycle>,
  { state: "observed" }
>;
const id = z.int().min(1).max(2147483647);
const rawPage = z.object({
  page: z.literal(1),
  pageSize: z.literal(25),
  totalRecords: z.int().min(0).max(2147483647),
  records: z.array(z.unknown()).max(25),
});
const rowIdentity = z.object({
  id,
  movieId: id.optional(),
  seriesId: id.optional(),
  episodeId: id.optional(),
  downloadId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,128}$/u)
    .optional()
    .nullable(),
});

/** Series-scoped queue may contain siblings. Never treat a series-only row
 * or missing transfer ID for the exact target as a negative observation. */
export function projectReleaseLifecycleQueue(
  transfer: ObservedReleaseTransfer,
  raw: unknown,
  output: z.infer<typeof privateQueueOutput>,
): Lifecycle["queue"] {
  const page = rawPage.safeParse(raw);
  if (
    !page.success ||
    output.state !== "observed" ||
    output.page !== 1 ||
    page.data.totalRecords !== output.totalRecords ||
    page.data.records.length !== output.rows.length ||
    output.rows.length !== Math.min(25, output.totalRecords)
  )
    return unknown;
  const media = transfer.identity.media;
  if (output.kind !== (media.kind === "movie" ? "radarr" : "sonarr"))
    return unknown;
  const rows = new Map<number, z.infer<typeof rowIdentity>>();
  for (const value of page.data.records) {
    const row = rowIdentity.safeParse(value);
    if (!row.success || rows.has(row.data.id)) return unknown;
    const r = row.data;
    if (
      media.kind === "movie"
        ? r.movieId !== media.movieId ||
          r.seriesId !== undefined ||
          r.episodeId !== undefined
        : r.seriesId !== media.seriesId || r.movieId !== undefined
    )
      return unknown;
    rows.set(r.id, r);
  }
  const matches = [];
  let unresolved = false;
  for (const out of output.rows) {
    const r = rows.get(out.queueId);
    if (!r) return unknown;
    if (
      media.kind === "episode" &&
      r.episodeId !== undefined &&
      r.episodeId !== media.episodeId
    ) {
      // A shared native transfer across episodes is not an exact singleton.
      if (
        r.downloadId?.toLowerCase() ===
        transfer.identity.downloadId.toLowerCase()
      )
        unresolved = true;
      continue;
    }
    if (
      !r.downloadId ||
      (media.kind === "episode" && r.episodeId === undefined)
    ) {
      unresolved = true;
      continue;
    }
    if (r.downloadId === transfer.identity.downloadId) matches.push(out);
    else if (
      r.downloadId.toLowerCase() === transfer.identity.downloadId.toLowerCase()
    )
      unresolved = true;
  }
  if (output.totalRecords > 25)
    return { state: "partial-first-page", observedAt: output.observedAt };
  if (unresolved || matches.length > 1)
    return { state: "ambiguous", observedAt: output.observedAt };
  const match = matches[0];
  return match
    ? {
        state: "observed",
        observedAt: output.observedAt,
        reportedState: match.state,
        progress: match.progress,
      }
    : { state: "not-observed", observedAt: output.observedAt };
}

/** A downstream history is useful only when the exact original grab remains
 * present and independently reverified. Never count earlier unrelated events
 * as import/failure of the observed grab. */
export function projectReleaseLifecycleHistory(
  transfer: ObservedReleaseTransfer,
  repeated: ObservedReleaseTransfer | null,
  output: z.infer<typeof privateHistoryOutput>,
): Lifecycle["history"] {
  if (
    output.state !== "observed" ||
    output.page !== 1 ||
    !output.relatedHistory ||
    !repeated ||
    repeated.eventId !== transfer.eventId ||
    repeated.occurredAt !== transfer.occurredAt ||
    JSON.stringify(repeated.identity) !== JSON.stringify(transfer.identity)
  )
    return unknown;
  const result = {
    state: "observed" as const,
    coverage:
      output.totalRecords > 25
        ? ("partial-first-page" as const)
        : ("complete-first-page" as const),
    observedAt: output.observedAt,
    examined: output.rows.length,
    totalRecords: output.totalRecords,
    grabs: 0,
    imports: 0,
    failures: 0,
    other: 0,
    datesUnverified: 0,
  };
  const earliest = Date.parse(transfer.occurredAt),
    latest = Date.parse(output.observedAt) + 120000;
  for (const row of output.rows) {
    const time = Date.parse(row.occurredAt ?? "");
    if (!Number.isFinite(time) || time < earliest || time > latest)
      result.datesUnverified++;
    else if (row.event === "grab-recorded") result.grabs++;
    else if (row.event === "import-recorded") result.imports++;
    else if (row.event === "failure-recorded") result.failures++;
    else result.other++;
  }
  const parsed = history.safeParse(result);
  return parsed.success && result.grabs === 1 ? parsed.data : unknown;
}
