import { expect, test } from "vitest";
import {
  previewDemoSeriesSettings,
  readDemoSeriesSettings,
  type DemoSeriesSettingsChoice,
} from "./demo-series-settings.js";

const source = "sonarr-east";
const catalogue = {
  source,
  profiles: [{ id: 11, label: "HD" }],
  folders: [{ id: 31, label: "/demo/east" }],
};
const observed = { observation: "observed", seasons: [0, 1, 2] } as const;
const snapshot = { ...observed, seasons: [...observed.seasons] };
const complete = {
  reviewSeasons: [2, 1],
  seriesType: "anime",
  profileId: 11,
  folderId: 31,
} as const;

test("rehearsal validates exact observed choices and does not imply add capability", () => {
  const result = previewDemoSeriesSettings(
    source,
    catalogue,
    complete,
    snapshot,
  );
  expect(result.review).toEqual({
    observed: snapshot,
    seasons: [1, 2],
    missing: [],
    state: "consultative",
    capability: "not-verified",
  });
  expect(readDemoSeriesSettings(result, source, complete)).toEqual(result);
  expect(
    readDemoSeriesSettings(result, source, {
      ...complete,
      reviewSeasons: undefined,
    }),
  ).toBeNull();
  expect(
    readDemoSeriesSettings({ ...result, review: undefined }, source, complete),
  ).toBeNull();
  const review = result.review!;
  for (const invalid of [
    null,
    "ready",
    {},
    { ...review, observed: null },
    { ...review, observed: { ...snapshot, seasons: [2, 1, 0] } },
    { ...review, capability: "verified" },
    { ...review, state: "ready" },
    { ...review, seasons: [0, 1, 2] },
    { ...review, seasons: [1, 0] },
    { ...review, missing: ["profile"] },
    { ...review, missing: null },
    { ...review, seasons: undefined },
    { ...review, missing: undefined },
  ])
    expect(
      readDemoSeriesSettings({ ...result, review: invalid }, source, complete),
    ).toBeNull();
});

test("incomplete, unobserved, and unavailable reviews are distinct", () => {
  const allMissing = { reviewSeasons: [] };
  const blank = previewDemoSeriesSettings(
    source,
    catalogue,
    allMissing,
    snapshot,
  );
  expect(blank.review).toMatchObject({
    state: "needs-input",
    seasons: null,
    missing: ["seasons", "type", "profile", "folder"],
  });
  expect(readDemoSeriesSettings(blank, source, allMissing)).toEqual(blank);
  expect(
    readDemoSeriesSettings(
      { ...blank, review: { ...blank.review, seasons: [] } },
      source,
      allMissing,
    ),
  ).toBeNull();
  for (const choice of [
    { ...complete, reviewSeasons: [0, 3] },
    { ...complete, profileId: 12 },
    { ...complete, folderId: 99 },
  ] satisfies DemoSeriesSettingsChoice[])
    expect(
      previewDemoSeriesSettings(source, catalogue, choice, snapshot).review
        ?.state,
    ).toBe("not-observed");
  expect(
    previewDemoSeriesSettings(
      source,
      catalogue,
      { ...complete, reviewSeasons: [1, 3] },
      snapshot,
    ).review?.seasons,
  ).toBeNull();
  expect(
    previewDemoSeriesSettings(source, null, complete, snapshot).review?.state,
  ).toBe("unavailable");
  expect(
    previewDemoSeriesSettings(source, catalogue, complete).review?.state,
  ).toBe("unavailable");
  expect(
    previewDemoSeriesSettings(
      source,
      catalogue,
      { ...complete, reviewSeasons: [0] },
      snapshot,
    ).review?.seasons,
  ).toEqual([0]);
});
