import type { DuplicateEvidence } from "./private-arr-release-duplicate.js";
import { expect, test } from "vitest";
import { createNativeReleaseCollisionRegistry } from "./private-release-cache-collision.js";
import {
  acquirePrivateReleaseSearch,
  compareCurrentFile,
  matchesPrivateReleasePage,
  createPrivateReleasePages,
  privateReleasePageOutput,
  privateReleaseSearchInput,
  productionReleaseSearchInput,
  projectPrivateReleaseObservation,
  resolvePrivateReleaseTarget,
} from "./private-arr-release-search.js";

const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const film = { kind: "film", movieId: 8, tmdbId: 401 } as const;
const episode = {
  kind: "episode",
  seriesId: 8,
  seasonNumber: 1,
  episodeNumber: 1,
  episodeId: 91,
} as const;
const flags = {
  approved: true,
  rejected: false,
  temporarilyRejected: false,
  downloadAllowed: true,
};
const release = {
  ...flags,
  mappedMovieId: 8,
  tmdbId: 401,
  title: "Test.1080p",
  quality: { quality: { id: 5, name: "HDTV", resolution: 1080 } },
  size: 1024,
  protocol: "torrent",
  age: 2,
  customFormatScore: 4,
  customFormats: [{ name: "Example" }],
  indexer: "Test",
  guid: "hidden",
  downloadUrl: "https://private.invalid/path",
  rejections: [],
};
const input = privateReleaseSearchInput.parse({ source, target: film });

test("resolves native coordinates and refuses ambiguous or foreign matches", () => {
  expect(
    resolvePrivateReleaseTarget("Radarr", film, { id: 8, tmdbId: 401 }),
  ).toEqual(film);
  expect(
    resolvePrivateReleaseTarget("Radarr", film, { id: 8, tmdbId: 402 }),
  ).toBeNull();
  const native = { id: 91, seriesId: 8, seasonNumber: 1, episodeNumber: 1 };
  expect(resolvePrivateReleaseTarget("Sonarr", episode, [native])).toEqual(
    episode,
  );
  expect(
    resolvePrivateReleaseTarget("Sonarr", episode, [
      native,
      { ...native, id: 92 },
    ]),
  ).toBeNull();
  expect(
    resolvePrivateReleaseTarget("Sonarr", episode, [
      native,
      { ...native, id: 92, seriesId: 9 },
    ]),
  ).toBeNull();
  expect(resolvePrivateReleaseTarget("Sonarr", film, [native])).toBeNull();
  expect(
    privateReleaseSearchInput.safeParse({
      ...input,
      url: "https://private.invalid",
    }).success,
  ).toBe(false);
  expect(
    privateReleaseSearchInput.safeParse({ ...input, page: 2 }).success,
  ).toBe(false);
});

test("production release scope has no preparation, confirmation, write or implicit search action", () => {
  const sessionId = "10000000-0000-4000-8000-000000000001";
  expect(
    productionReleaseSearchInput.safeParse({ source, target: film }).success,
  ).toBe(true);
  for (const action of [
    { prepareRank: 1 },
    { confirmPreparationRef: sessionId },
    { compareRanks: [1, 1] },
    { compareRanks: [1, 2], compareFileRank: 1 },
    { url: "https://fixture.invalid" },
  ]) {
    expect(
      productionReleaseSearchInput.safeParse({
        source,
        target: film,
        sessionId,
        ...action,
      }).success,
    ).toBe(false);
  }
  expect(
    productionReleaseSearchInput.safeParse({
      source,
      target: film,
      compareRanks: [1, 2],
    }).success,
  ).toBe(false);
  expect(
    productionReleaseSearchInput.safeParse({ source, target: film, page: 2 })
      .success,
  ).toBe(false);
  expect(
    productionReleaseSearchInput.safeParse({
      source,
      target: film,
      sessionId,
      compareRanks: [1, 2],
    }).success,
  ).toBe(true);
  expect(
    productionReleaseSearchInput.safeParse({
      source,
      target: episode,
      sessionId,
      compareFileRank: 1,
    }).success,
  ).toBe(true);
  expect(
    productionReleaseSearchInput.safeParse({
      source,
      target: episode,
      sessionId,
      page: 2,
      filter: "pack",
    }).success,
  ).toBe(true);
});

test("projects metadata only and preserves native rank, decisions, omissions and truncation", () => {
  const result = projectPrivateReleaseObservation(film, [
    release,
    {
      ...release,
      title: "token=abc",
      indexer: "https://private.invalid",
      customFormats: [{ name: "/private/path" }],
      rejected: true,
      rejections: ["secret path"],
    },
    { ...release, mappedMovieId: 9 },
    { ...release, approved: false },
    { ...release, temporarilyRejected: true },
  ])!;
  expect(result).toMatchObject({
    status: "partial",
    nativeRows: 5,
    omitted: 1,
    rows: [
      {
        rank: 1,
        title: "Test.1080p",
        decision: "approved",
        reportedResolution: 1080,
        customFormatNames: ["Example"],
        qualityId: 5,
        sizeBytes: 1024,
      },
      {
        rank: 2,
        title: null,
        indexer: null,
        customFormatNames: null,
        decision: "rejected",
        rejectionCount: 1,
      },
      { rank: 4, decision: "unverified" },
      { rank: 5, decision: "temporary" },
    ],
  });
  expect(JSON.stringify(result)).not.toMatch(
    /hidden|private\.invalid|secret path|downloadUrl|token=abc/,
  );
  expect(
    projectPrivateReleaseObservation(film, Array(121).fill(release)),
  ).toMatchObject({
    status: "partial",
    truncated: true,
    nativeRows: 121,
    rows: Array.from({ length: 120 }, (_, i) =>
      expect.objectContaining({ rank: i + 1 }),
    ),
  });
  expect(projectPrivateReleaseObservation(film, null)).toBeNull();
});

test("separates exact episode and broader packs, refuses inconsistent mappings", () => {
  const native = {
    ...flags,
    mappedSeriesId: 8,
    mappedSeasonNumber: 1,
    mappedEpisodeNumbers: [1],
    fullSeason: false,
  };
  const result = projectPrivateReleaseObservation(episode, [
    native,
    { ...native, mappedEpisodeNumbers: [1, 2] },
    { ...native, fullSeason: true },
    { ...native, mappedEpisodeNumbers: [1, 1] },
    { ...native, mappedEpisodeNumbers: [2] },
  ])!;
  expect(result).toMatchObject({
    status: "partial",
    omitted: 2,
    rows: [{ scope: "episode" }, { scope: "pack" }, { scope: "pack" }],
  });
  const pages = createPrivateReleasePages();
  const query = privateReleaseSearchInput.parse({ source, target: episode });
  const page = pages.save(query, "a", "scope", "r", episode, result);
  expect(page).toMatchObject({
    total: 1,
    compatible: 1,
    packs: 2,
    feedHealth: "unverified",
  });
  expect(privateReleasePageOutput.safeParse(page).success).toBe(true);
});

test("scopes pages to actor, grant, source, revision and target, with no expiry extension", () => {
  let now = 0;
  const pages = createPrivateReleasePages(() => now);
  const initial = pages.save(
    { ...input, pageSize: 1 },
    "a",
    "scope",
    "r",
    film,
    projectPrivateReleaseObservation(film, [
      release,
      release,
      { ...release, rejected: true },
    ])!,
  );
  expect(initial).toMatchObject({
    status: "observed",
    total: 2,
    compatible: 2,
    rejected: 1,
    nextPage: 2,
    feedHealth: "unverified",
  });
  if (initial.status !== "observed") throw new Error("Observation expected");
  const cached = {
    ...input,
    sessionId: initial.sessionId,
    page: 2,
    pageSize: 1,
  };
  expect(pages.read(cached, "a", "scope", "r")).toMatchObject({
    rows: [{ rank: 2 }],
    observedAt: initial.observedAt,
  });
  expect(
    pages.read({ ...cached, page: 1, filter: "rejected" }, "a", "scope", "r"),
  ).toMatchObject({ rows: [{ rank: 3 }] });
  for (const [actor, scope, revision] of [
    ["b", "scope", "r"],
    ["a", "other", "r"],
    ["a", "scope", "r2"],
  ] as const)
    expect(pages.read(cached, actor, scope, revision)).toEqual({
      status: "unavailable",
    });
  expect(
    pages.read(
      { ...cached, target: { ...film, movieId: 9 } },
      "a",
      "scope",
      "r",
    ),
  ).toEqual({ status: "unavailable" });
  expect(
    pages.read(
      { ...cached, source: "arr-11111111-1111-4111-8111-111111111111" },
      "a",
      "scope",
      "r",
    ),
  ).toEqual({ status: "unavailable" });
  now = 899_999;
  expect(pages.read(cached, "a", "scope", "r").status).toBe("observed");
  now++;
  expect(pages.read(cached, "a", "scope", "r")).toEqual({
    status: "unavailable",
  });
  expect(
    privateReleasePageOutput.safeParse({ ...initial, total: 3 }).success,
  ).toBe(false);
  expect(
    privateReleasePageOutput.safeParse({
      ...initial,
      rows: [{ ...initial.rows[0], rank: 99 }],
    }).success,
  ).toBe(false);
  const empty = pages.save(
    input,
    "a",
    "scope",
    "r",
    film,
    projectPrivateReleaseObservation(film, [])!,
  );
  expect(empty).toMatchObject({
    status: "empty",
    feedHealth: "unverified",
    nativeRows: 0,
  });
  expect(privateReleasePageOutput.safeParse(empty).success).toBe(true);
});

test("limits ongoing searches per actor and per source and releases once", () => {
  const a = acquirePrivateReleaseSearch("a", source)!;
  const b = acquirePrivateReleaseSearch("a", source)!;
  const c = acquirePrivateReleaseSearch("b", source)!;
  try {
    expect(acquirePrivateReleaseSearch("a", "another")).toBeNull();
    expect(acquirePrivateReleaseSearch("c", source)).toBeNull();
    a();
    a();
    const d = acquirePrivateReleaseSearch("c", source);
    expect(d).not.toBeNull();
    d?.();
  } finally {
    a();
    b();
    c();
  }
});

test("compares two exact cached ranks without reranking or promoting rejected results", () => {
  const pages = createPrivateReleasePages();
  const result = projectPrivateReleaseObservation(film, [
    {
      ...release,
      publishDate: "2026-01-02T03:04:05+01:00",
      releaseGroup: "Fixture",
      languages: [
        { id: 1, name: "English" },
        { id: 1, name: "English" },
      ],
      quality: {
        quality: {
          id: 5,
          name: "HDTV",
          resolution: 1080,
          source: "television",
        },
      },
    },
    { ...release, mappedMovieId: 9 },
    {
      ...release,
      rejected: true,
      size: 512,
      customFormatScore: -3,
      quality: { quality: { id: 4, name: "720p", resolution: 720 } },
      languages: [{ id: 2, name: "https://private.invalid" }],
      releaseGroup: "token=secret",
      publishDate: "0001-01-01T00:00:00Z",
    },
  ])!;
  expect(result.rows[0]).toMatchObject({
    publishedAt: "2026-01-02T02:04:05.000Z",
    releaseGroup: "Fixture",
    languageNames: ["English"],
    qualitySource: "television",
  });
  expect(result.rows[1]).toMatchObject({
    publishedAt: null,
    releaseGroup: null,
    languageNames: null,
    qualitySource: null,
  });
  const initial = pages.save(input, "actor", "grant", "revision", film, result);
  if (initial.status !== "partial")
    throw Error("Expected observed partial page");
  const cached = privateReleaseSearchInput.parse({
    ...input,
    sessionId: initial.sessionId,
    compareRanks: [1, 3],
  });
  const value = pages.read(cached, "actor", "grant", "revision");
  expect(value).toMatchObject({
    total: 1,
    rows: [{ rank: 1 }],
    comparison: {
      status: "observed",
      ranks: [1, 3],
      first: { rank: 1 },
      second: { rank: 3, decision: "rejected" },
      difference: { sizeBytes: -512, customFormatScore: -7, resolution: -360 },
    },
  });
  expect(privateReleasePageOutput.safeParse(value).success).toBe(true);
  if (value.status !== "partial" || value.comparison?.status !== "observed")
    throw Error("Expected comparison");
  expect(
    privateReleasePageOutput.safeParse({
      ...value,
      comparison: {
        ...value.comparison,
        difference: { ...value.comparison.difference, sizeBytes: 0 },
      },
    }).success,
  ).toBe(false);
  expect(
    privateReleasePageOutput.safeParse({
      ...value,
      comparison: { ...value.comparison, ranks: [3, 1] },
    }).success,
  ).toBe(false);
  expect(
    pages.read(
      { ...cached, compareRanks: [1, 2] },
      "actor",
      "grant",
      "revision",
    ),
  ).toMatchObject({ comparison: { status: "unavailable", ranks: [1, 2] } });
  expect(pages.read(cached, "actor", "other-grant", "revision")).toEqual({
    status: "unavailable",
  });
  expect(pages.read(cached, "actor", "grant", "other")).toEqual({
    status: "unavailable",
  });
  expect(
    privateReleaseSearchInput.safeParse({ ...input, compareRanks: [1, 3] })
      .success,
  ).toBe(false);
  expect(
    privateReleaseSearchInput.safeParse({ ...cached, compareRanks: [1, 1] })
      .success,
  ).toBe(false);
  expect(
    privateReleaseSearchInput.safeParse({ ...cached, compareRanks: [1, 121] })
      .success,
  ).toBe(false);
});

test("comparison does not invent unknown values or equate pack with one episode", () => {
  const native = {
    ...flags,
    mappedSeriesId: 8,
    mappedSeasonNumber: 1,
    mappedEpisodeNumbers: [1],
    fullSeason: false,
  };
  const result = projectPrivateReleaseObservation(episode, [
    native,
    { ...native, fullSeason: true, mappedEpisodeNumbers: [1, 2], size: 125 },
  ])!;
  const pages = createPrivateReleasePages();
  const initial = pages.save(
    privateReleaseSearchInput.parse({ source, target: episode }),
    "a",
    "s",
    "r",
    episode,
    result,
  );
  if (initial.status !== "observed") throw Error("Expected observed page");
  const cached = privateReleaseSearchInput.parse({
    source,
    target: episode,
    sessionId: initial.sessionId,
    compareRanks: [1, 2],
  });
  expect(pages.read(cached, "a", "s", "r")).toMatchObject({
    total: 1,
    comparison: {
      status: "observed",
      first: { scope: "episode" },
      second: { scope: "pack" },
      difference: {
        sizeBytes: null,
        customFormatScore: null,
        resolution: null,
      },
    },
  });
});

test("exposes only exact allowlisted original rejection messages, counts the rest", () => {
  const result = projectPrivateReleaseObservation(film, [
    {
      ...release,
      rejected: true,
      rejections: [
        "Release is blocklisted",
        "Existing file and the Quality profile does not allow upgrades",
        "Release is blocklisted: /secret/path",
        "password=secret",
      ],
    },
  ])!;
  expect(result.rows[0]).toMatchObject({
    decision: "rejected",
    rejectionCount: 4,
    knownRejections: [
      "Release is blocklisted",
      "Existing file and the Quality profile does not allow upgrades",
    ],
  });
  expect(JSON.stringify(result)).not.toContain("secret");
  const pages = createPrivateReleasePages();
  const page = pages.save(
    { ...input, filter: "all" },
    "a",
    "s",
    "r",
    film,
    result,
  );
  if (page.status !== "observed") throw Error("Expected observed row");
  expect(privateReleasePageOutput.safeParse(page).success).toBe(true);
  expect(
    privateReleasePageOutput.safeParse({
      ...page,
      rows: [
        {
          ...page.rows[0],
          knownRejections: ["Release is blocklisted: /secret/path"],
        },
      ],
    }).success,
  ).toBe(false);
  expect(
    privateReleasePageOutput.safeParse({
      ...page,
      rows: [{ ...page.rows[0], rejectionCount: 1 }],
    }).success,
  ).toBe(false);
});

test("binds a file comparison to one rank, target and signed evidence without authorizing a new search", () => {
  expect(
    privateReleaseSearchInput.safeParse({ ...input, compareFileRank: 1 })
      .success,
  ).toBe(false);
  const pages = createPrivateReleasePages();
  const initial = pages.save(
    input,
    "a",
    "scope",
    "r",
    film,
    projectPrivateReleaseObservation(film, [release])!,
  );
  if (initial.status !== "observed") throw Error("Expected observed page");
  const cached = privateReleaseSearchInput.parse({
    ...input,
    sessionId: initial.sessionId,
    compareFileRank: 1,
  });
  expect(
    privateReleaseSearchInput.safeParse({ ...cached, compareRanks: [1, 2] })
      .success,
  ).toBe(false);
  const observation = pages.readFileCandidate(cached, "a", "scope", "r");
  expect(observation?.candidate?.rank).toBe(1);
  expect(pages.readFileCandidate(cached, "a", "other", "r")).toBeNull();
  const file = {
    fileId: 71,
    sizeBytes: 512,
    qualityId: 4,
    qualityName: "720p",
    qualitySource: null,
    reportedResolution: 720 as const,
    customFormatScore: -3,
    customFormatNames: null,
    languageNames: null,
    mediaResolution: "1920x1080",
  };
  const fileComparison = compareCurrentFile(
    observation!.candidate!,
    file,
    "2026-01-02T00:00:00Z",
  );
  const value = { ...observation!.page, fileComparison };
  expect(privateReleasePageOutput.safeParse(value).success).toBe(true);
  expect(
    matchesPrivateReleasePage(privateReleasePageOutput.parse(value), cached),
  ).toBe(true);
  expect(
    matchesPrivateReleasePage(privateReleasePageOutput.parse(value), {
      ...cached,
      compareFileRank: 2,
    }),
  ).toBe(false);
  if (fileComparison.status !== "observed")
    throw Error("Expected current file comparison");
  expect(
    privateReleasePageOutput.safeParse({
      ...value,
      fileComparison: {
        ...fileComparison,
        difference: { ...fileComparison.difference, sizeBytes: -512 },
      },
    }).success,
  ).toBe(false);
  expect(
    privateReleasePageOutput.safeParse({
      ...value,
      fileComparison: {
        ...fileComparison,
        candidate: { ...fileComparison.candidate, title: "Another title" },
      },
    }).success,
  ).toBe(false);
});

test("preparation matches unique private native identities, not title or rank", () => {
  let now = 0;
  const pages = createPrivateReleasePages(() => now);
  const a = {
    ...release,
    indexerId: 7,
    guid: "https://private.invalid/one?token=hidden",
  };
  const b = { ...release, indexerId: 7, guid: "https://private.invalid/two" };
  const observed = projectPrivateReleaseObservation(film, [a, b])!;
  const page = pages.save(input, "owner", "grant", "revision", film, observed);
  if (page.status !== "observed") throw Error("expected page");
  const query = privateReleaseSearchInput.parse({
    ...input,
    sessionId: page.sessionId,
    prepareRank: 1,
  });
  const initial = pages.readPreparation(query, "owner", "grant", "revision");
  if (initial?.status !== "ready") throw Error("expected exact selection");
  expect(pages.readPreparation(query, "other", "grant", "revision")).toBeNull();
  expect(pages.readPreparation(query, "owner", "other", "revision")).toBeNull();
  expect(pages.readPreparation(query, "owner", "grant", "other")).toBeNull();
  const complete = (rows: unknown[]) =>
    pages.completePreparation(
      query,
      "owner",
      "grant",
      "revision",
      initial.candidate,
      projectPrivateReleaseObservation(film, rows)!,
    );
  const proof = complete([b, { ...a, age: 3 }]);
  expect(proof).toMatchObject({
    preparation: {
      status: "revalidated",
      rank: 1,
      currentRank: 2,
      execution: "not-authorized",
      duplicateCheck: "not-proven",
    },
  });
  expect(privateReleasePageOutput.safeParse(proof).success).toBe(true);
  expect(
    matchesPrivateReleasePage(privateReleasePageOutput.parse(proof), query),
  ).toBe(true);
  expect(
    matchesPrivateReleasePage(privateReleasePageOutput.parse(proof), {
      ...query,
      prepareRank: 2,
    }),
  ).toBe(false);
  expect(JSON.stringify(proof)).not.toMatch(
    /private\.invalid|hidden|guid|indexerId|[a-f0-9]{64}/u,
  );
  expect(complete([b])).toMatchObject({ preparation: { status: "missing" } });
  expect(complete([a, { ...a, mappedMovieId: 9 }])).toMatchObject({
    preparation: { status: "ambiguous" },
  });
  expect(complete([{ ...a, size: 1025 }])).toMatchObject({
    preparation: { status: "changed" },
  });
  expect(complete([{ ...a, infoHash: "a".repeat(40) }])).toMatchObject({
    preparation: { status: "changed" },
  });
  expect(complete([{ ...a, mappedMovieId: 9 }])).toMatchObject({
    preparation: { status: "changed" },
  });
  expect(complete([{ ...a, rejected: true }])).toMatchObject({
    preparation: { status: "rejected" },
  });
  expect(complete([{ ...a, rejections: undefined }])).toMatchObject({
    preparation: { status: "rejected" },
  });
  expect(complete([a, { ...b, guid: undefined }])).toMatchObject({
    preparation: { status: "identity-unverified" },
  });
  expect(
    complete(
      Array.from({ length: 121 }, (_, i) => ({ ...a, guid: String(i) })),
    ),
  ).toMatchObject({ preparation: { status: "identity-unverified" } });
  expect(
    privateReleaseSearchInput.safeParse({ ...input, prepareRank: 1 }).success,
  ).toBe(false);
  expect(
    privateReleaseSearchInput.safeParse({ ...query, compareFileRank: 1 })
      .success,
  ).toBe(false);
  expect(
    privateReleaseSearchInput.safeParse({ ...query, compareRanks: [1, 2] })
      .success,
  ).toBe(false);
  now = 15 * 60_000;
  expect(complete([a])).toEqual({ status: "unavailable" });
});

test("ineligible or ambiguous prior evidence and mismapped exact episodes cannot initiate preparation", () => {
  const native = {
    ...release,
    mappedSeriesId: 8,
    mappedSeasonNumber: 1,
    mappedEpisodeNumbers: [1],
    mappedEpisodeInfo: [{ id: 91, seasonNumber: 1, episodeNumber: 1 }],
    fullSeason: false,
    indexerId: 5,
  };
  const pages = createPrivateReleasePages();
  const req = privateReleaseSearchInput.parse({
    source,
    target: episode,
    filter: "all",
  });
  const start = (raw: unknown[], rank = 1) => {
    const page = pages.save(
      req,
      "a",
      "scope",
      "r",
      episode,
      projectPrivateReleaseObservation(episode, raw)!,
    );
    if (page.status === "unavailable" || page.status === "busy")
      throw Error("expected page");
    return pages.readPreparation(
      { ...req, sessionId: page.sessionId, prepareRank: rank },
      "a",
      "scope",
      "r",
    )?.status;
  };
  expect(start([native])).toBe("ready");
  expect(start([native], 2)).toBe("rank-unavailable");
  expect(start([{ ...native, fullSeason: true }])).toBe("ineligible");
  expect(start([{ ...native, temporarilyRejected: true }])).toBe("ineligible");
  expect(start([{ ...native, approved: false }])).toBe("ineligible");
  expect(start([{ ...native, rejections: undefined }])).toBe("ineligible");
  expect(
    start([
      {
        ...native,
        mappedEpisodeInfo: [{ id: 92, seasonNumber: 1, episodeNumber: 1 }],
      },
    ]),
  ).toBe("identity-unverified");
  expect(start([{ ...native, mappedEpisodeInfo: undefined }])).toBe(
    "identity-unverified",
  );
  expect(start([{ ...native, indexerId: 0 }])).toBe("identity-unverified");
  expect(start([native, native])).toBe("ambiguous");
  expect(start([native, { ...native, indexerId: 6 }])).toBe("ready");
});

test("preparation references are short lived, scoped, superseded and receipts stay local", () => {
  let now = 0;
  const pages = createPrivateReleasePages(() => now);
  const raw = { ...release, indexerId: 7 };
  const page = pages.save(
    input,
    "owner",
    "grant",
    "revision",
    film,
    projectPrivateReleaseObservation(film, [raw])!,
  );
  if (page.status !== "observed") throw Error("page");
  const prepare = privateReleaseSearchInput.parse({
    ...input,
    sessionId: page.sessionId,
    prepareRank: 1,
  });
  const ready = pages.readPreparation(prepare, "owner", "grant", "revision");
  if (ready?.status !== "ready") throw Error("ready");
  const fresh = () =>
    pages.completePreparation(
      prepare,
      "owner",
      "grant",
      "revision",
      ready.candidate,
      projectPrivateReleaseObservation(film, [raw])!,
    );
  const first = fresh();
  if (
    first.status !== "observed" ||
    first.preparation?.status !== "revalidated"
  )
    throw Error("preparation");
  const confirm = privateReleaseSearchInput.parse({
    ...input,
    sessionId: page.sessionId,
    confirmPreparationRef: first.preparation.preparationRef,
  });
  expect(
    privateReleaseSearchInput.safeParse({
      ...input,
      confirmPreparationRef: first.preparation.preparationRef,
    }).success,
  ).toBe(false);
  expect(
    privateReleaseSearchInput.safeParse({ ...confirm, prepareRank: 1 }).success,
  ).toBe(false);
  expect(
    pages.readConfirmation(confirm, "other", "grant", "revision"),
  ).toBeNull();
  expect(
    pages.readConfirmation(confirm, "owner", "other", "revision"),
  ).toBeNull();
  expect(pages.readConfirmation(confirm, "owner", "grant", "other")).toBeNull();
  const selected = pages.readConfirmation(
    confirm,
    "owner",
    "grant",
    "revision",
  )!;
  expect(selected.prepared.receipt).toBeUndefined();
  const evidence = {
    scope: "first-queue-and-history-pages",
    nativeFilter: "movie",
    queue: { state: "unavailable" },
    history: { state: "unavailable" },
    result: "not-proven",
  } as const;
  expect(
    pages.completeConfirmation(
      confirm,
      "owner",
      "grant",
      "revision",
      selected.prepared,
      evidence,
    ),
  ).toEqual({ status: "unavailable" });
  selected.prepared.running = true;
  const receipt = pages.completeConfirmation(
    confirm,
    "owner",
    "grant",
    "revision",
    selected.prepared,
    evidence,
  );
  expect(receipt).toMatchObject({
    confirmation: {
      status: "selection-recorded",
      command: "not-sent",
      execution: "not-authorized",
      duplicateEvidence: { result: "not-proven" },
    },
  });
  expect(privateReleasePageOutput.safeParse(receipt).success).toBe(true);
  expect(
    matchesPrivateReleasePage(privateReleasePageOutput.parse(receipt), confirm),
  ).toBe(true);
  expect(
    pages.completeConfirmation(
      confirm,
      "owner",
      "grant",
      "revision",
      selected.prepared,
      evidence,
    ),
  ).toEqual(receipt);
  selected.prepared.running = false;
  expect(
    pages.readConfirmation(confirm, "owner", "grant", "revision")?.prepared
      .receipt,
  ).toEqual(selected.prepared.receipt);
  const second = fresh();
  if (
    second.status !== "observed" ||
    second.preparation?.status !== "revalidated"
  )
    throw Error("new preparation");
  expect(
    pages.readConfirmation(confirm, "owner", "grant", "revision"),
  ).toBeNull();
  const confirm2 = {
    ...confirm,
    confirmPreparationRef: second.preparation.preparationRef,
  };
  now = 5 * 60_000;
  expect(
    pages.readConfirmation(confirm2, "owner", "grant", "revision"),
  ).toBeNull();
  // Original session remains available without extending the reference's TTL.
  expect(
    pages.read(
      { ...input, sessionId: page.sessionId },
      "owner",
      "grant",
      "revision",
    ).status,
  ).toBe("observed");
});

test("preparation reference never outlives the original observation and a restart cannot restore it", () => {
  let now = 0;
  const pages = createPrivateReleasePages(() => now);
  const a = { ...release, indexerId: 3 };
  const page = pages.save(
    input,
    "a",
    "scope",
    "r",
    film,
    projectPrivateReleaseObservation(film, [a])!,
  );
  if (page.status !== "observed") throw Error("page");
  now = 14 * 60_000;
  const prepare = { ...input, sessionId: page.sessionId, prepareRank: 1 };
  const selected = pages.readPreparation(prepare, "a", "scope", "r");
  if (selected?.status !== "ready") throw Error("selection");
  const ready = pages.completePreparation(
    prepare,
    "a",
    "scope",
    "r",
    selected.candidate,
    projectPrivateReleaseObservation(film, [a])!,
  );
  if (
    ready.status !== "observed" ||
    ready.preparation?.status !== "revalidated"
  )
    throw Error("preparation");
  expect(
    Date.parse(ready.preparation.expiresAt) -
      Date.parse(ready.preparation.observedAt),
  ).toBeLessThanOrEqual(60_100);
  const confirm = {
    ...input,
    sessionId: page.sessionId,
    confirmPreparationRef: ready.preparation.preparationRef,
  };
  expect(
    createPrivateReleasePages(() => now).readConfirmation(
      confirm,
      "a",
      "scope",
      "r",
    ),
  ).toBeNull();
  expect(
    pages.readConfirmation(
      { ...confirm, target: { ...film, tmdbId: 999 } },
      "a",
      "scope",
      "r",
    ),
  ).toBeNull();
  now = 15 * 60_000;
  expect(pages.readConfirmation(confirm, "a", "scope", "r")).toBeNull();
});

test("dormant native grab qualification is distinct from read-only receipt, fresh exact and one-shot under exclusive source gate", async () => {
  const { acquirePrivateReleaseGrab } =
    await import("./private-arr-release-search.js");
  const { consumeTransientNativeReleaseGrab } =
    await import("./private-release-grab-material.js");
  let monotonic = 0;
  const pages = createPrivateReleasePages(
    () => monotonic,
    createNativeReleaseCollisionRegistry(),
  );
  const raw = { ...release, indexerId: 7 };
  const initial = pages.save(
    input,
    "owner",
    "grant",
    "revision",
    film,
    projectPrivateReleaseObservation(film, [raw])!,
  );
  if (initial.status !== "observed") throw Error("initial");
  const prepare = privateReleaseSearchInput.parse({
    ...input,
    sessionId: initial.sessionId,
    prepareRank: 1,
  });
  const prior = pages.readPreparation(prepare, "owner", "grant", "revision");
  if (prior?.status !== "ready") throw Error("prior");
  const reviewed = pages.completePreparation(
    prepare,
    "owner",
    "grant",
    "revision",
    prior.candidate,
    projectPrivateReleaseObservation(film, [raw])!,
  );
  if (
    reviewed.status !== "observed" ||
    reviewed.preparation?.status !== "revalidated"
  )
    throw Error("review");
  const confirm = privateReleaseSearchInput.parse({
    ...input,
    sessionId: initial.sessionId,
    confirmPreparationRef: reviewed.preparation.preparationRef,
  });
  const selected = pages.readConfirmation(
    confirm,
    "owner",
    "grant",
    "revision",
  )!;
  const emptyDuplicate = (time: number): DuplicateEvidence => ({
    scope: "first-queue-and-history-pages",
    nativeFilter: "movie",
    queue: {
      state: "observed",
      observedAt: new Date(time).toISOString(),
      examined: 0,
      totalRecords: 0,
      more: false,
      matches: [],
    },
    history: {
      state: "observed",
      observedAt: new Date(time).toISOString(),
      examined: 0,
      totalRecords: 0,
      more: false,
      matches: [],
    },
    result: "not-proven",
  });
  selected.prepared.running = true;
  const receipt = pages.completeConfirmation(
    confirm,
    "owner",
    "grant",
    "revision",
    selected.prepared,
    emptyDuplicate(Date.now()),
  );
  selected.prepared.running = false;
  expect(receipt).toMatchObject({
    confirmation: {
      execution: "not-authorized",
      command: "not-sent",
      status: "selection-recorded",
    },
  });
  const search = acquirePrivateReleaseSearch("other", source)!;
  expect(acquirePrivateReleaseGrab("owner", source)).toBeNull();
  search();
  const lock = acquirePrivateReleaseGrab("owner", source)!;
  try {
    expect(acquirePrivateReleaseSearch("other", source)).toBeNull();
    expect(acquirePrivateReleaseGrab("other", source)).toBeNull();
    const freshAt = Date.now();
    const material = {
      confirmedByUser: true,
      lease: lock.lease,
      freshRaw: [raw],
      freshObservedAt: freshAt,
      duplicate: emptyDuplicate(freshAt),
    };
    let calls = 0;
    const execute = async () => {
      calls++;
      return "accepted";
    };
    for (const invalid of [
      { ...material, confirmedByUser: false },
      { ...material, lease: { ...lock.lease } },
      { ...material, freshRaw: [{ ...raw, guid: "changed" }] },
      { ...material, freshRaw: [{ ...raw, rejected: true }] },
      { ...material, freshRaw: [raw, raw] },
      { ...material, freshRaw: [{ ...raw, size: 2048 }] },
      { ...material, freshObservedAt: freshAt - 31000 },
      {
        ...material,
        duplicate: {
          ...emptyDuplicate(freshAt),
          queue: { state: "unavailable" },
        },
      },
      {
        ...material,
        duplicate: {
          ...emptyDuplicate(freshAt),
          history: {
            ...emptyDuplicate(freshAt).history,
            examined: 1,
            totalRecords: 1,
          },
        },
      },
    ])
      expect(
        await pages.withFreshNativeGrab(
          confirm,
          "owner",
          "grant",
          "revision",
          invalid,
          execute,
        ),
      ).toEqual({ state: "not-qualified" });
    expect(
      await pages.withFreshNativeGrab(
        confirm,
        "other",
        "grant",
        "revision",
        material,
        execute,
      ),
    ).toEqual({ state: "not-qualified" });
    expect(
      await pages.withFreshNativeGrab(
        confirm,
        "owner",
        "other",
        "revision",
        material,
        execute,
      ),
    ).toEqual({ state: "not-qualified" });
    expect(calls).toBe(0);
    let retained:
      Parameters<typeof consumeTransientNativeReleaseGrab>[0] | undefined;
    const staged = await pages.withFreshNativeGrab(
      confirm,
      "owner",
      "grant",
      "revision",
      { ...material, freshRaw: [{ ...raw, guid: "other-release" }, raw] },
      async (cap, current) => {
        calls++;
        retained = cap;
        expect(current()).toBe(true);
        expect(JSON.stringify(cap)).not.toContain("hidden");
        expect(consumeTransientNativeReleaseGrab({ ...cap }, cap)).toBeNull();
        expect(consumeTransientNativeReleaseGrab(cap, cap)).toEqual({
          guid: "hidden",
          indexerId: 7,
        });
        expect(consumeTransientNativeReleaseGrab(cap, cap)).toBeNull();
        return "accepted";
      },
    );
    expect(staged).toMatchObject({ state: "staged", outcome: "accepted" });
    if (staged.state !== "staged" || !retained) throw Error("staged");
    expect(consumeTransientNativeReleaseGrab(retained, retained)).toBeNull();
    expect(
      await pages.withFreshNativeGrab(
        confirm,
        "owner",
        "grant",
        "revision",
        material,
        execute,
      ),
    ).toEqual({ state: "already-staged", operationId: staged.operationId });
    expect(calls).toBe(1);
    monotonic = 300001;
    expect(
      await pages.withFreshNativeGrab(
        confirm,
        "owner",
        "grant",
        "revision",
        material,
        execute,
      ),
    ).toEqual({ state: "not-qualified" });
  } finally {
    lock.release();
  }
  const after = acquirePrivateReleaseSearch("other", source);
  expect(after).toBeTypeOf("function");
  after?.();
});

test("a cache pair observed against another exact target across Web and MCP pages blocks native admission without exposing that target", async () => {
  const { acquirePrivateReleaseGrab } =
    await import("./private-arr-release-search.js");
  const registry = createNativeReleaseCollisionRegistry();
  const web = createPrivateReleasePages(undefined, registry),
    mcp = createPrivateReleasePages(undefined, registry);
  const raw = { ...release, indexerId: 9 };
  const view = web.save(
    input,
    "owner",
    "web",
    "rev",
    film,
    projectPrivateReleaseObservation(film, [raw])!,
  );
  if (view.status !== "observed") throw Error("view");
  const prepare = privateReleaseSearchInput.parse({
    ...input,
    sessionId: view.sessionId,
    prepareRank: 1,
  });
  const candidate = web.readPreparation(prepare, "owner", "web", "rev");
  if (candidate?.status !== "ready") throw Error("candidate");
  const prepared = web.completePreparation(
    prepare,
    "owner",
    "web",
    "rev",
    candidate.candidate,
    projectPrivateReleaseObservation(film, [raw])!,
  );
  if (
    prepared.status !== "observed" ||
    prepared.preparation?.status !== "revalidated"
  )
    throw Error("prepare");
  const confirm = privateReleaseSearchInput.parse({
    ...input,
    sessionId: view.sessionId,
    confirmPreparationRef: prepared.preparation.preparationRef,
  });
  const selected = web.readConfirmation(confirm, "owner", "web", "rev")!;
  const time = Date.now();
  const page = {
    state: "observed" as const,
    observedAt: new Date(time).toISOString(),
    examined: 0,
    totalRecords: 0,
    more: false,
    matches: [],
  };
  const duplicate: DuplicateEvidence = {
    scope: "first-queue-and-history-pages",
    nativeFilter: "movie",
    queue: page,
    history: page,
    result: "not-proven",
  };
  selected.prepared.running = true;
  web.completeConfirmation(
    confirm,
    "owner",
    "web",
    "rev",
    selected.prepared,
    duplicate,
  );
  selected.prepared.running = false;
  expect(web.permitsGrabSelection(confirm, "owner", "web", "rev")).toBe(true);
  expect(web.permitsGrabSelection(confirm, "other", "web", "rev")).toBe(false);
  expect(
    web.permitsGrabSelection(
      {
        ...confirm,
        confirmPreparationRef: "00000000-0000-4000-8000-000000000000",
      },
      "owner",
      "web",
      "rev",
    ),
  ).toBe(false);
  const other = { kind: "film" as const, movieId: 45, tmdbId: 46 };
  const otherRaw = {
    ...raw,
    mappedMovieId: 45,
    tmdbId: 46,
    title: "Other.Fixture.1080p",
  };
  const otherInput = privateReleaseSearchInput.parse({ source, target: other });
  const otherObs = projectPrivateReleaseObservation(other, [otherRaw])!;
  mcp.save(
    otherInput,
    "actor2",
    "oauth",
    "different-revision",
    other,
    otherObs,
  );
  expect(web.permitsGrabSelection(confirm, "owner", "web", "rev")).toBe(true);
  mcp.save(otherInput, "actor2", "oauth", "rev", other, otherObs);
  expect(web.permitsGrabSelection(confirm, "owner", "web", "rev")).toBe(false);
  expect(
    web.readConfirmation(confirm, "owner", "web", "rev")?.prepared.receipt
      ?.status,
  ).toBe("selection-recorded");
  const lock = acquirePrivateReleaseGrab("owner", source)!;
  try {
    let called = 0;
    const fresh = Date.now();
    const result = await web.withFreshNativeGrab(
      confirm,
      "owner",
      "web",
      "rev",
      {
        confirmedByUser: true,
        lease: lock.lease,
        freshRaw: [raw],
        freshObservedAt: fresh,
        duplicate: {
          ...duplicate,
          queue: { ...page, observedAt: new Date(fresh).toISOString() },
          history: { ...page, observedAt: new Date(fresh).toISOString() },
        },
      },
      async () => {
        called++;
        return "unexpected";
      },
    );
    expect(result).toEqual({ state: "not-qualified" });
    expect(called).toBe(0);
    expect(JSON.stringify(result)).not.toContain("Other.Fixture");
  } finally {
    lock.release();
  }
});

test("rejection diagnosis aggregates the whole bounded cached observation without raw reasons or new search", async () => {
  const {
    privateReleaseRejectionsInput,
    projectReleaseRejections,
    releaseRejectionsQuery,
  } = await import("./private-arr-release-search.js");
  let time = 0;
  const pages = createPrivateReleasePages(() => time);
  const known = "Existing file and the Quality profile does not allow upgrades";
  const initial = pages.save(
    input,
    "owner",
    "scope",
    "r",
    film,
    projectPrivateReleaseObservation(film, [
      {
        ...release,
        rejected: true,
        rejections: [known, known, "private password=SECRET"],
      },
      {
        ...release,
        rejected: true,
        rejections: [known, "Release is blocklisted"],
      },
      { ...release, temporarilyRejected: true, rejections: null },
      { ...release, rejected: true, rejections: [] },
      release,
    ])!,
  );
  expect(initial.status).toBe("observed");
  if (initial.status !== "observed") throw Error("expected observation");
  const q = privateReleaseRejectionsInput.parse({
    source,
    target: film,
    sessionId: initial.sessionId,
  });
  const cached = releaseRejectionsQuery(q);
  const page = pages.read(cached, "owner", "scope", "r");
  const diagnosis = projectReleaseRejections(q, page)!;
  expect(diagnosis.summary).toMatchObject({
    rejectedCandidates: 3,
    temporaryCandidates: 1,
    reasonCountUnknownCandidates: 1,
    noReasonReportedCandidates: 1,
    unexposedReasonEntries: 1,
    known: expect.arrayContaining([
      { reason: known, candidates: 2 },
      { reason: "Release is blocklisted", candidates: 1 },
    ]),
  });
  expect(JSON.stringify(diagnosis)).not.toContain("SECRET");
  expect(diagnosis.feedHealth).toBe("unverified");
  expect(diagnosis.limitations).toContain("no-new-search-or-write");
  expect(
    privateReleaseRejectionsInput.safeParse({ source, target: film }).success,
  ).toBe(false);
  expect(
    privateReleaseRejectionsInput.safeParse({ ...q, prepareRank: 1 }).success,
  ).toBe(false);
  expect(
    projectReleaseRejections(q, pages.read(cached, "other", "scope", "r")),
  ).toBeNull();
  expect(
    projectReleaseRejections(
      q,
      pages.read(cached, "owner", "scope", "changed"),
    ),
  ).toBeNull();
  time = 15 * 60_000 + 1;
  expect(
    projectReleaseRejections(q, pages.read(cached, "owner", "scope", "r")),
  ).toBeNull();
});
