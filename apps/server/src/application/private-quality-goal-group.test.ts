import { describe, expect, it } from "vitest";
import {
  projectQualityGoalGroup,
  readOwnedFilmGoalList,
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

describe("bounded owned personal list", () => {
  const listId = "22222222-2222-4222-8222-222222222222";
  const page = (
    p: number,
    total: number,
    version = 1,
    owned = true,
    kind = "film",
  ) => ({
    state: "visible",
    list: { id: listId, owned, version, itemCount: total },
    page: p,
    total,
    nextPage: p * 20 < total ? p + 1 : null,
    items: Array.from(
      { length: Math.min(20, Math.max(0, total - (p - 1) * 20)) },
      (_, i) => ({
        kind,
        canonicalId: (p - 1) * 20 + i + 1,
        position: (p - 1) * 20 + i + 1,
      }),
    ),
  });
  it("uses two pages of the same owned list without titles, rejects sharing changes and partial sets", async () => {
    expect(
      await readOwnedFilmGoalList(async (p) => page(p, 25), listId),
    ).toMatchObject({
      state: "observed",
      ids: Array.from({ length: 25 }, (_, i) => i + 1),
      version: 1,
    });
    expect(
      await readOwnedFilmGoalList(async (p) => page(p, 26), listId),
    ).toEqual({ state: "limit" });
    expect(
      await readOwnedFilmGoalList(async (p) => page(p, 1, 1, false), listId),
    ).toEqual({ state: "missing" });
    expect(
      await readOwnedFilmGoalList(
        async (p) => page(p, 1, 1, true, "series"),
        listId,
      ),
    ).toEqual({ state: "mixed-kind" });
    expect(
      await readOwnedFilmGoalList(async (p) => page(p, 25, p), listId),
    ).toEqual({ state: "unavailable" });
    expect(
      await readOwnedFilmGoalList(
        async () => ({ state: "not-visible" }),
        listId,
      ),
    ).toEqual({ state: "missing" });
  });
});
