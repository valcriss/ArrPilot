import { expect, test } from "vitest";
import {
  projectPrivateWorkCatalogue,
  projectObservedWorkCatalogue,
  privateWorkCatalogueRequest,
  privateWorkCatalogueOutput,
  type PrivateWorkCopy,
} from "./private-work-catalogue.js";

const film: PrivateWorkCopy = {
  sourceSlot: 1,
  title: "L’Étoile",
  year: 2026,
  kind: "radarr",
  canonicalId: 31,
  imdbId: "tt1234567",
  files: "none",
  monitored: true,
};

test("a group keeps separate file evidence, and copies do not consume additional page slots", () => {
  const other: PrivateWorkCopy = { ...film, sourceSlot: 2, files: "reported" };
  const singles: PrivateWorkCopy[] = Array.from({ length: 20 }, (_, i) => ({
    ...film,
    canonicalId: 100 + i,
    imdbId: null,
  }));
  const rows = [film, other, ...singles];
  const first = projectPrivateWorkCatalogue(rows, () => true, 1);
  expect(first).toMatchObject({
    totalGroups: 21,
    totalCopies: 22,
    nextPage: 2,
  });
  expect(first.rows).toHaveLength(20);
  expect(first.rows[0]).toMatchObject({
    identity: { service: "tmdb", id: 31 },
    copies: [
      { sourceSlot: 1, files: "none" },
      { sourceSlot: 2, files: "reported" },
    ],
  });
  expect(first.rows[0]?.copies[0]).not.toHaveProperty("imdbId");
  expect(projectPrivateWorkCatalogue(rows, () => true, 2).rows).toHaveLength(1);
});

test("filtering out conflicting evidence cannot establish a previously unresolved identity", () => {
  const conflict = { ...film, sourceSlot: 2, imdbId: "tt2345678" };
  expect(
    projectPrivateWorkCatalogue(
      [film, conflict],
      (copy) => copy.sourceSlot === 1,
      1,
    ),
  ).toMatchObject({
    totalGroups: 1,
    totalCopies: 1,
    rows: [{ identity: null }],
  });
});

test("number of input sources and result pages are bounded independently", () => {
  const firstSource = "arr-1a000000-0000-0000-0000-000000000001";
  const secondSource = "arr-1a000000-0000-0000-0000-000000000002";
  expect(
    privateWorkCatalogueRequest.parse({ firstSource, secondSource }).page,
  ).toBe(1);
  expect(
    privateWorkCatalogueRequest.safeParse({
      firstSource,
      secondSource: firstSource,
    }).success,
  ).toBe(false);
  expect(
    privateWorkCatalogueRequest.safeParse({
      firstSource,
      secondSource,
      page: 52,
    }).success,
  ).toBe(true);
  expect(
    privateWorkCatalogueRequest.safeParse({
      firstSource,
      secondSource,
      page: 53,
    }).success,
  ).toBe(false);
});

test("an empty observation preserves the slot and is distinct from neither source being visible", () => {
  const catalogue = {
    kind: "radarr" as const,
    state: "available" as const,
    version: "fictional",
    library: { movies: [] },
  };
  expect(
    privateWorkCatalogueOutput.parse(
      projectObservedWorkCatalogue({ page: 1 }, null, catalogue),
    ),
  ).toEqual({
    page: 1,
    totalGroups: 0,
    totalCopies: 0,
    nextPage: null,
    rows: [],
    state: "partial",
    sources: ["unavailable", "observed"],
  });
  expect(
    privateWorkCatalogueOutput.parse(
      projectObservedWorkCatalogue({ page: 1 }, null, null),
    ).state,
  ).toBe("unavailable");
  for (const [first, second, state] of [
    [null, catalogue, "partial"],
    [catalogue, catalogue, "observed"],
    [null, null, "unavailable"],
  ] as const) {
    const result = privateWorkCatalogueOutput.parse(
      projectObservedWorkCatalogue(
        { page: 1, includeWorkCounts: true },
        first,
        second,
      ),
    );
    expect(result.state).toBe(state);
    if (state === "unavailable")
      expect(result).not.toHaveProperty("workCounts");
    else
      expect(result.workCounts).toEqual({
        fileReported: 0,
        allMatchingCopiesReportNoFile: 0,
        insufficientEvidence: 0,
      });
  }
  expect(
    privateWorkCatalogueOutput.safeParse({
      ...projectObservedWorkCatalogue({ page: 1 }, null, catalogue),
      workCounts: {
        fileReported: 1,
        allMatchingCopiesReportNoFile: 0,
        insufficientEvidence: 0,
      },
    }).success,
  ).toBe(false);
});

test("paging has the same order if the source sends distinct titles in reverse", () => {
  const rows = [...Array(24)].map((_, index) => ({
    ...film,
    imdbId: null,
    canonicalId: index + 10,
    title: `Étoile ${index}`,
  }));
  expect(projectPrivateWorkCatalogue(rows, () => true, 2)).toEqual(
    projectPrivateWorkCatalogue(rows.toReversed(), () => true, 2),
  );
});

test("series and films with the same numeric identity stay separate, with source-specific file evidence", () => {
  const seriesRow = {
    id: 8,
    canonicalId: 31,
    title: "L’Étoile",
    year: 2026,
    monitored: false,
  };
  const series = {
    state: "available" as const,
    kind: "sonarr" as const,
    version: "fictional",
    library: {
      series: [
        seriesRow,
        { ...seriesRow, id: 9, canonicalId: 32, reportedEpisodeFiles: 0 },
        { ...seriesRow, id: 10, canonicalId: 33, reportedEpisodeFiles: 3 },
      ],
    },
  };
  const movies = {
    state: "available" as const,
    kind: "radarr" as const,
    version: "fictional",
    library: {
      movies: [{ ...seriesRow, id: 12, hasFile: true, monitored: true }],
    },
  };
  expect(
    projectObservedWorkCatalogue({ page: 1 }, series, movies),
  ).toMatchObject({
    state: "observed",
    totalGroups: 4,
    totalCopies: 4,
  });
  expect(
    projectObservedWorkCatalogue(
      {
        page: 1,
        title: "tvdb:31",
        year: 2026,
        monitoring: "unmonitored",
        fileState: "unknown",
      },
      series,
      movies,
    ),
  ).toMatchObject({
    totalGroups: 1,
    totalCopies: 1,
    rows: [
      {
        identity: { service: "tvdb", id: 31 },
        copies: [{ files: "unknown", sourceSlot: 1 }],
      },
    ],
  });
  expect(
    projectObservedWorkCatalogue(
      {
        page: 1,
        title: "étoile",
        year: 2026,
        monitoring: "monitored",
        fileState: "reported",
      },
      series,
      movies,
    ),
  ).toMatchObject({
    totalGroups: 1,
    rows: [{ identity: { service: "tmdb", id: 31 } }],
  });
});

test("resolution is opt-in and reports only evidence on a declared Radarr file", () => {
  const radarr = {
    state: "available" as const,
    kind: "radarr" as const,
    version: "fictional",
    library: {
      movies: [
        {
          id: 11,
          canonicalId: 31,
          title: "Test",
          year: 2026,
          hasFile: true,
          monitored: false,
          reportedResolution: 2160,
        },
        {
          id: 12,
          canonicalId: 31,
          title: "Test",
          year: 2026,
          hasFile: true,
          monitored: false,
          reportedResolution: 9999,
        },
        {
          id: 13,
          canonicalId: 31,
          title: "Test",
          year: 2026,
          hasFile: false,
          monitored: false,
          reportedResolution: 1080,
        },
      ],
    },
  };
  const expected = [
    {
      sourceSlot: 1,
      title: "Test",
      year: 2026,
      monitored: false,
      files: "reported",
    },
    {
      sourceSlot: 1,
      title: "Test",
      year: 2026,
      monitored: false,
      files: "reported",
    },
    {
      sourceSlot: 1,
      title: "Test",
      year: 2026,
      monitored: false,
      files: "none",
    },
  ];
  expect(
    privateWorkCatalogueOutput.parse(
      projectObservedWorkCatalogue({ page: 1 }, radarr, null),
    ).rows[0]?.copies,
  ).toEqual(expected);
  expect(
    privateWorkCatalogueOutput.parse(
      projectObservedWorkCatalogue(
        { page: 1, includeResolution: true },
        radarr,
        null,
      ),
    ).rows[0]?.copies,
  ).toEqual([
    { ...expected[0], reportedResolution: 2160 },
    { ...expected[1], reportedResolution: null },
    expected[2],
  ]);
});

test("a resolution filter counts only matching Radarr files, even without returning quality details", () => {
  const film = {
    id: 8,
    canonicalId: 31,
    title: "Test",
    year: 2026,
    hasFile: true,
    monitored: false,
  };
  const radarr = {
    state: "available" as const,
    kind: "radarr" as const,
    version: "fictional",
    library: {
      movies: [
        { ...film, reportedResolution: 2160 },
        { ...film, id: 9, reportedResolution: 1080 },
        { ...film, id: 10, title: "Indéterminé" },
        { ...film, id: 11, title: "Sans fichier", hasFile: false },
      ],
    },
  };
  const sonarr = {
    state: "available" as const,
    kind: "sonarr" as const,
    version: "fictional",
    library: {
      series: [
        {
          id: 9,
          title: "Série fictive",
          year: 2026,
          monitored: true,
          reportedEpisodeFiles: 3,
        },
      ],
    },
  };
  const uhd = projectObservedWorkCatalogue(
    { page: 1, resolution: 2160 },
    radarr,
    sonarr,
  );
  expect(uhd).toMatchObject({
    state: "observed",
    totalGroups: 1,
    totalCopies: 1,
    rows: [{ copies: [{ title: "Test" }] }],
  });
  expect(uhd.rows[0]?.copies[0]).not.toHaveProperty("reportedResolution");
  const unknown = projectObservedWorkCatalogue(
    { page: 1, resolution: "unknown", includeResolution: true },
    radarr,
    sonarr,
  );
  expect(unknown).toMatchObject({
    state: "observed",
    totalGroups: 1,
    totalCopies: 1,
    rows: [{ copies: [{ title: "Indéterminé", reportedResolution: null }] }],
  });
  const excluded = projectObservedWorkCatalogue(
    { page: 1, resolution: 720 },
    radarr,
    sonarr,
  );
  expect(excluded).toMatchObject({
    state: "observed",
    totalGroups: 0,
    totalCopies: 0,
  });
  expect(
    privateWorkCatalogueRequest.safeParse({
      firstSource: "arr-1a000000-0000-0000-0000-000000000001",
      secondSource: "arr-1a000000-0000-0000-0000-000000000002",
      resolution: "unknown",
      fileState: "none",
    }).success,
  ).toBe(false);
});

test("the optional file size remains a per-copy declared size, not a storage total", () => {
  const film = {
    id: 8,
    canonicalId: 31,
    title: "Test",
    year: 2026,
    hasFile: true,
    monitored: false,
  };
  const makeCatalogue = (bytes: number) => ({
    state: "available" as const,
    kind: "radarr" as const,
    version: "fictional",
    library: {
      movies: [
        { ...film, reportedFileBytes: bytes },
        {
          ...film,
          id: 9,
          canonicalId: 32,
          hasFile: false,
          reportedFileBytes: bytes,
        },
      ],
    },
  });
  const primary = makeCatalogue(5368709120);
  const secondary = makeCatalogue(Number.MAX_SAFE_INTEGER + 1);
  const plain = projectObservedWorkCatalogue(
    { page: 1, title: "tmdb:31" },
    primary,
    secondary,
  );
  expect(plain.rows[0]?.copies[0]).not.toHaveProperty("reportedFileBytes");
  const result = privateWorkCatalogueOutput.parse(
    projectObservedWorkCatalogue(
      {
        page: 1,
        includeFileSize: true,
      },
      primary,
      secondary,
    ),
  );
  expect(result).toMatchObject({
    totalCopies: 4,
    totalGroups: 2,
    rows: [
      {
        copies: [
          { sourceSlot: 1, reportedFileBytes: 5368709120 },
          { sourceSlot: 2, reportedFileBytes: null },
        ],
      },
      {
        copies: [
          { sourceSlot: 1, files: "none" },
          { sourceSlot: 2, files: "none" },
        ],
      },
    ],
  });
  expect(result.rows[1]?.copies[0]).not.toHaveProperty("reportedFileBytes");
  expect(result).not.toHaveProperty("totalBytes");
});

test("copy filters distinguish repeated versions from works across selected sources", () => {
  const film = {
    id: 8,
    canonicalId: 31,
    title: "Test",
    year: 2026,
    hasFile: true,
    monitored: false,
  };
  const makeCatalogue = (movies: (typeof film)[]) => ({
    state: "available" as const,
    kind: "radarr" as const,
    version: "fictional",
    library: { movies },
  });
  const primary = makeCatalogue([
    film,
    { ...film, id: 9 },
    { ...film, id: 10, canonicalId: 32, title: "Exemplaires distincts" },
  ]);
  const secondary = makeCatalogue([
    {
      ...film,
      id: 11,
      canonicalId: 32,
      title: "Exemplaires distincts",
      hasFile: false,
    },
    { ...film, id: 12, canonicalId: 33 },
  ]);
  expect(
    projectObservedWorkCatalogue(
      { page: 1, copies: "multiple" },
      primary,
      secondary,
    ),
  ).toMatchObject({
    totalGroups: 2,
    totalCopies: 4,
    nextPage: null,
  });
  expect(
    projectObservedWorkCatalogue(
      { page: 1, copies: "multiple-sources" },
      primary,
      secondary,
    ),
  ).toMatchObject({
    totalGroups: 1,
    totalCopies: 2,
    rows: [
      {
        identity: { service: "tmdb", id: 32 },
        copies: [{ sourceSlot: 1 }, { sourceSlot: 2 }],
      },
    ],
  });
  expect(
    projectObservedWorkCatalogue(
      { page: 1, fileState: "reported", copies: "multiple-sources" },
      primary,
      secondary,
    ),
  ).toMatchObject({
    state: "observed",
    totalGroups: 0,
    totalCopies: 0,
  });
  expect(
    projectObservedWorkCatalogue(
      { page: 1, copies: "multiple-sources" },
      primary,
      null,
    ),
  ).toMatchObject({
    state: "partial",
    totalGroups: 0,
    totalCopies: 0,
  });
});

test("opt-in work counts span filtered pages without counting copies as works", () => {
  const other: PrivateWorkCopy = { ...film, sourceSlot: 2, files: "reported" };
  const singles: PrivateWorkCopy[] = Array.from({ length: 20 }, (_, i) => ({
    ...film,
    canonicalId: 100 + i,
    imdbId: null,
    files: i === 0 ? "unknown" : "none",
  }));
  const rows = [film, other, ...singles];
  expect(projectPrivateWorkCatalogue(rows, () => true, 1)).not.toHaveProperty(
    "workCounts",
  );
  for (const page of [1, 2]) {
    expect(
      projectPrivateWorkCatalogue(
        rows,
        () => true,
        page,
        false,
        false,
        undefined,
        true,
      ),
    ).toMatchObject({
      totalGroups: 21,
      totalCopies: 22,
      workCounts: {
        fileReported: 1,
        allMatchingCopiesReportNoFile: 19,
        insufficientEvidence: 1,
      },
    });
  }
  expect(
    projectPrivateWorkCatalogue(
      rows,
      () => true,
      1,
      false,
      false,
      "multiple-sources",
      true,
    ),
  ).toMatchObject({
    totalGroups: 1,
    workCounts: {
      fileReported: 1,
      allMatchingCopiesReportNoFile: 0,
      insufficientEvidence: 0,
    },
  });
});
