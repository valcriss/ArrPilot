import { expect, test } from "vitest";
import {
  privateCataloguePageInput,
  privateWebRadarrPageInput,
  privateSingleCataloguePageInput,
  privateCataloguePageOutput,
  projectPrivateCataloguePage,
} from "./local-mcp-private-catalogue-page.js";

const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
test("sorts and filters one bounded catalogue without exposing native or canonical identifiers or paths", () => {
  const film = {
    title: "L’Île",
    year: 2026,
    monitored: true,
    hasFile: true,
    path: "/private",
    canonicalId: 31,
    imdbId: "tt1234567",
  };
  const catalogue = {
    kind: "radarr" as const,
    library: {
      movies: [
        { ...film, id: 2 },
        { ...film, id: 1, hasFile: false },
        { ...film, id: 3, title: "Ailleurs", year: 0 },
      ],
    },
  };
  const query = privateCataloguePageInput.parse({ source, title: "ILE" });
  expect(projectPrivateCataloguePage(catalogue, query)).toEqual({
    state: "observed",
    kind: "radarr",
    totalMatches: 2,
    nextPage: null,
    page: 1,
    rows: [
      { title: "L’Île", year: 2026, monitored: true, files: "none" },
      { title: "L’Île", year: 2026, monitored: true, files: "reported" },
    ],
  });
  const withIds = projectPrivateCataloguePage(catalogue, {
    ...query,
    includeNativeIds: true,
  });
  expect(withIds).toMatchObject({ rows: [{ nativeId: 1 }, { nativeId: 2 }] });
  expect(JSON.stringify(withIds)).not.toContain("/private");
  expect(JSON.stringify(withIds)).not.toContain("canonicalId");
  expect(
    projectPrivateCataloguePage(catalogue, { ...query, page: 2 }),
  ).toMatchObject({
    nextPage: null,
    totalMatches: 2,
    rows: [],
  });
  expect(
    privateCataloguePageInput.safeParse({ source, page: 27 }).success,
  ).toBe(false);
  expect(
    privateCataloguePageInput.safeParse({ source, address: "ignored" }).success,
  ).toBe(false);
});
test("distinguishes an empty observation from unknown file evidence for a series", () => {
  const input = privateCataloguePageInput.parse({ source });
  const series = { id: 1, title: "Série", year: 2026, monitored: false };
  expect(
    projectPrivateCataloguePage(
      { kind: "sonarr", library: { series: [] } },
      input,
    ),
  ).toMatchObject({
    state: "observed",
    totalMatches: 0,
    rows: [],
  });
  expect(
    projectPrivateCataloguePage(
      { kind: "sonarr", library: { series: [series] } },
      input,
    ),
  ).toMatchObject({
    state: "observed",
    totalMatches: 1,
    rows: [{ files: "unknown" }],
  });
});

test("combines catalogue facets before pagination without equating unknown files to missing files", () => {
  const film = { title: "L’Île", year: 2026, monitored: false };
  const catalogue = {
    kind: "sonarr" as const,
    library: {
      series: [
        ...Array.from({ length: 22 }, (_, i) => ({ ...film, id: i + 1 })),
        { ...film, id: 25, reportedEpisodeFiles: 0 },
        { ...film, id: 26, monitored: true },
        { ...film, id: 27, year: 2025 },
        { ...film, id: 28, title: "Autre" },
      ],
    },
  };
  const input = {
    source,
    title: "ILE",
    year: 2026,
    monitoring: "unmonitored",
    fileState: "unknown",
  } as const;
  const first = projectPrivateCataloguePage(
    catalogue,
    privateCataloguePageInput.parse(input),
  );
  expect(first).toMatchObject({ totalMatches: 22, nextPage: 2 });
  if (first.state !== "observed") throw new Error("Missing observation");
  expect(first.rows).toHaveLength(20);
  expect(first.rows.every((row) => row.files === "unknown")).toBe(true);
  expect(
    projectPrivateCataloguePage(
      catalogue,
      privateCataloguePageInput.parse({
        ...input,
        page: 2,
      }),
    ),
  ).toMatchObject({
    totalMatches: 22,
    nextPage: null,
    rows: [{ files: "unknown" }, { files: "unknown" }],
  });
  expect(
    projectPrivateCataloguePage(
      catalogue,
      privateCataloguePageInput.parse({
        ...input,
        fileState: "none",
      }),
    ),
  ).toMatchObject({ totalMatches: 1, rows: [{ files: "none" }] });
  for (const bad of [
    { year: 0 },
    { year: "2026" },
    { monitoring: "unknown" },
    { fileState: "downloaded" },
  ])
    expect(
      privateCataloguePageInput.safeParse({ ...input, ...bad }).success,
    ).toBe(false);
});

test("filters by exact provider identity without exposing it in rows", () => {
  const film = { title: "L’Île", year: 2026, monitored: true, hasFile: true };
  const catalogue = {
    kind: "radarr" as const,
    library: {
      movies: [
        { ...film, id: 1, canonicalId: 31 },
        { ...film, id: 31, canonicalId: 32, title: "tmdb:31" },
        { ...film, id: 3, title: "Sans identifiant" },
      ],
    },
  };
  const query = (title: string) =>
    projectPrivateCataloguePage(
      catalogue,
      privateCataloguePageInput.parse({ source, title }),
    );
  expect(query(" TMDB:31 ")).toEqual({
    state: "observed",
    kind: "radarr",
    totalMatches: 1,
    page: 1,
    nextPage: null,
    rows: [{ title: "L’Île", year: 2026, monitored: true, files: "reported" }],
  });
  for (const title of ["tvdb:31", "tmdb:3"])
    expect(query(title)).toMatchObject({
      state: "observed",
      rows: [],
      totalMatches: 0,
    });
  for (const title of ["tmdb:031", "tmdb:31x", "tmdb:2147483648"])
    expect(privateCataloguePageInput.safeParse({ source, title }).success).toBe(
      false,
    );
});

test("returns only opt-in Radarr release dates and preserves the reported file state", () => {
  const title = "L’Île";
  const film = { id: 1, title, year: 2026, monitored: true, hasFile: false };
  const dates = { theatricalOn: "2026-03-29", digitalOn: "2026-04-04" };
  const catalogue = {
    kind: "radarr" as const,
    library: {
      movies: [
        { ...film, releaseDates: dates },
        { ...film, id: 2, hasFile: true },
      ],
    },
  };
  const input = privateCataloguePageInput.parse({ source, title });
  const result = projectPrivateCataloguePage(catalogue, {
    ...input,
    includeReleaseDates: true,
  });
  const first = { title, year: 2026, monitored: true, files: "none" };
  const second = { ...first, files: "reported" };
  expect(privateCataloguePageOutput.parse(result)).toMatchObject({
    rows: [{ ...first, releaseDates: dates }, second],
  });
  expect(projectPrivateCataloguePage(catalogue, input)).toMatchObject({
    rows: [first, second],
  });
  if (result.state !== "observed") throw new Error("Expected an observation");
  expect(result.rows[1]).toEqual(second);
  expect(
    privateCataloguePageOutput.safeParse({
      ...result,
      rows: [{ ...first, releaseDates: { physicalOn: "2026-02-29" } }],
    }).success,
  ).toBe(false);
  expect(
    privateCataloguePageOutput.safeParse({
      ...result,
      rows: [
        {
          ...first,
          releaseDates: { theatricalOn: "2026-03-29", path: "/private" },
        },
      ],
    }).success,
  ).toBe(false);
});

test("filters and sorts Radarr by the first matching declared day before pagination", () => {
  const film = { year: 2026, hasFile: false, monitored: true };
  const catalogue = {
    kind: "radarr" as const,
    library: {
      movies: [
        {
          ...film,
          id: 1,
          title: "A",
          releaseDates: {
            theatricalOn: "2025-12-31",
            digitalOn: "2026-01-31",
            physicalOn: "2026-02-01",
          },
        },
        {
          ...film,
          id: 2,
          title: "Z",
          hasFile: true,
          releaseDates: { digitalOn: "2026-01-01" },
        },
        { ...film, id: 3, title: "Unknown" },
        {
          ...film,
          id: 4,
          title: "Wrong kind",
          releaseDates: { theatricalOn: "2026-01-15" },
        },
        ...Array.from({ length: 20 }, (_, i) => ({
          ...film,
          id: 5 + i,
          title: "B" + String(i).padStart(2, "0"),
          releaseDates: { digitalOn: "2026-01-14" },
        })),
      ],
    },
  };
  const releaseWindow = {
    from: "2026-01-01",
    to: "2026-01-31",
    kind: "digitalOn" as const,
  };
  const query = privateCataloguePageInput.parse({ source, releaseWindow });
  const result = projectPrivateCataloguePage(catalogue, query);
  if (result.state !== "observed") throw new Error("Expected an observation");
  expect(result).toMatchObject({ totalMatches: 22, nextPage: 2 });
  expect(result).not.toHaveProperty("releaseCoverage");
  expect(
    projectPrivateCataloguePage(catalogue, {
      ...query,
      page: 2,
      includeReleaseCoverage: true,
    }),
  ).toMatchObject({
    totalMatches: 22,
    releaseCoverage: { considered: 24, outside: 0, missing: 2 },
  });
  expect(
    projectPrivateCataloguePage(catalogue, {
      ...query,
      title: "Wrong kind",
      includeReleaseCoverage: true,
    }),
  ).toMatchObject({
    totalMatches: 0,
    releaseCoverage: { considered: 1, outside: 0, missing: 1 },
  });
  expect(
    projectPrivateCataloguePage(catalogue, {
      ...query,
      releaseWindow: {
        from: "2026-02-01",
        to: "2026-02-01",
        kind: "digitalOn",
      },
      includeReleaseCoverage: true,
    }),
  ).toMatchObject({
    totalMatches: 0,
    releaseCoverage: { considered: 24, outside: 22, missing: 2 },
  });
  expect(result.rows).toHaveLength(20);
  expect(result.rows[0]).toEqual({
    title: "Z",
    year: 2026,
    monitored: true,
    files: "reported",
    releaseDates: { digitalOn: "2026-01-01" },
  });
  const last = projectPrivateCataloguePage(catalogue, { ...query, page: 2 });
  expect(last).toMatchObject({
    rows: [
      { title: "B19" },
      { title: "A", files: "none", releaseDates: { digitalOn: "2026-01-31" } },
    ],
  });
  if (last.state !== "observed") throw new Error("Expected an observation");
  expect(last.rows[1]?.releaseDates).toEqual({ digitalOn: "2026-01-31" });
  expect(
    projectPrivateCataloguePage(
      {
        kind: "sonarr",
        library: { series: [{ ...film, id: 1, title: "Series" }] },
      },
      query,
    ),
  ).toMatchObject({ rows: [], totalMatches: 0 });
  for (const range of [
    { from: "2026-02-30", to: "2026-05-01" },
    { from: "2026-02-01", to: "2026-01-31" },
    { from: "2026-01-01", to: "2027-01-02" },
    { from: "2026-01-01", to: "2026-01-31", kind: "streaming" },
  ])
    expect(
      privateCataloguePageInput.safeParse({ source, releaseWindow: range })
        .success,
    ).toBe(false);
  expect(
    privateCataloguePageInput.safeParse({
      source,
      releaseWindow: { from: "2024-01-01", to: "2024-12-31" },
    }).success,
  ).toBe(true);
});

test("the unavailable result only accepts the private catalogue limit reason", () => {
  expect(
    privateCataloguePageOutput.safeParse({
      state: "unavailable",
      reason: "catalogue-too-large",
    }).success,
  ).toBe(true);
  expect(
    privateCataloguePageOutput.safeParse({
      state: "unavailable",
      reason: "arbitrary-source-data",
    }).success,
  ).toBe(false);
});

test("counts all observed file states after filtering but before pagination", () => {
  const catalogue = {
    kind: "sonarr" as const,
    library: {
      series: Array.from({ length: 28 }, (_, index) => ({
        id: index + 1,
        title: "Series " + String(index).padStart(2, "0"),
        monitored: index !== 27,
        year: 2026,
        ...(index >= 20 ? { reportedEpisodeFiles: index >= 24 ? 0 : 2 } : {}),
      })),
    },
  };
  const input = privateCataloguePageInput.parse({
    source,
    page: 2,
    monitoring: "monitored",
    includeFileCounts: true,
  });
  const result = projectPrivateCataloguePage(catalogue, input);
  expect(privateCataloguePageOutput.parse(result)).toMatchObject({
    totalMatches: 27,
    fileCounts: { reported: 4, none: 3, unknown: 20 },
  });
  expect(result).toHaveProperty("rows.length", 7);
  expect(
    projectPrivateCataloguePage(catalogue, { ...input, fileState: "unknown" }),
  ).toMatchObject({
    rows: [],
    totalMatches: 20,
    fileCounts: { reported: 0, none: 0, unknown: 20 },
  });
  expect(
    projectPrivateCataloguePage(catalogue, {
      ...input,
      includeFileCounts: false,
    }),
  ).not.toHaveProperty("fileCounts");
});

test("the Web resolution filter uses declared Radarr file metadata before paging", () => {
  const film = {
    id: 1,
    title: "Unknown",
    year: 2026,
    hasFile: true,
    monitored: true,
  };
  const catalogue = {
    kind: "radarr" as const,
    library: {
      movies: [
        film,
        {
          ...film,
          id: 2,
          title: "No file",
          hasFile: false,
          reportedResolution: 2160 as const,
        },
        { ...film, id: 3, title: "1080p", reportedResolution: 1080 as const },
        ...Array.from({ length: 22 }, (_, i) => ({
          ...film,
          id: i + 4,
          title: "Film " + String(i).padStart(2, "0"),
          reportedResolution: 2160 as const,
        })),
      ],
    },
  };
  const input = privateWebRadarrPageInput.parse({
    source,
    resolution: 2160,
    page: 2,
  });
  expect(
    projectPrivateCataloguePage(catalogue, {
      ...input,
      includeReportedResolution: true,
    }),
  ).toMatchObject({
    totalMatches: 22,
    nextPage: null,
    rows: [
      { title: "Film 20", reportedResolution: 2160 },
      { title: "Film 21", reportedResolution: 2160 },
    ],
  });
  expect(
    projectPrivateCataloguePage(catalogue, { page: 1, resolution: "unknown" }),
  ).toMatchObject({
    totalMatches: 1,
    rows: [{ title: "Unknown", files: "reported" }],
  });
  const result = projectPrivateCataloguePage(catalogue, { page: 1 });
  if (result.state !== "observed") throw new Error("Expected an observation");
  expect(result.rows.every((row) => row.reportedResolution === undefined)).toBe(
    true,
  );
  for (const resolution of [null, 9999, "1080", "4K"]) {
    expect(
      privateWebRadarrPageInput.safeParse({ source, resolution }).success,
    ).toBe(false);
  }
  expect(
    privateCataloguePageInput.safeParse({ source, resolution: 2160 }).success,
  ).toBe(false);
});

test("only explicit extended Radarr may reuse a previous page observation", () => {
  expect(
    privateSingleCataloguePageInput.safeParse({
      source,
      reuseObservation: true,
    }).success,
  ).toBe(false);
  expect(
    privateWebRadarrPageInput.safeParse({ source, reuseObservation: true })
      .success,
  ).toBe(false);
  expect(
    privateCataloguePageInput.safeParse({ source, reuseObservation: true })
      .success,
  ).toBe(false);
  expect(
    privateSingleCataloguePageInput.parse({
      source,
      extendedRadarr: true,
      reuseObservation: true,
    }),
  ).toMatchObject({ reuseObservation: true });
  expect(
    privateSingleCataloguePageInput.safeParse({
      source,
      extendedRadarr: true,
      reuseObservation: false,
    }).success,
  ).toBe(false);
});

test("only extended single-source Radarr reads opt into resolution", () => {
  for (const options of [
    { resolution: 2160 },
    { includeResolution: true },
    { extendedRadarr: true, resolution: "4K" },
    { extendedRadarr: true, resolution: 2160, includeEpisodeRefs: true },
  ]) {
    expect(
      privateSingleCataloguePageInput.safeParse({ source, ...options }).success,
    ).toBe(false);
  }
  expect(
    privateSingleCataloguePageInput.parse({
      source,
      extendedRadarr: true,
      resolution: "unknown",
      includeResolution: true,
      page: 500,
    }),
  ).toMatchObject({ resolution: "unknown", page: 500 });
});

test("aggregates all filtered Radarr copies regardless of page, with exact declared bytes and explicit unknowns", () => {
  const film = { title: "Film", year: 2026, monitored: true, hasFile: true };
  const catalogue = {
    kind: "radarr" as const,
    library: {
      movies: [
        ...Array.from({ length: 22 }, (_, i) => ({
          ...film,
          id: i + 1,
          reportedFileBytes: Number.MAX_SAFE_INTEGER,
          reportedResolution: 2160 as const,
        })),
        { ...film, id: 23, year: 0, monitored: false },
        {
          ...film,
          id: 24,
          year: 2023,
          hasFile: false,
          reportedFileBytes: 123,
          reportedResolution: 720 as const,
        },
        { ...film, id: 25, title: "Outside" },
      ],
    },
  };
  const query = privateSingleCataloguePageInput.parse({
    source,
    title: "Film",
    page: 2,
    extendedRadarr: true,
    includeStatistics: true,
  });
  const result = projectPrivateCataloguePage(catalogue, query);
  expect(result).toMatchObject({
    totalMatches: 24,
    statistics: {
      source,
      kind: "radarr",
      scope: "filtered-source-copies",
      titles: 24,
      monitoring: { monitored: 23, unmonitored: 1 },
      files: { reported: 23, none: 1, unknown: 0 },
      years: {
        buckets: [
          { year: 2026, count: 22 },
          { year: 2023, count: 1 },
        ],
        unknown: 1,
        omittedTitles: 0,
      },
      resolution: {
        buckets: [
          { resolution: 480, count: 0 },
          { resolution: 576, count: 0 },
          { resolution: 720, count: 0 },
          { resolution: 1080, count: 0 },
          { resolution: 2160, count: 22 },
        ],
        unknownReportedFiles: 1,
      },
      storage: {
        knownReportedFiles: 22,
        unknownReportedFiles: 1,
        declaredBytes: (22n * BigInt(Number.MAX_SAFE_INTEGER)).toString(),
        basis: "source-declared-not-physical-or-deduplicated",
      },
    },
  });
  if (result.state !== "observed") throw new Error("Missing observation");
  expect(result.rows).toHaveLength(4);
  expect(result.statistics?.observedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  expect(
    privateSingleCataloguePageInput.safeParse({
      ...query,
      reuseObservation: true,
    }).success,
  ).toBe(false);
  expect(
    privateWebRadarrPageInput.parse({ source, includeStatistics: true }),
  ).toMatchObject({ includeStatistics: true });
  expect(
    projectPrivateCataloguePage(catalogue, { source, page: 2 }),
  ).not.toHaveProperty("statistics");
});

test("bounds year buckets and does not infer a storage size from missing metadata", () => {
  const result = projectPrivateCataloguePage(
    {
      kind: "radarr",
      library: {
        movies: Array.from({ length: 130 }, (_, i) => ({
          id: i + 1,
          title: "Film",
          year: 1800 + i,
          monitored: false,
          hasFile: true,
        })),
      },
    },
    privateSingleCataloguePageInput.parse({
      source,
      extendedRadarr: true,
      includeStatistics: true,
    }),
  );
  expect(result).toMatchObject({
    statistics: {
      years: { unknown: 0, omittedTitles: 2 },
      storage: {
        knownReportedFiles: 0,
        unknownReportedFiles: 130,
        declaredBytes: null,
      },
    },
  });
  if (result.state !== "observed") throw new Error("Missing observation");
  expect(result.statistics?.years.buckets).toHaveLength(128);
  expect(result.statistics?.years.buckets[0]).toEqual({ year: 1929, count: 1 });
});

test("distinguishes known Sonarr episode file counts, zero, unknown, and empty reads", () => {
  const series = { title: "Série", year: 2025, monitored: false };
  const input = privateSingleCataloguePageInput.parse({
    source,
    includeStatistics: true,
  });
  const project = (
    rows: Array<typeof series & { id: number; reportedEpisodeFiles?: number }>,
  ) =>
    projectPrivateCataloguePage(
      { kind: "sonarr", library: { series: rows } },
      input,
    );
  expect(
    project([
      { ...series, id: 1, reportedEpisodeFiles: 5 },
      { ...series, id: 2, reportedEpisodeFiles: 0 },
      { ...series, id: 3 },
    ]),
  ).toMatchObject({
    statistics: {
      kind: "sonarr",
      files: { reported: 1, none: 1, unknown: 1 },
      episodeFiles: {
        knownSeries: 2,
        unknownSeries: 1,
        declaredCount: "5",
        basis: "source-reported-series-file-count-not-episode-completeness",
      },
    },
  });
  expect(project([{ ...series, id: 1 }])).toMatchObject({
    statistics: {
      episodeFiles: { knownSeries: 0, unknownSeries: 1, declaredCount: null },
    },
  });
  expect(project([])).toMatchObject({
    statistics: {
      titles: 0,
      episodeFiles: { knownSeries: 0, unknownSeries: 0, declaredCount: "0" },
    },
  });
});

test("multiple canonical genre memberships and Sonarr declared size are aggregated across matching copies", () => {
  const catalogue = {
    kind: "sonarr" as const,
    library: {
      series: [
        {
          id: 1,
          title: "Series One",
          year: 2026,
          monitored: true,
          reportedEpisodeFiles: 2,
          genreKeys: ["drama", "comedy"] as Array<"drama" | "comedy">,
          reportedSeriesBytes: Number.MAX_SAFE_INTEGER,
        },
        {
          id: 2,
          title: "Series Two",
          year: 2025,
          monitored: false,
          reportedEpisodeFiles: 1,
          genreKeys: ["drama"] as Array<"drama">,
          reportedSeriesBytes: Number.MAX_SAFE_INTEGER,
        },
        {
          id: 3,
          title: "Series Three",
          year: 2025,
          monitored: false,
          reportedEpisodeFiles: 0,
          genreKeys: [],
          reportedSeriesBytes: 0,
        },
        { id: 4, title: "Series Four", year: 0, monitored: false },
      ],
    },
  };
  const result = projectPrivateCataloguePage(catalogue, {
    source,
    page: 1,
    includeStatistics: true,
  });
  expect(result).toMatchObject({
    statistics: {
      titles: 4,
      genres: {
        buckets: [
          { genre: "comedy", count: 1 },
          { genre: "drama", count: 2 },
        ],
        taggedTitles: 2,
        emptyTitles: 1,
        unknownTitles: 1,
      },
      seriesStorage: {
        knownSeries: 3,
        unknownSeries: 1,
        declaredBytes: (2n * BigInt(Number.MAX_SAFE_INTEGER)).toString(),
        basis: "source-declared-not-physical-or-deduplicated",
      },
    },
  });
  const filtered = projectPrivateCataloguePage(catalogue, {
    source,
    page: 1,
    year: 2025,
    includeStatistics: true,
  });
  expect(filtered).toMatchObject({
    statistics: {
      titles: 2,
      genres: { taggedTitles: 1, emptyTitles: 1, unknownTitles: 0 },
      seriesStorage: {
        knownSeries: 2,
        unknownSeries: 0,
        declaredBytes: String(Number.MAX_SAFE_INTEGER),
      },
    },
  });
});
