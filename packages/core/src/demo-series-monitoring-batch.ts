import {
  maxDemoEpisodeChoice,
  projectDemoSeriesEpisodes,
} from "./demo-series-episodes.js";
import { validDemoSeriesReviewBatch } from "./demo-series-batch-review.js";
import {
  observedMonitoringCopy,
  type DemoSeriesSelection,
  type DemoSeriesSnapshot,
} from "./demo-series-seasons.js";

export const demoSeriesMonitoringBatchPath =
  "/api/v1/demo/library/series-monitoring-batch-preview";

export type DemoSeriesMonitoringBatchItem = DemoSeriesSelection & {
  expectedMonitored: boolean;
};

export type DemoSeriesMonitoringBatchRequest = {
  items: readonly DemoSeriesMonitoringBatchItem[];
  targetMonitored: boolean;
};

export const demoMonitoringBatchVisibleStates = [
  "will-change",
  "unchanged",
  "conflict",
] as const;
export type DemoMonitoringBatchVisibleState =
  (typeof demoMonitoringBatchVisibleStates)[number];
type EpisodeCounts = {
  observed: number;
  configured: number;
  effectiveBefore: number;
  effectiveAfter: number | null;
};

export type DemoMonitoringBatchRow =
  | { index: number; state: "unavailable" }
  | {
      index: number;
      state: DemoMonitoringBatchVisibleState;
      observedMonitored: boolean;
      simulatedMonitored: boolean | null;
      episodeCounts: EpisodeCounts | null;
    };
export type DemoSeriesMonitoringBatchResult = {
  rows: DemoMonitoringBatchRow[];
};

function compare(
  index: number,
  expected: boolean,
  observed: boolean,
  target: boolean,
): Extract<DemoMonitoringBatchRow, { observedMonitored: boolean }> {
  if (expected !== observed)
    return {
      index,
      state: "conflict",
      observedMonitored: observed,
      simulatedMonitored: null,
      episodeCounts: null,
    };
  return {
    index,
    state: observed === target ? "unchanged" : "will-change",
    observedMonitored: observed,
    simulatedMonitored: target,
    episodeCounts: null,
  };
}

export function projectDemoSeriesMonitoringBatch(
  snapshot: DemoSeriesSnapshot,
  request: DemoSeriesMonitoringBatchRequest,
): DemoSeriesMonitoringBatchResult | null {
  if (!validDemoSeriesReviewBatch(request.items)) return null;
  return {
    rows: request.items.map((item, index) => {
      const copy = observedMonitoringCopy(snapshot, item);
      if (copy === null) return { index, state: "unavailable" };
      const row = compare(
        index,
        item.expectedMonitored,
        copy.media.monitored,
        request.targetMonitored,
      );
      const episodes = projectDemoSeriesEpisodes(snapshot, item);
      if (episodes?.observation === "empty")
        return { ...row, episodeCounts: counts(row, 0, 0) };
      const sample = episodes?.observations?.episodes;
      if (
        !sample ||
        !sample.every(({ monitored }) => typeof monitored === "boolean")
      )
        return row;
      return {
        ...row,
        episodeCounts: counts(
          row,
          sample.length,
          sample.filter(({ monitored }) => monitored).length,
        ),
      };
    }),
  };
}

function counts(
  row: Extract<DemoMonitoringBatchRow, { observedMonitored: boolean }>,
  observed: number,
  configured: number,
): EpisodeCounts {
  return {
    observed,
    configured,
    effectiveBefore: row.observedMonitored ? configured : 0,
    effectiveAfter:
      row.simulatedMonitored === null
        ? null
        : row.simulatedMonitored
          ? configured
          : 0,
  };
}

function readCounts(
  raw: unknown,
  row: Extract<DemoMonitoringBatchRow, { observedMonitored: boolean }>,
): EpisodeCounts | null {
  if (
    typeof raw !== "object" ||
    raw === null ||
    Object.keys(raw).length !== 4 ||
    !("observed" in raw) ||
    !("configured" in raw) ||
    !("effectiveBefore" in raw) ||
    !("effectiveAfter" in raw) ||
    typeof raw.observed !== "number" ||
    !Number.isInteger(raw.observed) ||
    raw.observed < 0 ||
    raw.observed > maxDemoEpisodeChoice ||
    typeof raw.configured !== "number" ||
    !Number.isInteger(raw.configured) ||
    raw.configured < 0 ||
    raw.configured > raw.observed
  )
    return null;
  const expected = counts(row, raw.observed, raw.configured);
  return raw.effectiveBefore === expected.effectiveBefore &&
    raw.effectiveAfter === expected.effectiveAfter
    ? expected
    : null;
}

export function readDemoSeriesMonitoringBatch(
  raw: unknown,
  request: DemoSeriesMonitoringBatchRequest,
): DemoSeriesMonitoringBatchResult | null {
  if (
    !validDemoSeriesReviewBatch(request.items) ||
    typeof raw !== "object" ||
    raw === null ||
    !("rows" in raw) ||
    !Array.isArray(raw.rows) ||
    raw.rows.length !== request.items.length
  )
    return null;
  const rows: DemoMonitoringBatchRow[] = [];
  for (const [index, item] of request.items.entries()) {
    const row: unknown = raw.rows[index];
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
      continue;
    }
    if (
      !("observedMonitored" in row) ||
      typeof row.observedMonitored !== "boolean" ||
      !("simulatedMonitored" in row) ||
      !("episodeCounts" in row) ||
      Object.keys(row).length !== 5
    )
      return null;
    const projected = compare(
      index,
      item.expectedMonitored,
      row.observedMonitored,
      request.targetMonitored,
    );
    if (
      row.state !== projected.state ||
      row.simulatedMonitored !== projected.simulatedMonitored
    )
      return null;
    const episodeCounts =
      row.episodeCounts === null
        ? null
        : readCounts(row.episodeCounts, projected);
    if (row.episodeCounts !== null && episodeCounts === null) return null;
    rows.push({ ...projected, episodeCounts });
  }
  return { rows };
}
