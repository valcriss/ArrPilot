import { maxDemoEpisodesPerSource } from "./demo-missing-episodes.js";
import {
  exactDemoEpisodeEvidence,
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

export type DemoEpisodePosition = { season: number; episode: number };
type Preview = {
  state: (typeof demoEpisodePreviewStates)[number];
  positions: DemoEpisodePosition[] | null;
};
export type DemoSeriesEpisodes = {
  observation: "observed" | "empty" | "unavailable";
  episodes: DemoEpisodePosition[] | null;
  preview?: Preview;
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
  return result.sort((a, b) => a.season - b.season || a.episode - b.episode);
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

export function projectDemoSeriesEpisodes(
  snapshot: DemoSeriesSnapshot,
  selection: DemoSeriesSelection,
  requested?: readonly DemoEpisodePosition[],
): DemoSeriesEpisodes | null {
  const evidence = exactDemoEpisodeEvidence(snapshot, selection);
  if (evidence === null) return null;
  const episodes = evidence === undefined ? null : positionsFrom(evidence);
  return {
    observation:
      episodes === null
        ? "unavailable"
        : episodes.length === 0
          ? "empty"
          : "observed",
    episodes,
    ...(requested === undefined
      ? {}
      : { preview: previewEpisodes(episodes, requested) }),
  };
}

export function readDemoSeriesEpisodes(
  raw: unknown,
  requested?: readonly DemoEpisodePosition[],
): DemoSeriesEpisodes | null {
  if (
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
  if (requested === undefined)
    return "preview" in raw ? null : { observation, episodes };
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
  return { observation, episodes, preview: expected };
}
