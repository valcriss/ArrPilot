import { summarizePrivateSonarrSeasons } from "./private-sonarr-season-coverage.js";
import { expect, test } from "vitest";
import {
  privateEpisodePageInput,
  privateEpisodePageOutput,
  matchesEpisodePageDiagnostics,
  projectPrivateEpisodePage,
} from "./local-mcp-private-episode-page.js";

const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const episodeRef = "eps_" + "a".repeat(43);
const unknowns = {
  title: null,
  monitored: null,
  hasFile: null,
  airDate: null,
  airDateUtc: null,
};

test("lists observed seasons, separates specials and paginates at 20", () => {
  const rows = [
    { ...unknowns, seasonNumber: 0, episodeNumber: 1 },
    ...Array.from({ length: 21 }, (_, i) => ({
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: i + 1,
    })),
  ];
  const query = privateEpisodePageInput.parse({
    source,
    episodeRef,
    season: 1,
  });
  const coverage = summarizePrivateSonarrSeasons(rows, 0);
  const first = projectPrivateEpisodePage(rows, query, coverage, 0);
  expect(first).toMatchObject({
    state: "observed",
    totalMatches: 21,
    seasons: [0, 1],
    nextPage: 2,
  });
  if (first.state !== "observed") throw Error("missing results");
  expect(first.rows).toHaveLength(20);
  expect(
    projectPrivateEpisodePage(rows, { ...query, page: 2 }, coverage, 0),
  ).toMatchObject({
    rows: [{ ...unknowns, seasonNumber: 1, episodeNumber: 21 }],
    nextPage: null,
  });
  expect(
    projectPrivateEpisodePage(rows, { ...query, season: 0 }, coverage, 0),
  ).toMatchObject({
    rows: [{ ...unknowns, seasonNumber: 0, episodeNumber: 1 }],
    totalMatches: 1,
  });
  expect(
    projectPrivateEpisodePage(rows, { ...query, season: 2 }, coverage, 0),
  ).toMatchObject({
    state: "observed",
    totalMatches: 0,
    rows: [],
  });
});

test("counts aired, future and unknown states without turning incomplete information into missing files", () => {
  const asOf = Date.parse("2026-12-17T12:00:00Z");
  const rows = [
    { ...unknowns, seasonNumber: 1, episodeNumber: 1, hasFile: true },
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 2,
      hasFile: false,
      airDateUtc: "2026-12-17T12:00:00Z",
    },
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 3,
      hasFile: false,
      airDateUtc: "2026-12-17T12:00:01Z",
    },
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 4,
      hasFile: false,
      airDate: "2026-12-17",
    },
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 5,
      airDateUtc: "2026-12-16T12:00:00Z",
    },
    { ...unknowns, seasonNumber: 0, episodeNumber: 1, hasFile: true },
  ];
  const coverage = summarizePrivateSonarrSeasons(rows, asOf);
  expect(coverage).toEqual([
    {
      seasonNumber: 0,
      total: 1,
      reported: 1,
      noFileAired: 0,
      noFileFuture: 0,
      noFileDateUnknown: 0,
      unknown: 0,
    },
    {
      seasonNumber: 1,
      total: 5,
      reported: 1,
      noFileAired: 1,
      noFileFuture: 1,
      noFileDateUnknown: 1,
      unknown: 1,
    },
  ]);
  const query = privateEpisodePageInput.parse({
    source,
    episodeRef,
    season: 0,
  });
  expect(projectPrivateEpisodePage(rows, query, coverage, asOf)).toMatchObject({
    totalMatches: 1,
    seasonCoverage: coverage,
  });
  for (const [availability, number] of [
    ["reported", 1],
    ["noFileAired", 2],
    ["noFileFuture", 3],
    ["noFileDateUnknown", 4],
    ["unknown", 5],
  ] as const) {
    expect(
      projectPrivateEpisodePage(
        rows,
        { ...query, season: 1, availability },
        coverage,
        asOf,
      ),
    ).toMatchObject({
      totalMatches: 1,
      nextPage: null,
      rows: [{ episodeNumber: number }],
      seasonCoverage: coverage,
    });
  }
  expect(
    projectPrivateEpisodePage(
      rows,
      { ...query, availability: "noFileAired" },
      coverage,
      asOf,
    ),
  ).toMatchObject({ totalMatches: 0, rows: [] });
});

test("rejects raw selectors, arbitrary paths and pages outside the ceiling", () => {
  for (const fields of [
    { episodeRef: "21" },
    { seriesId: 21 },
    { availability: "expected-missing" },
    { url: "https://fixture.invalid" },
    { season: -1 },
    { page: 76 },
  ]) {
    expect(
      privateEpisodePageInput.safeParse({ source, episodeRef, ...fields })
        .success,
    ).toBe(false);
  }
});

test("the availability filter applies before pagination and leaves the full coverage intact", () => {
  const observedAt = Date.parse("2026-12-17T12:00:00Z");
  const rows = Array.from({ length: 42 }, (_, i) => ({
    ...unknowns,
    seasonNumber: 1,
    episodeNumber: i + 1,
    hasFile: i % 2 === 0,
    airDateUtc: "2026-12-16T12:00:00Z",
  }));
  const coverage = summarizePrivateSonarrSeasons(rows, observedAt);
  const input = privateEpisodePageInput.parse({
    source,
    episodeRef,
    season: 1,
    availability: "noFileAired",
  });
  const first = projectPrivateEpisodePage(rows, input, coverage, observedAt);
  expect(first).toMatchObject({
    nextPage: 2,
    totalMatches: 21,
    seasonCoverage: [{ total: 42, reported: 21, noFileAired: 21 }],
  });
  if (first.state !== "observed") throw Error("missing results");
  expect(first.rows.map(({ episodeNumber }) => episodeNumber)).toEqual(
    Array.from({ length: 20 }, (_, i) => 2 * (i + 1)),
  );
  expect(
    projectPrivateEpisodePage(
      rows,
      { ...input, page: 2 },
      coverage,
      observedAt,
    ),
  ).toMatchObject({ rows: [{ episodeNumber: 42 }], nextPage: null });
});

test("explicit file details are retained only for an opted-in reported episode page", () => {
  const detail = {
    sizeBytes: null,
    resolution: null,
    technical: {
      videoCodec: "hevc" as const,
      dynamicRange: "hdr10" as const,
      audioTracks: [{ codec: "dts" as const, language: "fra", channels: 5.1 }],
      subtitleLanguages: ["fra"],
    },
    quality: { qualityId: 5, customFormatIds: [17], customFormatScore: -5 },
  };
  const rows = [
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 1,
      hasFile: true,
      declaredFile: detail,
    },
  ];
  const query = privateEpisodePageInput.parse({ source, episodeRef });
  const coverage = summarizePrivateSonarrSeasons(rows, 0);
  const no = projectPrivateEpisodePage(rows, query, coverage, 0);
  if (no.state !== "observed") throw Error("no rows");
  expect(no.rows[0]).not.toHaveProperty("declaredFile");
  const yes = projectPrivateEpisodePage(
    rows,
    { ...query, includeFileDetails: true },
    coverage,
    0,
  );
  expect(yes).toMatchObject({ rows: [{ declaredFile: detail }] });
  expect(() =>
    projectPrivateEpisodePage(
      [{ ...rows[0]!, hasFile: false }],
      { ...query, includeFileDetails: true },
      coverage,
      0,
    ),
  ).toThrow();
});

test("selected-series file filters require opt-in and explicit bounded criteria", () => {
  for (const fields of [
    { fileFilter: { videoCodec: "hevc" } },
    { includeFileStatistics: true },
    { includeFileDetails: false, fileFilter: { videoCodec: "hevc" } },
    { includeFileDetails: true, fileFilter: {} },
    { includeFileDetails: true, fileFilter: { fileQualityId: 0 } },
    { includeFileDetails: true, fileFilter: { audioChannels: 5.12 } },
    { includeFileDetails: true, fileFilter: { audioLanguage: "und" } },
    { includeFileDetails: true, fileFilter: { path: "/secret" } },
    {
      includeFileDetails: true,
      fileFilter: { minCustomFormatScore: 0, maxCustomFormatScore: -1 },
    },
  ]) {
    expect(
      privateEpisodePageInput.safeParse({ source, episodeRef, ...fields })
        .success,
    ).toBe(false);
  }
});

test("file filter excludes cross-track matches, distinguishes unknown facts and paginates proven matches", () => {
  const technical = {
    videoCodec: "hevc" as const,
    dynamicRange: "hdr10" as const,
    audioTracks: [
      { codec: "dts" as const, language: "fra", channels: 5.1 },
      { codec: "aac" as const, language: "eng", channels: 2 },
    ],
    subtitleLanguages: ["fra"],
  };
  const quality = {
    qualityId: 5,
    customFormatIds: [17],
    customFormatScore: -5,
  };
  const declaredFile = {
    sizeBytes: null,
    resolution: null,
    technical,
    quality,
  };
  const row = { ...unknowns, seasonNumber: 1, hasFile: true, declaredFile };
  const rows = [
    ...Array.from({ length: 21 }, (_, i) => ({ ...row, episodeNumber: i + 1 })),
    {
      ...row,
      episodeNumber: 22,
      declaredFile: {
        ...declaredFile,
        technical: {
          ...technical,
          audioTracks: [
            { codec: "dts" as const, language: "eng", channels: 5.1 },
            { codec: "aac" as const, language: "fra", channels: 5.1 },
          ],
        },
      },
    },
    {
      ...row,
      episodeNumber: 23,
      declaredFile: {
        ...declaredFile,
        technical: {
          ...technical,
          audioTracks: [
            { codec: "dts" as const, language: null, channels: 5.1 },
          ],
        },
      },
    },
    { ...unknowns, seasonNumber: 1, episodeNumber: 24, hasFile: false },
    { ...unknowns, seasonNumber: 1, episodeNumber: 25, hasFile: true },
    {
      ...row,
      episodeNumber: 26,
      declaredFile: {
        ...declaredFile,
        quality: { ...quality, customFormatIds: [], customFormatScore: null },
      },
    },
    { ...row, seasonNumber: 2, episodeNumber: 1 },
  ];
  const coverage = summarizePrivateSonarrSeasons(rows, 0);
  const query = privateEpisodePageInput.parse({
    source,
    episodeRef,
    includeFileDetails: true,
    includeFileStatistics: true,
    season: 1,
    fileFilter: {
      videoCodec: "hevc",
      dynamicRange: "hdr10",
      audioCodec: "dts",
      audioLanguage: "fra",
      audioChannels: 5.1,
      subtitleLanguage: "fra",
      fileQualityId: 5,
      customFormatId: 17,
      minCustomFormatScore: -5,
      maxCustomFormatScore: 0,
    },
  });
  const first = projectPrivateEpisodePage(rows, query, coverage, 0);
  expect(first).toMatchObject({
    totalMatches: 21,
    nextPage: 2,
    fileFilterSummary: { candidates: 26, matched: 21, excluded: 3, unknown: 2 },
    seasonCoverage: coverage,
    fileStatistics: {
      episodes: 21,
      reportedFileEpisodes: 21,
      noFileEpisodes: 0,
      unknownFileEpisodes: 0,
      exactDeclarationEpisodes: 21,
      distributions: {
        videoCodecs: { buckets: [{ value: "hevc", count: 21 }] },
        trackAudioLanguages: {
          buckets: [
            { value: "eng", count: 21 },
            { value: "fra", count: 21 },
          ],
        },
        reportedAudioLanguages: { buckets: [], unknownEpisodes: 21 },
        qualityIds: { buckets: [{ value: "5", count: 21 }] },
        scoreSigns: { buckets: [{ value: "negative", count: 21 }] },
      },
    },
  });
  if (first.state !== "observed") throw Error("missing results");
  expect(first.rows.map((r) => r.episodeNumber)).toEqual(
    Array.from({ length: 20 }, (_, i) => i + 1),
  );
  expect(
    projectPrivateEpisodePage(rows, { ...query, page: 2 }, coverage, 0),
  ).toMatchObject({
    totalMatches: 21,
    nextPage: null,
    rows: [{ episodeNumber: 21 }],
  });
  expect(
    projectPrivateEpisodePage(
      rows,
      { ...query, availability: "reported" },
      coverage,
      0,
    ),
  ).toMatchObject({
    fileFilterSummary: { candidates: 25, matched: 21, excluded: 2, unknown: 2 },
  });
});

test("projects diagnostics only for the selected page, distinguishing declarations, derivation and unknowns", () => {
  const asOf = Date.parse("2026-12-30T12:00:00Z");
  const rows = [
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 1,
      hasFile: false,
      monitored: false,
      airDateUtc: "2026-12-30T12:00:00Z",
    },
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 2,
      hasFile: false,
      monitored: true,
      airDateUtc: "2026-12-31T12:00:00Z",
    },
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 3,
      hasFile: true,
      airDate: "2026-12-29",
    },
    { ...unknowns, seasonNumber: 1, episodeNumber: 4 },
    ...Array.from({ length: 17 }, (_, i) => ({
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: i + 5,
    })),
  ];
  const coverage = summarizePrivateSonarrSeasons(rows, asOf);
  const q = privateEpisodePageInput.parse({
    source,
    episodeRef,
    season: 1,
    includeDiagnostics: true,
  });
  const result = projectPrivateEpisodePage(rows, q, coverage, asOf);
  expect(result.state).toBe("observed");
  if (result.state !== "observed") throw Error("missing results");
  expect(result.diagnosticsObservedAtMs).toBe(asOf);
  expect(result.rows).toHaveLength(20);
  expect(result.rows[0]?.diagnostic).toMatchObject({
    evidenceState: "observed",
    findings: [
      {
        code: "file-none",
        certainty: "reported",
        severity: "warning",
        recommendation: "check-arr-media",
      },
      {
        code: "monitoring-off",
        certainty: "reported",
        severity: "information",
        recommendation: "check-monitoring",
      },
      {
        code: "air-date-passed",
        certainty: "derived",
        severity: "information",
      },
    ],
    limitations: [
      "no-effective-monitoring-or-profile-proof",
      "no-causal-download-or-disk-proof",
    ],
  });
  expect(result.rows[1]?.diagnostic?.findings).toMatchObject([
    { code: "file-none", severity: "information" },
    { code: "monitoring-on" },
    { code: "air-date-future", certainty: "derived" },
  ]);
  expect(result.rows[2]?.diagnostic).toMatchObject({
    evidenceState: "partial",
    findings: [
      { code: "file-reported" },
      { code: "monitoring-unknown" },
      { code: "air-date-unknown" },
    ],
  });
  expect(
    result.rows[3]?.diagnostic?.findings.every(
      (f) => f.certainty === "unknown",
    ),
  ).toBe(true);
  expect(matchesEpisodePageDiagnostics(result, true)).toBe(true);
  expect(matchesEpisodePageDiagnostics(result, false)).toBe(false);
  const wrong = structuredClone(result);
  wrong.rows[0]!.diagnostic!.findings[0].severity = "information";
  expect(matchesEpisodePageDiagnostics(wrong, true)).toBe(false);
  const second = projectPrivateEpisodePage(
    rows,
    { ...q, page: 2 },
    coverage,
    asOf,
  );
  expect(second).toMatchObject({
    rows: [{ episodeNumber: 21, diagnostic: { evidenceState: "partial" } }],
  });
  const plain = projectPrivateEpisodePage(
    rows,
    { ...q, includeDiagnostics: false },
    coverage,
    asOf,
  );
  expect(matchesEpisodePageDiagnostics(plain, false)).toBe(true);
  expect(matchesEpisodePageDiagnostics(plain, true)).toBe(false);
});

test("season diagnostics use the full observed series before page and availability filters, with exact partial counts", () => {
  const asOf = Date.parse("2026-12-30T12:00:00Z");
  const past = "2026-12-29T12:00:00Z";
  const future = "2026-12-31T12:00:00Z";
  const rows = [
    {
      ...unknowns,
      seasonNumber: 0,
      episodeNumber: 1,
      hasFile: false,
      monitored: false,
      airDateUtc: past,
    },
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 1,
      hasFile: false,
      monitored: true,
      airDateUtc: past,
    },
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 2,
      hasFile: false,
      monitored: false,
      airDateUtc: past,
    },
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 3,
      hasFile: false,
      airDateUtc: past,
    },
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 4,
      hasFile: false,
      monitored: true,
      airDateUtc: future,
    },
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 5,
      hasFile: true,
      monitored: true,
      airDateUtc: past,
    },
    { ...unknowns, seasonNumber: 1, episodeNumber: 6, monitored: true },
  ];
  const coverage = summarizePrivateSonarrSeasons(rows, asOf);
  const input = privateEpisodePageInput.parse({
    source,
    episodeRef,
    season: 1,
    availability: "reported",
    includeDiagnostics: true,
  });
  const result = projectPrivateEpisodePage(rows, input, coverage, asOf);
  expect(result).toMatchObject({
    totalMatches: 1,
    rows: [{ episodeNumber: 5, diagnostic: { evidenceState: "observed" } }],
    diagnosticSeasonSummary: [
      {
        seasonNumber: 0,
        total: 1,
        monitored: 0,
        unmonitored: 1,
        monitoringUnknown: 0,
        airTimeUnknown: 0,
        fileUnknown: 0,
        pastWithoutFile: { monitored: 0, unmonitored: 1, monitoringUnknown: 0 },
        evidenceState: "observed",
      },
      {
        seasonNumber: 1,
        total: 6,
        monitored: 4,
        unmonitored: 1,
        monitoringUnknown: 1,
        airTimeUnknown: 1,
        fileUnknown: 1,
        pastWithoutFile: { monitored: 1, unmonitored: 1, monitoringUnknown: 1 },
        evidenceState: "partial",
      },
    ],
  });
  const parsed = privateEpisodePageOutput.parse(result);
  expect(matchesEpisodePageDiagnostics(parsed, true)).toBe(true);
  if (parsed.state !== "observed") throw Error("missing results");
  const wrong = structuredClone(parsed);
  wrong.diagnosticSeasonSummary![1]!.pastWithoutFile.monitored = 0;
  expect(
    matchesEpisodePageDiagnostics(privateEpisodePageOutput.parse(wrong), true),
  ).toBe(false);
  const wrongSeason = structuredClone(parsed);
  wrongSeason.diagnosticSeasonSummary![1]!.seasonNumber = 2;
  expect(
    matchesEpisodePageDiagnostics(
      privateEpisodePageOutput.parse(wrongSeason),
      true,
    ),
  ).toBe(false);
  const invalid = structuredClone(parsed);
  invalid.diagnosticSeasonSummary![1]!.total = 8;
  expect(privateEpisodePageOutput.safeParse(invalid).success).toBe(false);
  const omitted = structuredClone(parsed);
  delete omitted.diagnosticSeasonSummary;
  expect(matchesEpisodePageDiagnostics(omitted, true)).toBe(false);
  const empty = projectPrivateEpisodePage(
    rows,
    { ...input, season: 9 },
    coverage,
    asOf,
  );
  expect(empty).toMatchObject({
    totalMatches: 0,
    rows: [],
    diagnosticSeasonSummary: parsed.diagnosticSeasonSummary,
  });
  expect(
    matchesEpisodePageDiagnostics(privateEpisodePageOutput.parse(empty), true),
  ).toBe(true);
});
