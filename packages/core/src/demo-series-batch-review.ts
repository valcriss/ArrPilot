import type { DemoSeriesSelection } from "./demo-series-seasons.js";
import {
  readDemoSeriesSettings,
  type DemoSeriesSettingsChoice,
  type DemoSeriesSettingsPreview,
} from "./demo-series-settings.js";

export const demoSeriesBatchReviewPath =
  "/api/v1/demo/library/series-batch-review";
export const maxDemoSeriesReviewBatch = 20;
export type DemoSeriesBatchItem = DemoSeriesSelection &
  DemoSeriesSettingsChoice & { reviewSeasons: readonly number[] };
export type DemoSeriesBatchRow =
  | { index: number; state: "reviewed"; preview: DemoSeriesSettingsPreview }
  | { index: number; state: "unavailable" };
export type DemoSeriesBatchReview = {
  capability: "not-verified";
  rows: DemoSeriesBatchRow[];
};

export function validDemoSeriesReviewBatch(
  items: readonly Pick<DemoSeriesSelection, "source" | "seriesId">[],
) {
  return (
    items.length > 0 &&
    items.length <= maxDemoSeriesReviewBatch &&
    new Set(
      items.map(({ source, seriesId }) => JSON.stringify([source, seriesId])),
    ).size === items.length
  );
}

export function readDemoSeriesBatchReview(
  value: unknown,
  items: readonly DemoSeriesBatchItem[],
): DemoSeriesBatchReview | null {
  if (
    !validDemoSeriesReviewBatch(items) ||
    typeof value !== "object" ||
    value === null ||
    !("capability" in value) ||
    value.capability !== "not-verified" ||
    !("rows" in value) ||
    !Array.isArray(value.rows) ||
    value.rows.length !== items.length
  )
    return null;
  const rows: DemoSeriesBatchRow[] = [];
  for (const [index, item] of items.entries()) {
    const row: unknown = value.rows[index];
    if (
      typeof row !== "object" ||
      row === null ||
      !("index" in row) ||
      row.index !== index ||
      !("state" in row)
    )
      return null;
    if (row.state === "unavailable") {
      if (Object.keys(row).length !== 2) return null;
      rows.push({ index, state: "unavailable" });
    } else {
      if (
        row.state !== "reviewed" ||
        !("preview" in row) ||
        Object.keys(row).length !== 3
      )
        return null;
      const preview = readDemoSeriesSettings(row.preview, item.source, item);
      if (preview?.review === undefined) return null;
      rows.push({ index, state: "reviewed", preview });
    }
  }
  return { capability: "not-verified", rows };
}
