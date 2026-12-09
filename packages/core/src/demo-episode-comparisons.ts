import { maxDemoSources } from "./demo-library.js";
import { indexDemoWorks, type DemoWorkCopy } from "./demo-library-identity.js";
import type {
  DemoEpisodeFacts,
  DemoMissingEpisode,
  DemoMissingEpisodes,
} from "./demo-missing-episodes.js";

export const demoEpisodePeerObservations = [
  "present",
  "missing",
  "unobserved",
  "unavailable",
  "conflicting-dates",
] as const;
type PeerObservation = (typeof demoEpisodePeerObservations)[number];
export type DemoEpisodeComparison = {
  source: string;
  seriesId: number;
  season: number;
  episode: number;
  tvdbId: number;
  peers: { source: string; seriesId: number; observation: PeerObservation }[];
};

const seriesKey = (source: string, id: number) => source + ":" + id;
const episodeKey = (
  source: string,
  id: number,
  season: number,
  episode: number,
) => seriesKey(source, id) + ":" + season + ":" + episode;
type SeriesStates = DemoMissingEpisodes["seriesStates"];

export function projectDemoEpisodeComparisons(
  rows: readonly DemoMissingEpisode[],
  copies: readonly DemoWorkCopy[],
  seriesStates: SeriesStates,
  evidence: (
    source: string,
    id: number,
  ) => readonly DemoEpisodeFacts[] | undefined,
): DemoEpisodeComparison[] {
  const known = new Set(
    seriesStates.map(({ source, series }) => seriesKey(source, series.id)),
  );
  const { works } = indexDemoWorks(
    copies.filter(
      ({ kind, source, media }) =>
        kind === "sonarr" && known.has(seriesKey(source, media.id)),
    ),
  );
  const byCopy = new Map<string, (typeof works)[number]>();
  for (const work of works) {
    // No implicit selection if an instance represents a series more than once.
    if (
      work.copies.length < 2 ||
      new Set(work.copies.map(({ source }) => source)).size !==
        work.copies.length
    )
      continue;
    for (const { source, media } of work.copies)
      byCopy.set(seriesKey(source, media.id), work);
  }
  return rows.flatMap(({ source, series, season, episode, airedOn }) => {
    const work = byCopy.get(seriesKey(source, series.id));
    if (work === undefined || season === 0) return [];
    const peers: DemoEpisodeComparison["peers"] = [];
    for (const { source: peer, media } of work.copies) {
      if (peer === source) continue;
      const list = evidence(peer, media.id);
      const fact = list?.find(
        (row) => row.season === season && row.episode === episode,
      );
      const observation =
        list === undefined
          ? "unavailable"
          : fact === undefined
            ? "unobserved"
            : airedOn !== null &&
                fact.airedOn !== undefined &&
                airedOn !== fact.airedOn
              ? "conflicting-dates"
              : fact.hasFile
                ? "present"
                : "missing";
      peers.push({ source: peer, seriesId: media.id, observation });
    }
    return [
      {
        source,
        seriesId: series.id,
        season,
        episode,
        tvdbId: work.identity.id,
        peers,
      },
    ];
  });
}

function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function readDemoEpisodeComparisons(
  input: unknown,
  rows: readonly DemoMissingEpisode[],
  seriesStates: SeriesStates,
): DemoEpisodeComparison[] | null {
  if (!Array.isArray(input) || input.length > rows.length) return null;
  const byEpisode = new Map(
    rows.map((row) => [
      episodeKey(row.source, row.series.id, row.season, row.episode),
      row,
    ]),
  );
  const bySeries = new Map(
    seriesStates.map((row) => [seriesKey(row.source, row.series.id), row]),
  );
  const seen = new Set<string>();
  const result: DemoEpisodeComparison[] = [];
  for (const row of input as unknown[]) {
    if (
      typeof row !== "object" ||
      row === null ||
      !(
        "source" in row &&
        "seriesId" in row &&
        "season" in row &&
        "episode" in row &&
        "tvdbId" in row &&
        "peers" in row
      ) ||
      typeof row.source !== "string" ||
      !positive(row.seriesId) ||
      !positive(row.season) ||
      !positive(row.episode) ||
      !positive(row.tvdbId) ||
      !Array.isArray(row.peers) ||
      row.peers.length === 0 ||
      row.peers.length >= maxDemoSources
    )
      return null;
    const { source, seriesId, season, episode, tvdbId } = row;
    const key = episodeKey(source, seriesId, season, episode);
    if (!byEpisode.has(key) || seen.has(key)) return null;
    seen.add(key);
    const referredSources = new Set([source]);
    const peers: DemoEpisodeComparison["peers"] = [];
    for (const entry of row.peers as unknown[]) {
      if (
        typeof entry !== "object" ||
        entry === null ||
        !("source" in entry && "seriesId" in entry && "observation" in entry) ||
        typeof entry.source !== "string" ||
        !positive(entry.seriesId) ||
        referredSources.has(entry.source)
      )
        return null;
      const peerSeries = bySeries.get(seriesKey(entry.source, entry.seriesId));
      const peerEpisode = byEpisode.get(
        episodeKey(entry.source, entry.seriesId, season, episode),
      );
      const observation = demoEpisodePeerObservations.find(
        (value) => value === entry.observation,
      );
      if (
        peerSeries === undefined ||
        observation === undefined ||
        (observation === "unavailable") !==
          (peerSeries.episodesObservation === "unavailable") ||
        (peerSeries.episodesObservation === "empty" &&
          observation !== "unobserved") ||
        (observation === "missing" && peerEpisode === undefined) ||
        ((observation === "present" || observation === "unobserved") &&
          peerEpisode !== undefined)
      )
        return null;
      referredSources.add(entry.source);
      peers.push({
        source: entry.source,
        seriesId: entry.seriesId,
        observation,
      });
    }
    result.push({ source, seriesId, season, episode, tvdbId, peers });
  }
  return result;
}
