import { expect, test, vi } from "vitest";
import {
  previewDemoSeriesSettings,
  type DemoLibraryResult,
  type DemoSeriesSelection,
  type DemoSeriesSettingsChoice,
} from "@arrpilot/core";
import {
  maxDemoSeriesReviewBatch,
  reviewDemoSeriesBatch,
  validDemoSeriesReviewBatch,
} from "./demo-series-batch-review.js";
import {
  demoSeriesBatchReviewInput,
  demoSeriesBatchReviewOutput,
} from "../http/demo-series-seasons-schema.js";

const east = {
  source: "sonarr-east",
  seriesId: 21,
  title: "L’Est",
  year: 2023,
};
const west = { ...east, source: "sonarr-west", title: "L’Ouest" };
const third = { ...east, seriesId: 55, title: "Autre série" };
const reviewers = [east, west, third];
const items = reviewers.map((series) => ({ ...series, reviewSeasons: [1] }));
const catalogue: DemoLibraryResult = {
  sources: [
    {
      id: east.source,
      kind: "sonarr",
      status: "available",
      library: {
        series: [east, third].map(({ seriesId, title, year }) => ({
          id: seriesId,
          title,
          year,
          monitored: false,
        })),
      },
    },
    {
      id: west.source,
      kind: "sonarr",
      status: "available",
      library: {
        series: [
          {
            id: west.seriesId,
            title: west.title,
            year: west.year,
            monitored: true,
          },
        ],
      },
    },
  ],
};

function settings(
  selection: DemoSeriesSelection,
  choice: DemoSeriesSettingsChoice,
) {
  return previewDemoSeriesSettings(
    selection.source,
    {
      source: selection.source,
      profiles: [{ id: 11, label: "HD" }],
      folders: [{ id: 31, label: "/demo" }],
    },
    choice,
    { observation: "observed", seasons: [1, 2] },
  );
}

test("reviews sequentially and preserves separate results for equal IDs across sources", async () => {
  let active = 0;
  const read = vi.fn(
    async (
      selection: DemoSeriesSelection,
      choice: DemoSeriesSettingsChoice,
    ) => {
      expect(++active).toBe(1);
      await Promise.resolve();
      active--;
      if (selection.seriesId === third.seriesId)
        throw Error("Details must stay private");
      return settings(selection, choice);
    },
  );
  const visibility = vi.fn(async () => catalogue);
  const completed = items.map((item) => ({
    ...item,
    seriesType: "anime" as const,
    profileId: 11,
    folderId: 31,
    // Invalid choice on the second row isn't an error for its neighbors.
    reviewSeasons: item.source === west.source ? [9] : [1],
  }));
  const result = await reviewDemoSeriesBatch(completed, read, visibility);
  expect(read.mock.calls.map(([selection]) => selection)).toEqual(reviewers);
  expect(visibility.mock.invocationCallOrder[0]).toBeGreaterThan(
    read.mock.invocationCallOrder[2]!,
  );
  expect(result).toMatchObject({
    capability: "not-verified",
    rows: [
      {
        index: 0,
        state: "reviewed",
        preview: {
          source: east.source,
          review: { state: "consultative", seasons: [1] },
        },
      },
      {
        index: 1,
        state: "reviewed",
        preview: {
          source: west.source,
          review: { state: "not-observed", seasons: null },
        },
      },
      { index: 2, state: "unavailable" },
    ],
  });
  expect(result?.rows[2]).toEqual({ index: 2, state: "unavailable" });
  expect(JSON.stringify(result)).not.toContain("Details must stay private");
  expect(demoSeriesBatchReviewOutput.safeParse(result).success).toBe(true);
});

test("final rights check removes earlier reviews, and errors reveal no extra fields", async () => {
  const clean = vi.fn(
    async (selection: DemoSeriesSelection, choice: DemoSeriesSettingsChoice) =>
      settings(selection, choice),
  );
  const onlyWest = { sources: catalogue.sources.slice(1) };
  const reviewed = await reviewDemoSeriesBatch(
    items,
    clean,
    async () => onlyWest,
  );
  expect(reviewed?.rows[0]).toEqual({ index: 0, state: "unavailable" });
  expect(reviewed?.rows[1]).toMatchObject({ index: 1, state: "reviewed" });
  expect(reviewed?.rows[2]).toEqual({ index: 2, state: "unavailable" });
  const offline = await reviewDemoSeriesBatch(items, clean, async () => {
    throw Error("private");
  });
  expect(offline?.rows).toEqual(
    items.map((_, index) => ({ index, state: "unavailable" })),
  );
  const unknown = await reviewDemoSeriesBatch(
    [items[0]!],
    async () => null,
    () => catalogue,
  );
  expect(unknown?.rows[0]).toEqual({ index: 0, state: "unavailable" });
  const fabricated = await reviewDemoSeriesBatch(
    [items[0]!],
    async (_selection, choice) => settings(west, choice),
    () => catalogue,
  );
  expect(fabricated?.rows[0]).toEqual({ index: 0, state: "unavailable" });
});

test("bounds and duplicate copies are refused before any resolution", async () => {
  const read = vi.fn();
  const scope = vi.fn();
  const duplicate = [items[0]!, { ...items[0]!, title: "Alternate alias" }];
  const maximum = Array.from(
    { length: maxDemoSeriesReviewBatch },
    (_, index) => ({
      ...items[0]!,
      seriesId: index + 1,
    }),
  );
  const tooMany = [...maximum, { ...items[0]!, seriesId: 123 }];
  expect(validDemoSeriesReviewBatch(maximum)).toBe(true);
  expect(demoSeriesBatchReviewInput.safeParse({ items: maximum }).success).toBe(
    true,
  );
  for (const invalid of [[], duplicate, tooMany]) {
    expect(await reviewDemoSeriesBatch(invalid, read, scope)).toBeNull();
    expect(
      demoSeriesBatchReviewInput.safeParse({ items: invalid }).success,
    ).toBe(false);
  }
  expect(demoSeriesBatchReviewInput.safeParse({ items: [east] }).success).toBe(
    false,
  );
  expect(
    demoSeriesBatchReviewInput.safeParse({
      items: [{ ...items[0], apply: true }],
    }).success,
  ).toBe(false);
  expect(read).not.toHaveBeenCalled();
  expect(scope).not.toHaveBeenCalled();
});
