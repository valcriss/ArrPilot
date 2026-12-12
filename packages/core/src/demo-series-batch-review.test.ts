import { expect, test } from "vitest";
import { readDemoSeriesBatchReview } from "./demo-series-batch-review.js";
import { previewDemoSeriesSettings } from "./demo-series-settings.js";

const east = {
  source: "sonarr-east",
  seriesId: 21,
  title: "Test",
  year: 2023,
  reviewSeasons: [1],
};
const west = { ...east, source: "sonarr-west" };
const preview = previewDemoSeriesSettings(east.source, null, east, {
  observation: "observed",
  seasons: [1],
});
const found = { index: 0, state: "reviewed", preview };
const hidden = { index: 1, state: "unavailable" };
const valid = { capability: "not-verified", rows: [found, hidden] };

test("read reviews only in exact input order, masking unavailable rows and checking provenance", () => {
  expect(readDemoSeriesBatchReview(valid, [east, west])).toEqual(valid);
  expect(readDemoSeriesBatchReview(valid, [west, east])).toBeNull();
  expect(readDemoSeriesBatchReview(valid, [east, east])).toBeNull();
  for (const raw of [
    null,
    "unavailable",
    {},
    { ...valid, capability: "verified" },
    { capability: "not-verified" },
    { ...valid, rows: null },
    { ...valid, rows: [found] },
    { ...valid, rows: [hidden, found] },
    { ...valid, rows: [null, hidden] },
    { ...valid, rows: [0, hidden] },
    { ...valid, rows: [{ state: "reviewed", preview }, hidden] },
    { ...valid, rows: [{ index: 0 }, hidden] },
    { ...valid, rows: [{ ...found, state: "applied" }, hidden] },
    { ...valid, rows: [{ index: 0, state: "reviewed" }, hidden] },
    { ...valid, rows: [{ ...found, token: "unexpected" }, hidden] },
    {
      ...valid,
      rows: [{ ...found, preview: { ...preview, review: undefined } }, hidden],
    },
    { ...valid, rows: [found, { ...hidden, preview }] },
  ])
    expect(readDemoSeriesBatchReview(raw, [east, west])).toBeNull();
});
