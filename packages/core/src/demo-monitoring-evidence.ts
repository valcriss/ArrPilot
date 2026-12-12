import {
  projectDemoMonitoringAiring,
  readDemoMonitoringAiring,
  type DemoMonitoringAiring,
  type DemoMonitoringAiringContext,
} from "./demo-monitoring-airing.js";
import { demoSourceIdPattern } from "./demo-library.js";
import {
  demoEpisodePositionKey,
  maxDemoEpisodeChoice,
  projectDemoSeriesEpisodes,
  type DemoEpisodePosition,
} from "./demo-series-episodes.js";
import type { DemoSeriesSnapshot } from "./demo-series-seasons.js";
import { readDemoSeriesResult, type DemoSeries } from "./demo-series.js";

export const demoMonitoringEvidencePath =
  "/api/v1/demo/library/monitoring-evidence";
export const demoMonitoringEvidenceStates = [
  "observed",
  "partial",
  "unavailable",
] as const;
type State = (typeof demoMonitoringEvidenceStates)[number];
const reason = "series-disabled";

type EvidenceRow = {
  series: DemoSeries;
  reason: typeof reason;
  positions: DemoEpisodePosition[];
};
export type DemoMonitoringEvidence = {
  source: string;
  state: State;
  rows: EvidenceRow[];
  airedMissing?: DemoMonitoringAiring;
};

/** A factual discrepancy on observed positions, never an instruction to act. */
export function projectDemoMonitoringEvidence(
  snapshot: DemoSeriesSnapshot,
  source: string,
  airing?: DemoMonitoringAiringContext,
): DemoMonitoringEvidence | null {
  const match = snapshot.library.sources.find(({ id }) => id === source);
  if (match?.kind !== "sonarr") return null;
  const aired =
    airing === undefined
      ? undefined
      : projectDemoMonitoringAiring(snapshot, source, airing);
  const additional = aired === undefined ? {} : { airedMissing: aired };
  if (match.status === "unavailable")
    return { source, state: "unavailable", rows: [], ...additional };

  let checked = 0;
  let unknown = 0;
  const rows: EvidenceRow[] = [];
  for (const series of match.library.series) {
    if (series.monitored) continue;
    const result = projectDemoSeriesEpisodes(snapshot, {
      source,
      seriesId: series.id,
      title: series.title,
      year: series.year,
    });
    const details = result?.observations;
    if (result?.observation === "empty") {
      checked++;
      continue;
    }
    if (details?.seriesMonitored !== false) {
      unknown++;
      continue;
    }
    checked++;
    const positions = details.episodes
      .filter(
        ({ monitored, effectivelyMonitored }) =>
          monitored && !effectivelyMonitored,
      )
      .map(({ season, episode }) => ({ season, episode }));
    if (positions.length > 0) rows.push({ series, reason, positions });
  }
  return {
    source,
    state:
      unknown === 0 ? "observed" : checked === 0 ? "unavailable" : "partial",
    rows,
    ...additional,
  };
}

function object(input: unknown): Record<string, unknown> | null {
  return typeof input === "object" && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : null;
}

function positionNumber(input: unknown, min: number): input is number {
  return (
    typeof input === "number" &&
    Number.isInteger(input) &&
    input >= min &&
    input <= 9999
  );
}

export function readDemoMonitoringEvidence(
  input: unknown,
  expected: string,
): DemoMonitoringEvidence | null {
  const value = object(input);
  if (
    !value ||
    value.source !== expected ||
    !demoSourceIdPattern.test(expected)
  )
    return null;
  const { rows, state } = value;
  if (
    (state !== "observed" && state !== "partial" && state !== "unavailable") ||
    !Array.isArray(rows) ||
    rows.length > 20 ||
    (state === "unavailable" && rows.length !== 0)
  )
    return null;
  const seen = new Set<number>();
  const result: EvidenceRow[] = [];
  for (const raw of rows as unknown[]) {
    const row = object(raw);
    if (
      !row ||
      row.reason !== reason ||
      !Array.isArray(row.positions) ||
      row.positions.length < 1 ||
      row.positions.length > maxDemoEpisodeChoice
    )
      return null;
    const series = readDemoSeriesResult({ series: [row.series] })?.series[0];
    if (!series || series.monitored || seen.has(series.id)) return null;
    seen.add(series.id);
    const positions: DemoEpisodePosition[] = [];
    const keys = new Set<string>();
    for (const item of row.positions as unknown[]) {
      const pair = object(item);
      if (
        !pair ||
        !positionNumber(pair.season, 0) ||
        !positionNumber(pair.episode, 1)
      )
        return null;
      const position = { season: pair.season, episode: pair.episode };
      const key = demoEpisodePositionKey(position);
      if (keys.has(key)) return null;
      keys.add(key);
      positions.push(position);
    }
    result.push({ series, reason, positions });
  }
  const aired =
    value.airedMissing === undefined
      ? undefined
      : readDemoMonitoringAiring(value.airedMissing);
  if (aired === null) return null;
  return {
    source: expected,
    state,
    rows: result,
    ...(aired === undefined ? {} : { airedMissing: aired }),
  };
}
