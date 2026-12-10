import {
  isDay,
  isDemoFinaleType,
  type DemoFinaleType,
  normalizeDemoBroadcastInstant,
  maxDemoEpisodesPerSource,
  type DemoEpisodeFacts,
} from "@arrpilot/core";
import { readFixtureDay } from "./demo-fixture-day.js";

type Observation = Omit<DemoEpisodeFacts, "inProgress"> & {
  nativeId: number;
  announcedOn?: string;
  broadcastAt?: string;
  finaleType?: DemoFinaleType;
};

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
  const nativeIds = new Set<number>();
  for (const raw of value as unknown[]) {
    if (
      typeof raw !== "object" ||
      raw === null ||
      !(
        "id" in raw &&
        "seriesId" in raw &&
        "seasonNumber" in raw &&
        "episodeNumber" in raw &&
        "monitored" in raw &&
        "hasFile" in raw
      )
    )
      return null;
    const {
      id: nativeId,
      seriesId: observedSeries,
      seasonNumber: season,
      episodeNumber: episode,
      monitored,
      hasFile,
    } = raw;
    if (
      observedSeries !== seriesId ||
      typeof nativeId !== "number" ||
      !Number.isSafeInteger(nativeId) ||
      nativeId < 1 ||
      nativeIds.has(nativeId) ||
      !ordinal(season, 0) ||
      !ordinal(episode, 1) ||
      typeof monitored !== "boolean" ||
      typeof hasFile !== "boolean"
    )
      return null;
    const key = season + ":" + episode;
    if (seen.has(key)) return null;
    seen.add(key);
    nativeIds.add(nativeId);
    const airDate = "airDate" in raw ? raw.airDate : undefined;
    const rawUtc = "airDateUtc" in raw ? raw.airDateUtc : undefined;
    const finaleType = "finaleType" in raw ? raw.finaleType : undefined;
    const announcedOn = isDay(airDate) ? airDate : undefined;
    const broadcastAt = normalizeDemoBroadcastInstant(rawUtc);
    // Keep the existing missing-episode eligibility rule, even when the
    // separate broadcast clock is usable but the explicit day is invalid.
    const airedOn = airDate == null ? readFixtureDay(rawUtc) : announcedOn;
    episodes.push({
      nativeId,
      season,
      episode,
      monitored,
      hasFile,
      ...(airedOn === undefined ? {} : { airedOn }),
      ...(announcedOn === undefined ? {} : { announcedOn }),
      ...(broadcastAt === null ? {} : { broadcastAt }),
      ...(season > 0 && isDemoFinaleType(finaleType) ? { finaleType } : {}),
    });
  }
  return episodes;
}
