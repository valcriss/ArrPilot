import { previewDemoSeasonScope } from "./demo-season-scope.js";
import { maxDemoEpisodesPerSource } from "./demo-missing-episodes.js";
import {
  exactDemoSeriesCopy,
  type DemoSeriesSelection,
  type DemoSeriesSnapshot,
} from "./demo-series-seasons.js";

export const demoSeriesEpisodesPath = "/api/v1/demo/library/series-episodes";
export const maxDemoEpisodeChoice = maxDemoEpisodesPerSource;
export const demoEpisodePreviewStates = [
  "resolved",
  "unknown-episode",
  "unavailable",
] as const;

export const demoEpisodeMonitoringModes = ["additive", "exclusive"] as const;
export const demoEpisodeMonitoringStates = [
  "needs-selection",
  "unknown-season",
  "unavailable",
  "consultative",
] as const;
export const demoEpisodeMonitoringEffects = [
  "enable",
  "keep",
  "disable",
] as const;

export type DemoEpisodeMonitoringMode =
  (typeof demoEpisodeMonitoringModes)[number];
type MonitoringEffect = DemoEpisodePosition & {
  effect: (typeof demoEpisodeMonitoringEffects)[number];
};
export type DemoEpisodeMonitoringPreview = {
  mode: DemoEpisodeMonitoringMode;
  state: (typeof demoEpisodeMonitoringStates)[number];
  scope: "observed-only";
  effects: MonitoringEffect[] | null;
  seasons?: number[];
};

export type DemoEpisodePosition = { season: number; episode: number };
type Preview = {
  state: (typeof demoEpisodePreviewStates)[number];
  positions: DemoEpisodePosition[] | null;
};
type EpisodeObservation = DemoEpisodePosition & {
  monitored: boolean;
  effectivelyMonitored: boolean;
  hasFile: boolean;
  fileComparisonAvailable?: true;
};
type EpisodeObservations = {
  seriesMonitored: boolean;
  episodes: EpisodeObservation[];
};
export type DemoSeriesEpisodes = {
  observation: "observed" | "empty" | "unavailable";
  episodes: DemoEpisodePosition[] | null;
  preview?: Preview;
  observations?: EpisodeObservations;
  monitoringPreview?: DemoEpisodeMonitoringPreview;
};

export function demoEpisodePositionKey({
  season,
  episode,
}: DemoEpisodePosition) {
  return season + ":" + episode;
}

function readPosition(raw: unknown): DemoEpisodePosition | null {
  if (
    typeof raw !== "object" ||
    raw === null ||
    !("season" in raw) ||
    !("episode" in raw)
  )
    return null;
  const { season, episode } = raw;
  return typeof season === "number" &&
    Number.isInteger(season) &&
    season >= 0 &&
    season <= 9999 &&
    typeof episode === "number" &&
    Number.isInteger(episode) &&
    episode >= 1 &&
    episode <= 9999
    ? { season, episode }
    : null;
}

const comparePositions = (a: DemoEpisodePosition, b: DemoEpisodePosition) =>
  a.season - b.season || a.episode - b.episode;

function positionsFrom(
  input: readonly unknown[],
): DemoEpisodePosition[] | null {
  if (input.length > maxDemoEpisodeChoice) return null;
  const seen = new Set<string>();
  const result: DemoEpisodePosition[] = [];
  for (const raw of input) {
    const position = readPosition(raw);
    if (position === null) return null;
    const key = demoEpisodePositionKey(position);
    if (seen.has(key)) return null;
    seen.add(key);
    result.push(position);
  }
  return result.sort(comparePositions);
}

function previewEpisodes(
  catalogue: DemoEpisodePosition[] | null,
  requested: readonly DemoEpisodePosition[],
): Preview {
  if (catalogue === null) return { state: "unavailable", positions: null };
  const known = new Set(catalogue.map(demoEpisodePositionKey));
  const choice = positionsFrom(requested);
  return choice === null ||
    choice.length === 0 ||
    !choice.every((p) => known.has(demoEpisodePositionKey(p)))
    ? { state: "unknown-episode", positions: null }
    : { state: "resolved", positions: choice };
}

/** Compares configured flags only, without acting or claiming a complete catalogue. */
export function withDemoEpisodeMonitoring(
  result: DemoSeriesEpisodes,
  mode: DemoEpisodeMonitoringMode | undefined,
  requestedSeasons?: readonly number[],
): DemoSeriesEpisodes {
  if (mode === undefined) return result;
  const { observations, preview, observation } = result;
  const scope = "observed-only" as const;
  if (
    observation === "unavailable" ||
    (observation === "observed" && observations === undefined)
  )
    return {
      ...result,
      monitoringPreview: { mode, state: "unavailable", scope, effects: null },
    };
  const comparableSeasons =
    requestedSeasons === undefined
      ? undefined
      : previewDemoSeasonScope(
          {
            observation,
            seasons: [...new Set(result.episodes?.map(({ season }) => season))],
          },
          { mode: "exact", numbers: requestedSeasons },
        ).numbers;
  if (comparableSeasons === null)
    return {
      ...result,
      monitoringPreview: {
        mode,
        state: "unknown-season",
        scope,
        effects: null,
      },
    };
  const positions =
    comparableSeasons === undefined
      ? preview?.positions
      : result.episodes?.filter(({ season }) =>
          comparableSeasons.includes(season),
        );
  if (!positions || observations === undefined)
    return {
      ...result,
      monitoringPreview: {
        mode,
        state: "needs-selection",
        scope,
        effects: null,
      },
    };
  const chosen = new Set(positions.map(demoEpisodePositionKey));
  const effects: MonitoringEffect[] = [];
  for (const { season, episode, monitored } of observations.episodes) {
    const position = { season, episode };
    const selected = chosen.has(demoEpisodePositionKey(position));
    if (selected || monitored) {
      effects.push({
        ...position,
        effect: selected
          ? monitored
            ? "keep"
            : "enable"
          : mode === "additive" ||
              (comparableSeasons !== undefined && season === 0)
            ? "keep"
            : "disable",
      });
    }
  }
  return {
    ...result,
    monitoringPreview: {
      mode,
      state: "consultative",
      scope,
      effects,
      ...(comparableSeasons === undefined
        ? {}
        : { seasons: comparableSeasons }),
    },
  };
}

export function projectDemoSeriesEpisodes(
  snapshot: DemoSeriesSnapshot,
  selection: DemoSeriesSelection,
  requested?: readonly DemoEpisodePosition[],
): DemoSeriesEpisodes | null {
  const copy = exactDemoSeriesCopy(snapshot, selection);
  if (copy === null) return null;
  const evidence = copy?.episodeEvidence;
  const episodes = evidence === undefined ? null : positionsFrom(evidence);
  let observations: EpisodeObservations | undefined;
  if (copy !== undefined && evidence !== undefined && episodes?.length) {
    const seriesMonitored = copy.media.monitored;
    observations = {
      seriesMonitored,
      episodes: evidence
        .map(({ season, episode, monitored, hasFile, nativeId }) => ({
          season,
          episode,
          monitored,
          effectivelyMonitored: seriesMonitored && monitored,
          hasFile,
          ...(hasFile &&
          season > 0 &&
          copy.episodeReleaseFiles?.some((file) => file.episodeId === nativeId)
            ? { fileComparisonAvailable: true as const }
            : {}),
        }))
        .sort(comparePositions),
    };
  }
  return {
    observation:
      episodes === null
        ? "unavailable"
        : episodes.length === 0
          ? "empty"
          : "observed",
    episodes,
    ...(observations === undefined ? {} : { observations }),
    ...(requested === undefined
      ? {}
      : { preview: previewEpisodes(episodes, requested) }),
  };
}

function readObservations(
  raw: unknown,
  episodes: DemoEpisodePosition[] | null,
): EpisodeObservations | null {
  if (
    !episodes?.length ||
    typeof raw !== "object" ||
    raw === null ||
    !("seriesMonitored" in raw) ||
    !("episodes" in raw) ||
    typeof raw.seriesMonitored !== "boolean" ||
    !Array.isArray(raw.episodes) ||
    raw.episodes.length !== episodes.length
  )
    return null;
  const { seriesMonitored } = raw;
  const observations: EpisodeObservation[] = [];
  for (const [index, row] of (raw.episodes as unknown[]).entries()) {
    const position = episodes[index];
    if (
      position === undefined ||
      typeof row !== "object" ||
      row === null ||
      !("season" in row) ||
      !("episode" in row) ||
      !("monitored" in row) ||
      !("effectivelyMonitored" in row) ||
      !("hasFile" in row) ||
      row.season !== position.season ||
      row.episode !== position.episode ||
      typeof row.monitored !== "boolean" ||
      typeof row.hasFile !== "boolean" ||
      ("fileComparisonAvailable" in row &&
        (row.fileComparisonAvailable !== true ||
          !row.hasFile ||
          position.season === 0)) ||
      row.effectivelyMonitored !== (seriesMonitored && row.monitored)
    )
      return null;
    observations.push({
      ...position,
      monitored: row.monitored,
      effectivelyMonitored: row.effectivelyMonitored,
      hasFile: row.hasFile,
      ...("fileComparisonAvailable" in row
        ? { fileComparisonAvailable: true as const }
        : {}),
    });
  }
  return { seriesMonitored, episodes: observations };
}

function matchesMonitoring(
  raw: unknown,
  expected: DemoEpisodeMonitoringPreview | undefined,
) {
  if (expected === undefined) return raw === undefined;
  if (
    typeof raw !== "object" ||
    raw === null ||
    !("mode" in raw) ||
    raw.mode !== expected.mode ||
    !("state" in raw) ||
    raw.state !== expected.state ||
    !("scope" in raw) ||
    raw.scope !== expected.scope ||
    !("effects" in raw)
  )
    return false;
  const { effects, seasons } = expected;
  if ("seasons" in raw) {
    const suppliedSeasons = raw.seasons;
    if (
      seasons === undefined ||
      !Array.isArray(suppliedSeasons) ||
      seasons.length !== suppliedSeasons.length ||
      seasons.some((season, index) => season !== suppliedSeasons[index])
    )
      return false;
  } else if (seasons !== undefined) return false;
  if (effects === null) return raw.effects === null;
  const supplied = raw.effects;
  return (
    Array.isArray(supplied) &&
    supplied.length === effects.length &&
    effects.every((expectedRow, index) => {
      const row: unknown = supplied[index];
      const position = readPosition(row);
      return (
        position !== null &&
        typeof row === "object" &&
        row !== null &&
        "effect" in row &&
        row.effect === expectedRow.effect &&
        demoEpisodePositionKey(position) === demoEpisodePositionKey(expectedRow)
      );
    })
  );
}

export function readDemoSeriesEpisodes(
  raw: unknown,
  requested?: readonly DemoEpisodePosition[],
  mode?: DemoEpisodeMonitoringMode,
  requestedSeasons?: readonly number[],
): DemoSeriesEpisodes | null {
  if (
    (requestedSeasons !== undefined &&
      (mode === undefined || requested !== undefined)) ||
    typeof raw !== "object" ||
    raw === null ||
    !("observation" in raw) ||
    !("episodes" in raw)
  )
    return null;
  const { observation, episodes: supplied } = raw;
  if (
    observation !== "observed" &&
    observation !== "empty" &&
    observation !== "unavailable"
  )
    return null;
  const episodes = Array.isArray(supplied)
    ? positionsFrom(supplied as unknown[])
    : null;
  if (
    observation === "unavailable"
      ? supplied !== null
      : observation === "empty"
        ? episodes?.length !== 0
        : observation !== "observed" ||
          episodes === null ||
          episodes.length === 0
  )
    return null;
  const observations =
    "observations" in raw
      ? readObservations(raw.observations, episodes)
      : undefined;
  if (observations === null) return null;
  const base: DemoSeriesEpisodes = {
    observation,
    episodes,
    ...(observations === undefined ? {} : { observations }),
  };
  const acceptMonitoring = (result: DemoSeriesEpisodes) => {
    const compared = withDemoEpisodeMonitoring(result, mode, requestedSeasons);
    return matchesMonitoring(
      "monitoringPreview" in raw ? raw.monitoringPreview : undefined,
      compared.monitoringPreview,
    )
      ? compared
      : null;
  };
  if (requested === undefined)
    return "preview" in raw ? null : acceptMonitoring(base);
  if (
    !("preview" in raw) ||
    typeof raw.preview !== "object" ||
    raw.preview === null ||
    !("state" in raw.preview) ||
    !("positions" in raw.preview)
  )
    return null;
  const expected = previewEpisodes(episodes, requested);
  if (expected.state !== raw.preview.state) return null;
  const actual = raw.preview.positions;
  if (expected.positions === null && actual !== null) return null;
  if (
    expected.positions !== null &&
    (!Array.isArray(actual) ||
      actual.length !== expected.positions.length ||
      expected.positions.some((p, i) => {
        const row = readPosition(actual[i]);
        return (
          row === null ||
          demoEpisodePositionKey(p) !== demoEpisodePositionKey(row)
        );
      }))
  )
    return null;
  return acceptMonitoring({ ...base, preview: expected });
}
