import { expect, test } from "vitest";
import {
  createPreparationModel,
  emptyPreparationState,
  prepSelectionMeta,
} from "./preparation-model";
const source = "arr-00000000-0000-0000-0000-000000000001",
  foreign = "arr-00000000-0000-0000-0000-000000000002";
const refs = {
  profiles: [{ id: 11, label: "Fixture profile" }],
  folders: [{ id: 21, label: "Fixture folder" }],
  tags: [{ id: 31, label: "Fixture tag" }],
};
const movieQ = { source, tmdbId: 12345 };
const seriesQ = { source, tvdbId: 12346 };
const ready = {
  state: "choose-settings",
  registration: "not-observed",
  authorization: "not-granted",
  observedAtMs: 1800000000000,
  references: refs,
};
const movie = {
  ...ready,
  ...movieQ,
  movie: { tmdbId: 12345, title: "Fixture movie", year: 2026, imdbId: null },
};
const series = {
  ...ready,
  ...seriesQ,
  series: {
    tvdbId: 12346,
    title: "Fixture series",
    year: 2026,
    seriesType: "standard",
    seasons: [0, 1, 2],
  },
};
const movieSel = {
  profileId: 11,
  folderId: 21,
  tagIds: [31],
  mode: "monitor-only" as const,
  minimumAvailability: "released" as const,
};
const seriesSel = {
  profileId: 11,
  folderId: 21,
  tagIds: [],
  mode: "monitor-only" as const,
  seriesType: "standard" as const,
  seasonFolder: true,
  seasonSelection: { kind: "exact" as const, seasons: [0, 2] },
  includeSpecials: true,
  futureSeasons: true,
};
const envelope = (data: unknown, input: unknown, kind = "movie") => ({
  structuredContent: data,
  _meta: { [prepSelectionMeta]: { kind, input } },
});
test("movie preview accepts only visible references and exact requested settings, never treats preparation as approval", () => {
  const m = createPreparationModel("movie"),
    state = m.accept(
      m.select(emptyPreparationState(), movieQ),
      envelope(movie, movieQ),
    );
  expect(state.status).toBe("ready");
  expect(m.next(state, { ...movieSel, profileId: 99 })).toBeNull();
  const q = m.next(state, movieSel);
  expect(q).toEqual({ ...movieQ, selection: movieSel });
  const pending = m.select(state, q);
  const prepared = {
    ...movie,
    state: "prepared",
    settings: {
      profile: refs.profiles[0],
      folder: refs.folders[0],
      tags: refs.tags,
      minimumAvailability: "released",
      mode: "monitor-only",
      monitored: true,
      searchForMovie: false,
      futureAutomaticSearchPossible: true,
    },
  };
  expect(m.accept(pending, envelope(prepared, q)).status).toBe("ready");
  expect(
    m.accept(pending, envelope({ ...prepared, authorization: "granted" }, q))
      .status,
  ).toBe("unavailable");
  expect(
    m.accept(
      pending,
      envelope(
        {
          ...prepared,
          settings: { ...prepared.settings, searchForMovie: true },
        },
        q,
      ),
    ).status,
  ).toBe("unavailable");
  expect(
    m.accept(
      pending,
      envelope(
        {
          ...prepared,
          settings: {
            ...prepared.settings,
            folder: { id: 21, label: "Foreign folder" },
          },
        },
        q,
      ),
    ).status,
  ).toBe("unavailable");
  expect(m.accept(pending, envelope(movie, movieQ), state.version)).toBe(
    pending,
  );
});
test("Sonarr preview requires explicit exact seasons, specials and future policy; checks returned plan", () => {
  const m = createPreparationModel("series"),
    state = m.accept(
      m.select(emptyPreparationState(), seriesQ),
      envelope(series, seriesQ, "series"),
    );
  expect(state.status).toBe("ready");
  expect(m.next(state, { ...seriesSel, includeSpecials: false })).toBeNull();
  expect(
    m.next(state, {
      ...seriesSel,
      seasonSelection: { kind: "exact", seasons: [99] },
    }),
  ).toBeNull();
  expect(m.next(state, { ...seriesSel, mode: "unmonitored" })).toBeNull();
  const q = m.next(state, seriesSel);
  expect(q).toEqual({ ...seriesQ, selection: seriesSel });
  const pending = m.select(state, q);
  const plan = {
    selectedSeasons: [0, 2],
    seasonFlags: [
      { seasonNumber: 0, monitored: true },
      { seasonNumber: 1, monitored: false },
      { seasonNumber: 2, monitored: true },
    ],
    monitorNewItems: "all",
    nativeMonitor: "skip",
    monitored: true,
    searchForMissingEpisodes: false,
    searchForCutoffUnmetEpisodes: false,
  };
  const prepared = {
    ...series,
    state: "prepared",
    settings: {
      profile: refs.profiles[0],
      folder: refs.folders[0],
      tags: [],
      seriesType: "standard",
      seasonFolder: true,
      mode: "monitor-only",
      plan,
      authorization: "not-granted",
    },
  };
  expect(m.accept(pending, envelope(prepared, q, "series")).status).toBe(
    "ready",
  );
  expect(
    m.accept(
      pending,
      envelope(
        {
          ...prepared,
          settings: {
            ...prepared.settings,
            plan: { ...plan, monitorNewItems: "none" },
          },
        },
        q,
        "series",
      ),
    ).status,
  ).toBe("unavailable");
  expect(
    m.accept(
      pending,
      envelope(
        {
          ...prepared,
          settings: {
            ...prepared.settings,
            plan: { ...plan, selectedSeasons: [1] },
          },
        },
        q,
        "series",
      ),
    ).status,
  ).toBe("unavailable");
});
test("foreign, stale, unauthorized and ambiguous results clear; existing registration does not offer a preview", () => {
  const m = createPreparationModel("movie"),
    pending = m.select(emptyPreparationState(), movieQ);
  for (const bad of [
    { structuredContent: movie },
    envelope(movie, { ...movieQ, source: foreign }),
    envelope({ ...movie, source: foreign }, movieQ),
    envelope({ ...movie, movie: { ...movie.movie, tmdbId: 9 } }, movieQ),
    envelope(movie, movieQ, "series"),
    { ...envelope(movie, movieQ), isError: true },
    envelope(
      {
        ...movie,
        references: { ...refs, folders: [{ id: 21, label: "/secret/path" }] },
      },
      movieQ,
    ),
  ])
    expect(m.accept(pending, bad).status).toBe("unavailable");
  const existing = {
    ...movieQ,
    state: "existing",
    movie: {
      nativeId: 5,
      tmdbId: 12345,
      title: "Already there",
      year: 2025,
      monitored: true,
      profileId: 11,
      fileState: "none",
      quality: null,
    },
    registration: "observed",
    authorization: "not-granted",
  };
  const state = m.accept(pending, envelope(existing, movieQ));
  expect(state.status).toBe("ready");
  expect(m.next(state, movieSel)).toBeNull();
});
