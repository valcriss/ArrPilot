import { expect, test } from "vitest";
import {
  createLookupModel,
  emptyLookupState,
  lookupSelectionMeta,
  nextLookupPage,
} from "./lookup-model";
const source = "arr-00000000-0000-0000-0000-000000000001";
const foreign = "arr-00000000-0000-0000-0000-000000000002";
const query = {
  source,
  query: { mode: "title", title: "Example", year: 2026 },
};
const common = {
  imdbId: "tt1234567",
  title: "Example",
  originalTitle: null,
  year: 2026,
  overview: "<img src=x onerror=alert(1)>",
  genres: null,
  runtime: null,
  reportedNativeId: 7,
  registration: "not-checked",
};
const movie = {
  ...common,
  tmdbId: 42,
  excluded: null,
  rating: { provider: "tmdb", tenths: 82, votes: 50 },
  reportedStatus: "released",
  collection: { tmdbId: 321, title: "Fixture saga" },
};
const series = {
  ...common,
  tvdbId: 52,
  rating: { provider: "sonarr-reported", tenths: 73, votes: 12 },
  status: "continuing",
  seriesType: "standard",
  seasons: [0, 1, 2],
  nextAiring: "2027-01-02T00:00:00Z",
};
const base = {
  state: "observed",
  source,
  observedAtMs: 1800000000000,
  matching: 1,
  conflicting: 0,
  truncated: false,
  presence: "not-checked",
};
const radarr = { ...base, lookupVersion: "7.0.3.10918", candidates: [movie] };
const sonarr = { ...base, lookupVersion: "4.0.20.3014", candidates: [series] };
const envelope = (data: unknown, input: unknown = query, kind = "radarr") => ({
  structuredContent: data,
  _meta: { [lookupSelectionMeta]: { kind, input } },
});
test("lookup App accepts exact movie and series metadata only, preserves provider identity and seasons", () => {
  for (const [kind, result] of [
    ["radarr", radarr],
    ["sonarr", sonarr],
  ] as const) {
    const model = createLookupModel(kind),
      loading = model.select(emptyLookupState(), query);
    const ready = model.accept(loading, envelope(result, query, kind));
    expect(ready.status).toBe("ready");
    expect(ready.data).toEqual(result);
    expect(model.select(ready, query).data).toBeNull();
    expect(
      model.accept(
        model.select(ready, query),
        envelope(result, query, kind),
        ready.version,
      ).data,
    ).toBeNull();
  }
});
test("rejects foreign source/mode, stale result metadata, missing binding and malformed data", () => {
  const model = createLookupModel("radarr"),
    loading = model.select(emptyLookupState(), query);
  for (const bad of [
    { structuredContent: radarr },
    envelope(radarr, { ...query, source: foreign }),
    envelope({ ...radarr, source: foreign }),
    envelope(radarr, query, "sonarr"),
    envelope(sonarr),
    { ...envelope(radarr), isError: true },
    envelope({ ...radarr, candidates: [movie, movie], matching: 2 }),
    envelope({ ...radarr, conflicting: 1 }),
    envelope({ ...radarr, truncated: true }),
    envelope({ ...radarr, candidates: [{ ...movie, year: 2025 }] }),
    envelope({
      ...radarr,
      candidates: [{ ...movie, registration: "registered" }],
    }),
    envelope({ state: "unavailable", source }),
  ])
    expect(model.accept(loading, bad).status).toBe("unavailable");
  expect(
    model.select(loading, { source, query: { mode: "tvdb", id: 52 } }).status,
  ).toBe("unavailable");
  expect(
    model.select(loading, {
      source,
      query: { mode: "title", title: "https://fixture.invalid" },
    }).status,
  ).toBe("unavailable");
});
test("only exact canonical and IMDb queries can show exact matching IDs; empty and conflicting remain separate", () => {
  const model = createLookupModel("sonarr");
  const direct = { source, query: { mode: "tvdb", id: 52 } },
    imdb = { source, query: { mode: "imdb", id: "tt1234567" } };
  for (const input of [direct, imdb]) {
    const loading = model.select(emptyLookupState(), input);
    expect(
      model.accept(loading, envelope(sonarr, input, "sonarr")).status,
    ).toBe("ready");
    expect(
      model.accept(
        loading,
        envelope(
          {
            ...sonarr,
            candidates: [{ ...series, tvdbId: 53, imdbId: "tt7654321" }],
          },
          input,
          "sonarr",
        ),
      ).status,
    ).toBe("unavailable");
    expect(
      model.accept(
        loading,
        envelope(
          { ...sonarr, candidates: [], matching: 2, conflicting: 2 },
          input,
          "sonarr",
        ),
      ).status,
    ).toBe("ready");
  }
  expect(
    model.accept(
      model.select(emptyLookupState(), query),
      envelope(
        { ...sonarr, candidates: [{ ...series, seasons: [2, 1, 1] }] },
        query,
        "sonarr",
      ),
    ).status,
  ).toBe("unavailable");
});

test("strict App model rejects substituted rating provenance and invalid provider collection/status", () => {
  const model = createLookupModel("radarr"),
    loading = model.select(emptyLookupState(), query);
  for (const bad of [
    {
      ...movie,
      rating: { provider: "sonarr-reported", tenths: 82, votes: 50 },
    },
    { ...movie, rating: { provider: "tmdb", tenths: 101, votes: 50 } },
    { ...movie, rating: { provider: "tmdb", tenths: 82, votes: 0 } },
    { ...movie, reportedStatus: "downloaded" },
    { ...movie, collection: { tmdbId: 0, title: "Fixture" } },
    {
      ...movie,
      collection: {
        tmdbId: 321,
        title: "Fixture",
        url: "https://private.invalid",
      },
    },
  ])
    expect(
      model.accept(loading, envelope({ ...radarr, candidates: [bad] })).status,
    ).toBe("unavailable");
});

test("lookup pagination accepts only exact session, page, size and internally coherent visible page", () => {
  const model = createLookupModel("radarr"),
    loading = model.select(emptyLookupState(), query),
    sessionId = "11111111-2222-4333-8444-555555555555";
  const data = {
    ...radarr,
    matching: 12,
    conflicting: 0,
    truncated: true,
    candidates: Array.from({ length: 10 }, (_, i) => ({
      ...movie,
      tmdbId: 42 + i,
    })),
    pagination: { sessionId, page: 1, pageSize: 10, total: 12, nextPage: 2 },
  };
  const ready = model.accept(loading, envelope(data));
  expect(ready.status).toBe("ready");
  expect(nextLookupPage(ready, "previous")).toBeNull();
  const next = nextLookupPage(ready, "next")!;
  expect(next).toEqual({ ...query, sessionId, page: 2, pageSize: 10 });
  const page2 = model.select(ready, next);
  const other = {
    ...data,
    candidates: [
      { ...movie, tmdbId: 52 },
      { ...movie, tmdbId: 53 },
    ],
    pagination: { ...data.pagination, page: 2, nextPage: null },
  };
  const final = model.accept(page2, envelope(other, next));
  expect(final.status).toBe("ready");
  expect(nextLookupPage(final, "next")).toBeNull();
  expect(nextLookupPage(final, "previous")).toEqual({
    ...query,
    sessionId,
    page: 1,
    pageSize: 10,
  });
  for (const bad of [
    {
      ...other,
      pagination: {
        ...other.pagination,
        sessionId: "22222222-2222-4333-8444-555555555555",
      },
    },
    { ...other, pagination: { ...other.pagination, total: 11 } },
    { ...other, pagination: { ...other.pagination, page: 1 } },
    { ...other, pagination: { ...other.pagination, nextPage: 3 } },
    { ...other, pagination: undefined },
  ])
    expect(model.accept(page2, envelope(bad, next)).status).toBe("unavailable");
});

for (const [kind, result, candidateId] of [
  ["radarr", radarr, 42],
  ["sonarr", sonarr, 52],
] as const)
  test(`${kind}: explicit selected presence is bound to the exact cached page and fresh response`, () => {
    const model = createLookupModel(kind),
      sessionId = "11111111-2222-4333-8444-555555555555";
    const page = {
      ...result,
      pagination: {
        sessionId,
        page: 1,
        pageSize: 10,
        total: 1,
        nextPage: null,
      },
    };
    const state = model.accept(
      model.select(emptyLookupState(), query),
      envelope(page, query, kind),
    );
    expect(state.status).toBe("ready");
    expect(nextLookupPage(state, { verifyPresenceId: 99 })).toBeNull();
    const input = nextLookupPage(state, { verifyPresenceId: candidateId })!;
    expect(input).toEqual({
      ...query,
      sessionId,
      page: 1,
      pageSize: 10,
      verifyPresenceId: candidateId,
    });
    expect(
      model.select(state, { ...query, verifyPresenceId: candidateId }).status,
    ).toBe("unavailable");
    const started = model.select(state, input);
    const presenceCheck = {
      state: "registered",
      candidateId,
      observedAtMs: 1800000000001,
      nativeId: 7,
      profileId: 2,
      monitored: true,
      fileState: kind === "radarr" ? "reported" : "unknown",
      quality: kind === "radarr" ? "Bluray-1080p" : null,
    };
    expect(
      model.accept(started, envelope({ ...page, presenceCheck }, input, kind))
        .status,
    ).toBe("ready");
    for (const bad of [
      undefined,
      { ...presenceCheck, candidateId: 99 },
      { ...presenceCheck, path: "/secret" },
      { ...presenceCheck, fileState: "none", quality: "HD" },
    ])
      expect(
        model.accept(
          started,
          envelope({ ...page, presenceCheck: bad }, input, kind),
        ).status,
      ).toBe("unavailable");
    expect(
      model.accept(
        model.select(emptyLookupState(), query),
        envelope({ ...page, presenceCheck }, query, kind),
      ).status,
    ).toBe("unavailable");
  });
