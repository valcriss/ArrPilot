import assert from "node:assert/strict";
import { test } from "node:test";
import { nativeLibraryPlan } from "./native-library-load-plan.mjs";

test("keeps the existing native smoke distinct from the fixed V1 seed", () => {
  assert.deepEqual(nativeLibraryPlan("smoke", "radarr"), {
    titles: 512,
    episodes: 0,
  });
  assert.deepEqual(nativeLibraryPlan("smoke", "sonarr"), {
    titles: 512,
    episodes: 2,
    episodesPerSeries: null,
  });
  const series = nativeLibraryPlan("v1-load", "sonarr");
  assert.equal(series.episodes, series.titles * series.episodesPerSeries);
  assert.equal(series.episodes, 50_000);
  assert.equal(nativeLibraryPlan("v1-load", "radarr").titles, 10_000);
  for (const profile of ["", "constructor", "999999"]) {
    assert.throws(() => nativeLibraryPlan(profile, "radarr"), TypeError);
  }
  assert.throws(() => nativeLibraryPlan("v1-load", "external"), TypeError);
});
