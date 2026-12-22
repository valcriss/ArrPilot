import {
  privateHistoryIdentityGroups,
  projectHistoryIdentityGroups,
  validHistoryIdentityGroups,
} from "./private-arr-history-groups.js";
import { z } from "zod";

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

export const privateHistoryInput = z.strictObject({
  source: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  page: z.int().min(1).max(privateHistoryMaxPage).default(1),
  filters: privateHistoryFilters.optional(),
});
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
) {
  return (
    value.state === "unavailable" ||
    (value.page === page &&
      equalPrivateHistoryFilters(value.appliedFilters, filters))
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
