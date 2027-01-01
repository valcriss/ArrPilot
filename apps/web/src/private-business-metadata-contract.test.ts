import { expect, test } from "vitest";
import {
  parseMetadataPage,
  parseMetadataPreparation,
  type LookupRequest,
  type FilmSelection,
  type SeriesSelection,
} from "./private-business-metadata-contract";
const source = {
    kind: "radarr" as const,
    id: "arr-11111111-1111-4111-8111-111111111111",
    name: "Fixture Radarr",
  },
  series = { ...source, kind: "sonarr" as const },
  sessionId = "11111111-1111-4111-8111-111111111111";
const wrap = (result: Record<string, unknown>) => ({
  source: source.id,
  ...result,
});
const candidate = {
  tmdbId: 42001,
  imdbId: "tt1000001",
  title: "Fixture movie",
  year: 2020,
  registration: "not-checked",
  reportedStatus: "released",
  excluded: false,
  privatePath: "ignored",
};
const request: LookupRequest = {
  query: { mode: "title", title: "Fixture" },
  page: 1,
  pageSize: 10,
};
const observed = {
  state: "observed",
  observedAtMs: 1000,
  lookupVersion: "7.0.3.10918",
  matching: 1,
  conflicting: 0,
  truncated: false,
  presence: "not-checked",
  candidates: [candidate],
  pagination: { sessionId, page: 1, pageSize: 10, total: 1, nextPage: null },
};
test("metadata lookup projection is tied to exact source, identity and cached page, retaining no opaque fields", () => {
  expect(parseMetadataPage(wrap(observed), source, request)).toEqual({
    state: "observed",
    candidates: [
      {
        id: 42001,
        title: "Fixture movie",
        year: 2020,
        excluded: false,
        status: "released",
        imdbId: "tt1000001",
        originalTitle: null,
        overview: null,
        genres: null,
        runtime: null,
        rating: null,
        collection: null,
        seasons: null,
        nextAiring: null,
      },
    ],
    sessionId,
    page: 1,
    pageSize: 10,
    total: 1,
    nextPage: null,
    conflicting: 0,
    observedAtMs: 1000,
  });
  expect(
    parseMetadataPage(wrap({ state: "unavailable" }), source, request),
  ).toEqual({ state: "unavailable" });
  for (const raw of [
    null,
    wrap({ ...observed, source: "foreign" }),
    wrap({ ...observed, lookupVersion: "unknown" }),
    wrap({ ...observed, matching: 3 }),
    wrap({ ...observed, truncated: true }),
    wrap({
      ...observed,
      candidates: [candidate, candidate],
      matching: 2,
      pagination: { ...observed.pagination, total: 2 },
    }),
    wrap({ ...observed, candidates: [{ ...candidate, tmdbId: 0 }] }),
    wrap({
      ...observed,
      candidates: [{ ...candidate, reportedStatus: "secret" }],
    }),
    wrap({
      ...observed,
      pagination: { ...observed.pagination, sessionId: "bad" },
    }),
    wrap({
      ...observed,
      presenceCheck: {
        candidateId: 42001,
        state: "registered",
        nativeId: 7,
        profileId: 11,
        monitored: true,
        fileState: "reported",
        quality: "Fixture HD",
      },
    }),
  ])
    expect(parseMetadataPage(raw, source, request)).toBeNull();
  expect(
    parseMetadataPage(wrap(observed), source, {
      ...request,
      query: { mode: "tmdb", id: 2 },
    }),
  ).toBeNull();
  expect(
    parseMetadataPage(wrap(observed), source, {
      ...request,
      query: { mode: "imdb", id: "tt9999999" },
    }),
  ).toBeNull();
  expect(
    parseMetadataPage(wrap(observed), source, {
      ...request,
      sessionId: "22222222-2222-4222-8222-222222222222",
    }),
  ).toBeNull();
  expect(
    parseMetadataPage(
      wrap({
        ...observed,
        presenceCheck: {
          candidateId: 42001,
          state: "registered",
          nativeId: 7,
          profileId: 11,
          monitored: true,
          fileState: "reported",
          quality: "Fixture HD",
        },
      }),
      source,
      { ...request, sessionId, verifyPresenceId: 42001 },
    ),
  ).toMatchObject({ presence: { id: 42001, state: "registered" } });
  expect(
    parseMetadataPage(
      wrap({
        ...observed,
        presenceCheck: { candidateId: 1, state: "registered" },
      }),
      source,
      { ...request, sessionId, verifyPresenceId: 42001 },
    ),
  ).toBeNull();
});
const profile = { id: 1, label: "Fixture profile" },
  folder = { id: 2, label: "Movies" },
  tag = { id: 3, label: "test" },
  references = { profiles: [profile], folders: [folder], tags: [tag] };
const base = {
  state: "choose-settings",
  tmdbId: 42001,
  movie: { title: "Fixture movie", year: 2020, tmdbId: 42001 },
  references,
  authorization: "not-granted",
  registration: "not-observed",
  observedAtMs: 1000,
};
const selection: FilmSelection = {
  profileId: 1,
  folderId: 2,
  tagIds: [3],
  mode: "automatic-search",
  minimumAvailability: "released",
};
const prepared = {
  ...base,
  state: "prepared",
  settings: {
    profile,
    folder,
    tags: [tag],
    mode: selection.mode,
    minimumAvailability: "released",
    monitored: true,
    searchForMovie: true,
    futureAutomaticSearchPossible: true,
  },
};
test("film preparation admits only exact non-authorizing settings and sanitizes references", () => {
  expect(parseMetadataPreparation(wrap(base), source, 42001)).toMatchObject({
    state: "choose-settings",
    references,
  });
  expect(
    parseMetadataPreparation(
      wrap({
        ...base,
        state: "existing",
        registration: "observed",
        movie: { ...base.movie, nativeId: 7 },
      }),
      source,
      42001,
    ),
  ).toEqual({ state: "existing" });
  expect(
    parseMetadataPreparation(wrap(prepared), source, 42001, selection),
  ).toMatchObject({
    state: "prepared",
    plan: {
      monitored: true,
      search: true,
      future: true,
      profile,
      folder,
      tags: [tag],
    },
  });
  for (const raw of [
    wrap({ ...prepared, authorization: "granted" }),
    wrap({ ...prepared, tmdbId: 42002 }),
    wrap({ ...prepared, registration: "observed" }),
    wrap({
      ...prepared,
      references: {
        ...references,
        folders: [{ id: 2, label: "/secret/path" }],
      },
    }),
    wrap({
      ...prepared,
      settings: {
        ...prepared.settings,
        profile: { id: 11, label: "Fixture profile" },
      },
    }),
    wrap({
      ...prepared,
      settings: { ...prepared.settings, searchForMovie: false },
    }),
    wrap({ ...prepared, settings: { ...prepared.settings, tags: [] } }),
    wrap({
      ...prepared,
      settings: { ...prepared.settings, folder: { ...folder, path: "secret" } },
    }),
  ])
    expect(parseMetadataPreparation(raw, source, 42001, selection)).toBeNull();
  expect(parseMetadataPreparation(wrap(prepared), source, 42001)).toBeNull();
});
test("Sonarr preview verifies season flags, future policy and exact selection against known seasons", () => {
  const s: SeriesSelection = {
    profileId: 1,
    folderId: 2,
    tagIds: [3],
    mode: "monitor-only",
    seriesType: "standard",
    seasonFolder: true,
    seasonSelection: { kind: "all" },
    includeSpecials: false,
    futureSeasons: false,
  };
  const result = {
    state: "prepared",
    tvdbId: 42001,
    series: {
      title: "Fixture series",
      year: 2020,
      tvdbId: 42001,
      seasons: [0, 1, 2],
    },
    references,
    authorization: "not-granted",
    registration: "not-observed",
    observedAtMs: 1000,
    settings: {
      profile,
      folder,
      tags: [tag],
      mode: s.mode,
      seriesType: s.seriesType,
      seasonFolder: true,
      authorization: "not-granted",
      plan: {
        selectedSeasons: [1, 2],
        seasonFlags: [
          { seasonNumber: 0, monitored: false },
          { seasonNumber: 1, monitored: true },
          { seasonNumber: 2, monitored: true },
        ],
        monitorNewItems: "none",
        nativeMonitor: "skip",
        monitored: true,
        searchForMissingEpisodes: false,
        searchForCutoffUnmetEpisodes: false,
      },
    },
  };
  expect(
    parseMetadataPreparation(wrap(result), series, 42001, s),
  ).toMatchObject({
    state: "prepared",
    plan: { seasons: [1, 2], future: false, search: false },
  });
  for (const plan of [
    { ...result.settings.plan, selectedSeasons: [1] },
    { ...result.settings.plan, monitorNewItems: "all" },
    { ...result.settings.plan, searchForMissingEpisodes: true },
    { ...result.settings.plan, seasonFlags: [] },
  ])
    expect(
      parseMetadataPreparation(
        wrap({ ...result, settings: { ...result.settings, plan } }),
        series,
        42001,
        s,
      ),
    ).toBeNull();
  expect(
    parseMetadataPreparation(
      wrap({
        ...result,
        state: "selection-blocked",
        reason: "inconsistent-monitoring-mode",
      }),
      series,
      42001,
      s,
    ),
  ).toMatchObject({ state: "selection-blocked" });
});

test("metadata details retain bounded reported fields and omit provider internals", () => {
  const rich = {
    ...candidate,
    originalTitle: "Original fixture",
    overview: "A fictional story",
    genres: ["Drama"],
    runtime: 120,
    rating: { provider: "tmdb", tenths: 82, votes: 17 },
    collection: { tmdbId: 123, title: "Fixture collection" },
    providerUrl: "https://private.invalid",
    privatePath: "/fixture/private/path",
  };
  const v = parseMetadataPage(
    wrap({ ...observed, candidates: [rich] }),
    source,
    request,
  );
  expect(v).toMatchObject({
    candidates: [
      {
        originalTitle: "Original fixture",
        overview: "A fictional story",
        genres: ["Drama"],
        runtime: 120,
        rating: { provider: "tmdb", tenths: 82, votes: 17 },
        collection: { id: 123, title: "Fixture collection" },
      },
    ],
  });
  expect(JSON.stringify(v)).not.toContain("private.invalid");
  expect(JSON.stringify(v)).not.toContain("/fixture/private/path");
  const invalid = {
    ...rich,
    rating: { provider: "unknown", tenths: 99, votes: 20 },
    overview: "x".repeat(501),
    runtime: 99999,
    genres: [1],
  };
  expect(
    parseMetadataPage(
      wrap({ ...observed, candidates: [invalid] }),
      source,
      request,
    ),
  ).toMatchObject({
    candidates: [{ rating: null, overview: null, runtime: null, genres: null }],
  });
  const sonarr = {
    tvdbId: 42001,
    imdbId: "tt1000001",
    title: "Fixture series",
    year: 2020,
    registration: "not-checked",
    status: "continuing",
    seasons: [0, 1, 2],
    nextAiring: "2027-01-03T20:00:00Z",
    rating: { provider: "sonarr-reported", tenths: 78, votes: 100 },
  };
  expect(
    parseMetadataPage(
      wrap({ ...observed, lookupVersion: "4.0.20.3014", candidates: [sonarr] }),
      series,
      request,
    ),
  ).toMatchObject({
    candidates: [
      {
        seasons: [0, 1, 2],
        nextAiring: sonarr.nextAiring,
        rating: sonarr.rating,
      },
    ],
  });
});
