import { createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import type { privateQueueOutput } from "./private-arr-queue.js";
import type { privateHistoryOutput } from "./private-arr-history.js";

type Queue = z.infer<typeof privateQueueOutput>;
type History = z.infer<typeof privateHistoryOutput>;
const id = z.int().positive().max(2_147_483_647);
const count = z.int().min(0).max(25);
const identity = z.object({
  id,
  downloadId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u),
  movieId: id.optional(),
  seriesId: id.optional(),
  episodeId: id.optional(),
});
const page = z.object({ records: z.array(z.unknown()).max(25) });
const transferable = new Set([
  "grab-recorded",
  "import-recorded",
  "failure-recorded",
  "ignored-recorded",
]);
export const privateTransferLinks = z.strictObject({
  scope: z.literal("current-queue-and-history-pages"),
  linkableQueueEntries: count,
  linkableHistoryEvents: count,
  ambiguousQueueEntries: count,
  links: z.array(z.strictObject({ queueId: id, eventId: id })).max(25),
});
type Links = z.infer<typeof privateTransferLinks>;

/** Only use native identifiers from the same authorized source/media read.
 * Fingerprints are keyed per read: no download ID or reusable hash is exposed.
 * Missing identities, packs without episode IDs and ambiguous queue keys cannot
 * establish a link. Events outside these pages remain unknown. */
export function createPrivateTransferLinker(
  kind: "Sonarr" | "Radarr",
  nativeId: number,
) {
  const key = randomBytes(32);
  let queueKeys = new Map<number, string>();
  let historyKeys = new Map<number, string>();
  function collect(raw: unknown, allowed: ReadonlySet<number>) {
    const result = new Map<number, string>();
    const parsed = page.safeParse(raw);
    if (!parsed.success) return result;
    for (const rawRow of parsed.data.records) {
      const row = identity.safeParse(rawRow);
      if (!row.success || !allowed.has(row.data.id)) continue;
      const { movieId, seriesId, episodeId, downloadId, id: rowId } = row.data;
      if (
        kind === "Radarr"
          ? movieId !== nativeId
          : seriesId !== nativeId || episodeId === undefined
      )
        continue;
      result.set(
        rowId,
        createHmac("sha256", key)
          .update(
            JSON.stringify([
              kind,
              nativeId,
              kind === "Sonarr" ? episodeId : null,
              downloadId,
            ]),
          )
          .digest("hex"),
      );
    }
    return result;
  }
  function dispose() {
    key.fill(0);
    queueKeys.clear();
    historyKeys.clear();
  }
  return {
    dispose,
    queue(raw: unknown, value: Queue) {
      queueKeys =
        value.state === "observed"
          ? collect(raw, new Set(value.rows.map((r) => r.queueId)))
          : new Map();
    },
    history(raw: unknown, value: History) {
      historyKeys =
        value.state === "observed"
          ? collect(
              raw,
              new Set(
                value.rows
                  .filter((r) => transferable.has(r.event))
                  .map((r) => r.eventId),
              ),
            )
          : new Map();
    },
    finish(queue: Queue, history: History): Links | undefined {
      try {
        if (queue.state !== "observed" || history.state !== "observed")
          return undefined;
        const byKey = new Map<string, number[]>();
        for (const [queueId, digest] of queueKeys) {
          const ids = byKey.get(digest) ?? [];
          ids.push(queueId);
          byKey.set(digest, ids);
        }
        const links: Links["links"] = [];
        for (const [eventId, digest] of historyKeys) {
          const ids = byKey.get(digest);
          if (ids?.length === 1) links.push({ queueId: ids[0]!, eventId });
        }
        return {
          scope: "current-queue-and-history-pages",
          linkableQueueEntries: queueKeys.size,
          linkableHistoryEvents: historyKeys.size,
          ambiguousQueueEntries: [...byKey.values()]
            .filter((ids) => ids.length > 1)
            .reduce((sum, ids) => sum + ids.length, 0),
          links,
        };
      } finally {
        dispose();
      }
    },
  };
}

/** Validate every projected reference on the two actual returned pages. */
export function validPrivateTransferLinks(
  value: Links,
  queue: Queue,
  history: History,
) {
  if (queue.state !== "observed" || history.state !== "observed") return false;
  const queueIds = new Set(queue.rows.map((row) => row.queueId));
  const events = new Map(history.rows.map((row) => [row.eventId, row.event]));
  const linkedQueue = new Set(value.links.map((link) => link.queueId));
  const linkedHistory = new Set(value.links.map((link) => link.eventId));
  return (
    value.linkableQueueEntries <= queue.rows.length &&
    value.linkableHistoryEvents <=
      history.rows.filter((row) => transferable.has(row.event)).length &&
    value.ambiguousQueueEntries <= value.linkableQueueEntries &&
    value.ambiguousQueueEntries !== 1 &&
    linkedQueue.size <=
      value.linkableQueueEntries - value.ambiguousQueueEntries &&
    linkedHistory.size === value.links.length &&
    linkedHistory.size <= value.linkableHistoryEvents &&
    value.links.every(
      (link) =>
        queueIds.has(link.queueId) &&
        transferable.has(events.get(link.eventId) ?? ""),
    )
  );
}
