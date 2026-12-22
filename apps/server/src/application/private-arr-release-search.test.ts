import { expect, test } from "vitest";
import {
  acquirePrivateReleaseSearch,
  createPrivateReleasePages,
  privateReleasePageOutput,
  privateReleaseSearchInput,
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
