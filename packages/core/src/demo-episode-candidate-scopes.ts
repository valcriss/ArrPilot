import {
  demoCandidateId,
  maxDemoCandidatesPerFilm,
} from "./demo-film-candidates.js";
import type { DemoMissingEpisode } from "./demo-missing-episodes.js";

export const demoEpisodeScopeKinds = [
  "single",
  "multi",
  "season-pack",
  "unknown",
] as const;
export const demoEpisodeScopeMatches = [
  "exact",
  "broader",
  "unconfirmed",
] as const;
export const maxDemoEpisodeScopeGroups = 24;
export const maxDemoDeclaredEpisodes = 24;

type EpisodeKey = {
  source: string;
  seriesId: number;
  season: number;
  episode: number;
};
type Declaration = {
  fullSeason: boolean | null;
  seasonNumber: number | null;
  episodeNumbers: number[] | null;
};
type EpisodeCandidate = Declaration & {
  id: string;
  kind: (typeof demoEpisodeScopeKinds)[number];
  match: (typeof demoEpisodeScopeMatches)[number];
};
export type DemoEpisodeCandidateScopes = EpisodeKey & {
  provenance: "synthetic-sonarr-release";
  candidates: EpisodeCandidate[];
};

function ordinal(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 9999
  );
}

function episodes(value: unknown) {
  if (!Array.isArray(value) || value.length > maxDemoDeclaredEpisodes)
    return null;
  const seen = new Set<number>();
  for (const number of value as unknown[]) {
    if (!ordinal(number) || seen.has(number)) return null;
    seen.add(number);
  }
  return [...seen];
}

function scope(
  target: EpisodeKey,
  declared: Declaration,
): Pick<EpisodeCandidate, "kind" | "match"> {
  const { fullSeason, seasonNumber, episodeNumbers } = declared;
  const count = episodeNumbers?.length ?? 0;
  const kind =
    fullSeason === true
      ? "season-pack"
      : fullSeason === false && count > 0
        ? count === 1
          ? "single"
          : "multi"
        : "unknown";
  const listsTarget =
    seasonNumber === target.season &&
    episodeNumbers?.includes(target.episode) === true;
  return {
    kind,
    match:
      !listsTarget || kind === "unknown"
        ? "unconfirmed"
        : kind === "single"
          ? "exact"
          : "broader",
  };
}

function candidates(
  target: EpisodeKey,
  input: unknown,
  wire: boolean,
): EpisodeCandidate[] | null {
  if (
    !Array.isArray(input) ||
    input.length === 0 ||
    input.length > maxDemoCandidatesPerFilm
  )
    return null;
  const seen = new Set<string>();
  const result: EpisodeCandidate[] = [];
  for (const candidate of input as unknown[]) {
    if (typeof candidate !== "object" || candidate === null) return null;
    const c = candidate as Record<string, unknown>;
    if (
      typeof c.id !== "string" ||
      !demoCandidateId.test(c.id) ||
      seen.has(c.id)
    )
      return null;
    seen.add(c.id);
    const declared: Declaration = {
      fullSeason: typeof c.fullSeason === "boolean" ? c.fullSeason : null,
      seasonNumber: ordinal(c.seasonNumber) ? c.seasonNumber : null,
      episodeNumbers: episodes(c.episodeNumbers),
    };
    const next = scope(target, declared);
    if (
      wire &&
      (c.fullSeason !== declared.fullSeason ||
        c.seasonNumber !== declared.seasonNumber ||
        (c.episodeNumbers !== null && declared.episodeNumbers === null) ||
        c.kind !== next.kind ||
        c.match !== next.match)
    )
      return null;
    result.push({ id: c.id, ...declared, ...next });
  }
  return result;
}

const key = (row: EpisodeKey) =>
  [row.source, row.seriesId, row.season, row.episode].join(":");

function targets(rows: readonly DemoMissingEpisode[]): EpisodeKey[] {
  return rows
    .filter(({ season }) => season > 0)
    .map(({ source, series, season, episode }) => ({
      source,
      seriesId: series.id,
      season,
      episode,
    }));
}

/** Scope metadata only; callers supply one exact authorized episode. */
export function projectDemoEpisodeCandidateScope(
  target: EpisodeKey,
  raw: unknown,
): DemoEpisodeCandidateScopes | null {
  const list = candidates(target, raw, false);
  return (
    list && {
      ...target,
      provenance: "synthetic-sonarr-release",
      candidates: list,
    }
  );
}

/** Scope metadata only, for exact available, authorized episode rows. */
export function projectDemoEpisodeCandidateScopes(
  rows: readonly DemoMissingEpisode[],
  fixtureFor: (target: EpisodeKey) => unknown,
): DemoEpisodeCandidateScopes[] {
  const result: DemoEpisodeCandidateScopes[] = [];
  for (const target of targets(rows)) {
    const scoped = projectDemoEpisodeCandidateScope(target, fixtureFor(target));
    if (!scoped) continue;
    result.push(scoped);
    if (result.length >= maxDemoEpisodeScopeGroups) break;
  }
  return result;
}

export function readDemoEpisodeCandidateScopes(
  input: unknown,
  rows: readonly DemoMissingEpisode[],
): DemoEpisodeCandidateScopes[] | null {
  if (!Array.isArray(input) || input.length > maxDemoEpisodeScopeGroups)
    return null;
  const allowed = new Map(targets(rows).map((target) => [key(target), target]));
  const result: DemoEpisodeCandidateScopes[] = [];
  for (const value of input as unknown[]) {
    if (typeof value !== "object" || value === null) return null;
    const {
      source,
      seriesId,
      season,
      episode,
      provenance,
      candidates: items,
    } = value as Record<string, unknown>;
    if (
      typeof source !== "string" ||
      typeof seriesId !== "number" ||
      !ordinal(season) ||
      !ordinal(episode) ||
      provenance !== "synthetic-sonarr-release"
    )
      return null;
    const id = key({ source, seriesId, season, episode });
    const target = allowed.get(id);
    if (!target) return null;
    allowed.delete(id);
    const list = candidates(target, items, true);
    if (!list) return null;
    result.push({ ...target, provenance, candidates: list });
  }
  return result;
}
