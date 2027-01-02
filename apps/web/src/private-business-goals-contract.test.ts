import { expect, test } from "vitest";
import {
  parseGoal,
  parseGoalList,
  parseGoalCreated,
  parseGoalManage,
  parseGoalVisible,
  parseGoalSchedule,
  parseSeriesGoal,
  parseSeriesGoalPreview,
  parseSeriesGoalList,
  parseSeriesGoalVisible,
  parseNamedFilmPreview,
  parseNamedFilmCollections,
} from "./private-business-goals-contract";
const source = "arr-11111111-1111-4111-8111-111111111111",
  id = "44444444-4444-4444-8444-444444444444";
const goal = {
  id,
  status: "active",
  canEdit: true,
  version: 1,
  criterion: "configured-quality-cutoff",
  dueOn: null,
  createdAt: "2027-01-01T10:00:00.000Z",
  updatedAt: "2027-01-01T10:00:00.000Z",
  targets: [{ source, target: { kind: "film", movieId: 7, tmdbId: 42000 } }],
  progress: null,
  recommendation: "evaluate",
  basis: "exact-selected-targets-native-declarations",
  diskEvidence: "not-checked",
  actionability: "not-established",
};
test("single exact film goal rejects scope widening, malformed progress and invented recommendation", () => {
  expect(parseGoal(goal, source)).toMatchObject({ id, targets: goal.targets });
  for (const g of [
    { ...goal, group: {} },
    { ...goal, targets: [...goal.targets, ...goal.targets] },
    { ...goal, targets: [{ ...goal.targets[0], source: "foreign" }] },
    { ...goal, recommendation: "observed-met" },
    { ...goal, dueOn: "2027-02-31" },
    {
      ...goal,
      progress: {
        evaluatedAt: goal.createdAt,
        total: 1,
        met: 1,
        notMet: 1,
        unknown: 0,
        profileChanged: 0,
      },
    },
  ])
    expect(parseGoal(g, source)).toBeNull();
  const met = {
    ...goal,
    progress: {
      evaluatedAt: goal.createdAt,
      total: 1,
      met: 1,
      notMet: 0,
      unknown: 0,
      profileChanged: 0,
    },
    recommendation: "observed-met",
  };
  expect(parseGoal(met, source)).toMatchObject({ progress: { met: 1 } });
});
test("exact receipt IDs, revision and list pagination", () => {
  const wrap = (result: unknown) => ({ state: "quality-goal", result });
  expect(
    parseGoalCreated(wrap({ state: "created", goalId: id, version: 1 })),
  ).toBe(id);
  expect(
    parseGoalCreated(wrap({ state: "created", goalId: id, version: 2 })),
  ).toBeNull();
  expect(
    parseGoalVisible(wrap({ state: "visible", goal }), source, id, 1)?.id,
  ).toBe(id);
  expect(
    parseGoalVisible(wrap({ state: "visible", goal }), source, id, 2),
  ).toBeNull();
  expect(
    parseGoalManage(wrap({ state: "updated", id, version: 2 }), id, 1, "pause"),
  ).toBe(true);
  expect(
    parseGoalManage(
      wrap({ state: "deleted", id, version: 1 }),
      id,
      1,
      "delete",
    ),
  ).toBe(true);
  expect(
    parseGoalList(
      wrap({
        state: "listed",
        page: 1,
        total: 1,
        canEdit: true,
        goals: [goal],
      }),
      source,
      1,
    )?.total,
  ).toBe(1);
  expect(
    parseGoalList(
      wrap({
        state: "listed",
        page: 1,
        total: 2,
        canEdit: true,
        goals: [goal],
      }),
      source,
      1,
    ),
  ).toBeNull();
});

test("goal schedule view is exact and not a native search proposal", () => {
  const goalId = "00000000-0000-4000-8000-000000000001";
  const result = {
    state: "schedule",
    goalId,
    runnerAvailable: true,
    schedule: {
      version: 2,
      definitionVersion: 1,
      intervalDays: 7,
      status: "enabled",
      reason: "configured",
      nextDueAtMs: 1800000000000,
    },
  };
  const raw = { state: "quality-goal", result };
  expect(parseGoalSchedule(raw, goalId, "schedule", 1)).toMatchObject({
    runnerAvailable: true,
    schedule: { intervalDays: 7 },
  });
  expect(parseGoalSchedule(raw, "foreign", "schedule", 1)).toBeNull();
  expect(
    parseGoalSchedule(
      {
        ...raw,
        result: {
          ...result,
          schedule: { ...result.schedule, nextDueAtMs: null },
        },
      },
      goalId,
      "schedule",
      1,
    ),
  ).toBeNull();
  expect(
    parseGoalSchedule(
      {
        ...raw,
        result: {
          ...result,
          schedule: { ...result.schedule, definitionVersion: 2 },
        },
      },
      goalId,
      "schedule",
      1,
    ),
  ).toBeNull();
});

test("bounded explicit group parser rejects foreign groups and false progress totals", () => {
  const two = {
    ...goal,
    targets: [
      goal.targets[0],
      { source, target: { kind: "film", movieId: 88, tmdbId: 999 } },
    ],
  };
  expect(parseGoal(two, source)).toBeNull();
  expect(parseGoal(two, source, 10)?.targets).toHaveLength(2);
  expect(
    parseGoal(
      { ...two, targets: [two.targets[0], two.targets[0]] },
      source,
      10,
    ),
  ).toBeNull();
  expect(
    parseGoal(
      {
        ...two,
        progress: {
          evaluatedAt: goal.createdAt,
          total: 1,
          met: 1,
          notMet: 0,
          unknown: 0,
          profileChanged: 0,
        },
        recommendation: "observed-met",
      },
      source,
      10,
    ),
  ).toBeNull();
});

test("named series preview and goal require exact source, series identity and complete distinct positions", () => {
  const reference = {
    kind: "sonarr-series" as const,
    source,
    seriesId: 7,
    tvdbId: 42000,
  };
  const targets = [1, 2].map((n) => ({
    source,
    target: {
      kind: "episode",
      seriesId: 7,
      episodeId: 90 + n,
      seasonNumber: 1,
      episodeNumber: n,
    },
  }));
  const wrap = (result: unknown) => ({ state: "quality-goal", result });
  const preview = { state: "observed", reference, targets, knownCount: 2 };
  expect(parseSeriesGoalPreview(wrap(preview), reference)).toEqual({
    reference,
    targets,
  });
  for (const row of [
    { ...preview, knownCount: 3 },
    { ...preview, reference: { ...reference, tvdbId: 999 } },
    { ...preview, targets: [targets[0], targets[0]] },
    { ...preview, targets: [targets[0], { ...targets[1], source: "foreign" }] },
    {
      ...preview,
      targets: [
        targets[0],
        { ...targets[1], target: { ...targets[1]!.target, seriesId: 8 } },
      ],
    },
  ])
    expect(parseSeriesGoalPreview(wrap(row), reference)).toBeNull();
  const series = {
    ...goal,
    targets,
    group: {
      reference,
      state: "reviewed",
      checkedAtMs: Date.parse(goal.createdAt),
    },
  };
  expect(parseGoal(series, source, 10)).toBeNull();
  expect(parseSeriesGoal(series, source)).toMatchObject({ id, targets });
  expect(
    parseSeriesGoalVisible(
      wrap({ state: "visible", goal: series }),
      source,
      id,
      1,
    )?.id,
  ).toBe(id);
  expect(
    parseSeriesGoalList(
      wrap({
        state: "listed",
        page: 1,
        total: 1,
        canEdit: true,
        goals: [series],
      }),
      source,
      1,
    )?.total,
  ).toBe(1);
  expect(parseSeriesGoal(series, "foreign")).toBeNull();
  expect(
    parseSeriesGoal({ ...series, recommendation: "observed-met" }, source),
  ).toBeNull();
  expect(
    parseSeriesGoal(
      { ...series, group: { ...series.group, state: "review-required" } },
      source,
    ),
  ).toBeNull();
  expect(
    parseSeriesGoal(
      {
        ...series,
        group: { ...series.group, state: "review-required" },
        recommendation: "review-membership",
      },
      source,
    )?.recommendation,
  ).toBe("review-membership");
});

test("named Radarr film goal parser is opt-in and rejects changed identity or duplicate membership", () => {
  const reference = {
      kind: "radarr-collection" as const,
      source,
      collectionId: 7,
      tmdbId: 42000,
    },
    targets = [1, 2].map((n) => ({
      source,
      target: { kind: "film", movieId: n, tmdbId: n + 100 },
    }));
  const wrap = (result: unknown) => ({ state: "quality-goal", result });
  const preview = { state: "observed", reference, targets, knownCount: 2 };
  expect(parseNamedFilmPreview(wrap(preview), reference)).toEqual({
    reference,
    targets,
  });
  expect(
    parseNamedFilmPreview(
      wrap({ ...preview, reference: { ...reference, collectionId: 8 } }),
      reference,
    ),
  ).toBeNull();
  expect(
    parseNamedFilmPreview(
      wrap({ ...preview, targets: [targets[0], targets[0]] }),
      reference,
    ),
  ).toBeNull();
  const named = {
    ...goal,
    targets,
    group: {
      reference,
      state: "reviewed",
      checkedAtMs: Date.parse(goal.createdAt),
    },
  };
  expect(parseGoal(named, source, 10)).toBeNull();
  expect(parseGoal(named, source, 1, true)).toMatchObject({
    group: { reference },
    targets,
  });
  expect(
    parseGoal(
      { ...named, group: { ...named.group, state: "review-required" } },
      source,
      1,
      true,
    ),
  ).toBeNull();
  expect(
    parseGoal(
      {
        ...named,
        group: { ...named.group, state: "review-required" },
        recommendation: "review-membership",
      },
      source,
      1,
      true,
    ),
  ).toMatchObject({ recommendation: "review-membership" });
  const list = {
    state: "known",
    source,
    observedAtMs: 1,
    version: "7.0.3.10918",
    catalogueScope: "known-by-this-radarr",
    fileEvidence: "not-checked",
    collections: [
      {
        nativeId: 7,
        tmdbId: 42000,
        title: "Fixture collection",
        monitored: false,
        searchOnAdd: false,
        knownMemberCount: 2,
        registeredCount: 2,
        notRegisteredCount: 0,
        excludedCount: 0,
        metadataCompleteness: "not-established",
      },
    ],
  };
  expect(parseNamedFilmCollections(list, source)).toMatchObject([
    { nativeId: 7, tmdbId: 42000, knownMemberCount: 2 },
  ]);
  expect(
    parseNamedFilmCollections(
      { ...list, collections: [...list.collections, ...list.collections] },
      source,
    ),
  ).toBeNull();
});

test("aggregate series preview keeps exact complete manifest and distinct positions per series", () => {
  const request = { kind: "sonarr-instance" as const, source };
  const reference = {
    ...request,
    series: [
      { seriesId: 7, tvdbId: 42000 },
      { seriesId: 8, tvdbId: 42001 },
      { seriesId: 9, tvdbId: 42002 },
    ],
  };
  const targets = [7, 8].map((n) => ({
    source,
    target: {
      kind: "episode",
      seriesId: n,
      episodeId: n + 90,
      seasonNumber: 1,
      episodeNumber: 1,
    },
  }));
  const preview = { state: "observed", reference, targets, knownCount: 2 };
  const wrap = (result: unknown) => ({ state: "quality-goal", result });
  expect(parseSeriesGoalPreview(wrap(preview), request)).toEqual({
    reference,
    targets,
  });
  expect(
    parseSeriesGoalPreview(wrap(preview), {
      ...request,
      series: [reference.series[0]!],
    }),
  ).toBeNull();
  expect(
    parseSeriesGoalPreview(
      wrap({
        ...preview,
        reference: { ...reference, series: reference.series.slice().reverse() },
      }),
      request,
    ),
  ).toBeNull();
  expect(
    parseSeriesGoalPreview(
      wrap({
        ...preview,
        targets: [
          targets[0],
          { ...targets[1], target: { ...targets[1]!.target, seriesId: 99 } },
        ],
      }),
      request,
    ),
  ).toBeNull();
  const row = {
    ...goal,
    targets,
    group: {
      reference,
      state: "reviewed",
      checkedAtMs: Date.parse(goal.createdAt),
    },
  };
  expect(parseSeriesGoal(row, source)).toBeNull();
  expect(parseSeriesGoal(row, source, true)).toMatchObject({
    targets,
    group: { reference },
  });
});
