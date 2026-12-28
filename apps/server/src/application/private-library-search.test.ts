import { expect, test } from "vitest";
import {
  createLibrarySearchCursors,
  privateLibrarySearchInput,
  projectLibrarySearch,
  privateLibrarySearchOutput,
  matchesLibrarySearch,
  projectLibrarySearchCsv,
  privateLibrarySearchCsvOutput,
} from "./private-library-search.js";
import type {
  LibrarySourceData,
  NativeLibraryVersion,
} from "./private-library-overview.js";
import { projectPrivateLibraryStatistics } from "./private-library-statistics.js";
const a = "arr-00000000-0000-0000-0000-000000000001",
  b = "arr-00000000-0000-0000-0000-000000000002",
  at = "2026-12-28T15:00:00.000Z";
function movie(
  id: number,
  fields: Partial<NativeLibraryVersion> = {},
): NativeLibraryVersion {
  return {
    nativeId: id,
    canonicalId: id,
    title: "Film " + id,
    year: 2026,
    monitored: true,
    fileState: "reported",
    resolution: 1080,
    declaredBytes: 100,
    declaredEpisodeFiles: null,
    addedAt: at,
    genreKeys: ["drama"],
    rating: { provider: "tmdb", tenths: 85 },
    ...fields,
  };
}
function source(
  s: string,
  kind: "radarr" | "sonarr",
  versionRows: NativeLibraryVersion[],
): LibrarySourceData {
  return {
    source: s,
    kind,
    observedAt: at,
    rows: versionRows.map(
      ({ title, canonicalId, monitored, fileState, resolution }) => ({
        title,
        canonicalId,
        monitored,
        fileState,
        resolution,
      }),
    ),
    versionRows,
    statistics: projectPrivateLibraryStatistics(
      kind,
      s,
      versionRows.map((r) => ({ ...r, files: r.fileState })),
      at,
    ),
  };
}
const handle = "a".repeat(32);
test("combine filters; explicit mismatch beats unknown, incomplete metadata is separate, no catalogue titles from excluded copies", () => {
  const q = privateLibrarySearchInput.parse({
    sources: [a, b],
    kind: "film",
    filters: {
      title: "FiLm",
      yearFrom: 2026,
      genres: ["drama"],
      minRatingTenths: 70,
      resolution: 1080,
      addedFrom: "2026-12-01",
      minDeclaredBytes: 50,
      monitored: true,
    },
  });
  const r = projectLibrarySearch(
    q,
    [
      source(a, "radarr", [
        movie(1),
        movie(2, { year: 0 }),
        movie(3, { year: 0, monitored: false }),
        movie(4, { genreKeys: [] }),
        movie(5, { resolution: null }),
        movie(6, { title: "Secret excluded" }),
      ]),
      source(b, "sonarr", [
        movie(7, {
          declaredEpisodeFiles: 0,
          declaredBytes: 0,
          resolution: null,
          fileState: "none",
        }),
      ]),
    ],
    at,
    0,
    () => handle,
  )!;
  expect(r).toMatchObject({
    total: 1,
    partial: true,
    rows: [{ source: a, nativeId: 1 }],
    sources: [
      { scanned: 6, matched: 1, excluded: 3, unknownFilter: 2, otherKind: 0 },
      { scanned: 1, matched: 0, excluded: 0, otherKind: 1 },
    ],
  });
  expect(JSON.stringify(r)).not.toContain("Secret excluded");
  expect(matchesLibrarySearch(r, q)).toBe(true);
  expect(matchesLibrarySearch(r, { ...q, sort: "year" })).toBe(false);
  expect(
    privateLibrarySearchOutput.safeParse({
      ...r,
      rows: [{ ...r.rows[0], resolution: 2160 }],
    }).success,
  ).toBe(false);
});
test("sort before paging; missing sort values stay last in both directions; partial availability", () => {
  const q = privateLibrarySearchInput.parse({
    sources: [a, b],
    pageSize: 2,
    sort: "declared-size",
    sortDirection: "desc",
  });
  const data = source(a, "radarr", [
    movie(1, { declaredBytes: null }),
    movie(2, { declaredBytes: 1 }),
    movie(3, { declaredBytes: 900 }),
    movie(4, { declaredBytes: 22 }),
  ]);
  const first = projectLibrarySearch(q, [data, null], at, 0, () => handle)!;
  expect(first).toMatchObject({
    total: 4,
    partial: true,
    nextCursor: handle,
    rows: [{ nativeId: 3 }, { nativeId: 4 }],
  });
  const second = projectLibrarySearch(q, [data, null], at, 2, () => null)!;
  expect(second).toMatchObject({
    nextCursor: null,
    continuationUnavailable: false,
    rows: [{ nativeId: 2 }, { nativeId: 1 }],
  });
  expect(
    projectLibrarySearch(q, [data, null], at, 0, () => null),
  ).toMatchObject({ nextCursor: null, continuationUnavailable: true });
  expect(projectLibrarySearch(q, [null, null], at, 0, () => handle)).toBeNull();
  expect(
    privateLibrarySearchInput.safeParse({
      sources: [a],
      filters: { yearFrom: 2026, yearTo: 2025 },
    }).success,
  ).toBe(false);
});
test("cursor is actor/query bound, short-lived, and capacity-limited", () => {
  let t = 1000;
  const c = createLibrarySearchCursors(() => t),
    key = c.issue("actor", "query", 20)!;
  expect(c.read("actor", "query", key)).toBe(20);
  expect(c.read("other", "query", key)).toBeNull();
  expect(c.read("actor", "other-filter", key)).toBeNull();
  for (let i = 0; i < 15; i++)
    expect(c.issue("actor", "q" + i, i)).not.toBeNull();
  expect(c.issue("actor", "new", 1)).toBeNull();
  t += 120000;
  expect(c.read("actor", "query", key)).toBeNull();
  expect(c.issue("actor", "new", 1)).not.toBeNull();
});

test("runtime range requires explicit native duration; unknown and known mismatch remain separate", () => {
  const q = privateLibrarySearchInput.parse({
    sources: [a],
    filters: { minRuntimeMinutes: 30, maxRuntimeMinutes: 90 },
  });
  const result = projectLibrarySearch(
    q,
    [
      source(a, "radarr", [
        movie(1, { runtimeMinutes: 30 }),
        movie(2, { runtimeMinutes: 90 }),
        movie(3, { runtimeMinutes: 91 }),
        movie(4),
      ]),
    ],
    at,
    0,
    () => handle,
  )!;
  expect(result).toMatchObject({
    total: 2,
    partial: true,
    rows: [
      { nativeId: 1, runtimeMinutes: 30 },
      { nativeId: 2, runtimeMinutes: 90 },
    ],
    sources: [{ scanned: 4, matched: 2, excluded: 1, unknownFilter: 1 }],
  });
  expect(
    privateLibrarySearchInput.safeParse({
      sources: [a],
      filters: { minRuntimeMinutes: 90, maxRuntimeMinutes: 30 },
    }).success,
  ).toBe(false);
  expect(
    privateLibrarySearchOutput.safeParse({
      ...result,
      rows: [{ ...result.rows[0], runtimeMinutes: null }, result.rows[1]],
    }).success,
  ).toBe(false);
});

test("explicit technical names and source-local identifiers combine without comparing unrelated source IDs", () => {
  const q = privateLibrarySearchInput.parse({
    sources: [a],
    filters: {
      director: "du pont",
      cast: "Marie",
      tagId: 3,
      qualityProfileId: 9,
    },
  });
  const r = projectLibrarySearch(
    q,
    [
      source(a, "radarr", [
        movie(1, {
          director: "Jean Du Pont",
          cast: ["Marie A"],
          tagIds: [3],
          qualityProfileId: 9,
        }),
        movie(2, { director: "Jean Du Pont", cast: ["Marie A"], tagIds: [3] }),
        movie(3, { tagIds: [4] }),
      ]),
    ],
    at,
    0,
    () => null,
  )!;
  expect(r).toMatchObject({
    total: 1,
    partial: true,
    rows: [{ nativeId: 1 }],
    sources: [{ matched: 1, excluded: 1, unknownFilter: 1 }],
  });
  expect(
    projectLibrarySearch(
      { ...q, sources: [a, b] },
      [source(a, "radarr", []), null],
      at,
      0,
      () => null,
    ),
  ).toBeNull();
});
test("UTF-8 response cap preserves an exact continuation instead of silently skipping large rows", () => {
  const q = privateLibrarySearchInput.parse({
    sources: [a],
    pageSize: 100,
    sort: "year",
  });
  const names = Array.from(
    { length: 20 },
    (_, i) => "界".repeat(95) + String(i),
  );
  const data = source(
    a,
    "radarr",
    Array.from({ length: 100 }, (_, i) =>
      movie(i + 1, { cast: names, director: "界".repeat(100) }),
    ),
  );
  let cursorOffset = -1;
  const first = projectLibrarySearch(q, [data], at, 0, (n) => {
    cursorOffset = n;
    return handle;
  })!;
  expect(first.responseLimited).toBe(true);
  expect(Buffer.byteLength(JSON.stringify(first))).toBeLessThanOrEqual(
    512 * 1024,
  );
  expect(cursorOffset).toBe(first.rows.length);
  const second = projectLibrarySearch(q, [data], at, cursorOffset, () => null)!;
  expect(second.rows[0]?.nativeId).toBe(first.rows.length + 1);
  expect(first.rows.length + second.rows.length).toBe(100);
});

test("large library is sorted and projected without returning the full catalogue", () => {
  const q = privateLibrarySearchInput.parse({
    sources: [a],
    pageSize: 20,
    sort: "year",
    filters: { minRuntimeMinutes: 40 },
  });
  const data = source(
    a,
    "radarr",
    Array.from({ length: 10000 }, (_, i) =>
      movie(i + 1, { runtimeMinutes: i % 2 === 0 ? 45 : 30 }),
    ),
  );
  const start = performance.now();
  const result = projectLibrarySearch(q, [data], at, 0, () => handle)!;
  expect(result).toMatchObject({
    total: 5000,
    rows: Array.from({ length: 20 }, (_, i) =>
      expect.objectContaining({ nativeId: i * 2 + 1 }),
    ),
    nextCursor: handle,
    responseLimited: false,
  });
  // Record only an observed local projection time rather than promise a platform SLA.
  console.info(
    "10k synthetic search projection ms",
    (performance.now() - start).toFixed(2),
  );
}, 15000);

test("technical filters require the same audio track and distinguish unknown native fields from explicit mismatches", () => {
  const q = privateLibrarySearchInput.parse({
    sources: [a, b],
    filters: {
      videoCodec: "hevc",
      dynamicRange: "hdr10",
      audioCodec: "aac",
      audioLanguage: "fr",
      audioChannels: 5.1,
      subtitleLanguage: "fr",
    },
  });
  const media = {
    videoCodec: "hevc" as const,
    dynamicRange: "hdr10" as const,
    audioTracks: [{ codec: "aac" as const, language: "fr", channels: 5.1 }],
    subtitleLanguages: ["fr"],
  };
  const exact = movie(1, { fileMetadata: media });
  const split = movie(2, {
    fileMetadata: {
      ...media,
      audioTracks: [
        { codec: "aac", language: "eng", channels: 5.1 },
        { codec: "dts", language: "fr", channels: 5.1 },
      ],
    },
  });
  const unknown = movie(3, {
    fileMetadata: {
      ...media,
      audioTracks: [{ codec: "aac", language: null, channels: 5.1 }],
    },
  });
  const absent = movie(4, { fileState: "none", fileMetadata: media });
  const wrongHdr = movie(5, {
    fileMetadata: { ...media, dynamicRange: "sdr", audioTracks: null },
  });
  const result = projectLibrarySearch(
    q,
    [
      source(a, "radarr", [exact, split, unknown, absent, wrongHdr]),
      source(b, "sonarr", [movie(6, { fileMetadata: media })]),
    ],
    at,
    0,
    () => null,
  )!;
  expect(result).toMatchObject({
    total: 1,
    partial: true,
    rows: [{ nativeId: 1, fileMetadata: media }],
    sources: [
      { matched: 1, excluded: 3, unknownFilter: 1 },
      { matched: 0, excluded: 0, unknownFilter: 1 },
    ],
  });
  const withoutFilters = projectLibrarySearch(
    privateLibrarySearchInput.parse({ sources: [b] }),
    [source(b, "sonarr", [movie(6, { fileMetadata: media })])],
    at,
    0,
    () => null,
  )!;
  expect(withoutFilters.rows[0]?.fileMetadata).toBeNull();
});

test("CSV export captures exact page and partial coverage, neutralizes formulas and escapes quotes", () => {
  const q = privateLibrarySearchInput.parse({ sources: [a, b], pageSize: 1 });
  const result = projectLibrarySearch(
    q,
    [
      source(a, "radarr", [
        movie(1, {
          title: '=HYPERLINK("https://example.invalid","link")',
          director: "+1",
          cast: ["A, B"],
          addedAt: at,
        }),
        movie(2, { title: "Later film" }),
      ]),
      null,
    ],
    at,
    0,
    () => handle,
  )!;
  const exported = projectLibrarySearchCsv(result)!;
  expect(privateLibrarySearchCsvOutput.safeParse(exported).success).toBe(true);
  expect(exported).toMatchObject({
    format: "csv",
    rowCount: 1,
    total: 2,
    partial: true,
    offset: 0,
    nextCursor: handle,
  });
  expect(exported.csv.split("\r\n")).toHaveLength(4);
  expect(exported.csv).toContain(
    '"summary","fresh-authorized-source-copy-search"',
  );
  expect(exported.csv).toContain('"copy"');
  expect(exported.csv).toContain(
    '"\'=HYPERLINK(""https://example.invalid"",""link"")"',
  );
  expect(exported.csv).toContain('"\'+1"');
  expect(exported.csv).toContain('""A, B""');
  expect(exported.csv).not.toContain("Later film");
  expect(exported.csv).not.toContain(handle);
  expect(exported.csv).toContain('""unavailable""');
  expect(projectLibrarySearchCsv({ ...result, total: 99 })).toBeNull();
});
test("CSV export preserves summary for an empty authorized result and neutralizes all leading formula characters", () => {
  const emptyQ = privateLibrarySearchInput.parse({ sources: [a] });
  const empty = projectLibrarySearch(
    emptyQ,
    [source(a, "radarr", [])],
    at,
    0,
    () => null,
  )!;
  const csv = projectLibrarySearchCsv(empty)!;
  expect(csv).toMatchObject({ rowCount: 0, total: 0, partial: false });
  expect(csv.csv.split("\r\n")).toHaveLength(3);
  const titles = [
    "+1",
    "-1",
    "@foo",
    "  =1",
    "\tfoo",
    "＝1",
    "\u200b=1",
    "safe",
  ];
  // Projection strips some control characters from native input, but the
  // exporter guards all validated strings at the final text boundary.
  const projected = projectLibrarySearch(
    emptyQ,
    [
      source(
        a,
        "radarr",
        titles.map((title, i) => movie(i + 1, { title })),
      ),
    ],
    at,
    0,
    () => null,
  )!;
  const exported = projectLibrarySearchCsv(projected)!;
  for (const title of titles.slice(0, -1))
    expect(exported.csv).toContain("\"'" + title + '"');
  expect(exported.csv).toContain('"safe"');
});

test("combined series season and declared coverage filters never infer episodes or treat unknown as complete", () => {
  const rows = [
    movie(1, {
      declaredEpisodeFiles: 8,
      seriesStructure: { declaredTotalEpisodes: 10, seasonNumbers: [0, 1] },
    }),
    movie(2, {
      declaredEpisodeFiles: 10,
      seriesStructure: { declaredTotalEpisodes: 10, seasonNumbers: [1] },
    }),
    movie(3, {
      declaredEpisodeFiles: 11,
      seriesStructure: { declaredTotalEpisodes: 10, seasonNumbers: [0] },
    }),
    movie(4, { declaredEpisodeFiles: null }),
    movie(5, {
      declaredEpisodeFiles: 0,
      seriesStructure: { declaredTotalEpisodes: 0, seasonNumbers: [] },
    }),
  ];
  const sources = [source(a, "sonarr", rows), source(b, "radarr", [movie(6)])];
  const query = (
    filters: ReturnType<typeof privateLibrarySearchInput.parse>["filters"],
  ) =>
    projectLibrarySearch(
      privateLibrarySearchInput.parse({ sources: [a, b], filters }),
      sources,
      at,
      0,
      () => null,
    )!;
  const below = query({ seasonNumber: 0, declaredSeriesCoverage: "below" });
  expect(below.rows.map((r) => r.nativeId)).toEqual([1]);
  expect(below.rows[0]).toMatchObject({
    declaredSeriesCoverage: "below",
    seriesStructure: { declaredTotalEpisodes: 10, seasonNumbers: [0, 1] },
  });
  expect(below.sources).toMatchObject([
    { matched: 1, unknownFilter: 2, excluded: 2 },
    { matched: 0, excluded: 1 },
  ]);
  expect(
    query({ declaredSeriesCoverage: "equal" }).rows.map((r) => r.nativeId),
  ).toEqual([2]);
  expect(
    query({ declaredSeriesCoverage: "empty" }).rows.map((r) => r.nativeId),
  ).toEqual([5]);
  expect(
    query({ declaredSeriesCoverage: "unknown" }).rows.map((r) => r.nativeId),
  ).toEqual([3, 4]);
  expect(
    privateLibrarySearchOutput.safeParse({
      ...below,
      rows: [{ ...below.rows[0], declaredSeriesCoverage: "equal" }],
    }).success,
  ).toBe(false);
  expect(
    privateLibrarySearchOutput.safeParse({
      ...below,
      rows: [
        {
          ...below.rows[0],
          seriesStructure: { declaredTotalEpisodes: 10, seasonNumbers: [1, 0] },
        },
      ],
    }).success,
  ).toBe(false);
});

test("source-local file quality/format and signed score filters combine without treating missing or absent evidence as a match", () => {
  const q = privateLibrarySearchInput.parse({
    sources: [a],
    filters: {
      fileQualityId: 5,
      customFormatId: 17,
      minCustomFormatScore: -6,
      maxCustomFormatScore: 0,
    },
  });
  const quality = {
    qualityId: 5,
    customFormatIds: [17, 22],
    customFormatScore: -5,
  };
  const observations = [
    source(a, "radarr", [
      movie(1, { fileQualityMetadata: quality }),
      movie(2, { fileQualityMetadata: { ...quality, customFormatIds: [] } }),
      movie(3, {
        fileQualityMetadata: { ...quality, customFormatScore: null },
      }),
      movie(4, { fileState: "none", fileQualityMetadata: quality }),
      movie(5, {
        fileQualityMetadata: {
          ...quality,
          qualityId: 7,
          customFormatScore: null,
        },
      }),
      movie(6),
      movie(7, { fileQualityMetadata: { ...quality, customFormatScore: 1 } }),
    ]),
  ];
  const out = projectLibrarySearch(q, observations, at, 0, () => null)!;
  expect(out).toMatchObject({
    total: 1,
    partial: true,
    rows: [{ nativeId: 1, fileQualityMetadata: quality }],
    sources: [{ scanned: 7, matched: 1, excluded: 4, unknownFilter: 2 }],
  });
  expect(privateLibrarySearchOutput.safeParse(out).success).toBe(true);
  expect(projectLibrarySearchCsv(out)?.csv).toContain(
    '"file_quality_metadata"',
  );
  expect(projectLibrarySearchCsv(out)?.csv).toContain(
    '""customFormatScore"":-5',
  );
  expect(
    projectLibrarySearch(
      { ...q, sources: [a, b] },
      [...observations, null],
      at,
      0,
      () => null,
    ),
  ).toBeNull();
  expect(
    privateLibrarySearchInput.safeParse({
      sources: [a],
      filters: { minCustomFormatScore: 1, maxCustomFormatScore: -1 },
    }).success,
  ).toBe(false);
  expect(
    privateLibrarySearchInput.safeParse({
      sources: [a],
      filters: { customFormatId: 0 },
    }).success,
  ).toBe(false);
  const series = projectLibrarySearch(
    { ...q, sources: [b] },
    [source(b, "sonarr", [movie(1, { fileQualityMetadata: quality })])],
    at,
    0,
    () => null,
  )!;
  expect(series).toMatchObject({
    total: 0,
    partial: true,
    sources: [{ unknownFilter: 1 }],
  });
  expect(
    privateLibrarySearchOutput.safeParse({
      ...out,
      rows: [
        {
          ...out.rows[0],
          fileQualityMetadata: { ...quality, customFormatIds: [22, 17] },
        },
      ],
    }).success,
  ).toBe(false);
});
