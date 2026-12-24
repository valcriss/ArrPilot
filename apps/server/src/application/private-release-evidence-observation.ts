import { z } from "zod";
import {
  resolveHistoryTransferAnchor,
  type privateHistoryOutput,
} from "./private-arr-history.js";
import type {
  ReleaseEvidenceContext,
  ReleaseEvidenceFingerprint,
  ReleaseEvidenceFingerprints,
} from "./private-release-evidence-fingerprint.js";
const count = z.int().min(0).max(25);
export const privateReleaseEvidenceObservation = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("unavailable") }),
  z
    .strictObject({
      state: z.literal("observed"),
      basis: z.literal("reported-result-not-receipt-correlation"),
      examinedGrabEvents: count,
      torrentMatches: count,
      referenceMatches: count,
      conflicting: count,
      unverifiable: count,
      nonmatching: count,
    })
    .refine(
      (v) =>
        v.examinedGrabEvents ===
        v.torrentMatches +
          v.referenceMatches +
          v.conflicting +
          v.unverifiable +
          v.nonmatching,
    ),
]);
export type PrivateReleaseEvidenceObservation = z.infer<
  typeof privateReleaseEvidenceObservation
>;
const unavailable = { state: "unavailable" as const };
/** Request-local native identity. Never serialize or persist it. */
export type ObservedReleaseTransfer = {
  eventId: number;
  occurredAt: string;
  identity: NonNullable<ReturnType<typeof resolveHistoryTransferAnchor>>;
};
const id = z.int().min(1).max(2147483647);
const rawPage = z.object({
  page: z.literal(1),
  pageSize: z.literal(25),
  totalRecords: z.int().min(0).max(2147483647),
  records: z.array(z.unknown()).max(25),
});
const native = z.object({
  id,
  movieId: id.optional(),
  seriesId: id.optional(),
  episodeId: id.optional(),
  eventType: z.string(),
  date: z.string().optional().catch(undefined),
  data: z.record(z.string(), z.unknown()).optional().catch(undefined),
  downloadId: z.string().optional().catch(undefined),
});
function field(data: Record<string, unknown> | undefined, name: string) {
  const values = Object.entries(data ?? {})
    .filter(([key]) => key.toLowerCase() === name)
    .map(([, value]) => value);
  return values.length === 1 ? values[0] : undefined;
}
/** Only inspect the exact freshly observed target's grabbed events in the
 * displayed time window. A matching reported identity is never causal
 * attribution, never absence of duplicate, and never a receipt transition. */
export function projectReleaseEvidenceObservation({
  fingerprints,
  stored,
  context,
  history,
  raw,
  windowStart,
  onUniqueTransfer,
}: {
  fingerprints: ReleaseEvidenceFingerprints;
  stored: ReleaseEvidenceFingerprint;
  context: ReleaseEvidenceContext;
  history: z.infer<typeof privateHistoryOutput>;
  raw: unknown;
  windowStart: string;
  onUniqueTransfer?: (transfer: ObservedReleaseTransfer) => void;
}): PrivateReleaseEvidenceObservation {
  if (
    history.state !== "observed" ||
    history.page !== 1 ||
    !fingerprints.canCompare(stored, context)
  )
    return unavailable;
  const page = rawPage.safeParse(raw),
    start = Date.parse(windowStart),
    observed = Date.parse(history.observedAt);
  if (
    !page.success ||
    !Number.isFinite(start) ||
    !Number.isFinite(observed) ||
    page.data.totalRecords !== history.totalRecords ||
    page.data.records.length !== history.rows.length
  )
    return unavailable;
  const entries = new Map<number, z.infer<typeof native>>();
  for (const record of page.data.records) {
    const p = native.safeParse(record);
    if (!p.success || entries.has(p.data.id)) return unavailable;
    entries.set(p.data.id, p.data);
  }
  const target = context.target;
  if (history.kind !== (target.kind === "film" ? "radarr" : "sonarr"))
    return unavailable;
  const result = {
    state: "observed" as const,
    basis: "reported-result-not-receipt-correlation" as const,
    examinedGrabEvents: 0,
    torrentMatches: 0,
    referenceMatches: 0,
    conflicting: 0,
    unverifiable: 0,
    nonmatching: 0,
  };
  let candidate: ObservedReleaseTransfer | null = null;
  let uncertainTime = false;
  for (const row of history.rows) {
    const r = entries.get(row.eventId);
    if (
      !r ||
      (target.kind === "film"
        ? row.media.kind !== "movie" ||
          row.media.movieId !== target.movieId ||
          r.movieId !== target.movieId
        : row.media.kind !== "episode" ||
          row.media.seriesId !== target.seriesId ||
          row.media.episodeId !== target.episodeId ||
          r.seriesId !== target.seriesId ||
          r.episodeId !== target.episodeId)
    )
      return unavailable;
    const time = row.occurredAt === null ? NaN : Date.parse(row.occurredAt);
    if (
      row.event === "grab-recorded" &&
      (r.eventType !== "grabbed" ||
        (Number.isFinite(time)
          ? Date.parse(r.date ?? "") !== time
          : Number.isFinite(Date.parse(r.date ?? ""))))
    )
      return unavailable;
    if (!Number.isFinite(time) || time > observed + 120000)
      uncertainTime = true;
    if (
      row.event !== "grab-recorded" ||
      !Number.isFinite(time) ||
      time < start ||
      time > observed + 120000
    )
      continue;
    result.examinedGrabEvents++;
    const p = field(r.data, "protocol"),
      protocol = p === "1" ? "usenet" : p === "2" ? "torrent" : null,
      guid = field(r.data, "guid"),
      indexer = field(r.data, "indexer");
    if (!protocol) {
      result.unverifiable++;
      continue;
    }
    const material = {
      protocol,
      ...(typeof guid === "string" &&
      typeof indexer === "string" &&
      guid.trim() &&
      guid.length <= 8192 &&
      indexer.trim() &&
      indexer.length <= 120
        ? { guid, indexer }
        : {}),
      ...(protocol === "torrent" &&
      r.downloadId &&
      /^[A-Fa-f0-9]{40}$/u.test(r.downloadId)
        ? { infoHash: r.downloadId }
        : {}),
    };
    const comparison = fingerprints.compare(stored, context, material);
    if (comparison.state === "match") {
      if (comparison.basis === "torrent-hash") result.torrentMatches++;
      else result.referenceMatches++;
      if (row.occurredAt !== null && onUniqueTransfer) {
        const identity = resolveHistoryTransferAnchor(
          target.kind === "film" ? "Radarr" : "Sonarr",
          { page: 1, eventId: row.eventId },
          raw,
        );
        if (identity)
          candidate = {
            eventId: row.eventId,
            occurredAt: row.occurredAt,
            identity,
          };
      }
    } else if (comparison.state === "conflicting") result.conflicting++;
    else if (comparison.state === "no-match") result.nonmatching++;
    else result.unverifiable++;
  }
  const checked = privateReleaseEvidenceObservation.safeParse(result);
  if (
    checked.success &&
    candidate &&
    !uncertainTime &&
    page.data.totalRecords === page.data.records.length &&
    result.torrentMatches + result.referenceMatches === 1 &&
    result.conflicting === 0 &&
    result.unverifiable === 0 &&
    // The same native transfer must not identify a second grab, including
    // an older event outside this window.
    Array.from(entries.values()).filter(
      (r) =>
        r.eventType === "grabbed" &&
        r.downloadId?.toLowerCase() ===
          candidate!.identity.downloadId.toLowerCase(),
    ).length === 1
  )
    onUniqueTransfer?.(candidate);
  return checked.success ? checked.data : unavailable;
}
