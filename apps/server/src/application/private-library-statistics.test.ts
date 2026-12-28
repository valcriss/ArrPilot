import { expect, test } from "vitest";
import {
  projectPrivateLibraryStatistics,
  privateLibraryStatistics,
  matchesPrivateCatalogueStatistics,
} from "./private-library-statistics.js";

const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const observedAt = "2026-12-28T12:00:00.000Z";
const input = { source, includeStatistics: true as const };
test("source, kind, requested flag and matching counts are enforced at response boundary", () => {
  const stats = projectPrivateLibraryStatistics(
    "radarr",
    source,
    [
      {
        year: 2026,
        monitored: true,
        files: "reported",
        reportedFileBytes: 123,
        reportedResolution: 2160,
      },
      { year: 0, monitored: false, files: "none", reportedFileBytes: 999 },
    ],
    observedAt,
  );
  expect(privateLibraryStatistics.safeParse(stats).success).toBe(true);
  if (stats.kind !== "radarr") throw new Error("Wrong kind");
  const reply = {
    state: "observed" as const,
    kind: "radarr" as const,
    totalMatches: 2,
    statistics: stats,
    fileCounts: stats.files,
  };
  expect(matchesPrivateCatalogueStatistics(reply, input)).toBe(true);
  expect(matchesPrivateCatalogueStatistics(reply, { source })).toBe(false);
  expect(
    matchesPrivateCatalogueStatistics(reply, { ...input, source: "other" }),
  ).toBe(false);
  expect(
    matchesPrivateCatalogueStatistics({ ...reply, kind: "sonarr" }, input),
  ).toBe(false);
  expect(
    matchesPrivateCatalogueStatistics({ ...reply, totalMatches: 3 }, input),
  ).toBe(false);
  expect(
    matchesPrivateCatalogueStatistics(
      { ...reply, fileCounts: { reported: 0, none: 2, unknown: 0 } },
      input,
    ),
  ).toBe(false);
  expect(
    matchesPrivateCatalogueStatistics(
      {
        ...reply,
        statistics: { ...stats, years: { ...stats.years, unknown: 0 } },
      },
      input,
    ),
  ).toBe(false);
  expect(
    matchesPrivateCatalogueStatistics(
      {
        ...reply,
        statistics: {
          ...stats,
          storage: { ...stats.storage, declaredBytes: "0" },
        },
      },
      input,
    ),
  ).toBe(false);
  expect(
    matchesPrivateCatalogueStatistics(
      {
        ...reply,
        statistics: {
          ...stats,
          resolution: {
            ...stats.resolution,
            buckets: Array(5).fill({ resolution: 2160, count: 0 }),
          },
        },
      },
      input,
    ),
  ).toBe(false);
  expect(
    matchesPrivateCatalogueStatistics({ state: "unavailable" }, input),
  ).toBe(true);
  expect(matchesPrivateCatalogueStatistics({ state: "observed" }, input)).toBe(
    false,
  );
});
test("unknown and zero declared Sonarr counts cannot be conflated", () => {
  const stats = projectPrivateLibraryStatistics(
    "sonarr",
    source,
    [{ year: 0, monitored: false, files: "unknown" }],
    observedAt,
  );
  expect(privateLibraryStatistics.safeParse(stats).success).toBe(true);
  if (stats.kind !== "sonarr") throw new Error("Wrong kind");
  const reply = {
    state: "observed" as const,
    kind: "sonarr" as const,
    totalMatches: 1,
    statistics: stats,
  };
  expect(matchesPrivateCatalogueStatistics(reply, input)).toBe(true);
  expect(
    matchesPrivateCatalogueStatistics(
      {
        ...reply,
        statistics: {
          ...stats,
          episodeFiles: { ...stats.episodeFiles, declaredCount: "0" },
        },
      },
      input,
    ),
  ).toBe(false);
});

test("runtime and file distributions count each reported copy once per exact value, distinguish empty and partial, and reject forged coverage", () => {
  const base = { year: 2026, monitored: true, files: "reported" as const };
  const stats = projectPrivateLibraryStatistics(
    "radarr",
    source,
    [
      {
        ...base,
        runtimeMinutes: 90,
        fileMetadata: {
          videoCodec: "hevc",
          dynamicRange: "hdr10",
          audioTracks: [
            { codec: "dts", language: "fra", channels: 5.1 },
            { codec: "dts", language: "fra", channels: 2 },
            { codec: null, language: "eng", channels: null },
          ],
          subtitleLanguages: [],
        },
      },
      {
        ...base,
        runtimeMinutes: 180,
        fileMetadata: {
          videoCodec: "h264",
          dynamicRange: null,
          audioTracks: [],
          subtitleLanguages: [null, "fra", "fra"],
        },
      },
      { ...base, runtimeMinutes: 1441 },
      {
        ...base,
        files: "none",
        runtimeMinutes: 30,
        fileMetadata: {
          videoCodec: "av1",
          dynamicRange: "sdr",
          audioTracks: [],
          subtitleLanguages: [],
        },
      },
      {
        ...base,
        runtimeMinutes: 31,
        fileMetadata: {
          videoCodec: null,
          dynamicRange: null,
          audioTracks: null,
          subtitleLanguages: [null],
        },
      },
    ],
    observedAt,
  );
  expect(stats.kind).toBe("radarr");
  if (stats.kind !== "radarr") throw Error("kind");
  expect(stats.runtime).toMatchObject({
    buckets: [
      { band: "1-30", count: 1 },
      { band: "31-60", count: 1 },
      { band: "61-90", count: 1 },
      { band: "91-120", count: 0 },
      { band: "121-180", count: 1 },
      { band: "181-1440", count: 0 },
    ],
    unknownTitles: 1,
  });
  expect(stats.technical).toMatchObject({
    videoCodecs: {
      buckets: [
        { value: "h264", count: 1 },
        { value: "hevc", count: 1 },
      ],
      taggedFiles: 2,
      unknownFiles: 2,
      emptyFiles: 0,
      partialFiles: 0,
    },
    audioCodecs: {
      buckets: [{ value: "dts", count: 1 }],
      taggedFiles: 1,
      emptyFiles: 1,
      unknownFiles: 2,
      partialFiles: 1,
    },
    audioLanguages: {
      buckets: [
        { value: "eng", count: 1 },
        { value: "fra", count: 1 },
      ],
      taggedFiles: 1,
      emptyFiles: 1,
      unknownFiles: 2,
      partialFiles: 0,
    },
    subtitleLanguages: {
      buckets: [{ value: "fra", count: 1 }],
      taggedFiles: 1,
      emptyFiles: 1,
      unknownFiles: 2,
      partialFiles: 1,
    },
    dynamicRanges: {
      buckets: [{ value: "hdr10", count: 1 }],
      taggedFiles: 1,
      unknownFiles: 3,
    },
  });
  expect(privateLibraryStatistics.safeParse(stats).success).toBe(true);
  const reply = {
    state: "observed" as const,
    kind: "radarr" as const,
    totalMatches: 5,
    statistics: stats,
  };
  expect(matchesPrivateCatalogueStatistics(reply, input)).toBe(true);
  for (const technical of [
    {
      ...stats.technical,
      videoCodecs: {
        ...stats.technical.videoCodecs,
        emptyFiles: 1,
        unknownFiles: 1,
      },
    },
    {
      ...stats.technical,
      audioCodecs: { ...stats.technical.audioCodecs, partialFiles: 2 },
    },
    {
      ...stats.technical,
      audioLanguages: {
        ...stats.technical.audioLanguages,
        buckets: [
          { value: "fra", count: 1 },
          { value: "fra", count: 1 },
        ],
      },
    },
    {
      ...stats.technical,
      subtitleLanguages: {
        ...stats.technical.subtitleLanguages,
        omittedMemberships: 1,
      },
    },
  ])
    expect(
      privateLibraryStatistics.safeParse({ ...stats, technical }).success,
    ).toBe(false);
  expect(
    privateLibraryStatistics.safeParse({
      ...stats,
      runtime: { ...stats.runtime, unknownTitles: 2 },
    }).success,
  ).toBe(false);
});

test("language distributions have bounded buckets and preserve omitted membership counts", () => {
  const stats = projectPrivateLibraryStatistics(
    "radarr",
    source,
    Array.from({ length: 70 }, (_, i) => ({
      year: 2026,
      monitored: true,
      files: "reported" as const,
      fileMetadata: {
        videoCodec: null,
        dynamicRange: null,
        audioTracks: [
          {
            codec: null,
            language: String.fromCharCode(
              97 + Math.floor(i / 26),
              97 + (i % 26),
            ),
            channels: null,
          },
        ],
        subtitleLanguages: null,
      },
    })),
    observedAt,
  );
  if (stats.kind !== "radarr") throw Error("kind");
  expect(stats.technical.audioLanguages).toMatchObject({
    taggedFiles: 70,
    unknownFiles: 0,
    emptyFiles: 0,
    partialFiles: 0,
    omittedMemberships: 6,
  });
  expect(stats.technical.audioLanguages.buckets).toHaveLength(64);
  expect(privateLibraryStatistics.safeParse(stats).success).toBe(true);
});

test("Sonarr season and episode subtotals are explicitly declared per copy, not physical completeness", () => {
  const base = { year: 2026, monitored: true, files: "reported" as const };
  const stats = projectPrivateLibraryStatistics(
    "sonarr",
    source,
    [
      {
        ...base,
        reportedEpisodeFiles: 6,
        seriesStructure: { seasonNumbers: [0, 1, 2], declaredTotalEpisodes: 6 },
      },
      {
        ...base,
        reportedEpisodeFiles: 3,
        seriesStructure: { seasonNumbers: [1], declaredTotalEpisodes: 8 },
      },
      {
        ...base,
        files: "none",
        reportedEpisodeFiles: 0,
        seriesStructure: { seasonNumbers: [], declaredTotalEpisodes: 0 },
      },
      {
        ...base,
        reportedEpisodeFiles: 5,
        seriesStructure: { seasonNumbers: null, declaredTotalEpisodes: 4 },
      },
      {
        ...base,
        files: "unknown",
        seriesStructure: { seasonNumbers: [3], declaredTotalEpisodes: null },
      },
      { ...base, files: "unknown" },
    ],
    observedAt,
  );
  if (stats.kind !== "sonarr") throw Error("kind");
  expect(stats.seriesStructure).toMatchObject({
    seasonDeclarations: {
      knownSeries: 4,
      unknownSeries: 2,
      declaredCount: "5",
      seriesWithSpecials: 1,
    },
    episodeDeclarations: {
      knownSeries: 4,
      unknownSeries: 2,
      declaredCount: "18",
    },
    declaredCoverage: { equal: 1, below: 1, empty: 1, unknown: 3 },
  });
  expect(privateLibraryStatistics.safeParse(stats).success).toBe(true);
  expect(
    privateLibraryStatistics.safeParse({
      ...stats,
      seriesStructure: {
        ...stats.seriesStructure,
        declaredCoverage: { equal: 5, below: 0, empty: 0, unknown: 1 },
      },
    }).success,
  ).toBe(false);
  expect(
    privateLibraryStatistics.safeParse({
      ...stats,
      seriesStructure: {
        ...stats.seriesStructure,
        seasonDeclarations: {
          ...stats.seriesStructure.seasonDeclarations,
          declaredCount: "0",
        },
      },
    }).success,
  ).toBe(false);
  expect(
    privateLibraryStatistics.safeParse({
      ...stats,
      seriesStructure: {
        ...stats.seriesStructure,
        seasonDeclarations: {
          ...stats.seriesStructure.seasonDeclarations,
          declaredCount: "not-a-number",
        },
      },
    }).success,
  ).toBe(false);
  const unknown = projectPrivateLibraryStatistics(
    "sonarr",
    source,
    [{ ...base, files: "unknown" }],
    observedAt,
  );
  const empty = projectPrivateLibraryStatistics(
    "sonarr",
    source,
    [],
    observedAt,
  );
  expect(unknown).toMatchObject({
    seriesStructure: {
      seasonDeclarations: { declaredCount: null },
      episodeDeclarations: { declaredCount: null },
      declaredCoverage: { unknown: 1 },
    },
  });
  expect(empty).toMatchObject({
    seriesStructure: {
      seasonDeclarations: { declaredCount: "0" },
      episodeDeclarations: { declaredCount: "0" },
      declaredCoverage: { unknown: 0 },
    },
  });
});

test("source-local quality and custom format memberships count only reported exact file declarations", () => {
  const base = { year: 2026, monitored: true, files: "reported" as const };
  const q = { qualityId: 5, customFormatIds: [17, 22], customFormatScore: -5 };
  const r = projectPrivateLibraryStatistics(
    "radarr",
    source,
    [
      { ...base, fileQualityMetadata: q },
      {
        ...base,
        fileQualityMetadata: {
          qualityId: 5,
          customFormatIds: [],
          customFormatScore: 0,
        },
      },
      {
        ...base,
        fileQualityMetadata: {
          qualityId: 6,
          customFormatIds: [17],
          customFormatScore: 2,
        },
      },
      base,
      { ...base, files: "none", fileQualityMetadata: q },
    ],
    observedAt,
  );
  if (r.kind !== "radarr") throw Error("kind");
  expect(r.quality).toEqual({
    basis: "source-local-reported-movie-file-quality-not-cross-profile",
    qualityIds: {
      buckets: [
        { id: 5, count: 2 },
        { id: 6, count: 1 },
      ],
      taggedFiles: 3,
      emptyFiles: 0,
      unknownFiles: 1,
      omittedMemberships: 0,
    },
    customFormatIds: {
      buckets: [
        { id: 17, count: 2 },
        { id: 22, count: 1 },
      ],
      taggedFiles: 2,
      emptyFiles: 1,
      unknownFiles: 1,
      omittedMemberships: 0,
    },
    scoreSigns: { negative: 1, zero: 1, positive: 1, unknown: 1 },
  });
  expect(privateLibraryStatistics.safeParse(r).success).toBe(true);
  expect(
    privateLibraryStatistics.safeParse({
      ...r,
      quality: {
        ...r.quality,
        scoreSigns: { ...r.quality.scoreSigns, unknown: 2 },
      },
    }).success,
  ).toBe(false);
  expect(
    privateLibraryStatistics.safeParse({
      ...r,
      quality: {
        ...r.quality,
        customFormatIds: {
          ...r.quality.customFormatIds,
          buckets: [{ id: 17, count: 3 }],
        },
      },
    }).success,
  ).toBe(false);
  const limited = projectPrivateLibraryStatistics(
    "radarr",
    source,
    Array.from({ length: 70 }, (_, i) => ({
      ...base,
      fileQualityMetadata: {
        qualityId: i + 1,
        customFormatIds: [i + 1],
        customFormatScore: null,
      },
    })),
    observedAt,
  );
  if (limited.kind !== "radarr") throw Error("kind");
  expect(limited.quality.qualityIds.buckets).toHaveLength(64);
  expect(limited.quality.qualityIds.omittedMemberships).toBe(6);
  expect(limited.quality.customFormatIds.omittedMemberships).toBe(6);
  expect(privateLibraryStatistics.safeParse(limited).success).toBe(true);
});
