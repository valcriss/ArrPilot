import { z } from "zod";
import { maxStreamedRadarrCatalogueRows } from "./private-arr-catalogue-limits.js";
import {
  audioCodec,
  dynamicRange,
  libraryFileMetadata,
  trackLanguage,
  videoCodec,
} from "./private-library-file-metadata.js";
import {
  libraryRuntime,
  librarySeriesStructure,
  projectDeclaredSeriesCoverage,
  type LibraryRowMetadata,
} from "./private-library-metadata.js";

const count = z.int().min(0).max(maxStreamedRadarrCatalogueRows);
const decimal = z.string().regex(/^(0|[1-9][0-9]{0,20})$/u);
export const runtimeBands = [
  "1-30",
  "31-60",
  "61-90",
  "91-120",
  "121-180",
  "181-1440",
] as const;
export const maxLanguageBuckets = 64;
const runtimeBand = z.enum(runtimeBands);
export const libraryRuntimeStatistics = z.strictObject({
  basis: z.literal("source-declared-title-runtime-minutes"),
  buckets: z
    .array(z.strictObject({ band: runtimeBand, count }))
    .length(runtimeBands.length),
  unknownTitles: count,
});
function membershipSchema<T extends z.ZodType<string>>(key: T, max: number) {
  return z.strictObject({
    buckets: z.array(z.strictObject({ value: key, count })).max(max),
    taggedFiles: count,
    emptyFiles: count,
    unknownFiles: count,
    partialFiles: count,
    omittedMemberships: z
      .int()
      .min(0)
      .max(maxStreamedRadarrCatalogueRows * 32),
  });
}
export const libraryTechnicalStatistics = z.strictObject({
  basis: z.literal(
    "reported-movie-file-memberships-not-physical-or-track-counts",
  ),
  videoCodecs: membershipSchema(videoCodec, videoCodec.options.length),
  dynamicRanges: membershipSchema(dynamicRange, dynamicRange.options.length),
  audioCodecs: membershipSchema(audioCodec, audioCodec.options.length),
  audioLanguages: membershipSchema(trackLanguage, maxLanguageBuckets),
  subtitleLanguages: membershipSchema(trackLanguage, maxLanguageBuckets),
});
export const librarySeriesStructureStatistics = z.strictObject({
  basis: z.literal("source-declared-series-structure-not-unique-or-physical"),
  seasonDeclarations: z.strictObject({
    knownSeries: count,
    unknownSeries: count,
    declaredCount: decimal.nullable(),
    seriesWithSpecials: count,
  }),
  episodeDeclarations: z.strictObject({
    knownSeries: count,
    unknownSeries: count,
    declaredCount: decimal.nullable(),
  }),
  declaredCoverage: z.strictObject({
    equal: count,
    below: count,
    empty: count,
    unknown: count,
  }),
});
type StatsRow = LibraryRowMetadata & {
  files: "reported" | "none" | "unknown";
  reportedEpisodeFiles?: number;
};

type Membership = {
  buckets: Array<{ value: string; count: number }>;
  taggedFiles: number;
  emptyFiles: number;
  unknownFiles: number;
  partialFiles: number;
  omittedMemberships: number;
};
function membership(max: number) {
  const counts = new Map<string, number>();
  let taggedFiles = 0,
    emptyFiles = 0,
    unknownFiles = 0,
    partialFiles = 0;
  return {
    add(values: Array<string | null> | null) {
      if (values === null) {
        unknownFiles++;
        return;
      }
      if (values.length === 0) {
        emptyFiles++;
        return;
      }
      const known = new Set(
        values.filter((value): value is string => value !== null),
      );
      if (known.size === 0) {
        unknownFiles++;
        return;
      }
      taggedFiles++;
      if (values.includes(null)) partialFiles++;
      for (const value of known)
        counts.set(value, (counts.get(value) ?? 0) + 1);
    },
    result(): Membership {
      const ordered = [...counts].sort(
        ([a, ac], [b, bc]) => bc - ac || (a < b ? -1 : a > b ? 1 : 0),
      );
      return {
        buckets: ordered
          .slice(0, max)
          .map(([value, count]) => ({ value, count })),
        taggedFiles,
        emptyFiles,
        unknownFiles,
        partialFiles,
        omittedMemberships: ordered
          .slice(max)
          .reduce((sum, [, count]) => sum + count, 0),
      };
    },
  };
}

/** One pass over matching source copies. A distribution is file membership, not
 * track frequency, and a missing declaration never becomes an empty list. */
export function libraryDetailAccumulator(kind: "radarr" | "sonarr") {
  const runtimeCounts = new Map(runtimeBands.map((band) => [band, 0]));
  let unknownRuntime = 0;
  const video = membership(videoCodec.options.length),
    range = membership(dynamicRange.options.length),
    audio = membership(audioCodec.options.length),
    languages = membership(maxLanguageBuckets),
    subtitles = membership(maxLanguageBuckets);
  let titles = 0,
    knownSeasons = 0,
    seasonCount = 0n,
    seriesWithSpecials = 0,
    knownEpisodes = 0,
    episodeCount = 0n;
  const coverage = { equal: 0, below: 0, empty: 0, unknown: 0 };
  return {
    add(row: StatsRow) {
      titles++;
      const runtime =
        row.runtimeMinutes === undefined
          ? null
          : libraryRuntime.safeParse(row.runtimeMinutes);
      if (runtime?.success) {
        const n = runtime.data;
        const band =
          n <= 30
            ? "1-30"
            : n <= 60
              ? "31-60"
              : n <= 90
                ? "61-90"
                : n <= 120
                  ? "91-120"
                  : n <= 180
                    ? "121-180"
                    : "181-1440";
        runtimeCounts.set(band, runtimeCounts.get(band)! + 1);
      } else unknownRuntime++;
      if (kind === "radarr" && row.files === "reported") {
        const parsed =
          row.fileMetadata === undefined
            ? null
            : libraryFileMetadata.safeParse(row.fileMetadata);
        const f = parsed?.success ? parsed.data : null;
        video.add(f?.videoCodec ? [f.videoCodec] : null);
        range.add(f?.dynamicRange ? [f.dynamicRange] : null);
        audio.add(f?.audioTracks?.map((t) => t.codec) ?? null);
        languages.add(f?.audioTracks?.map((t) => t.language) ?? null);
        subtitles.add(f?.subtitleLanguages ?? null);
      } else if (kind === "sonarr") {
        const parsed =
          row.seriesStructure === undefined
            ? null
            : librarySeriesStructure.safeParse(row.seriesStructure);
        const structure = parsed?.success ? parsed.data : null;
        if (structure?.seasonNumbers != null) {
          knownSeasons++;
          seasonCount += BigInt(structure.seasonNumbers.length);
          if (structure.seasonNumbers.includes(0)) seriesWithSpecials++;
        }
        if (structure?.declaredTotalEpisodes != null) {
          knownEpisodes++;
          episodeCount += BigInt(structure.declaredTotalEpisodes);
        }
        const n = row.reportedEpisodeFiles;
        const reported =
          typeof n === "number" &&
          Number.isSafeInteger(n) &&
          ((row.files === "none" && n === 0) ||
            (row.files === "reported" && n > 0))
            ? n
            : null;
        coverage[
          projectDeclaredSeriesCoverage(
            structure?.declaredTotalEpisodes ?? null,
            reported,
          )
        ]++;
      }
    },
    runtime() {
      return libraryRuntimeStatistics.parse({
        basis: "source-declared-title-runtime-minutes",
        buckets: runtimeBands.map((band) => ({
          band,
          count: runtimeCounts.get(band)!,
        })),
        unknownTitles: unknownRuntime,
      });
    },
    technical() {
      return libraryTechnicalStatistics.parse({
        basis: "reported-movie-file-memberships-not-physical-or-track-counts",
        videoCodecs: video.result(),
        dynamicRanges: range.result(),
        audioCodecs: audio.result(),
        audioLanguages: languages.result(),
        subtitleLanguages: subtitles.result(),
      });
    },
    series() {
      return librarySeriesStructureStatistics.parse({
        basis: "source-declared-series-structure-not-unique-or-physical",
        seasonDeclarations: {
          knownSeries: knownSeasons,
          unknownSeries: titles - knownSeasons,
          declaredCount:
            knownSeasons === 0 && titles > 0 ? null : seasonCount.toString(),
          seriesWithSpecials,
        },
        episodeDeclarations: {
          knownSeries: knownEpisodes,
          unknownSeries: titles - knownEpisodes,
          declaredCount:
            knownEpisodes === 0 && titles > 0 ? null : episodeCount.toString(),
        },
        declaredCoverage: coverage,
      });
    },
  };
}
export function validRuntimeStatistics(
  value: z.infer<typeof libraryRuntimeStatistics>,
  titles: number,
) {
  return (
    value.buckets.every((b, i) => b.band === runtimeBands[i]) &&
    value.buckets.reduce((n, b) => n + b.count, value.unknownTitles) === titles
  );
}
export function validTechnicalStatistics(
  value: z.infer<typeof libraryTechnicalStatistics>,
  files: number,
) {
  const valid = (m: Membership, maxMemberships: number, canOmit: boolean) => {
    const total = m.buckets.reduce((n, b) => n + b.count, m.omittedMemberships);
    return (
      m.taggedFiles + m.emptyFiles + m.unknownFiles === files &&
      m.partialFiles <= m.taggedFiles &&
      (!canOmit
        ? m.omittedMemberships === 0
        : m.omittedMemberships === 0 ||
          m.buckets.length === maxLanguageBuckets) &&
      new Set(m.buckets.map((b) => b.value)).size === m.buckets.length &&
      m.buckets.every((b) => b.count > 0 && b.count <= m.taggedFiles) &&
      total >= m.taggedFiles &&
      total <= m.taggedFiles * maxMemberships
    );
  };
  return (
    valid(value.videoCodecs, 1, false) &&
    value.videoCodecs.emptyFiles === 0 &&
    value.videoCodecs.partialFiles === 0 &&
    valid(value.dynamicRanges, 1, false) &&
    value.dynamicRanges.emptyFiles === 0 &&
    value.dynamicRanges.partialFiles === 0 &&
    valid(value.audioCodecs, 16, false) &&
    valid(value.audioLanguages, 16, true) &&
    valid(value.subtitleLanguages, 32, true)
  );
}
export function validSeriesStructureStatistics(
  value: z.infer<typeof librarySeriesStructureStatistics>,
  titles: number,
  knownFileCounts: number,
) {
  const valid = (
    d: {
      knownSeries: number;
      unknownSeries: number;
      declaredCount: string | null;
    },
    max: number,
  ) =>
    Number.isSafeInteger(d.knownSeries) &&
    d.knownSeries >= 0 &&
    Number.isSafeInteger(d.unknownSeries) &&
    d.unknownSeries >= 0 &&
    d.knownSeries + d.unknownSeries === titles &&
    (d.knownSeries === 0
      ? d.declaredCount === (titles > 0 ? null : "0")
      : d.declaredCount !== null &&
        decimal.safeParse(d.declaredCount).success &&
        BigInt(d.declaredCount) <= BigInt(d.knownSeries) * BigInt(max));
  const c = value.declaredCoverage,
    s = value.seasonDeclarations;
  return (
    valid(s, 512) &&
    Number.isSafeInteger(s.seriesWithSpecials) &&
    s.seriesWithSpecials >= 0 &&
    s.seriesWithSpecials <= s.knownSeries &&
    (s.declaredCount === null
      ? s.seriesWithSpecials === 0
      : BigInt(s.declaredCount) >= BigInt(s.seriesWithSpecials)) &&
    valid(value.episodeDeclarations, 2147483647) &&
    Object.values(c).reduce((n, v) => n + v, 0) === titles &&
    c.equal + c.below + c.empty <=
      Math.min(value.episodeDeclarations.knownSeries, knownFileCounts)
  );
}
