import { afterEach, expect, test, vi } from "vitest";
import {
  fetchDemoSeries,
  fetchDemoSeriesSeasons,
  fetchDemoSeriesEpisodes,
  fetchDemoSeriesSettings,
  fetchDemoSeriesBatchReview,
  fetchDemoSeasonScope,
  searchDemoLibrary,
} from "./demo-series-client";

afterEach(() => vi.unstubAllGlobals());

test("request the demo through same-origin authenticated GET only", async () => {
  const mock = vi.fn().mockResolvedValue(Response.json({ series: [] }));
  vi.stubGlobal("fetch", mock);
  const signal = new AbortController().signal;
  await expect(fetchDemoSeries(signal)).resolves.toEqual([]);
  expect(mock).toHaveBeenCalledExactlyOnceWith("/api/v1/demo/series", {
    method: "GET",
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal,
  });
});

test("do not display arbitrary data for missing session or malformed response", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ secret: "hidden" }, { status: 401 }),
      )
      .mockResolvedValueOnce(Response.json({ series: "invalid" })),
  );
  const signal = new AbortController().signal;
  await expect(fetchDemoSeries(signal)).rejects.toThrow(
    /^Unable to load demo catalogue$/,
  );
  await expect(fetchDemoSeries(signal)).rejects.toThrow(
    /^Invalid demo series response$/,
  );
});

const selected = {
  source: "sonarr-east",
  seriesId: 21,
  title: "L’Éclipse",
  year: 2023,
};

test("season preview issues a fresh read bound to the exact series and rejects unsafe preview data", async () => {
  const snapshot = { observation: "observed", seasons: [0, 1, 2] };
  const choice = { mode: "latest", count: 1 } as const;
  const preview = { state: "resolved", numbers: [2] };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(snapshot))
    .mockResolvedValueOnce(Response.json({ ...snapshot, preview }))
    .mockResolvedValueOnce(
      Response.json({ ...snapshot, preview: { ...preview, numbers: [0, 2] } }),
    )
    .mockResolvedValueOnce(Response.json({ seasons: [2] }, { status: 404 }))
    .mockResolvedValueOnce(
      Response.json({ observation: "observed", seasons: [1, 1] }),
    );
  vi.stubGlobal("fetch", fetch);
  const signal = new AbortController().signal;
  await expect(fetchDemoSeriesSeasons(selected, signal)).resolves.toEqual(
    snapshot,
  );
  await expect(
    fetchDemoSeasonScope(selected, { choice }, signal),
  ).resolves.toEqual({ snapshot, preview });
  const [url, options] = fetch.mock.calls[1] as [string, RequestInit];
  const request = new URL(url, "http://localhost");
  expect(request.pathname).toBe("/api/v1/demo/library/series-seasons");
  expect(Object.fromEntries(request.searchParams)).toEqual({
    ...selected,
    seriesId: "21",
    year: "2023",
    choice: JSON.stringify(choice),
  });
  expect(options).toMatchObject({
    method: "GET",
    cache: "no-store",
    credentials: "same-origin",
    signal,
  });
  await expect(
    fetchDemoSeasonScope(selected, { choice }, signal),
  ).rejects.toThrow("Invalid demo season scope response");
  await expect(
    fetchDemoSeasonScope(selected, { choice }, signal),
  ).rejects.toThrow("Unable to load demo catalogue");
  await expect(fetchDemoSeriesSeasons(selected, signal)).rejects.toThrow(
    "Invalid demo series seasons response",
  );
});

test("series search refuses a response from another source or year", async () => {
  const { source, seriesId, title, year } = selected;
  const rows = [
    {
      kind: "sonarr",
      source,
      media: { id: seriesId, title, year, monitored: false },
    },
  ];
  const payload = {
    rows,
    sources: [{ id: source, status: "available" }],
    nextCursor: null,
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(payload))
    .mockResolvedValueOnce(Response.json(payload))
    .mockResolvedValueOnce(Response.json(payload));
  vi.stubGlobal("fetch", fetch);
  const input = {
    kind: "sonarr",
    source,
    title: "eclipse",
    year,
    limit: 3,
  } as const;
  const signal = new AbortController().signal;
  await expect(searchDemoLibrary(input, signal)).resolves.toEqual(payload);
  expect(String(fetch.mock.calls[0]?.[0])).toContain("year=2023");
  await expect(
    searchDemoLibrary({ ...input, year: 2024 }, signal),
  ).rejects.toThrow("Invalid demo library response");
  await expect(
    searchDemoLibrary({ ...input, source: "sonarr-main" }, signal),
  ).rejects.toThrow("Invalid demo library response");
});

test("exact episode preview rereads the selected instance and rejects a different episode number", async () => {
  const positions = [{ season: 1, episode: 2 }];
  const base = { observation: "observed", episodes: positions };
  const preview = { state: "resolved", positions };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(base))
    .mockResolvedValueOnce(Response.json({ ...base, preview }))
    .mockResolvedValueOnce(
      Response.json({
        ...base,
        preview: { ...preview, positions: [{ season: 2, episode: 2 }] },
      }),
    );
  vi.stubGlobal("fetch", fetch);
  const signal = new AbortController().signal;
  await expect(fetchDemoSeriesEpisodes(selected, signal)).resolves.toEqual(
    base,
  );
  await expect(
    fetchDemoSeriesEpisodes(selected, signal, positions),
  ).resolves.toEqual({ ...base, preview });
  const [path] = fetch.mock.calls[1] as [string];
  const url = new URL(path, "http://localhost");
  expect(url.pathname).toBe("/api/v1/demo/library/series-episodes");
  expect(url.searchParams.get("source")).toBe(selected.source);
  expect(url.searchParams.get("positions")).toBe(JSON.stringify(positions));
  await expect(
    fetchDemoSeriesEpisodes(selected, signal, positions),
  ).rejects.toThrow("Invalid demo series episode response");
});

test("future-only preview sends no implicit observed choice and drops unsupported acceptance", async () => {
  const snapshot = { observation: "observed", seasons: [0, 1, 2] };
  const futurePreview = { intent: "only", state: "unverified" };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ...snapshot, futurePreview }))
    .mockResolvedValueOnce(
      Response.json({
        ...snapshot,
        futurePreview: { ...futurePreview, state: "verified" },
      }),
    );
  vi.stubGlobal("fetch", fetch);
  const signal = new AbortController().signal;
  await expect(
    fetchDemoSeasonScope(selected, { future: "only" }, signal),
  ).resolves.toEqual({ snapshot, preview: undefined, futurePreview });
  const [path] = fetch.mock.calls[0] as [string];
  const query = new URL(path, "http://localhost").searchParams;
  expect(query.get("future")).toBe("only");
  expect(query.has("choice")).toBe(false);
  await expect(
    fetchDemoSeasonScope(selected, { future: "only" }, signal),
  ).rejects.toThrow("Invalid demo season scope response");
});

test("series settings do not infer a type or accept a catalogue from another destination", async () => {
  const preview = {
    source: selected.source,
    observedType: null,
    requestedType: "anime",
    catalogue: {
      source: selected.source,
      profiles: [{ id: 11, label: "HD" }],
      folders: [{ id: 31, label: "/demo/series" }],
    },
    profile: "selected",
    folder: "not-requested",
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(preview))
    .mockResolvedValueOnce(
      Response.json({
        ...preview,
        catalogue: { ...preview.catalogue, source: "sonarr-main" },
      }),
    )
    .mockResolvedValueOnce(Response.json({ ...preview, observedType: "anime" }))
    .mockResolvedValueOnce(
      Response.json({ ...preview, profile: "not-observed" }),
    );
  vi.stubGlobal("fetch", fetch);
  const signal = new AbortController().signal;
  const choice = { seriesType: "anime", profileId: 11 } as const;
  await expect(
    fetchDemoSeriesSettings(selected, signal, choice),
  ).resolves.toEqual(preview);
  const [path] = fetch.mock.calls[0] as [string];
  const url = new URL(path, "http://localhost");
  expect(url.pathname).toBe("/api/v1/demo/library/series-settings");
  expect(url.searchParams.get("source")).toBe(selected.source);
  expect(url.searchParams.get("seriesType")).toBe("anime");
  expect(url.searchParams.get("profileId")).toBe("11");
  expect(url.searchParams.has("folderId")).toBe(false);
  for (let i = 0; i < 3; i++)
    await expect(
      fetchDemoSeriesSettings(selected, signal, choice),
    ).rejects.toThrow("Invalid demo series settings response");
});

test("monitoring and search are forwarded separately, and the reply cannot claim authorization", async () => {
  const snapshot = { observation: "observed", seasons: [1, 2] };
  const seasonIntent = {
    monitor: "scope",
    search: "none",
    state: "consultative",
    capability: "not-verified",
  };
  const positions = [{ season: 2, episode: 1 }];
  const episode = {
    observation: "observed",
    episodes: positions,
    preview: { state: "resolved", positions },
  };
  const episodeIntent = {
    monitor: null,
    search: "later",
    state: "needs-intent",
    capability: "not-verified",
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        ...snapshot,
        preview: { state: "resolved", numbers: [2] },
        intentPreview: seasonIntent,
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ ...episode, intentPreview: episodeIntent }),
    )
    .mockResolvedValueOnce(
      Response.json({
        ...episode,
        intentPreview: { ...episodeIntent, state: "consultative" },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        ...snapshot,
        intentPreview: { ...seasonIntent, state: "approved" },
      }),
    );
  vi.stubGlobal("fetch", fetch);
  const signal = new AbortController().signal;
  const scope = {
    choice: { mode: "exact", numbers: [2] },
    monitor: "scope",
    search: "none",
  } as const;
  expect(
    (await fetchDemoSeasonScope(selected, scope, signal)).intentPreview,
  ).toEqual(seasonIntent);
  expect(
    (
      await fetchDemoSeriesEpisodes(selected, signal, positions, {
        search: "later",
      })
    ).intentPreview,
  ).toEqual(episodeIntent);
  const first = new URL(String(fetch.mock.calls[0]?.[0]), "http://localhost")
    .searchParams;
  const second = new URL(String(fetch.mock.calls[1]?.[0]), "http://localhost")
    .searchParams;
  expect(first.get("monitor")).toBe("scope");
  expect(first.get("search")).toBe("none");
  expect(second.has("monitor")).toBe(false);
  expect(second.get("search")).toBe("later");
  await expect(
    fetchDemoSeriesEpisodes(selected, signal, positions, { search: "later" }),
  ).rejects.toThrow("Invalid demo Sonarr intent response");
  await expect(
    fetchDemoSeasonScope(
      selected,
      { monitor: "scope", search: "none" },
      signal,
    ),
  ).rejects.toThrow("Invalid demo Sonarr intent response");
});

test("batch transport uses a same-origin JSON POST, refusing duplicates and masked row details", async () => {
  const item = { ...selected, reviewSeasons: [] };
  const clean = {
    capability: "not-verified",
    rows: [{ index: 0, state: "unavailable" }],
  };
  const mock = vi
    .fn()
    .mockResolvedValueOnce(Response.json(clean))
    .mockResolvedValueOnce(
      Response.json({
        ...clean,
        rows: [{ ...clean.rows[0], source: selected.source }],
      }),
    )
    .mockResolvedValueOnce(Response.json({}, { status: 403 }));
  vi.stubGlobal("fetch", mock);
  const signal = new AbortController().signal;
  await expect(fetchDemoSeriesBatchReview([item], signal)).resolves.toEqual(
    clean,
  );
  expect(mock.mock.calls[0]).toEqual([
    "/api/v1/demo/library/series-batch-review",
    {
      method: "POST",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ items: [item] }),
      signal,
    },
  ]);
  await expect(fetchDemoSeriesBatchReview([item], signal)).rejects.toThrow(
    "Invalid demo series batch response",
  );
  await expect(fetchDemoSeriesBatchReview([item], signal)).rejects.toThrow(
    "Unable to load demo series batch",
  );
  await expect(
    fetchDemoSeriesBatchReview([item, item], signal),
  ).rejects.toThrow("Invalid demo series batch");
  expect(mock).toHaveBeenCalledTimes(3);
});
