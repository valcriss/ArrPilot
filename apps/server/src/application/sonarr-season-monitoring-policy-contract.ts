import { createHash } from "node:crypto";
import { z } from "zod";
import {
  episodeMonitoringReadBinding,
  parseEpisodeMonitoringEvidence,
  type EpisodeMonitoringEvidence,
} from "./sonarr-episode-monitoring-contract.js";

// Pinned v4.0.20.3014: SeasonPassController.UpdateAll with no global
// Monitored and no MonitoringOptions calls UpdateSeries(series, false).
// This changes only the selected configured season flag, NOT existing episode
// flags. It is not the full-series PUT which rewrites episodes by season.
// https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/SeasonPass/SeasonPassController.cs
// https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/NzbDrone.Core/Tv/EpisodeMonitoredService.cs
const id = z.int().positive().max(2147483647),
  digest = z.string().regex(/^[a-f0-9]{64}$/u),
  seasonNumber = z.int().min(0).max(999);
export const sonarrSeasonMonitoringPolicyChange = z
  .strictObject({
    seasonNumber,
    monitored: z.boolean(),
    includeSpecials: z.boolean(),
  })
  .refine((c) => c.includeSpecials === (c.seasonNumber === 0));
export const sonarrSeasonMonitoringPolicyIntent =
  episodeMonitoringReadBinding.extend({
    operationId: z.uuidv4(),
    channel: z.enum(["web", "mcp"]),
    change: sonarrSeasonMonitoringPolicyChange,
    evidenceDigest: digest,
  });
export type SonarrSeasonMonitoringPolicyIntent = z.infer<
  typeof sonarrSeasonMonitoringPolicyIntent
>;
// One native series and one existing season, no optional global flag or
// MonitoringOptions, no generic payload, no series resource replacement.
export const nativeSeasonMonitoringPolicyPayload = z.strictObject({
  series: z.tuple([
    z.strictObject({
      id,
      seasons: z.tuple([
        z.strictObject({ seasonNumber, monitored: z.boolean() }),
      ]),
    }),
  ]),
});
const hash = (raw: unknown) =>
  createHash("sha256").update(JSON.stringify(raw)).digest("hex");
function matchesIdentity(
  i: SonarrSeasonMonitoringPolicyIntent,
  e: EpisodeMonitoringEvidence,
) {
  return (
    i.source === e.source &&
    i.activationId === e.activationId &&
    i.writeEpoch === e.writeEpoch &&
    i.revision === e.revision &&
    i.seriesId === e.series.id &&
    i.tvdbId === e.series.tvdbId
  );
}
export function summarizeSonarrSeasonMonitoringPolicy(
  e: EpisodeMonitoringEvidence,
  n: number,
) {
  const s = e.series.seasons.find((v) => v.seasonNumber === n);
  if (!s) return null;
  const episodes = e.episodes.filter((p) => p.seasonNumber === n),
    configuredEpisodes = episodes.filter((p) => p.monitored).length;
  return {
    seasonNumber: n,
    seriesMonitored: e.series.monitored,
    seasonConfigured: s.monitored,
    seasonEffective: e.series.monitored && s.monitored,
    monitorNewItems: e.series.monitorNewItems,
    configuredEpisodes,
    effectiveEpisodes: e.series.monitored ? configuredEpisodes : 0,
    totalEpisodes: episodes.length,
  };
}
export function bindSonarrSeasonMonitoringPolicy(
  rawIntent: unknown,
  rawEvidence: unknown,
) {
  const i = sonarrSeasonMonitoringPolicyIntent.safeParse(rawIntent),
    e = parseEpisodeMonitoringEvidence(rawEvidence);
  if (!i.success || !e || !matchesIdentity(i.data, e)) return null;
  const c = i.data.change,
    before = summarizeSonarrSeasonMonitoringPolicy(e, c.seasonNumber);
  if (!before) return null;
  const next = {
    ...e,
    series: {
      ...e.series,
      seasons: e.series.seasons.map((s) =>
        s.seasonNumber === c.seasonNumber
          ? { ...s, monitored: c.monitored }
          : s,
      ),
    },
  };
  const after = summarizeSonarrSeasonMonitoringPolicy(next, c.seasonNumber)!;
  return {
    evidence: e,
    evidenceDigest: hash([
      "sonarr-season-monitor-policy-v1",
      i.data.operationId,
      i.data.channel,
      c,
      e,
    ]),
    expectedObservationDigest: hash(next),
    before,
    after,
    next,
    changed: before.seasonConfigured !== after.seasonConfigured,
    searchRequested: false as const,
    fileMoveRequested: false as const,
    episodeFlagsChanged: false as const,
    seriesFlagChanged: false as const,
    futureSeasonPolicyChanged: false as const,
  };
}
export function buildNativeSonarrSeasonMonitoringPolicy(
  rawIntent: unknown,
  rawEvidence: unknown,
) {
  const i = sonarrSeasonMonitoringPolicyIntent.safeParse(rawIntent),
    bound = bindSonarrSeasonMonitoringPolicy(rawIntent, rawEvidence);
  if (!i.success || !bound || i.data.evidenceDigest !== bound.evidenceDigest)
    return null;
  if (!bound.changed) return { state: "no-change" } as const;
  return {
    state: "ready",
    payload: nativeSeasonMonitoringPolicyPayload.parse({
      series: [
        {
          id: i.data.seriesId,
          seasons: [
            {
              seasonNumber: i.data.change.seasonNumber,
              monitored: i.data.change.monitored,
            },
          ],
        },
      ],
    }),
  } as const;
}
export function expectedSonarrSeasonMonitoringPolicy(
  rawIntent: unknown,
  rawEvidence: unknown,
) {
  if (
    buildNativeSonarrSeasonMonitoringPolicy(rawIntent, rawEvidence)?.state !==
    "ready"
  )
    return null;
  return (
    bindSonarrSeasonMonitoringPolicy(rawIntent, rawEvidence)
      ?.expectedObservationDigest ?? null
  );
}
export function matchesSonarrSeasonMonitoringPolicyObservation(
  expected: unknown,
  rawEvidence: unknown,
) {
  const e = parseEpisodeMonitoringEvidence(rawEvidence);
  return digest.safeParse(expected).success && !!e && hash(e) === expected;
}
/** Empty native acknowledgement is deliberately not verification, nor a
 * source of identity. Identity comes exclusively from the bound intent. */
export function projectNativeSeasonMonitoringPolicyAcceptance(
  rawIntent: unknown,
  rawEvidence: unknown,
  status: number,
  reply: unknown,
) {
  const i = sonarrSeasonMonitoringPolicyIntent.safeParse(rawIntent);
  return i.success &&
    status === 202 &&
    z.strictObject({}).safeParse(reply).success &&
    buildNativeSonarrSeasonMonitoringPolicy(rawIntent, rawEvidence)?.state ===
      "ready"
    ? ({ state: "reported", seriesId: i.data.seriesId } as const)
    : ({ state: "unknown" } as const);
}
