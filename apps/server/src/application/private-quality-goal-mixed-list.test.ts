import { expect, test } from "vitest";
import {
  readOwnedQualityGoalMembership,
  readOwnedGoalList,
} from "./private-quality-goal-group.js";
import {
  projectMixedQualityGoalList,
  observeMixedQualityGoalList,
  sameMixedGoalMembership,
} from "./private-quality-goal-mixed-list.js";
const filmSource = "arr-00000000-0000-0000-0000-000000000001";
const seriesSource = "arr-00000000-0000-0000-0000-000000000002";
const listId = "22222222-2222-4222-8222-222222222222";
const ref = { kind: "mixed-personal-list", listId, filmSource, seriesSource };
const snapshot = {
  state: "observed" as const,
  films: [401],
  series: [401, 402],
  version: 1,
};
const filmTargets = [
  { source: filmSource, target: { kind: "film", movieId: 21, tmdbId: 401 } },
];
const seriesTargets = [
  {
    source: seriesSource,
    target: {
      kind: "episode",
      seriesId: 31,
      episodeId: 41,
      seasonNumber: 1,
      episodeNumber: 1,
    },
  },
];
const manifest = [
  { seriesId: 31, tvdbId: 401 },
  { seriesId: 32, tvdbId: 402 },
];
const film = {
  state: "observed",
  reference: { kind: "radarr-personal-list", source: filmSource, listId },
  targets: filmTargets,
  knownCount: 1,
};
const series = {
  state: "observed",
  reference: {
    kind: "sonarr-personal-list",
    source: seriesSource,
    listId,
    series: manifest,
  },
  targets: seriesTargets,
  knownCount: 1,
};
test("mixed owner list retains distinct canonical namespaces and checks complete snapshots", async () => {
  const items = [
    { kind: "film", canonicalId: 401, position: 1 },
    { kind: "series", canonicalId: 401, position: 2 },
    { kind: "series", canonicalId: 402, position: 3 },
  ];
  const read = async () => ({
    state: "visible",
    list: { id: listId, owned: true, version: 1, itemCount: 3 },
    page: 1,
    total: 3,
    nextPage: null,
    items,
  });
  expect(await readOwnedQualityGoalMembership(read, listId)).toEqual(snapshot);
  expect(await readOwnedGoalList(read, listId, "film")).toEqual({
    state: "mixed-kind",
  });
  expect(sameMixedGoalMembership(snapshot, { ...snapshot, version: 2 })).toBe(
    false,
  );
  expect(sameMixedGoalMembership(snapshot, snapshot)).toBe(true);
  expect(
    await readOwnedQualityGoalMembership(
      async () => ({
        ...(await read()),
        items: [items[0], { ...items[0], position: 2 }, items[2]],
      }),
      listId,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    await readOwnedQualityGoalMembership(
      async () => ({
        ...(await read()),
        list: { ...(await read()).list, owned: false },
      }),
      listId,
    ),
  ).toEqual({ state: "missing" });
});
test("complete projection binds two independent sources and includes empty series manifest", () => {
  expect(
    projectMixedQualityGoalList(ref, snapshot, snapshot, film, series),
  ).toEqual({
    state: "observed",
    reference: { ...ref, series: manifest },
    targets: [...filmTargets, ...seriesTargets],
    knownCount: 2,
  });
  expect(
    projectMixedQualityGoalList(
      { ...ref, series: [{ seriesId: 31, tvdbId: 403 }, manifest[1]] },
      snapshot,
      snapshot,
      film,
      series,
    ).state,
  ).toBe("changed");
  expect(
    projectMixedQualityGoalList(
      { ...ref, seriesSource: filmSource },
      snapshot,
      snapshot,
      film,
      series,
    ).state,
  ).toBe("unavailable");
  expect(
    projectMixedQualityGoalList(
      ref,
      snapshot,
      { ...snapshot, version: 2 },
      film,
      series,
    ).state,
  ).toBe("unavailable");
  expect(
    projectMixedQualityGoalList(
      ref,
      { ...snapshot, films: [] },
      { ...snapshot, films: [] },
      film,
      series,
    ).state,
  ).toBe("mixed-kind");
  expect(
    projectMixedQualityGoalList(ref, snapshot, snapshot, film, {
      ...series,
      reference: { ...series.reference, source: filmSource },
    }).state,
  ).toBe("unavailable");
  expect(
    projectMixedQualityGoalList(ref, snapshot, snapshot, film, {
      ...series,
      reference: { ...series.reference, series: [manifest[0]] },
    }).state,
  ).toBe("unavailable");
  expect(
    projectMixedQualityGoalList(ref, snapshot, snapshot, film, {
      ...series,
      targets: [],
      knownCount: 0,
    }).state,
  ).toBe("unavailable");
  expect(
    projectMixedQualityGoalList(
      ref,
      snapshot,
      snapshot,
      {
        ...film,
        targets: [
          {
            ...filmTargets[0],
            target: { kind: "film", movieId: 21, tmdbId: 402 },
          },
        ],
      },
      series,
    ).state,
  ).toBe("unavailable");
});
test("mixed projection refuses aggregate over 25 known native identities", () => {
  const largeSeries = {
    ...series,
    targets: Array.from({ length: 25 }, (_, i) => ({
      source: seriesSource,
      target: {
        kind: "episode",
        seriesId: 31,
        episodeId: i + 1,
        seasonNumber: 1,
        episodeNumber: i + 1,
      },
    })),
    knownCount: 25,
  };
  expect(
    projectMixedQualityGoalList(ref, snapshot, snapshot, film, largeSeries)
      .state,
  ).toBe("limit");
});

test("mixed observation requires independent authorization and identical full list snapshots on both sources", async () => {
  const reads: string[] = [];
  const previews: string[] = [];
  const revision = (source: string) =>
    source === filmSource ? "a".repeat(64) : "b".repeat(64);
  const ports = {
    read: async (source: string, id: string) => {
      expect(id).toBe(listId);
      reads.push(source);
      return { snapshot, revision: revision(source) };
    },
    preview: async (
      q: Parameters<
        Parameters<typeof observeMixedQualityGoalList>[1]["preview"]
      >[0],
      rev: string,
      read: Parameters<
        Parameters<typeof observeMixedQualityGoalList>[1]["preview"]
      >[2],
    ) => {
      previews.push(q.source);
      expect(rev).toBe(revision(q.source));
      expect(await read()).toMatchObject({
        state: "observed",
        ids: q.source === filmSource ? [401] : [401, 402],
      });
      return q.source === filmSource ? film : series;
    },
    canContinue: async () => true,
  };
  expect(await observeMixedQualityGoalList(ref, ports)).toMatchObject({
    state: "observed",
    knownCount: 2,
    revisions: { film: revision(filmSource), series: revision(seriesSource) },
  });
  expect(previews).toEqual([filmSource, seriesSource]);
  expect(reads).toEqual([
    filmSource,
    seriesSource,
    filmSource,
    seriesSource,
    filmSource,
    seriesSource,
  ]);
  previews.length = 0;
  expect(
    (
      await observeMixedQualityGoalList(ref, {
        ...ports,
        read: async (source) =>
          source === seriesSource
            ? null
            : { snapshot, revision: revision(source) },
      })
    ).state,
  ).toBe("unavailable");
  expect(previews).toEqual([]);
  expect(
    (
      await observeMixedQualityGoalList(ref, {
        ...ports,
        read: async (source) => ({
          snapshot:
            source === seriesSource ? { ...snapshot, series: [401] } : snapshot,
          revision: revision(source),
        }),
      })
    ).state,
  ).toBe("unavailable");
  expect(previews).toEqual([]);
  expect(
    (
      await observeMixedQualityGoalList(ref, ports, {
        films: [401],
        series: [401],
      })
    ).state,
  ).toBe("changed");
  expect(previews).toEqual([]);
  let n = 0;
  expect(
    (
      await observeMixedQualityGoalList(ref, {
        ...ports,
        read: async (source) => ({
          snapshot,
          revision: ++n === 6 ? "c".repeat(64) : revision(source),
        }),
      })
    ).state,
  ).toBe("unavailable");
});

test("observed native empty or excessive mixed membership suspends an existing goal, an unavailable source does not", async () => {
  const expected = { films: [401], series: [401, 402] };
  const revision = (source: string) =>
    source === filmSource ? "a".repeat(64) : "b".repeat(64);
  const confirmed = { ...ref, series: manifest };
  const ports = {
    read: async (source: string) => ({ snapshot, revision: revision(source) }),
    canContinue: async () => true,
    preview: async (
      q: Parameters<
        Parameters<typeof observeMixedQualityGoalList>[1]["preview"]
      >[0],
    ) =>
      q.source === filmSource
        ? film
        : { state: "empty", reference: series.reference },
  };
  expect(
    (await observeMixedQualityGoalList(confirmed, ports, expected)).state,
  ).toBe("changed");
  const unavailable = {
    ...ports,
    preview: async (
      q: Parameters<
        Parameters<typeof observeMixedQualityGoalList>[1]["preview"]
      >[0],
    ) =>
      q.source === filmSource
        ? film
        : { state: "unavailable", reference: series.reference },
  };
  expect(
    (await observeMixedQualityGoalList(confirmed, unavailable, expected)).state,
  ).toBe("unavailable");
  const limit = {
    ...ports,
    preview: async (
      q: Parameters<
        Parameters<typeof observeMixedQualityGoalList>[1]["preview"]
      >[0],
    ) =>
      q.source === filmSource
        ? film
        : { state: "limit", reference: series.reference },
  };
  expect(
    (await observeMixedQualityGoalList(confirmed, limit, expected)).state,
  ).toBe("changed");
  const hugeSeries = {
    ...series,
    targets: Array.from({ length: 25 }, (_, i) => ({
      source: seriesSource,
      target: {
        kind: "episode",
        seriesId: 31,
        episodeId: i + 1,
        seasonNumber: 1,
        episodeNumber: i + 1,
      },
    })),
    knownCount: 25,
  };
  expect(
    (
      await observeMixedQualityGoalList(
        confirmed,
        {
          ...ports,
          preview: async (q) => (q.source === filmSource ? film : hugeSeries),
        },
        expected,
      )
    ).state,
  ).toBe("changed");
});
