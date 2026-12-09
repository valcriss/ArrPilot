import {
  isDay,
  maxDemoEpisodesPerSource,
  type DemoEpisodeFacts,
} from "@arrpilot/core";
import { readFixtureDay } from "./demo-fixture-day.js";

type Observation = Omit<DemoEpisodeFacts, "inProgress">;

function ordinal(value: unknown, min: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= 9999
  );
}

/** One bounded episode list from the isolated fixture catalogue. Structural
 * ambiguity invalidates the batch; a bad optional date is merely unknown. */
export function projectDemoSonarrEpisodes(
  seriesId: number,
  value: unknown,
): Observation[] | null {
  if (!Array.isArray(value) || value.length > maxDemoEpisodesPerSource)
    return null;
  const episodes: Observation[] = [];
  const seen = new Set<string>();
  for (const raw of value as unknown[]) {
    if (
      typeof raw !== "object" ||
      raw === null ||
      !(
        "seriesId" in raw &&
        "seasonNumber" in raw &&
        "episodeNumber" in raw &&
        "monitored" in raw &&
        "hasFile" in raw
      )
    )
      return null;
    const {
      seriesId: observedSeries,
      seasonNumber: season,
      episodeNumber: episode,
      monitored,
      hasFile,
    } = raw;
    if (
      observedSeries !== seriesId ||
      !ordinal(season, 0) ||
      !ordinal(episode, 1) ||
      typeof monitored !== "boolean" ||
      typeof hasFile !== "boolean"
    )
      return null;
    const key = season + ":" + episode;
    if (seen.has(key)) return null;
    seen.add(key);
    const airDate = "airDate" in raw ? raw.airDate : undefined;
    const airedOn =
      airDate == null
        ? readFixtureDay("airDateUtc" in raw ? raw.airDateUtc : undefined)
        : isDay(airDate)
          ? airDate
          : undefined;
    episodes.push({
      season,
      episode,
      monitored,
      hasFile,
      ...(airedOn === undefined ? {} : { airedOn }),
    });
  }
  return episodes;
}
