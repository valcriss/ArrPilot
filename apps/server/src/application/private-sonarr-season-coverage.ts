import { z } from "zod";
import {
  maxPrivateSonarrEpisodes,
  type projectPrivateSonarrEpisodes,
} from "./private-sonarr-episodes.js";

const count = z.int().min(0).max(maxPrivateSonarrEpisodes);
export const privateSonarrSeasonCoverage = z.strictObject({
  seasonNumber: z.int().min(0),
  total: count,
  reported: count,
  noFileAired: count,
  noFileFuture: count,
  noFileDateUnknown: count,
  unknown: count,
});
export type PrivateSonarrSeasonCoverage = z.infer<
  typeof privateSonarrSeasonCoverage
>;

const availabilityStates = [
  "reported",
  "noFileAired",
  "noFileFuture",
  "noFileDateUnknown",
  "unknown",
] as const;
export const privateEpisodeAvailability = z.enum(availabilityStates);

export function classifyPrivateEpisodeAvailability(
  episode: { hasFile: boolean | null; airDateUtc: string | null },
  asOf: number,
): z.infer<typeof privateEpisodeAvailability> {
  if (episode.hasFile === true) return "reported";
  if (episode.hasFile !== false) return "unknown";
  const airedAt = Date.parse(episode.airDateUtc ?? "");
  if (!Number.isFinite(airedAt) || !Number.isFinite(asOf))
    return "noFileDateUnknown";
  return airedAt > asOf ? "noFileFuture" : "noFileAired";
}

export function summarizePrivateSonarrSeasons(
  episodes: NonNullable<ReturnType<typeof projectPrivateSonarrEpisodes>>,
  asOf: number,
): PrivateSonarrSeasonCoverage[] {
  const seasons = new Map<number, PrivateSonarrSeasonCoverage>();
  for (const episode of episodes) {
    const row = seasons.get(episode.seasonNumber) ?? {
      seasonNumber: episode.seasonNumber,
      total: 0,
      reported: 0,
      noFileAired: 0,
      noFileFuture: 0,
      noFileDateUnknown: 0,
      unknown: 0,
    };
    row.total++;
    row[classifyPrivateEpisodeAvailability(episode, asOf)]++;
    seasons.set(row.seasonNumber, row);
  }
  return [...seasons.values()].sort((a, b) => a.seasonNumber - b.seasonNumber);
}
