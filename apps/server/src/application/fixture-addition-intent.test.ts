import { expect, test } from "vitest";
import { assessFixtureAdditionIntent } from "./fixture-addition-intent.js";

const known = { observation: "observed" as const, seasons: [0, 1, 3, 5] };
const unseen = { observation: "unavailable" as const, seasons: null };

test("separates Radarr monitoring modes without triggering a search", () => {
  expect(
    assessFixtureAdditionIntent(
      { kind: "radarr", mode: "manual-later" },
      unseen,
    ),
  ).toMatchObject({
    state: "described",
    intent: { mode: "manual-later", monitored: true, initialSearch: false },
  });
  expect(
    assessFixtureAdditionIntent(
      { kind: "radarr", mode: "unmonitored", futureSeasons: true },
      unseen,
    ),
  ).toBeNull();
});

test("resolves explicit Sonarr season selection without assuming missing seasons or specials", () => {
  const request = {
    kind: "sonarr",
    mode: "monitor-only",
    seasons: { mode: "latest", count: 2, includeSpecials: false },
    futureSeasons: true,
  };
  expect(assessFixtureAdditionIntent(request, known)).toMatchObject({
    state: "described",
    numbers: [3, 5],
    futureSeasons: true,
  });
  expect(assessFixtureAdditionIntent(request, unseen)).toMatchObject({
    state: "scope-unresolved",
    reason: "unavailable",
  });
  expect(
    assessFixtureAdditionIntent(
      { ...request, seasons: { mode: "exact", numbers: [2] } },
      known,
    ),
  ).toMatchObject({ state: "scope-unresolved", reason: "unknown-season" });
});

test("refuses initial search for future-only scope and monitoring while unmonitored", () => {
  const request = {
    kind: "sonarr",
    mode: "monitor-only",
    seasons: null,
    futureSeasons: true,
  };
  expect(assessFixtureAdditionIntent(request, unseen)).toMatchObject({
    state: "described",
    numbers: [],
    futureSeasons: true,
  });
  expect(
    assessFixtureAdditionIntent(
      { ...request, mode: "monitor-and-search" },
      known,
    ),
  ).toMatchObject({ state: "scope-required" });
  expect(
    assessFixtureAdditionIntent({ ...request, mode: "unmonitored" }, known),
  ).toMatchObject({ state: "incompatible" });
  expect(
    assessFixtureAdditionIntent(
      { ...request, mode: "unmonitored", futureSeasons: false },
      known,
    ),
  ).toMatchObject({ state: "described", numbers: [], futureSeasons: false });
});
