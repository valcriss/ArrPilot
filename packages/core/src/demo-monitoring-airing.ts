import { isDay } from "./demo-missing-films.js";
import {
  demoEpisodePositionKey,
  maxDemoEpisodeChoice,
  projectDemoSeriesEpisodes,
  type DemoEpisodePosition,
} from "./demo-series-episodes.js";
import {
  exactDemoEpisodeEvidence,
  type DemoSeriesSnapshot,
} from "./demo-series-seasons.js";
import { readDemoSeriesResult, type DemoSeries } from "./demo-series.js";

type AiredPosition = DemoEpisodePosition & { airedOn: string };
export type DemoMonitoringAiring = {
  asOf: string;
  state: "observed" | "partial" | "unavailable";
  rows: { series: DemoSeries; positions: AiredPosition[] }[];
};

export type DemoMonitoringAiringContext = {
  asOf: string;
  queue?: ReadonlySet<string> | undefined;
};

/** Only previously dated episodes with explicit absence, non-monitoring and
 * a scoped queue observation. A date for today is not proof of past airing. */
export function projectDemoMonitoringAiring(
  snapshot: DemoSeriesSnapshot,
  source: string,
  { asOf, queue }: DemoMonitoringAiringContext,
): DemoMonitoringAiring | undefined {
  if (!isDay(asOf)) return undefined;
  const catalogue = snapshot.library.sources.find(({ id }) => id === source);
  if (
    catalogue?.kind !== "sonarr" ||
    catalogue.status !== "available" ||
    queue === undefined
  )
    return { asOf, state: "unavailable", rows: [] };

  let checked = catalogue.library.series.length === 0;
  let unknown = false;
  const rows: DemoMonitoringAiring["rows"] = [];
  for (const series of catalogue.library.series) {
    const selection = {
      source,
      seriesId: series.id,
      title: series.title,
      year: series.year,
    };
    const observation = projectDemoSeriesEpisodes(snapshot, selection);
    const evidence = exactDemoEpisodeEvidence(snapshot, selection);
    if (
      !observation ||
      !evidence ||
      observation.observation === "unavailable" ||
      (observation.observations &&
        observation.observations.seriesMonitored !== series.monitored)
    ) {
      unknown = true;
      continue;
    }
    const ids = new Set<number>();
    for (const item of evidence) ids.add(item.nativeId);
    if (ids.size !== evidence.length) {
      unknown = true;
      continue;
    }
    if (evidence.length === 0) checked = true;
    const positions: AiredPosition[] = [];
    for (const {
      season,
      episode,
      nativeId,
      monitored,
      hasFile,
      airedOn,
    } of evidence) {
      if (season === 0 || monitored === true || hasFile === true) {
        checked = true;
        continue;
      }
      if (
        monitored !== false ||
        hasFile !== false ||
        !Number.isSafeInteger(nativeId) ||
        nativeId < 1 ||
        !isDay(airedOn) ||
        airedOn === asOf
      ) {
        unknown = true;
        continue;
      }
      checked = true;
      if (airedOn < asOf && !queue.has(series.id + ":" + nativeId))
        positions.push({ season, episode, airedOn });
    }
    if (positions.length > 0) {
      positions.sort((a, b) => a.season - b.season || a.episode - b.episode);
      rows.push({ series, positions });
    }
  }
  return {
    asOf,
    state: !unknown ? "observed" : checked ? "partial" : "unavailable",
    rows,
  };
}

function object(input: unknown): Record<string, unknown> | null {
  return typeof input === "object" && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : null;
}

function positionNumber(input: unknown): input is number {
  return (
    typeof input === "number" &&
    Number.isInteger(input) &&
    input >= 1 &&
    input <= 9999
  );
}

export function readDemoMonitoringAiring(
  input: unknown,
): DemoMonitoringAiring | null {
  const value = object(input);
  if (!value) return null;
  const { asOf, state, rows } = value;
  if (
    !isDay(asOf) ||
    (state !== "observed" && state !== "partial" && state !== "unavailable") ||
    !Array.isArray(rows) ||
    rows.length > 20 ||
    (state === "unavailable" && rows.length !== 0)
  )
    return null;
  const result: DemoMonitoringAiring["rows"] = [];
  const seen = new Set<number>();
  for (const raw of rows as unknown[]) {
    const row = object(raw);
    if (
      !row ||
      !Array.isArray(row.positions) ||
      row.positions.length < 1 ||
      row.positions.length > maxDemoEpisodeChoice
    )
      return null;
    const series = readDemoSeriesResult({ series: [row.series] })?.series[0];
    if (!series || seen.has(series.id)) return null;
    seen.add(series.id);
    const keys = new Set<string>();
    const positions: AiredPosition[] = [];
    for (const rawPosition of row.positions as unknown[]) {
      const pair = object(rawPosition);
      if (!pair) return null;
      const { season, episode, airedOn } = pair;
      if (
        !positionNumber(season) ||
        !positionNumber(episode) ||
        !isDay(airedOn) ||
        airedOn >= asOf
      )
        return null;
      const key = demoEpisodePositionKey({ season, episode });
      if (keys.has(key)) return null;
      keys.add(key);
      positions.push({ season, episode, airedOn });
    }
    result.push({ series, positions });
  }
  return { asOf, state, rows: result };
}
