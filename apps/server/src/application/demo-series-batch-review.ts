import {
  exactDemoSeriesStatus,
  readDemoSeriesSettings,
  validDemoSeriesReviewBatch,
  type DemoSeriesBatchItem,
  type DemoSeriesBatchReview,
  type DemoSeriesBatchRow,
  type DemoLibraryResult,
  type DemoSeriesSelection,
  type DemoSeriesSettingsChoice,
  type DemoSeriesSettingsPreview,
} from "@arrpilot/core";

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
): Promise<DemoSeriesBatchReview | null> {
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
  const rows: DemoSeriesBatchRow[] = reviewed.map(
    ({ selection, preview }, index) =>
      preview !== null &&
      finalLibrary !== null &&
      exactDemoSeriesStatus(finalLibrary, selection) === "available"
        ? { index, state: "reviewed", preview }
        : { index, state: "unavailable" },
  );
  return { capability: "not-verified" as const, rows };
}
