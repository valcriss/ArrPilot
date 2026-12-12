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

test("the review keeps future, monitoring and search intentions explicit", () => {
  const request = {
    ...complete,
    future: "exclude",
    monitor: "scope",
    search: "later",
  } as const;
  const result = previewDemoSeriesSettings(
    source,
    catalogue,
    request,
    snapshot,
  );
  expect(result.review).toMatchObject({
    state: "consultative",
    seasons: [1, 2],
    missing: [],
    futurePreview: { intent: "exclude", state: "unverified" },
    intentPreview: {
      monitor: "scope",
      search: "later",
      state: "consultative",
      capability: "not-verified",
    },
  });
  expect(readDemoSeriesSettings(result, source, request)).toEqual(result);
  expect(readDemoSeriesSettings(result, source, complete)).toBeNull();
  const review = result.review!;
  for (const futurePreview of [
    undefined,
    null,
    "exclude",
    {},
    { intent: "include", state: "unverified" },
    { intent: "exclude" },
    { intent: "exclude", state: "verified" },
  ]) {
    expect(
      readDemoSeriesSettings(
        { ...result, review: { ...review, futurePreview } },
        source,
        request,
      ),
    ).toBeNull();
  }
  expect(
    readDemoSeriesSettings(
      {
        ...result,
        review: {
          ...review,
          intentPreview: { ...review.intentPreview, search: "now" },
        },
      },
      source,
      request,
    ),
  ).toBeNull();
  expect(
    previewDemoSeriesSettings(
      source,
      catalogue,
      { ...complete, search: "later" },
      snapshot,
    ).review,
  ).toMatchObject({ state: "needs-input", missing: ["future", "monitor"] });
  expect(
    previewDemoSeriesSettings(
      source,
      catalogue,
      { ...complete, future: "include", monitor: "scope" },
      snapshot,
    ).review,
  ).toMatchObject({ state: "needs-input", missing: ["search"] });
});

test("future-only never supplies observed seasons or starts a search", () => {
  const request = {
    ...complete,
    future: "only",
    monitor: "scope",
    search: "later",
  } as const;
  const conflicting = previewDemoSeriesSettings(
    source,
    catalogue,
    request,
    snapshot,
  );
  expect(conflicting.review).toMatchObject({
    state: "conflict",
    seasons: null,
    futurePreview: { intent: "only", state: "conflict" },
    intentPreview: { state: "conflict" },
  });
  const futureOnly = { ...request, reviewSeasons: [] };
  const withoutScope = previewDemoSeriesSettings(
    source,
    catalogue,
    futureOnly,
    snapshot,
  );
  expect(withoutScope.review).toMatchObject({
    state: "needs-input",
    missing: [],
    seasons: null,
    futurePreview: { intent: "only", state: "unverified" },
    intentPreview: { state: "needs-scope" },
  });
  expect(readDemoSeriesSettings(withoutScope, source, futureOnly)).toEqual(
    withoutScope,
  );
  expect(
    previewDemoSeriesSettings(
      source,
      catalogue,
      { ...futureOnly, search: "none" },
      snapshot,
    ).review,
  ).toMatchObject({
    state: "consultative",
    capability: "not-verified",
    seasons: null,
  });
  expect(
    previewDemoSeriesSettings(
      source,
      catalogue,
      { ...request, future: "exclude", monitor: "none" },
      snapshot,
    ).review,
  ).toMatchObject({ state: "conflict", intentPreview: { state: "conflict" } });
});
