import {
  projectDemoEpisodeComparisons,
  readDemoEpisodeComparisons,
  type DemoEpisodeComparison,
} from "./demo-episode-comparisons.js";
import type { DemoWorkCopy } from "./demo-library-identity.js";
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
import {
  isDemoQueueObservation,
  type DemoQueueObservation,
} from "./demo-queue-observation.js";
import { readDemoGenres, type DemoGenre } from "./demo-genres.js";
import { readDemoSeriesResult, type DemoSeries } from "./demo-series.js";

import {
  projectDemoEpisodeCandidateScopes,
  readDemoEpisodeCandidateScopes,
  type DemoEpisodeCandidateScopes,
} from "./demo-episode-candidate-scopes.js";

export const demoMissingEpisodesPath = "/api/v1/demo/library/missing-episodes";
export const maxDemoEpisodesPerSource = 24;
export const demoMissingEpisodeStates = [
  ...demoMissingFilmStates,
  "special",
] as const;
type State = (typeof demoMissingEpisodeStates)[number];
export type DemoEpisodeFacts = {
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
  genres: readonly DemoGenre[] | null;
  season: number;
  episode: number;
  monitored: boolean;
  inProgress: boolean;
  airedOn: string | null;
  state: State;
};
export type DemoSeasonCompleteness = {
  source: string;
  series: DemoSeries;
  season: number;
  aired: number;
  present: number;
  monitoredAired: number;
  monitoredPresent: number;
  upcoming: number;
  unknown: number;
  holes: number[];
};
export const demoSeriesLifecycles = ["ended", "continuing", "unknown"] as const;
type Lifecycle = (typeof demoSeriesLifecycles)[number];
export const demoEpisodeObservations = [
  "observed",
  "empty",
  "unavailable",
] as const;
type EpisodeObservation = (typeof demoEpisodeObservations)[number];
type SeriesState = {
  source: string;
  series: DemoSeries;
  lifecycle: Lifecycle;
  episodesObservation: EpisodeObservation;
  endedWithKnownGaps: boolean;
};
export type DemoMissingEpisodes = {
  asOf: string;
  sources: DemoMissingFilms["sources"];
  rows: DemoMissingEpisode[];
  seasons: DemoSeasonCompleteness[];
  seriesStates: SeriesState[];
  comparisons?: DemoEpisodeComparison[];
  candidateScopes?: DemoEpisodeCandidateScopes[];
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
  queueUnavailable: boolean,
): State {
  if (season === 0) return "special";
  if (!series.monitored || !monitored) return "unmonitored";
  if (inProgress && !queueUnavailable) return "in-progress";
  if (airedOn === null) return "unknown";
  return airedOn > asOf
    ? "upcoming"
    : queueUnavailable
      ? "transfer-unknown"
      : "eligible";
}

function ordinal(n: unknown, min: number): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= 9999;
}

function seasonCompleteness(
  source: string,
  series: DemoSeries,
  season: number,
  episodes: readonly DemoEpisodeFacts[],
  asOf: string,
): DemoSeasonCompleteness {
  const result = {
    source,
    series,
    season,
    aired: 0,
    present: 0,
    monitoredAired: 0,
    monitoredPresent: 0,
    upcoming: 0,
    unknown: 0,
    holes: [] as number[],
  };
  const missing: number[] = [];
  let first = Infinity;
  let last = -Infinity;
  for (const { airedOn, episode, hasFile, monitored } of episodes) {
    if (!isDay(airedOn)) result.unknown++;
    else if (airedOn > asOf) result.upcoming++;
    else {
      result.aired++;
      if (hasFile) {
        result.present++;
        first = Math.min(first, episode);
        last = Math.max(last, episode);
      } else missing.push(episode);
      if (series.monitored && monitored) {
        result.monitoredAired++;
        if (hasFile) result.monitoredPresent++;
      }
    }
  }
  result.holes = missing
    .filter((n) => n > first && n < last)
    .sort((a, b) => a - b);
  return result;
}

/** Facts are a fixed local demo projection of effective season/episode monitoring. */
export function summarizeDemoMissingEpisodes(
  library: DemoLibraryResult,
  asOf: string,
  evidence: (
    source: string,
    id: number,
  ) => readonly DemoEpisodeFacts[] | undefined,
  lifecycleFor: (source: string, id: number) => Lifecycle | undefined = () =>
    undefined,
  genresFor: (
    source: string,
    id: number,
  ) => readonly DemoGenre[] | undefined = () => undefined,
  queueFor: (source: string) => DemoQueueObservation | undefined = () =>
    undefined,
  workCopies?: readonly DemoWorkCopy[],
  candidatesFor?: Parameters<typeof projectDemoEpisodeCandidateScopes>[1],
): DemoMissingEpisodes | null {
  if (!isDay(asOf)) return null;
  const rows: DemoMissingEpisode[] = [];
  const sources: DemoMissingEpisodes["sources"] = [];
  const seasons: DemoSeasonCompleteness[] = [];
  const seriesStates: SeriesState[] = [];
  for (const row of library.sources) {
    if (row.kind !== "sonarr") continue;
    const source = row.id;
    const queueObservation =
      row.status === "available" ? queueFor(source) : undefined;
    sources.push({
      id: source,
      status: row.status,
      ...(queueObservation === undefined ? {} : { queueObservation }),
    });
    if (row.status !== "available") continue;
    const seen = new Set<string>();
    for (const series of row.library.series) {
      const groups = new Map<number, DemoEpisodeFacts[]>();
      const episodes = evidence(source, series.id);
      const genres = genresFor(source, series.id) ?? null;
      const episodesObservation =
        episodes === undefined
          ? "unavailable"
          : episodes.length === 0
            ? "empty"
            : "observed";
      for (const facts of episodes ?? []) {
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
        if (season !== 0) {
          const group = groups.get(season) ?? [];
          group.push(facts);
          groups.set(season, group);
        }
        if (facts.hasFile) continue;
        const airedOn = isDay(facts.airedOn) ? facts.airedOn : null;
        const item = {
          source,
          series,
          genres,
          season,
          episode,
          monitored,
          airedOn,
          inProgress: inProgress && queueObservation !== "unavailable",
        };
        rows.push({
          ...item,
          state: classify(item, asOf, queueObservation === "unavailable"),
        });
      }
      const seriesSeasons = [...groups]
        .sort(([a], [b]) => a - b)
        .map(([season, episodes]) =>
          seasonCompleteness(source, series, season, episodes, asOf),
        );
      seasons.push(...seriesSeasons);
      const lifecycle = lifecycleFor(source, series.id) ?? "unknown";
      seriesStates.push({
        source,
        series,
        lifecycle,
        episodesObservation,
        endedWithKnownGaps:
          lifecycle === "ended" && seriesSeasons.some(hasKnownGaps),
      });
    }
  }
  return {
    asOf,
    sources,
    rows,
    seasons,
    seriesStates,
    ...(candidatesFor === undefined
      ? {}
      : {
          candidateScopes: projectDemoEpisodeCandidateScopes(
            rows,
            candidatesFor,
          ),
        }),
    ...(workCopies === undefined
      ? {}
      : {
          comparisons: projectDemoEpisodeComparisons(
            rows,
            workCopies,
            seriesStates,
            evidence,
          ),
        }),
  };
}

export function readDemoMissingEpisodes(
  value: unknown,
): DemoMissingEpisodes | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !(
      "asOf" in value &&
      "sources" in value &&
      "rows" in value &&
      "seasons" in value &&
      "seriesStates" in value
    ) ||
    !isDay(value.asOf) ||
    !Array.isArray(value.sources) ||
    value.sources.length > maxDemoSources ||
    !Array.isArray(value.rows) ||
    value.rows.length > maxDemoSources * maxDemoEpisodesPerSource ||
    !Array.isArray(value.seasons) ||
    value.seasons.length > maxDemoSources * maxDemoEpisodesPerSource ||
    !Array.isArray(value.seriesStates) ||
    value.seriesStates.length > maxDemoSources * 20
  )
    return null;
  const sources: DemoMissingEpisodes["sources"] = [];
  const scope = new Map<string, number>();
  const unavailableQueues = new Set<string>();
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
    const queueObservation =
      "queueObservation" in item ? item.queueObservation : undefined;
    if (
      queueObservation !== undefined &&
      (item.status !== "available" || !isDemoQueueObservation(queueObservation))
    )
      return null;
    if (queueObservation === "unavailable") unavailableQueues.add(item.id);
    sources.push({
      id: item.id,
      status: item.status,
      ...(queueObservation === undefined ? {} : { queueObservation }),
    });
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
        "genres" in row &&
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
    const genres = readDemoGenres(row.genres);
    if (!series || genres === undefined) return null;
    const key = source + ":" + series.id + ":" + season + ":" + episode;
    const item = {
      source,
      series,
      genres,
      season,
      episode,
      monitored,
      inProgress,
      airedOn,
    };
    const queueUnavailable = unavailableQueues.has(source);
    if (inProgress && queueUnavailable) return null;
    const expected = classify(item, value.asOf, queueUnavailable);
    if (seen.has(key) || state !== expected) return null;
    seen.add(key);
    scope.set(source, count + 1);
    rows.push({ ...item, state: expected });
  }
  const seasons = readSeasons(value.seasons, scope);
  if (seasons === null) return null;
  const seriesStates = readSeriesStates(
    value.seriesStates,
    scope,
    rows,
    seasons,
  );
  if (seriesStates === null) return null;
  const comparisons =
    "comparisons" in value
      ? readDemoEpisodeComparisons(value.comparisons, rows, seriesStates)
      : undefined;
  if (comparisons === null) return null;
  const candidateScopes =
    "candidateScopes" in value
      ? readDemoEpisodeCandidateScopes(value.candidateScopes, rows)
      : undefined;
  if (candidateScopes === null) return null;
  return {
    asOf: value.asOf,
    sources,
    rows,
    seasons,
    seriesStates,
    ...(comparisons === undefined ? {} : { comparisons }),
    ...(candidateScopes === undefined ? {} : { candidateScopes }),
  };
}

function hasKnownGaps(row: DemoSeasonCompleteness): boolean {
  return row.present < row.aired;
}

function readSeriesStates(
  input: readonly unknown[],
  scope: ReadonlyMap<string, number>,
  rows: DemoMissingEpisode[],
  seasons: DemoSeasonCompleteness[],
): SeriesState[] | null {
  const keys = new Map<string, SeriesState>();
  const knownGaps = new Set<string>();
  for (const row of seasons)
    if (hasKnownGaps(row)) knownGaps.add(row.source + ":" + row.series.id);
  const counts = new Map<string, number>();
  const result: SeriesState[] = [];
  for (const row of input) {
    if (
      typeof row !== "object" ||
      row === null ||
      !(
        "source" in row &&
        "series" in row &&
        "lifecycle" in row &&
        "episodesObservation" in row &&
        "endedWithKnownGaps" in row
      )
    )
      return null;
    const { source, lifecycle, episodesObservation, endedWithKnownGaps } = row;
    if (
      typeof source !== "string" ||
      (scope.get(source) ?? -1) < 0 ||
      (lifecycle !== "ended" &&
        lifecycle !== "continuing" &&
        lifecycle !== "unknown") ||
      (episodesObservation !== "observed" &&
        episodesObservation !== "empty" &&
        episodesObservation !== "unavailable")
    )
      return null;
    const series = readDemoSeriesResult({ series: [row.series] })?.series[0];
    const count = counts.get(source) ?? 0;
    if (!series || count >= 20) return null;
    const key = source + ":" + series.id;
    if (
      keys.has(key) ||
      endedWithKnownGaps !== (lifecycle === "ended" && knownGaps.has(key))
    )
      return null;
    const state: SeriesState = {
      source,
      series,
      lifecycle,
      episodesObservation,
      endedWithKnownGaps,
    };
    keys.set(key, state);
    counts.set(source, count + 1);
    result.push(state);
  }
  for (const { source, series } of [...rows, ...seasons]) {
    const known = keys.get(source + ":" + series.id);
    if (
      !known ||
      known.episodesObservation !== "observed" ||
      known.series.title !== series.title ||
      known.series.year !== series.year ||
      known.series.monitored !== series.monitored
    )
      return null;
  }
  return result;
}

function readSeasons(
  input: readonly unknown[],
  scope: ReadonlyMap<string, number>,
): DemoSeasonCompleteness[] | null {
  const result: DemoSeasonCompleteness[] = [];
  const seen = new Set<string>();
  const totals = new Map<string, number>();
  for (const row of input) {
    if (
      typeof row !== "object" ||
      row === null ||
      !(
        "source" in row &&
        "series" in row &&
        "season" in row &&
        "aired" in row &&
        "present" in row &&
        "monitoredAired" in row &&
        "monitoredPresent" in row &&
        "upcoming" in row &&
        "unknown" in row &&
        "holes" in row
      )
    )
      return null;
    const {
      source,
      season,
      aired,
      present,
      monitoredAired,
      monitoredPresent,
      upcoming,
      unknown,
      holes,
    } = row;
    if (
      typeof source !== "string" ||
      (scope.get(source) ?? -1) < 0 ||
      !ordinal(season, 1) ||
      !ordinal(aired, 0) ||
      !ordinal(present, 0) ||
      !ordinal(monitoredAired, 0) ||
      !ordinal(monitoredPresent, 0) ||
      !ordinal(upcoming, 0) ||
      !ordinal(unknown, 0) ||
      present > aired ||
      monitoredAired > aired ||
      monitoredPresent > Math.min(present, monitoredAired) ||
      monitoredAired - monitoredPresent > aired - present ||
      !Array.isArray(holes) ||
      holes.length > (present >= 2 ? aired - present : 0)
    )
      return null;
    const series = readDemoSeriesResult({ series: [row.series] })?.series[0];
    const total = aired + upcoming + unknown;
    const sourceTotal = (totals.get(source) ?? 0) + total;
    if (
      !series ||
      (!series.monitored && monitoredAired !== 0) ||
      total === 0 ||
      sourceTotal > maxDemoEpisodesPerSource
    )
      return null;
    const key = source + ":" + series.id + ":" + season;
    if (seen.has(key)) return null;
    seen.add(key);
    totals.set(source, sourceTotal);
    const cleanHoles: number[] = [];
    let last = 0;
    for (const hole of holes as unknown[]) {
      if (!ordinal(hole, 1) || hole <= last) return null;
      last = hole;
      cleanHoles.push(hole);
    }
    result.push({
      source,
      series,
      season,
      aired,
      present,
      monitoredAired,
      monitoredPresent,
      upcoming,
      unknown,
      holes: cleanHoles,
    });
  }
  return result;
}
