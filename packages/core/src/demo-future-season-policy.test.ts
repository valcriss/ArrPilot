import { expect, test } from "vitest";
import {
  previewDemoSeriesScope,
  readDemoSeriesScope,
} from "./demo-future-season-policy.js";
import type { DemoSeriesSeasons } from "./demo-series-seasons.js";

const snapshot: DemoSeriesSeasons = {
  observation: "observed",
  seasons: [0, 1, 2],
};
const exact = { mode: "exact", numbers: [1] } as const;

test("future intent is independent from observed seasons and is never inferred", () => {
  expect(previewDemoSeriesScope(snapshot, {})).toEqual(snapshot);
  const excluded = {
    ...snapshot,
    preview: { state: "resolved", numbers: [1] },
    futurePreview: { intent: "exclude", state: "unverified" },
  };
  expect(
    previewDemoSeriesScope(snapshot, { choice: exact, future: "exclude" }),
  ).toEqual(excluded);
  expect(
    readDemoSeriesScope(excluded, { choice: exact, future: "exclude" }),
  ).toEqual({
    snapshot,
    preview: excluded.preview,
    futurePreview: excluded.futurePreview,
  });
  expect(previewDemoSeriesScope(snapshot, { future: "only" })).toEqual({
    ...snapshot,
    futurePreview: { intent: "only", state: "unverified" },
  });
  expect(
    previewDemoSeriesScope(snapshot, { choice: exact, future: "only" }),
  ).toEqual({
    ...snapshot,
    futurePreview: { intent: "only", state: "conflict" },
  });
});

test("rejects broader wire replies; unavailable is not a verified capability or empty existing catalogue", () => {
  const unknown: DemoSeriesSeasons = {
    observation: "unavailable",
    seasons: null,
  };
  expect(previewDemoSeriesScope(unknown, { future: "include" })).toEqual({
    ...unknown,
    futurePreview: { intent: "include", state: "unavailable" },
  });
  const result = previewDemoSeriesScope(snapshot, { future: "only" });
  expect(readDemoSeriesScope(result, {})).toBeNull();
  expect(readDemoSeriesScope(result, { future: "exclude" })).toBeNull();
  expect(
    readDemoSeriesScope(
      { ...result, preview: { state: "resolved", numbers: [1, 2] } },
      { future: "only" },
    ),
  ).toBeNull();
  expect(
    readDemoSeriesScope(
      { ...snapshot, futurePreview: { intent: "only", state: "verified" } },
      { future: "only" },
    ),
  ).toBeNull();
  expect(readDemoSeriesScope(result, { future: "only" })).toEqual({
    snapshot,
    preview: undefined,
    futurePreview: { intent: "only", state: "unverified" },
  });
});
