import {
  privateHistoryIdentityGroups,
  projectHistoryIdentityGroups,
  validHistoryIdentityGroups,
} from "./private-arr-history-groups.js";
import { z } from "zod";
import { isNativeTransferEvent } from "./private-arr-native-transfer-identity.js";
import {
  equalPrivateQueueFilters,
  privateQueueFilters,
  privateQueueMaxPage,
  projectPrivateQueue,
} from "./private-arr-queue.js";

export const privateHistoryPageSize = 25;
export const privateHistoryMaxPage = 100;
export const maxPrivateHistoryBytes = 1024 * 1024;
const id = z.int().positive().max(2_147_483_647);
const maybeId = id.optional().catch(undefined);
const title = z.string().min(1).max(300);
const events = [
  "grab-recorded",
  "import-recorded",
  "failure-recorded",
  "ignored-recorded",
  "file-removal-recorded",
  "file-rename-recorded",
  "folder-import-recorded",
  "unknown",
] as const;
type Event = (typeof events)[number];
const pageCount = z.int().min(0).max(privateHistoryPageSize);
const historyPageSummary = z.strictObject({
  scope: z.literal("current-page-events"),
  entries: pageCount,
  events: z.record(z.enum(events), pageCount),
  datedEntries: pageCount,
  earliestOccurredAt: z.iso.datetime().nullable(),
  latestOccurredAt: z.iso.datetime().nullable(),
});
export const privateHistoryFilters = z.strictObject({
  event: z.enum([
    "grab-recorded",
    "import-recorded",
    "failure-recorded",
    "ignored-recorded",
    "file-removal-recorded",
    "file-rename-recorded",
    "folder-import-recorded",
  ]),
});
export type PrivateHistoryFilters = z.infer<typeof privateHistoryFilters>;
export function historyNativeEventType(
  kind: "Sonarr" | "Radarr",
  event: PrivateHistoryFilters["event"],
): number {
  const codes: Record<PrivateHistoryFilters["event"], number> =
    kind === "Sonarr"
      ? {
          "grab-recorded": 1,
          "folder-import-recorded": 2,
          "import-recorded": 3,
          "failure-recorded": 4,
          "file-removal-recorded": 5,
          "file-rename-recorded": 6,
          "ignored-recorded": 7,
        }
      : {
          "grab-recorded": 1,
          "import-recorded": 3,
          "failure-recorded": 4,
          "file-removal-recorded": 6,
          "folder-import-recorded": 7,
          "file-rename-recorded": 8,
          "ignored-recorded": 9,
        };
  return codes[event];
}
function nativeHistoryEventName(
  kind: "Sonarr" | "Radarr",
  event: PrivateHistoryFilters["event"],
): string {
  const names: Record<PrivateHistoryFilters["event"], string> = {
    "grab-recorded": "grabbed",
    "import-recorded": "downloadFolderImported",
    "failure-recorded": "downloadFailed",
    "ignored-recorded": "downloadIgnored",
    "file-removal-recorded":
      kind === "Sonarr" ? "episodeFileDeleted" : "movieFileDeleted",
    "file-rename-recorded":
      kind === "Sonarr" ? "episodeFileRenamed" : "movieFileRenamed",
    "folder-import-recorded":
      kind === "Sonarr" ? "seriesFolderImported" : "movieFolderImported",
  };
  return names[event];
}
export function equalPrivateHistoryFilters(
  left: PrivateHistoryFilters | undefined,
  right: PrivateHistoryFilters | undefined,
) {
  return left?.event === right?.event;
}

export const privateHistoryAnchor = z.strictObject({
  page: z.int().min(1).max(privateHistoryMaxPage),
  eventId: id,
  filters: privateHistoryFilters.optional(),
});
export type PrivateHistoryAnchor = z.infer<typeof privateHistoryAnchor>;
export const privateQueueHistoryAnchor = z.strictObject({
  page: z.int().min(1).max(privateQueueMaxPage),
  queueId: id,
  filters: privateQueueFilters.optional(),
});
export type PrivateQueueHistoryAnchor = z.infer<
  typeof privateQueueHistoryAnchor
>;
export const privateTransferHistoryAnchor = z.union([
  privateHistoryAnchor,
  privateQueueHistoryAnchor,
]);
export type PrivateTransferHistoryAnchor = z.infer<
  typeof privateTransferHistoryAnchor
>;

const transferMedia = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("movie"), movieId: id }),
  z.strictObject({ kind: z.literal("episode"), seriesId: id, episodeId: id }),
]);
type TransferMedia = z.infer<typeof transferMedia>;
const relatedHistory = z.strictObject({
  anchor: privateTransferHistoryAnchor,
  media: transferMedia,
  identity: z.literal("same-source-native-transfer-and-media"),
});
export const privateHistoryInput = z
  .strictObject({
    source: z
      .string()
      .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
    page: z.int().min(1).max(privateHistoryMaxPage).default(1),
    filters: privateHistoryFilters.optional(),
    relatedTo: privateTransferHistoryAnchor.optional(),
  })
  .refine((value) => !value.relatedTo || !value.filters);
const historyRow = z.strictObject({
  eventId: id,
  event: z.enum(events),
  occurredAt: z.iso.datetime().nullable(),
  media: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("movie"),
      movieId: id.nullable(),
      title: title.nullable(),
    }),
    z.strictObject({
      kind: z.literal("episode"),
      seriesId: id.nullable(),
      episodeId: id.nullable(),
      seriesTitle: title.nullable(),
      episodeTitle: title.nullable(),
    }),
  ]),
  reportedResolution: z.literal([480, 576, 720, 1080, 2160]).nullable(),
});
export const privateHistoryOutput = z
  .discriminatedUnion("state", [
    z.strictObject({ state: z.literal("unavailable") }),
    z.strictObject({
      state: z.literal("observed"),
      kind: z.enum(["sonarr", "radarr"]),
      page: z.int().min(1).max(privateHistoryMaxPage),
      totalRecords: z.int().min(0).max(2_147_483_647),
      nextPage: z.int().positive().max(privateHistoryMaxPage).nullable(),
      beyondPageLimit: z.boolean(),
      observedAt: z.iso.datetime(),
      fileEvidence: z.literal("not-checked"),
      receiptCorrelation: z.literal("not-established"),
      rows: z.array(historyRow).max(privateHistoryPageSize),
      pageSummary: historyPageSummary.optional(),
      nativeEventGroups: privateHistoryIdentityGroups.optional(),
      appliedFilters: privateHistoryFilters.optional(),
      relatedHistory: relatedHistory.optional(),
    }),
  ])
  .refine((value) => {
    if (value.state !== "observed") return true;
    if (
      value.nativeEventGroups !== undefined &&
      !validHistoryIdentityGroups(
        value.nativeEventGroups,
        value.rows,
        value.kind,
      )
    )
      return false;
    if (
      value.appliedFilters &&
      value.rows.some((row) => row.event !== value.appliedFilters?.event)
    )
      return false;
    if (value.relatedHistory) {
      const media = value.relatedHistory.media;
      if (
        value.appliedFilters ||
        (value.kind === "radarr") !== (media.kind === "movie") ||
        value.rows.some((row) => !sameTransferMedia(media, row.media))
      )
        return false;
    }
    if (value.pageSummary === undefined) return true;
    const expected = summarizeHistoryPage(value.rows),
      actual = value.pageSummary;
    return (
      actual.entries === expected.entries &&
      actual.datedEntries === expected.datedEntries &&
      actual.earliestOccurredAt === expected.earliestOccurredAt &&
      actual.latestOccurredAt === expected.latestOccurredAt &&
      events.every((event) => actual.events[event] === expected.events[event])
    );
  });
export function matchesPrivateHistoryPage(
  value: z.infer<typeof privateHistoryOutput>,
  page: number,
  filters?: PrivateHistoryFilters,
  anchor?: PrivateTransferHistoryAnchor,
) {
  return (
    value.state === "unavailable" ||
    (value.page === page &&
      equalPrivateHistoryFilters(value.appliedFilters, filters) &&
      (anchor === undefined
        ? value.relatedHistory === undefined
        : value.relatedHistory !== undefined &&
          sameTransferHistoryAnchor(value.relatedHistory.anchor, anchor)))
  );
}
function sameTransferHistoryAnchor(
  a: PrivateTransferHistoryAnchor,
  b: PrivateTransferHistoryAnchor,
) {
  return (
    a.page === b.page &&
    ("queueId" in a
      ? "queueId" in b &&
        a.queueId === b.queueId &&
        equalPrivateQueueFilters(a.filters, b.filters)
      : "eventId" in b &&
        a.eventId === b.eventId &&
        equalPrivateHistoryFilters(a.filters, b.filters))
  );
}
const unavailable = { state: "unavailable" } as const;
const nativePage = z.object({
  page: z.int().positive(),
  pageSize: z.literal(privateHistoryPageSize),
  totalRecords: z.int().min(0).max(2_147_483_647),
  records: z.array(z.unknown()).max(privateHistoryPageSize),
});
const reference = z.object({ id, title }).optional().catch(undefined);
const nativeRow = z.object({
  id,
  eventType: z.string().max(40).optional().catch(undefined),
  date: z.iso.datetime({ offset: true }).optional().catch(undefined),
  movieId: maybeId,
  movie: reference,
  seriesId: maybeId,
  series: reference,
  episodeId: maybeId,
  episode: reference,
  quality: z
    .object({
      quality: z.object({ resolution: z.literal([480, 576, 720, 1080, 2160]) }),
    })
    .optional()
    .catch(undefined),
});

function normalize(value?: string): Event {
  switch (value) {
    case "grabbed":
      return "grab-recorded";
    case "downloadFolderImported":
      return "import-recorded";
    case "downloadFailed":
      return "failure-recorded";
    case "downloadIgnored":
      return "ignored-recorded";
    case "movieFileDeleted":
    case "episodeFileDeleted":
      return "file-removal-recorded";
    case "movieFileRenamed":
    case "episodeFileRenamed":
      return "file-rename-recorded";
    case "movieFolderImported":
    case "seriesFolderImported":
      return "folder-import-recorded";
    default:
      return "unknown";
  }
}

function summarizeHistoryPage(
  rows: z.infer<typeof historyRow>[],
): z.infer<typeof historyPageSummary> {
  const counts = Object.fromEntries(
    events.map((event) => [event, 0]),
  ) as Record<Event, number>;
  const dates: string[] = [];
  for (const row of rows) {
    counts[row.event]++;
    if (row.occurredAt !== null) dates.push(row.occurredAt);
  }
  dates.sort();
  return {
    scope: "current-page-events",
    entries: rows.length,
    events: counts,
    datedEntries: dates.length,
    earliestOccurredAt: dates[0] ?? null,
    latestOccurredAt: dates.at(-1) ?? null,
  };
}

/** Native history records are observations, not proof of a current file or
 * a correlation with an ArrPilot command. In particular sourceTitle may
 * actually be a filesystem path; never return it, data, or downloadId. */
export function projectPrivateHistory(
  kind: "Sonarr" | "Radarr",
  page: number,
  raw: unknown,
  now = new Date(),
  nativeId?: number,
  filters?: PrivateHistoryFilters,
): z.infer<typeof privateHistoryOutput> {
  const inspected = nativePage.safeParse(raw);
  if (
    !inspected.success ||
    inspected.data.page !== page ||
    page < 1 ||
    page > privateHistoryMaxPage
  )
    return unavailable;
  const { totalRecords, records } = inspected.data;
  if (
    records.length !==
    Math.min(
      privateHistoryPageSize,
      Math.max(0, totalRecords - (page - 1) * privateHistoryPageSize),
    )
  )
    return unavailable;
  const ids = new Set<number>();
  const rows: z.infer<typeof historyRow>[] = [];
  for (const rawRow of records) {
    const row = nativeRow.safeParse(rawRow);
    if (
      !row.success ||
      ids.has(row.data.id) ||
      (nativeId !== undefined &&
        (kind === "Radarr" ? row.data.movieId : row.data.seriesId) !== nativeId)
    )
      return unavailable;
    if (
      filters &&
      row.data.eventType !== nativeHistoryEventName(kind, filters.event)
    )
      return unavailable;
    ids.add(row.data.id);
    const {
      id: eventId,
      eventType,
      date,
      movieId,
      movie,
      seriesId,
      series,
      episodeId,
      episode,
      quality,
    } = row.data;
    const occurred = date === undefined ? NaN : Date.parse(date);
    rows.push({
      eventId,
      event: normalize(eventType),
      occurredAt: Number.isFinite(occurred)
        ? new Date(occurred).toISOString()
        : null,
      media:
        kind === "Radarr"
          ? {
              kind: "movie",
              movieId: movieId ?? null,
              title:
                movieId !== undefined && movie?.id === movieId
                  ? movie.title
                  : null,
            }
          : {
              kind: "episode",
              seriesId: seriesId ?? null,
              episodeId: episodeId ?? null,
              seriesTitle:
                seriesId !== undefined && series?.id === seriesId
                  ? series.title
                  : null,
              episodeTitle:
                episodeId !== undefined && episode?.id === episodeId
                  ? episode.title
                  : null,
            },
      reportedResolution: quality?.quality.resolution ?? null,
    });
  }
  return {
    state: "observed",
    kind: kind === "Sonarr" ? "sonarr" : "radarr",
    page,
    totalRecords,
    nextPage:
      page < privateHistoryMaxPage &&
      page * privateHistoryPageSize < totalRecords
        ? page + 1
        : null,
    beyondPageLimit:
      totalRecords > privateHistoryMaxPage * privateHistoryPageSize,
    observedAt: now.toISOString(),
    fileEvidence: "not-checked",
    receiptCorrelation: "not-established",
    rows,
    pageSummary: summarizeHistoryPage(rows),
    nativeEventGroups: projectHistoryIdentityGroups(kind, raw, rows),
    ...(filters ? { appliedFilters: filters } : {}),
  };
}

/** Internal transfer identity only: never in an API response, logs or caller input. */
const rawTransferIdentity = z.object({
  id,
  downloadId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u),
  movieId: id.optional(),
  seriesId: id.optional(),
  episodeId: id.optional(),
});
type TransferIdentity = { downloadId: string; media: TransferMedia };

function sameTransferMedia(
  expected: TransferMedia,
  actual: z.infer<typeof historyRow>["media"] | TransferMedia,
) {
  return expected.kind === "movie"
    ? actual.kind === "movie" && expected.movieId === actual.movieId
    : actual.kind === "episode" &&
        expected.seriesId === actual.seriesId &&
        expected.episodeId === actual.episodeId;
}

function readTransferIdentity(
  kind: "Sonarr" | "Radarr",
  raw: unknown,
): TransferIdentity | null {
  const parsed = rawTransferIdentity.safeParse(raw);
  if (!parsed.success) return null;
  const { downloadId, movieId, seriesId, episodeId } = parsed.data;
  if (
    kind === "Radarr" &&
    movieId !== undefined &&
    seriesId === undefined &&
    episodeId === undefined
  )
    return { downloadId, media: { kind: "movie", movieId } };
  if (
    kind === "Sonarr" &&
    seriesId !== undefined &&
    episodeId !== undefined &&
    movieId === undefined
  )
    return { downloadId, media: { kind: "episode", seriesId, episodeId } };
  return null;
}

/** Re-read the explicitly selected page; native IDs never supplied as a search key
 * by an untrusted client. A stale/absent/non-transfer anchor is not resolved. */
export function resolveHistoryTransferAnchor(
  kind: "Sonarr" | "Radarr",
  anchor: PrivateHistoryAnchor,
  raw: unknown,
): TransferIdentity | null {
  const visible = projectPrivateHistory(
    kind,
    anchor.page,
    raw,
    new Date(),
    undefined,
    anchor.filters,
  );
  if (visible.state !== "observed") return null;
  const event = visible.rows.find((row) => row.eventId === anchor.eventId);
  if (!event || !isNativeTransferEvent(event.event)) return null;
  const records = nativePage.parse(raw).records;
  const matching = records.find(
    (row) => rawTransferIdentity.safeParse(row).data?.id === anchor.eventId,
  );
  const identity = readTransferIdentity(kind, matching);
  return identity && sameTransferMedia(identity.media, event.media)
    ? identity
    : null;
}

/** Queue rows have ephemeral numeric IDs; this is a fresh, page-local
 * observation, not a persisted correlation or proof of a later outcome.
 * Refuse missing IDs and multiple rows reporting the same media+transfer. */
export function resolveQueueTransferAnchor(
  kind: "Sonarr" | "Radarr",
  anchor: PrivateQueueHistoryAnchor,
  raw: unknown,
): TransferIdentity | null {
  const visible = projectPrivateQueue(
    kind,
    anchor.page,
    raw,
    new Date(),
    undefined,
    anchor.filters,
  );
  if (
    visible.state !== "observed" ||
    !visible.rows.some((row) => row.queueId === anchor.queueId)
  )
    return null;
  const records = nativePage.parse(raw).records;
  const selected = records.find(
    (row) => rawTransferIdentity.safeParse(row).data?.id === anchor.queueId,
  );
  const identity = readTransferIdentity(kind, selected);
  if (!identity) return null;
  const matches = records.filter((row) => {
    const candidate = readTransferIdentity(kind, row);
    return (
      candidate &&
      candidate.downloadId === identity.downloadId &&
      sameTransferMedia(identity.media, candidate.media)
    );
  });
  return matches.length === 1 ? identity : null;
}

/** Refuse the entire page if the upstream ignored the downloadId or media
 * filter. Never silently filter after pagination or inflate completeness. */
export function projectRelatedTransferHistory(
  kind: "Sonarr" | "Radarr",
  page: number,
  anchor: PrivateTransferHistoryAnchor,
  identity: TransferIdentity,
  raw: unknown,
): z.infer<typeof privateHistoryOutput> {
  const result = projectPrivateHistory(
    kind,
    page,
    raw,
    new Date(),
    identity.media.kind === "movie"
      ? identity.media.movieId
      : identity.media.seriesId,
  );
  if (result.state !== "observed") return unavailable;
  const records = nativePage.parse(raw).records;
  if (
    records.some((row) => {
      const actual = readTransferIdentity(kind, row);
      return (
        !actual ||
        actual.downloadId !== identity.downloadId ||
        !sameTransferMedia(identity.media, actual.media)
      );
    })
  )
    return unavailable;
  return {
    ...result,
    relatedHistory: {
      anchor,
      media: identity.media,
      identity: "same-source-native-transfer-and-media",
    },
  };
}
