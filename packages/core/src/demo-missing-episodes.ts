import {
  demoSourceIdPattern,
  maxDemoSources,
  type DemoLibraryResult,
} from "./demo-library.js";
import {
  demoMissingFilmStates,
  isDay,
  type DemoMissingFilms,
} from "./demo-missing-films.js";
import { readDemoSeriesResult, type DemoSeries } from "./demo-series.js";

export const demoMissingEpisodesPath = "/api/v1/demo/library/missing-episodes";
export const maxDemoEpisodesPerSource = 24;
export const demoMissingEpisodeStates = [
  ...demoMissingFilmStates,
  "special",
] as const;
type State = (typeof demoMissingEpisodeStates)[number];
type EpisodeFacts = {
  season: number;
  episode: number;
  monitored: boolean;
  hasFile: boolean;
  airedOn?: string;
  inProgress: boolean;
};
export type DemoMissingEpisode = {
  source: string;
  series: DemoSeries;
  season: number;
  episode: number;
  monitored: boolean;
  inProgress: boolean;
  airedOn: string | null;
  state: State;
};
export type DemoMissingEpisodes = {
  asOf: string;
  sources: DemoMissingFilms["sources"];
  rows: DemoMissingEpisode[];
};

function classify(
  {
    season,
    series,
    monitored,
    inProgress,
    airedOn,
  }: Omit<DemoMissingEpisode, "state">,
  asOf: string,
): State {
  if (season === 0) return "special";
  if (!series.monitored || !monitored) return "unmonitored";
  if (inProgress) return "in-progress";
  if (airedOn === null) return "unknown";
  return airedOn > asOf ? "upcoming" : "eligible";
}

function ordinal(n: unknown, min: number): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= 9999;
}

/** Facts are a fixed local demo projection of effective season/episode monitoring. */
export function summarizeDemoMissingEpisodes(
  library: DemoLibraryResult,
  asOf: string,
  evidence: (source: string, id: number) => readonly EpisodeFacts[],
): DemoMissingEpisodes | null {
  if (!isDay(asOf)) return null;
  const rows: DemoMissingEpisode[] = [];
  const sources: DemoMissingEpisodes["sources"] = [];
  for (const row of library.sources) {
    if (row.kind !== "sonarr") continue;
    const source = row.id;
    sources.push({ id: source, status: row.status });
    if (row.status !== "available") continue;
    const seen = new Set<string>();
    for (const series of row.library.series) {
      for (const facts of evidence(source, series.id)) {
        if (facts.hasFile) continue;
        const { season, episode, monitored, inProgress } = facts;
        const key = series.id + ":" + season + ":" + episode;
        if (
          !ordinal(season, 0) ||
          !ordinal(episode, 1) ||
          seen.has(key) ||
          seen.size === maxDemoEpisodesPerSource
        )
          return null;
        seen.add(key);
        const airedOn = isDay(facts.airedOn) ? facts.airedOn : null;
        const item = {
          source,
          series,
          season,
          episode,
          monitored,
          airedOn,
          inProgress,
        };
        rows.push({ ...item, state: classify(item, asOf) });
      }
    }
  }
  return { asOf, sources, rows };
}

export function readDemoMissingEpisodes(
  value: unknown,
): DemoMissingEpisodes | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("asOf" in value && "sources" in value && "rows" in value) ||
    !isDay(value.asOf) ||
    !Array.isArray(value.sources) ||
    value.sources.length > maxDemoSources ||
    !Array.isArray(value.rows) ||
    value.rows.length > maxDemoSources * maxDemoEpisodesPerSource
  )
    return null;
  const sources: DemoMissingEpisodes["sources"] = [];
  const scope = new Map<string, number>();
  for (const item of value.sources as unknown[]) {
    if (
      typeof item !== "object" ||
      item === null ||
      !("id" in item && "status" in item) ||
      typeof item.id !== "string" ||
      !demoSourceIdPattern.test(item.id) ||
      scope.has(item.id) ||
      (item.status !== "available" && item.status !== "unavailable")
    )
      return null;
    scope.set(item.id, item.status === "available" ? 0 : -1);
    sources.push({ id: item.id, status: item.status });
  }
  const rows: DemoMissingEpisode[] = [];
  const seen = new Set<string>();
  for (const row of value.rows as unknown[]) {
    if (
      typeof row !== "object" ||
      row === null ||
      !(
        "source" in row &&
        "series" in row &&
        "season" in row &&
        "episode" in row &&
        "monitored" in row &&
        "inProgress" in row &&
        "airedOn" in row &&
        "state" in row
      )
    )
      return null;
    const { source, season, episode, monitored, inProgress, airedOn, state } =
      row;
    if (
      typeof source !== "string" ||
      !ordinal(season, 0) ||
      !ordinal(episode, 1) ||
      typeof monitored !== "boolean" ||
      typeof inProgress !== "boolean" ||
      (airedOn !== null && !isDay(airedOn))
    )
      return null;
    const count = scope.get(source);
    if (count === undefined || count < 0 || count >= maxDemoEpisodesPerSource)
      return null;
    const series = readDemoSeriesResult({ series: [row.series] })?.series[0];
    if (!series) return null;
    const key = source + ":" + series.id + ":" + season + ":" + episode;
    const item = {
      source,
      series,
      season,
      episode,
      monitored,
      inProgress,
      airedOn,
    };
    const expected = classify(item, value.asOf);
    if (seen.has(key) || state !== expected) return null;
    seen.add(key);
    scope.set(source, count + 1);
    rows.push({ ...item, state: expected });
  }
  return { asOf: value.asOf, sources, rows };
}
