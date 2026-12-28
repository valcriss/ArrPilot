import { createHash } from "node:crypto";
import { z } from "zod";
import {
  episodeMonitoringReadBinding,
  parseEpisodeMonitoringEvidence,
  projectEpisodeMonitoringEvidence,
  type EpisodeMonitoringEvidence,
} from "./sonarr-episode-monitoring-contract.js";

// Pinned v4.0.20.3014: SeriesEditorController.SaveAll updates optional
// Monitored and MonitorNewItems independently. See the upstream controller:
// https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Series/SeriesEditorController.cs
// Only the one explicitly reviewed field and exact series ID may be sent.
// A 202 is not verification; all configured episode/season flags and other
// context must agree on independent reads, with no explicit search or move.
const id = z.int().positive().max(2147483647);
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
export const sonarrSeriesMonitoringPolicyChange = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("series"), monitored: z.boolean() }),
  z.strictObject({
    kind: z.literal("future-seasons"),
    monitorNewItems: z.enum(["all", "none"]),
  }),
]);
export const sonarrSeriesMonitoringPolicyIntent =
  episodeMonitoringReadBinding.extend({
    operationId: z.uuidv4(),
    channel: z.enum(["web", "mcp"]),
    change: sonarrSeriesMonitoringPolicyChange,
    evidenceDigest: digest,
  });
export type SonarrSeriesMonitoringPolicyIntent = z.infer<
  typeof sonarrSeriesMonitoringPolicyIntent
>;
const singleId = z.tuple([id]);
export const nativeSeriesMonitoringPolicyPayload = z.union([
  z.strictObject({
    seriesIds: singleId,
    monitored: z.boolean(),
    moveFiles: z.literal(false),
  }),
  z.strictObject({
    seriesIds: singleId,
    monitorNewItems: z.enum(["all", "none"]),
    moveFiles: z.literal(false),
  }),
]);
const hash = (raw: unknown) =>
  createHash("sha256").update(JSON.stringify(raw)).digest("hex");
function matchesIdentity(
  i: SonarrSeriesMonitoringPolicyIntent,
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
export function summarizeSonarrSeriesMonitoringPolicy(
  e: EpisodeMonitoringEvidence,
) {
  const configuredEpisodes = e.episodes.filter((p) => p.monitored).length;
  return {
    seriesMonitored: e.series.monitored,
    monitorNewItems: e.series.monitorNewItems,
    configuredEpisodes,
    effectiveEpisodes: e.series.monitored ? configuredEpisodes : 0,
    configuredSeasons: e.series.seasons.filter((s) => s.monitored).length,
    totalEpisodes: e.episodes.length,
  };
}
export function bindSonarrSeriesMonitoringPolicy(
  rawIntent: unknown,
  rawEvidence: unknown,
) {
  const i = sonarrSeriesMonitoringPolicyIntent.safeParse(rawIntent),
    e = parseEpisodeMonitoringEvidence(rawEvidence);
  if (!i.success || !e || !matchesIdentity(i.data, e)) return null;
  const change = i.data.change;
  const next =
    change.kind === "series"
      ? { ...e, series: { ...e.series, monitored: change.monitored } }
      : {
          ...e,
          series: { ...e.series, monitorNewItems: change.monitorNewItems },
        };
  const before = summarizeSonarrSeriesMonitoringPolicy(e),
    after = summarizeSonarrSeriesMonitoringPolicy(next);
  return {
    evidence: e,
    evidenceDigest: hash([
      "sonarr-series-monitor-policy-v1",
      i.data.operationId,
      i.data.channel,
      change,
      e,
    ]),
    expectedObservationDigest: hash(next),
    before,
    after,
    next,
    changed: JSON.stringify(before) !== JSON.stringify(after),
    searchRequested: false as const,
    fileMoveRequested: false as const,
    episodeFlagsChanged: false as const,
    seasonFlagsChanged: false as const,
  };
}
export function buildNativeSonarrSeriesMonitoringPolicy(
  rawIntent: unknown,
  rawEvidence: unknown,
) {
  const i = sonarrSeriesMonitoringPolicyIntent.safeParse(rawIntent),
    bound = bindSonarrSeriesMonitoringPolicy(rawIntent, rawEvidence);
  if (!i.success || !bound || i.data.evidenceDigest !== bound.evidenceDigest)
    return null;
  if (!bound.changed) return { state: "no-change" } as const;
  const c = i.data.change,
    seriesIds = [i.data.seriesId];
  return {
    state: "ready",
    payload: nativeSeriesMonitoringPolicyPayload.parse(
      c.kind === "series"
        ? { seriesIds, monitored: c.monitored, moveFiles: false }
        : { seriesIds, monitorNewItems: c.monitorNewItems, moveFiles: false },
    ),
  } as const;
}
export function expectedSonarrSeriesMonitoringPolicy(
  rawIntent: unknown,
  rawEvidence: unknown,
) {
  if (
    buildNativeSonarrSeriesMonitoringPolicy(rawIntent, rawEvidence)?.state !==
    "ready"
  )
    return null;
  return (
    bindSonarrSeriesMonitoringPolicy(rawIntent, rawEvidence)
      ?.expectedObservationDigest ?? null
  );
}
export function matchesSonarrSeriesMonitoringPolicyObservation(
  expected: unknown,
  rawEvidence: unknown,
) {
  const e = parseEpisodeMonitoringEvidence(rawEvidence);
  return digest.safeParse(expected).success && !!e && hash(e) === expected;
}
export function projectNativeSeriesMonitoringPolicyAcceptance(
  rawIntent: unknown,
  rawEvidence: unknown,
  status: number,
  reply: unknown,
) {
  const i = sonarrSeriesMonitoringPolicyIntent.safeParse(rawIntent),
    e = parseEpisodeMonitoringEvidence(rawEvidence),
    expected = expectedSonarrSeriesMonitoringPolicy(rawIntent, rawEvidence);
  if (
    !i.success ||
    !e ||
    !expected ||
    status !== 202 ||
    !Array.isArray(reply) ||
    reply.length !== 1
  )
    return { state: "unknown" } as const;
  // The editor acknowledgement returns one series, never authoritative
  // episode state. Compare the projected series to the expected context;
  // the actual episodes must still be independently reobserved afterward.
  const projection = projectEpisodeMonitoringEvidence(
    {
      source: e.source,
      activationId: e.activationId,
      writeEpoch: e.writeEpoch,
      revision: e.revision,
    },
    reply[0],
    e.episodes.map((p) => ({
      ...p,
      seriesId: e.series.id,
      tvdbId: p.tvdbId ?? 0,
      episodeFileId: p.episodeFileId ?? 0,
    })),
  );
  return matchesSonarrSeriesMonitoringPolicyObservation(expected, projection)
    ? ({ state: "reported", seriesId: i.data.seriesId } as const)
    : ({ state: "unknown" } as const);
}
