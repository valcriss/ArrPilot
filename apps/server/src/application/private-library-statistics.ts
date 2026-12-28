import {
  libraryGenreKeys,
  type LibraryRowMetadata,
  type LibraryGenre,
} from "./private-library-metadata.js";
import { z } from "zod";
import {
  libraryDetailAccumulator,
  libraryRuntimeStatistics,
  libraryTechnicalStatistics,
  librarySeriesStructureStatistics,
  validRuntimeStatistics,
  validTechnicalStatistics,
  validSeriesStructureStatistics,
} from "./private-library-detail-statistics.js";
import {
  libraryQualityAccumulator,
  libraryQualityStatistics,
  validQualityStatistics,
} from "./private-library-quality-statistics.js";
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
  runtime: libraryRuntimeStatistics,
  monitoring: z.strictObject({ monitored: count, unmonitored: count }),
  files: z.strictObject({ reported: count, none: count, unknown: count }),
  genres: z.strictObject({
    buckets: z
      .array(z.strictObject({ genre: z.literal(libraryGenreKeys), count }))
      .max(libraryGenreKeys.length),
    taggedTitles: count,
    emptyTitles: count,
    unknownTitles: count,
    basis: z.literal("multiple-genre-memberships-closed-vocabulary"),
  }),
  years: z.strictObject({
    buckets: z
      .array(z.strictObject({ year: z.int().min(1800).max(9999), count }))
      .max(maxYearBuckets),
    unknown: count,
    omittedTitles: count,
  }),
};
export const privateLibraryStatistics = z
  .discriminatedUnion("kind", [
    z.strictObject({
      ...common,
      kind: z.literal("radarr"),
      technical: libraryTechnicalStatistics,
      quality: libraryQualityStatistics,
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
      seriesStructure: librarySeriesStructureStatistics,
      seriesStorage: z.strictObject({
        knownSeries: count,
        unknownSeries: count,
        declaredBytes: decimal.nullable(),
        basis: z.literal("source-declared-not-physical-or-deduplicated"),
      }),
      episodeFiles: z.strictObject({
        knownSeries: count,
        unknownSeries: count,
        declaredCount: decimal.nullable(),
        basis: z.literal(
          "source-reported-series-file-count-not-episode-completeness",
        ),
      }),
    }),
  ])
  .refine(
    (s) =>
      validRuntimeStatistics(s.runtime, s.titles) &&
      (s.kind === "radarr"
        ? validTechnicalStatistics(s.technical, s.files.reported) &&
          validQualityStatistics(s.quality, s.files.reported)
        : validSeriesStructureStatistics(
            s.seriesStructure,
            s.titles,
            s.files.reported + s.files.none,
          )),
  );
type StatisticsRow = LibraryRowMetadata & {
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
  const genreCounts = new Map<LibraryGenre, number>();
  let taggedTitles = 0,
    emptyTitles = 0,
    unknownTitles = 0,
    knownSeriesSizes = 0,
    unknownSeriesSizes = 0,
    seriesBytes = 0n;

  const detail = libraryDetailAccumulator(kind),
    quality = libraryQualityAccumulator();
  for (const row of rows) {
    detail.add(row);
    titles++;
    const genres = row.genreKeys;
    if (
      genres === undefined ||
      genres.length > libraryGenreKeys.length ||
      genres.some((k) => !libraryGenreKeys.includes(k))
    )
      unknownTitles++;
    else if (genres.length === 0) emptyTitles++;
    else {
      taggedTitles++;
      for (const genre of new Set(genres))
        genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
    }

    monitoring[row.monitored ? "monitored" : "unmonitored"]++;
    files[row.files]++;
    if (Number.isSafeInteger(row.year) && row.year >= 1800 && row.year <= 9999)
      years.set(row.year, (years.get(row.year) ?? 0) + 1);
    else unknownYear++;
    if (kind === "radarr" && row.files === "reported") {
      quality.add(row.fileQualityMetadata);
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
      const size = row.reportedSeriesBytes;
      if (
        typeof size === "number" &&
        Number.isSafeInteger(size) &&
        size >= 0 &&
        ((row.files === "none" && size === 0) ||
          (row.files === "reported" && size > 0))
      ) {
        knownSeriesSizes++;
        seriesBytes += BigInt(size);
      } else unknownSeriesSizes++;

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
    runtime: detail.runtime(),
    monitoring,
    files,
    genres: {
      buckets: libraryGenreKeys.flatMap((genre) =>
        genreCounts.has(genre)
          ? [{ genre, count: genreCounts.get(genre)! }]
          : [],
      ),
      taggedTitles,
      emptyTitles,
      unknownTitles,
      basis: "multiple-genre-memberships-closed-vocabulary" as const,
    },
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
        technical: detail.technical(),
        quality: quality.result(),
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
        seriesStructure: detail.series(),
        seriesStorage: {
          knownSeries: knownSeriesSizes,
          unknownSeries: unknownSeriesSizes,
          declaredBytes:
            knownSeriesSizes === 0 && titles > 0
              ? null
              : seriesBytes.toString(),
          basis: "source-declared-not-physical-or-deduplicated",
        },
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
  const { titles, files, monitoring, years, genres } = stats;
  const sum = (values: number[]) => values.reduce((total, n) => total + n, 0);
  if (
    !validRuntimeStatistics(stats.runtime, titles) ||
    genres.taggedTitles + genres.emptyTitles + genres.unknownTitles !==
      titles ||
    new Set(genres.buckets.map((b) => b.genre)).size !==
      genres.buckets.length ||
    genres.buckets.some((b) => b.count < 1 || b.count > genres.taggedTitles) ||
    sum(genres.buckets.map((b) => b.count)) < genres.taggedTitles ||
    (genres.taggedTitles === 0 && genres.buckets.length !== 0) ||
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
      validTechnicalStatistics(stats.technical, files.reported) &&
      validQualityStatistics(stats.quality, files.reported) &&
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
  const { episodeFiles, seriesStorage } = stats;
  return (
    validSeriesStructureStatistics(
      stats.seriesStructure,
      titles,
      episodeFiles.knownSeries,
    ) &&
    seriesStorage.knownSeries + seriesStorage.unknownSeries === titles &&
    seriesStorage.knownSeries <= episodeFiles.knownSeries &&
    (seriesStorage.knownSeries === 0 && titles > 0
      ? seriesStorage.declaredBytes === null
      : seriesStorage.declaredBytes !== null) &&
    episodeFiles.knownSeries + episodeFiles.unknownSeries === titles &&
    episodeFiles.knownSeries === files.reported + files.none &&
    episodeFiles.unknownSeries === files.unknown &&
    (episodeFiles.knownSeries === 0 && titles > 0
      ? episodeFiles.declaredCount === null
      : episodeFiles.declaredCount !== null &&
        (episodeFiles.declaredCount !== "0" || files.reported === 0))
  );
}
