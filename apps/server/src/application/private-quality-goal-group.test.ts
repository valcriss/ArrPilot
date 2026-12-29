import { describe, expect, it } from "vitest";
import {
  projectQualityGoalGroup,
  sameQualityGoalGroupTargets,
} from "./private-quality-goal-group.js";
const source = "arr-00000000-0000-0000-0000-000000000001";
const reference = { kind: "radarr-instance", source } as const;
const entry = (n: number) => ({
  source,
  target: { kind: "film" as const, movieId: n, tmdbId: n + 100 },
});
describe("quality goal group membership", () => {
  it("binds exact native and canonical identities independent of order", () => {
    expect(
      sameQualityGoalGroupTargets([entry(1), entry(2)], [entry(2), entry(1)]),
    ).toBe(true);
    expect(
      sameQualityGoalGroupTargets(
        [entry(1)],
        [{ ...entry(1), target: { ...entry(1).target, tmdbId: 900 } }],
      ),
    ).toBe(false);
    expect(
      projectQualityGoalGroup(reference, [entry(1), entry(2)]),
    ).toMatchObject({ state: "observed", knownCount: 2 });
  });
  it("refuses partial, duplicate, foreign, oversized, or unidentifiable observations", () => {
    expect(projectQualityGoalGroup(reference, []).state).toBe("empty");
    expect(
      projectQualityGoalGroup(reference, [
        entry(1),
        { ...entry(2), target: { ...entry(2).target, movieId: 1 } },
      ]).state,
    ).toBe("unavailable");
    expect(
      projectQualityGoalGroup(reference, [
        entry(1),
        { ...entry(2), target: { ...entry(2).target, tmdbId: 101 } },
      ]).state,
    ).toBe("unavailable");
    expect(projectQualityGoalGroup(reference, [entry(1), entry(1)]).state).toBe(
      "unavailable",
    );
    expect(
      projectQualityGoalGroup(reference, [
        { ...entry(1), source: "arr-00000000-0000-0000-0000-000000000002" },
      ]).state,
    ).toBe("unavailable");
    expect(
      projectQualityGoalGroup(
        reference,
        Array.from({ length: 26 }, (_, i) => entry(i + 1)),
      ).state,
    ).toBe("limit");
    expect(
      projectQualityGoalGroup(reference, [
        { ...entry(1), target: { ...entry(1).target, tmdbId: null } },
      ]).state,
    ).toBe("unavailable");
  });
});
