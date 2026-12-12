import {
  exactDemoSeriesStatus,
  readDemoSeriesSettings,
  type DemoLibraryResult,
  type DemoSeriesSelection,
  type DemoSeriesSettingsChoice,
  type DemoSeriesSettingsPreview,
} from "@arrpilot/core";

export const maxDemoSeriesReviewBatch = 20;
type DemoSeriesBatchItem = DemoSeriesSelection &
  DemoSeriesSettingsChoice & {
    reviewSeasons: readonly number[];
  };
type BatchRow =
  | { index: number; state: "reviewed"; preview: DemoSeriesSettingsPreview }
  | { index: number; state: "unavailable" };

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

async function readOrUnavailable<T>(read: () => T | null | Promise<T | null>) {
  try {
    return await read();
  } catch {
    return null;
  }
}

/** Local, already-observed demo copies only. Callers must bind both readers to
 * the same verified subject. No change, execution token or confirmation. */
export async function reviewDemoSeriesBatch(
  items: readonly DemoSeriesBatchItem[],
  readReview: (
    selection: DemoSeriesSelection,
    choice: DemoSeriesSettingsChoice,
  ) => Promise<DemoSeriesSettingsPreview | null>,
  readLibrary: () =>
    DemoLibraryResult | null | Promise<DemoLibraryResult | null>,
) {
  if (!validDemoSeriesReviewBatch(items)) return null;
  const reviewed: {
    selection: DemoSeriesSelection;
    preview: DemoSeriesSettingsPreview | null;
  }[] = [];
  // Each underlying preview takes the local read lease. Never overlap them.
  for (const { source, seriesId, title, year, ...choice } of items) {
    const selection = { source, seriesId, title, year };
    const raw = await readOrUnavailable(() => readReview(selection, choice));
    const preview = readDemoSeriesSettings(raw, source, choice);
    reviewed.push({
      selection,
      preview: preview?.review === undefined ? null : preview,
    });
  }
  // An earlier item may have become hidden while a later one was read.
  const finalLibrary = await readOrUnavailable(readLibrary);
  const rows: BatchRow[] = reviewed.map(({ selection, preview }, index) =>
    preview !== null &&
    finalLibrary !== null &&
    exactDemoSeriesStatus(finalLibrary, selection) === "available"
      ? { index, state: "reviewed", preview }
      : { index, state: "unavailable" },
  );
  return { capability: "not-verified" as const, rows };
}
