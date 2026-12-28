import { z } from "zod";
import { maxStreamedRadarrCatalogueRows } from "./private-arr-catalogue-limits.js";

const count = z.int().min(0).max(maxStreamedRadarrCatalogueRows);
const decimal = z.string().regex(/^(0|[1-9][0-9]{0,20})$/u);
const resolutions = [480, 576, 720, 1080, 2160] as const;
type Resolution = (typeof resolutions)[number];
const maxYearBuckets = 128;
const common = {
  source: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  observedAt: z.iso.datetime(),
  scope: z.literal("filtered-source-copies"),
  titles: count,
  monitoring: z.strictObject({ monitored: count, unmonitored: count }),
  files: z.strictObject({ reported: count, none: count, unknown: count }),
  years: z.strictObject({
    buckets: z
      .array(z.strictObject({ year: z.int().min(1800).max(9999), count }))
      .max(maxYearBuckets),
    unknown: count,
    omittedTitles: count,
  }),
};
export const privateLibraryStatistics = z.discriminatedUnion("kind", [
  z.strictObject({
    ...common,
    kind: z.literal("radarr"),
    resolution: z.strictObject({
      buckets: z
        .array(z.strictObject({ resolution: z.literal(resolutions), count }))
        .length(resolutions.length),
      unknownReportedFiles: count,
    }),
    storage: z.strictObject({
      knownReportedFiles: count,
      unknownReportedFiles: count,
      declaredBytes: decimal.nullable(),
      basis: z.literal("source-declared-not-physical-or-deduplicated"),
    }),
  }),
  z.strictObject({
    ...common,
    kind: z.literal("sonarr"),
    episodeFiles: z.strictObject({
      knownSeries: count,
      unknownSeries: count,
      declaredCount: decimal.nullable(),
      basis: z.literal(
        "source-reported-series-file-count-not-episode-completeness",
      ),
    }),
  }),
]);
type StatisticsRow = {
  year: number;
  monitored: boolean;
  files: "reported" | "none" | "unknown";
  reportedResolution?: Resolution | undefined;
  reportedFileBytes?: number;
  reportedEpisodeFiles?: number;
};

/** Aggregate only matching copies in one completed source read. Never infer
 * physical storage, completeness or a historical value from this projection. */
export function projectPrivateLibraryStatistics(
  kind: "sonarr" | "radarr",
  source: string,
  rows: Iterable<StatisticsRow>,
  observedAt: string,
): z.infer<typeof privateLibraryStatistics> {
  const monitoring = { monitored: 0, unmonitored: 0 };
  const files = { reported: 0, none: 0, unknown: 0 };
  const years = new Map<number, number>();
  let unknownYear = 0;
  let titles = 0;
  const resolutionCounts = new Map<Resolution, number>(
    resolutions.map((r) => [r, 0]),
  );
  let unknownResolution = 0;
  let knownSizes = 0;
  let unknownSizes = 0;
  let bytes = 0n;
  let knownSeries = 0;
  let unknownSeries = 0;
  let episodeFiles = 0n;
  for (const row of rows) {
    titles++;
    monitoring[row.monitored ? "monitored" : "unmonitored"]++;
    files[row.files]++;
    if (Number.isSafeInteger(row.year) && row.year >= 1800 && row.year <= 9999)
      years.set(row.year, (years.get(row.year) ?? 0) + 1);
    else unknownYear++;
    if (kind === "radarr" && row.files === "reported") {
      const r = row.reportedResolution;
      if (r !== undefined && resolutionCounts.has(r))
        resolutionCounts.set(r, resolutionCounts.get(r)! + 1);
      else unknownResolution++;
      const size = row.reportedFileBytes;
      if (typeof size === "number" && Number.isSafeInteger(size) && size > 0) {
        bytes += BigInt(size);
        knownSizes++;
      } else unknownSizes++;
    } else if (kind === "sonarr") {
      const n = row.reportedEpisodeFiles;
      if (
        typeof n === "number" &&
        Number.isSafeInteger(n) &&
        n >= 0 &&
        n <= 2_147_483_647 &&
        row.files !== "unknown"
      ) {
        episodeFiles += BigInt(n);
        knownSeries++;
      } else unknownSeries++;
    }
  }
  const yearBuckets = [...years]
    .sort(([a], [b]) => b - a)
    .map(([year, count]) => ({ year, count }));
  const commonResult = {
    source,
    observedAt,
    scope: "filtered-source-copies" as const,
    titles,
    monitoring,
    files,
    years: {
      buckets: yearBuckets.slice(0, maxYearBuckets),
      unknown: unknownYear,
      omittedTitles: yearBuckets
        .slice(maxYearBuckets)
        .reduce((sum, row) => sum + row.count, 0),
    },
  };
  return kind === "radarr"
    ? {
        ...commonResult,
        kind,
        resolution: {
          buckets: [...resolutionCounts].map(([resolution, count]) => ({
            resolution,
            count,
          })),
          unknownReportedFiles: unknownResolution,
        },
        storage: {
          knownReportedFiles: knownSizes,
          unknownReportedFiles: unknownSizes,
          declaredBytes:
            knownSizes === 0 && files.reported > 0 ? null : bytes.toString(),
          basis: "source-declared-not-physical-or-deduplicated",
        },
      }
    : {
        ...commonResult,
        kind,
        episodeFiles: {
          knownSeries,
          unknownSeries,
          declaredCount:
            knownSeries === 0 && titles > 0 ? null : episodeFiles.toString(),
          basis: "source-reported-series-file-count-not-episode-completeness",
        },
      };
}

/** Enforce the aggregate's requested source and internally coherent coverage at
 * the Web/MCP response boundary, not just its JSON shape. */
export function matchesPrivateCatalogueStatistics(
  output: {
    state: "observed" | "unavailable";
    kind?: "sonarr" | "radarr";
    totalMatches?: number;
    fileCounts?:
      { reported: number; none: number; unknown: number } | undefined;
    statistics?: z.infer<typeof privateLibraryStatistics> | undefined;
  },
  input: { source: string; includeStatistics?: true | undefined },
): boolean {
  if (output.state === "unavailable") return output.statistics === undefined;
  const stats = output.statistics;
  if (!input.includeStatistics) return stats === undefined;
  if (
    !stats ||
    stats.source !== input.source ||
    stats.kind !== output.kind ||
    stats.titles !== output.totalMatches
  )
    return false;
  const { titles, files, monitoring, years } = stats;
  const sum = (values: number[]) => values.reduce((total, n) => total + n, 0);
  if (
    sum(Object.values(files)) !== titles ||
    sum(Object.values(monitoring)) !== titles ||
    sum(years.buckets.map((row) => row.count)) +
      years.unknown +
      years.omittedTitles !==
      titles ||
    new Set(years.buckets.map((row) => row.year)).size !==
      years.buckets.length ||
    (output.fileCounts &&
      (["reported", "none", "unknown"] as const).some(
        (key) => output.fileCounts![key] !== files[key],
      ))
  )
    return false;
  if (stats.kind === "radarr") {
    const { resolution, storage } = stats;
    return (
      new Set(resolution.buckets.map((row) => row.resolution)).size ===
        resolutions.length &&
      sum(resolution.buckets.map((row) => row.count)) +
        resolution.unknownReportedFiles ===
        files.reported &&
      storage.knownReportedFiles + storage.unknownReportedFiles ===
        files.reported &&
      (storage.knownReportedFiles > 0
        ? storage.declaredBytes !== null && storage.declaredBytes !== "0"
        : storage.declaredBytes === (files.reported > 0 ? null : "0"))
    );
  }
  const { episodeFiles } = stats;
  return (
    episodeFiles.knownSeries + episodeFiles.unknownSeries === titles &&
    episodeFiles.knownSeries === files.reported + files.none &&
    episodeFiles.unknownSeries === files.unknown &&
    (episodeFiles.knownSeries === 0 && titles > 0
      ? episodeFiles.declaredCount === null
      : episodeFiles.declaredCount !== null &&
        (episodeFiles.declaredCount !== "0" || files.reported === 0))
  );
}
