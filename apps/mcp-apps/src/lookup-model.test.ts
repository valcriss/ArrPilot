import { expect, test } from "vitest";
import {
  createLookupModel,
  emptyLookupState,
  lookupSelectionMeta,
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
const movie = { ...common, tmdbId: 42, excluded: null };
const series = {
  ...common,
  tvdbId: 52,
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
