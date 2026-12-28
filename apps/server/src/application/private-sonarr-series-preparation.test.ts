import { expect, test } from "vitest";
import {
  resolveSonarrSeasonPlan,
  projectSonarrSeriesPreparation,
  readExactSonarrRegistration,
  privateSonarrSeriesPreparationOutput,
} from "./private-sonarr-series-preparation.js";
import { projectPrivateSonarrLookup } from "./private-sonarr-title-lookup.js";
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  tvdbId = 420;
const json = (value: unknown) => Buffer.from(JSON.stringify(value));
const base = {
  profileId: 11,
  folderId: 31,
  tagIds: [12],
  seriesType: "anime",
  seasonFolder: true,
  mode: "monitor-only",
  seasonSelection: { kind: "all" },
  includeSpecials: false,
  futureSeasons: false,
};
test("season plans select concrete non-special numbers, with independent future policy and no implied search", () => {
  const known = [4, 0, 1, 6];
  for (const [selection, expected] of [
    [{ kind: "all" }, [1, 4, 6]],
    [{ kind: "first" }, [1]],
    [{ kind: "last" }, [6]],
    [{ kind: "last-n", count: 2 }, [4, 6]],
    [{ kind: "exact", seasons: [4, 1] }, [1, 4]],
  ] as const) {
    const result = resolveSonarrSeasonPlan(known, {
      ...base,
      seasonSelection: selection,
    });
    expect(result).toMatchObject({
      state: "planned",
      plan: {
        selectedSeasons: expected,
        monitored: true,
        nativeMonitor: "skip",
        monitorNewItems: "none",
        searchForMissingEpisodes: false,
        searchForCutoffUnmetEpisodes: false,
      },
    });
    if (result.state !== "planned") throw Error("expected valid plan");
    expect(result.plan.seasonFlags).toEqual(
      [0, 1, 4, 6].map((seasonNumber) => ({
        seasonNumber,
        monitored: (expected as readonly number[]).includes(seasonNumber),
      })),
    );
  }
  expect(
    resolveSonarrSeasonPlan(known, {
      ...base,
      seasonSelection: { kind: "last-n", count: 2 },
      includeSpecials: true,
      futureSeasons: true,
      mode: "automatic-search",
    }),
  ).toMatchObject({
    state: "planned",
    plan: {
      selectedSeasons: [0, 4, 6],
      monitorNewItems: "all",
      searchForMissingEpisodes: true,
    },
  });
  expect(
    resolveSonarrSeasonPlan(known, {
      ...base,
      seasonSelection: { kind: "none" },
      mode: "unmonitored",
    }),
  ).toMatchObject({
    state: "planned",
    plan: {
      selectedSeasons: [],
      monitored: false,
      monitorNewItems: "none",
      nativeMonitor: "none",
      searchForMissingEpisodes: false,
    },
  });
  expect(
    resolveSonarrSeasonPlan(known, {
      ...base,
      seasonSelection: { kind: "future-seasons-only" },
      futureSeasons: true,
    }),
  ).toMatchObject({
    state: "planned",
    plan: {
      selectedSeasons: [],
      monitored: true,
      monitorNewItems: "all",
      nativeMonitor: "skip",
      searchForMissingEpisodes: false,
    },
  });
});
test("blocks unsupported or ambiguous season plans rather than expanding monitoring", () => {
  const known = [0, 1, 4, 6];
  const blocked = (selection: unknown, reason: string) =>
    expect(resolveSonarrSeasonPlan(known, selection)).toEqual({
      state: "blocked",
      reason,
    });
  blocked(
    {
      ...base,
      seasonSelection: {
        kind: "episodes",
        episodes: [{ seasonNumber: 1, episodeNumber: 3 }],
      },
    },
    "episode-selection-not-qualified",
  );
  blocked(
    { ...base, seasonSelection: { kind: "exact", seasons: [0, 1] } },
    "specials-not-confirmed",
  );
  blocked(
    { ...base, seasonSelection: { kind: "exact", seasons: [5] } },
    "season-selection-unavailable",
  );
  blocked(
    { ...base, seasonSelection: { kind: "last-n", count: 4 } },
    "season-selection-unavailable",
  );
  blocked(
    {
      ...base,
      seasonSelection: { kind: "future-seasons-only" },
      futureSeasons: false,
    },
    "inconsistent-monitoring-mode",
  );
  blocked(
    {
      ...base,
      seasonSelection: { kind: "none" },
      mode: "unmonitored",
      futureSeasons: true,
    },
    "inconsistent-monitoring-mode",
  );
  blocked({ ...base, mode: "unmonitored" }, "inconsistent-monitoring-mode");
  blocked(
    {
      ...base,
      seasonSelection: { kind: "future-seasons-only" },
      futureSeasons: true,
      mode: "automatic-search",
    },
    "inconsistent-monitoring-mode",
  );
  expect(resolveSonarrSeasonPlan(null, base)).toMatchObject({
    state: "blocked",
    reason: "season-metadata-unavailable",
  });
  expect(resolveSonarrSeasonPlan([], base)).toMatchObject({
    state: "blocked",
    reason: "season-metadata-unavailable",
  });
  expect(resolveSonarrSeasonPlan([1, 1], base)).toMatchObject({
    state: "blocked",
    reason: "season-metadata-unavailable",
  });
  expect(
    resolveSonarrSeasonPlan([1], { ...base, includeSpecials: true }),
  ).toMatchObject({ state: "blocked", reason: "season-selection-unavailable" });
});
test("exact duplicate registration and live metadata reference projection never imply permission to add", () => {
  const q = { source, tvdbId };
  const row = {
    tvdbId,
    title: "Série fictive",
    year: 2025,
    seriesType: "anime",
    seasons: [{ seasonNumber: 0 }, { seasonNumber: 1 }, { seasonNumber: 4 }],
    id: 0,
  };
  const lookup = projectPrivateSonarrLookup(
    { source, query: { mode: "tvdb", id: tvdbId } },
    json([row]),
    123,
  );
  const references = {
    profiles: [{ id: 11, label: "HD" }],
    folders: [{ id: 31, label: "series" }],
    tags: [{ id: 12, label: "family" }],
  };
  const absent = readExactSonarrRegistration(tvdbId, json([]));
  const positive = readExactSonarrRegistration(
    tvdbId,
    json([
      {
        ...row,
        id: 81,
        monitored: true,
        seasons: [{ seasonNumber: 1, monitored: true }],
      },
    ]),
  );
  expect(
    projectSonarrSeriesPreparation(q, positive, null, null, 123),
  ).toMatchObject({
    state: "existing",
    series: {
      nativeId: 81,
      tvdbId,
      seasons: [{ seasonNumber: 1, monitored: true }],
    },
    authorization: "not-granted",
  });
  expect(
    readExactSonarrRegistration(
      tvdbId,
      json([{ ...row, id: 81, tvdbId: 421 }]),
    ),
  ).toBeNull();
  expect(
    projectSonarrSeriesPreparation(q, absent, lookup, references, 123),
  ).toMatchObject({
    state: "choose-settings",
    registration: "not-observed",
    authorization: "not-granted",
  });
  const prepared = projectSonarrSeriesPreparation(
    {
      ...q,
      selection: { ...base, seasonSelection: { kind: "last-n", count: 2 } },
    },
    absent,
    lookup,
    references,
    123,
  );
  expect(privateSonarrSeriesPreparationOutput.parse(prepared)).toMatchObject({
    state: "prepared",
    settings: {
      plan: { selectedSeasons: [1, 4] },
      authorization: "not-granted",
    },
  });
  expect(
    projectSonarrSeriesPreparation(
      { ...q, selection: { ...base, folderId: 999 } },
      absent,
      lookup,
      references,
      123,
    ),
  ).toMatchObject({ state: "settings-unavailable" });
  expect(
    projectSonarrSeriesPreparation(
      {
        ...q,
        selection: {
          ...base,
          seasonSelection: { kind: "exact", seasons: [2] },
        },
      },
      absent,
      lookup,
      references,
      123,
    ),
  ).toMatchObject({
    state: "selection-blocked",
    reason: "season-selection-unavailable",
  });
  const conflicting = projectPrivateSonarrLookup(
    { source, query: { mode: "tvdb", id: tvdbId } },
    json([{ ...row, id: 81 }]),
    123,
  );
  expect(
    projectSonarrSeriesPreparation(q, absent, conflicting, references, 123),
  ).toMatchObject({ state: "registration-conflict" });
});
