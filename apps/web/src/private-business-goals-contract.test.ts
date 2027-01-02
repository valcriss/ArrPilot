import { expect, test } from "vitest";
import {
  parseGoal,
  parseGoalList,
  parseGoalCreated,
  parseGoalManage,
  parseGoalVisible,
  parseGoalSchedule,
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
