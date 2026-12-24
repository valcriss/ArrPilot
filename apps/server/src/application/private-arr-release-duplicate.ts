import { createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import type { IsolatedReleaseTarget } from "./isolated-arr-release-projection.js";
import type { privateQueueOutput } from "./private-arr-queue.js";
import type { privateHistoryOutput } from "./private-arr-history.js";

const secret = randomBytes(32);
const id = z.int().positive().max(2_147_483_647);
const hash = z.string().regex(/^[a-fA-F0-9]{40}$/u);
const label = z.string().min(1).max(120);
const guid = z.string().min(1).max(8192);
const protocol = z.enum(["torrent", "usenet"]);
const rawRelease = z.object({
  guid: guid.optional().catch(undefined),
  indexer: label.optional().catch(undefined),
  protocol: protocol.optional().catch(undefined),
  infoHash: hash.optional().catch(undefined),
});
function key(target: IsolatedReleaseTarget, fields: unknown[]) {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["arrpilot-release-duplicate-v1", target, fields]))
    .digest("hex");
}
export type DuplicateKeys = { torrent?: string; reference?: string };
/** A release's torrent hash and historical GUID/name reference are distinct
 * evidence. Never compare a generic Usenet DownloadId to a release GUID. */
export function releaseDuplicateKeys(
  target: IsolatedReleaseTarget,
  raw: unknown,
): DuplicateKeys {
  const p = rawRelease.safeParse(raw);
  if (!p.success) return {};
  const r = p.data;
  return {
    ...(r.protocol === "torrent" && r.infoHash
      ? { torrent: key(target, ["torrent", r.infoHash.toUpperCase()]) }
      : {}),
    ...(r.guid && r.indexer && r.protocol
      ? {
          reference: key(target, [
            "reported-reference",
            r.guid,
            r.indexer,
            r.protocol,
          ]),
        }
      : {}),
  };
}
const native = z.object({
  id,
  movieId: id.optional(),
  seriesId: id.optional(),
  episodeId: id.optional(),
  downloadId: hash.optional().catch(undefined),
  protocol: protocol.optional().catch(undefined),
  data: z.record(z.string(), z.unknown()).optional().catch(undefined),
});
const page = z.object({ records: z.array(z.unknown()).max(25) });
function matchesTarget(
  target: IsolatedReleaseTarget,
  row: z.infer<typeof native>,
) {
  return target.kind === "film"
    ? row.movieId === target.movieId
    : row.seriesId === target.seriesId && row.episodeId === target.episodeId;
}
function exactField(data: Record<string, unknown> | undefined, field: string) {
  if (!data) return undefined;
  const values = Object.entries(data)
    .filter(([k]) => k.toLowerCase() === field)
    .map(([, v]) => v);
  return values.length === 1 ? values[0] : undefined;
}
const matches = z
  .array(
    z.strictObject({
      rowId: id,
      basis: z.enum(["torrent-hash", "reported-reference"]),
    }),
  )
  .max(25);
const evidencePage = z
  .discriminatedUnion("state", [
    z.strictObject({ state: z.literal("unavailable") }),
    z.strictObject({
      state: z.literal("observed"),
      observedAt: z.iso.datetime(),
      examined: z.int().min(0).max(25),
      totalRecords: z.int().min(0).max(2_147_483_647),
      more: z.boolean(),
      matches,
    }),
  ])
  .refine(
    (value) =>
      value.state === "unavailable" ||
      (value.matches.length <= value.examined &&
        value.examined <= Math.min(25, value.totalRecords) &&
        value.more === value.totalRecords > 25 &&
        new Set(value.matches.map((m) => m.rowId)).size ===
          value.matches.length),
  );
export const duplicateEvidence = z
  .strictObject({
    scope: z.literal("first-queue-and-history-pages"),
    nativeFilter: z.enum(["movie", "series"]),
    historyFilter: z.literal("episode").optional(),
    queue: evidencePage,
    history: evidencePage,
    result: z.enum(["matching-evidence", "not-proven"]),
  })
  .refine((value) => {
    const queue = value.queue.state === "observed" ? value.queue.matches : [];
    const history =
      value.history.state === "observed" ? value.history.matches : [];
    return (
      (value.historyFilter === undefined || value.nativeFilter === "series") &&
      queue.every((m) => m.basis === "torrent-hash") &&
      value.result ===
        (queue.length + history.length > 0 ? "matching-evidence" : "not-proven")
    );
  });
export type DuplicateEvidence = z.infer<typeof duplicateEvidence>;
type Queue = z.infer<typeof privateQueueOutput>;
type History = z.infer<typeof privateHistoryOutput>;
type PageEvidence = z.infer<typeof evidencePage>;

export function createPreparedDuplicateReader(
  target: IsolatedReleaseTarget,
  keys: DuplicateKeys,
  exactEpisodeHistory = false,
) {
  let queueMatches: z.infer<typeof matches> = [],
    historyMatches: z.infer<typeof matches> = [];
  function collect(
    raw: unknown,
    allowed: ReadonlySet<number>,
    history: boolean,
  ) {
    const data = page.safeParse(raw);
    if (!data.success) return [];
    const result: z.infer<typeof matches> = [];
    for (const entry of data.data.records) {
      const p = native.safeParse(entry);
      if (
        !p.success ||
        !allowed.has(p.data.id) ||
        !matchesTarget(target, p.data)
      )
        continue;
      const r = p.data;
      // The pinned HistoryService writes Protocol="2" (torrent) or "1"
      // (Usenet) on Grabbed events, together with Guid and Indexer name.
      const nativeProtocol = history
        ? exactField(r.data, "protocol")
        : r.protocol;
      const reportedProtocol = history
        ? nativeProtocol === "2"
          ? "torrent"
          : nativeProtocol === "1"
            ? "usenet"
            : null
        : r.protocol;
      if (
        reportedProtocol === "torrent" &&
        keys.torrent &&
        r.downloadId &&
        key(target, ["torrent", r.downloadId.toUpperCase()]) === keys.torrent
      ) {
        result.push({ rowId: r.id, basis: "torrent-hash" });
        continue;
      }
      if (history && keys.reference && reportedProtocol) {
        const g = guid.safeParse(exactField(r.data, "guid")),
          i = label.safeParse(exactField(r.data, "indexer"));
        if (
          g.success &&
          i.success &&
          key(target, [
            "reported-reference",
            g.data,
            i.data,
            reportedProtocol,
          ]) === keys.reference
        )
          result.push({ rowId: r.id, basis: "reported-reference" });
      }
    }
    return result;
  }
  function report(
    value: Queue | History,
    found: z.infer<typeof matches>,
  ): PageEvidence {
    if (value.state !== "observed") return { state: "unavailable" };
    return {
      state: "observed",
      observedAt: value.observedAt,
      examined: value.rows.length,
      totalRecords: value.totalRecords,
      more: value.totalRecords > 25,
      matches: found,
    };
  }
  return {
    queue(raw: unknown, value: Queue) {
      queueMatches =
        value.state === "observed"
          ? collect(
              raw,
              new Set(
                value.rows
                  .filter((r) => r.telemetry?.protocol === "torrent")
                  .map((r) => r.queueId),
              ),
              false,
            )
          : [];
    },
    history(raw: unknown, value: History) {
      historyMatches =
        value.state === "observed"
          ? collect(
              raw,
              new Set(
                value.rows
                  .filter((r) => r.event === "grab-recorded")
                  .map((r) => r.eventId),
              ),
              true,
            )
          : [];
    },
    finish(queue: Queue, history: History): DuplicateEvidence {
      const q = report(queue, queueMatches),
        h = report(history, historyMatches);
      return duplicateEvidence.parse({
        scope: "first-queue-and-history-pages",
        nativeFilter: target.kind === "film" ? "movie" : "series",
        ...(exactEpisodeHistory && target.kind === "episode"
          ? { historyFilter: "episode" as const }
          : {}),
        queue: q,
        history: h,
        result:
          (q.state === "observed" && q.matches.length > 0) ||
          (h.state === "observed" && h.matches.length > 0)
            ? "matching-evidence"
            : "not-proven",
      });
    },
  };
}
