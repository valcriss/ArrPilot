import {
  maxDemoEpisodeChoice,
  projectDemoSeriesEpisodes,
} from "./demo-series-episodes.js";
import {
  maxDemoSeriesReviewBatch,
  validDemoSeriesReviewBatch,
} from "./demo-series-batch-review.js";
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

export const demoMixedMonitoringBatchPath =
  "/api/v1/demo/library/mixed-monitoring-batch-preview";

export type DemoMixedMonitoringBatchItem =
  | (DemoSeriesMonitoringBatchItem & { kind: "series" })
  | (Omit<DemoSeriesMonitoringBatchItem, "seriesId"> & {
      kind: "movie";
      movieId: number;
    });

export type DemoMixedMonitoringBatchRequest = {
  items: readonly DemoMixedMonitoringBatchItem[];
  targetMonitored: boolean;
};

export function demoMixedMonitoringItemKey(
  item: DemoMixedMonitoringBatchItem,
): string {
  return JSON.stringify([
    item.kind,
    item.source,
    item.kind === "series" ? item.seriesId : item.movieId,
  ]);
}

export function validDemoMixedMonitoringBatch(
  items: readonly DemoMixedMonitoringBatchItem[],
): boolean {
  return (
    items.length > 0 &&
    items.length <= maxDemoSeriesReviewBatch &&
    new Set(items.map(demoMixedMonitoringItemKey)).size === items.length
  );
}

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
      filmHasFile?: boolean;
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
    rows: request.items.map((item, index) =>
      projectSeriesRow(snapshot, item, index, request.targetMonitored),
    ),
  };
}

function projectSeriesRow(
  snapshot: DemoSeriesSnapshot,
  item: DemoSeriesMonitoringBatchItem,
  index: number,
  target: boolean,
): DemoMonitoringBatchRow {
  const copy = observedMonitoringCopy(snapshot, item);
  if (copy === null) return { index, state: "unavailable" };
  const row = compare(
    index,
    item.expectedMonitored,
    copy.media.monitored,
    target,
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
}

function projectFilmRow(
  snapshot: DemoSeriesSnapshot,
  item: Extract<DemoMixedMonitoringBatchItem, { kind: "movie" }>,
  index: number,
  target: boolean,
): DemoMonitoringBatchRow {
  const source = snapshot.library.sources.find(({ id }) => id === item.source);
  if (source?.kind !== "radarr" || source.status !== "available")
    return { index, state: "unavailable" };
  const matches = ({
    id,
    title,
    year,
  }: {
    id: number;
    title: string;
    year: number;
  }) => id === item.movieId && title === item.title && year === item.year;
  const movies = source.library.movies.filter(matches);
  const copies = snapshot.copies.filter(
    (copy) =>
      copy.kind === "radarr" &&
      copy.source === item.source &&
      matches(copy.media),
  );
  const movie = movies[0],
    copy = copies[0];
  if (
    movies.length !== 1 ||
    copies.length !== 1 ||
    copy?.kind !== "radarr" ||
    typeof movie?.monitored !== "boolean" ||
    typeof movie.hasFile !== "boolean" ||
    copy.media.monitored !== movie.monitored ||
    copy.media.hasFile !== movie.hasFile
  )
    return { index, state: "unavailable" };
  return {
    ...compare(index, item.expectedMonitored, movie.monitored, target),
    filmHasFile: movie.hasFile,
  };
}

export function projectDemoMixedMonitoringBatch(
  snapshot: DemoSeriesSnapshot,
  request: DemoMixedMonitoringBatchRequest,
): DemoSeriesMonitoringBatchResult | null {
  if (!validDemoMixedMonitoringBatch(request.items)) return null;
  return {
    rows: request.items.map((item, index) =>
      item.kind === "movie"
        ? projectFilmRow(snapshot, item, index, request.targetMonitored)
        : projectSeriesRow(snapshot, item, index, request.targetMonitored),
    ),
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
  return validDemoSeriesReviewBatch(request.items)
    ? parseBatchRows(raw, request)
    : null;
}

export function readDemoMixedMonitoringBatch(
  raw: unknown,
  request: DemoMixedMonitoringBatchRequest,
): DemoSeriesMonitoringBatchResult | null {
  return validDemoMixedMonitoringBatch(request.items)
    ? parseBatchRows(raw, request)
    : null;
}

function parseBatchRows(
  raw: unknown,
  request: DemoSeriesMonitoringBatchRequest | DemoMixedMonitoringBatchRequest,
): DemoSeriesMonitoringBatchResult | null {
  if (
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
    const movie = "kind" in item && item.kind === "movie";
    if (
      !("observedMonitored" in row) ||
      typeof row.observedMonitored !== "boolean" ||
      !("simulatedMonitored" in row) ||
      !("episodeCounts" in row) ||
      Object.keys(row).length !== (movie ? 6 : 5)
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
    if (movie) {
      if (
        row.episodeCounts !== null ||
        !("filmHasFile" in row) ||
        typeof row.filmHasFile !== "boolean"
      )
        return null;
      rows.push({ ...projected, filmHasFile: row.filmHasFile });
      continue;
    }
    const episodeCounts =
      row.episodeCounts === null
        ? null
        : readCounts(row.episodeCounts, projected);
    if (row.episodeCounts !== null && episodeCounts === null) return null;
    rows.push({ ...projected, episodeCounts });
  }
  return { rows };
}
