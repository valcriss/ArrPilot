import { z } from "zod";
import {
  maxPrivateCatalogueRows,
  maxStreamedRadarrCatalogueRows,
} from "./private-arr-catalogue-limits.js";
import {
  maxPrivateSonarrEpisodes,
  type projectPrivateSonarrEpisodes,
} from "./private-sonarr-episodes.js";
import { classifyPrivateEpisodeAvailability } from "./private-sonarr-season-coverage.js";
import type { projectPrivateCataloguePage } from "./local-mcp-private-catalogue-page.js";

const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const native = z.int().positive().max(2147483647);
const maxSeriesSamples = 5;
const count = z.int().min(0).max(maxStreamedRadarrCatalogueRows);
const episodeCount = z
  .int()
  .min(0)
  .max(maxSeriesSamples * maxPrivateSonarrEpisodes);
const sampleIdentity = z.strictObject({ seriesId: native, tvdbId: native });
export const privateMonitoringSummaryInput = z
  .strictObject({
    source,
    kind: z.enum(["sonarr", "radarr"]),
    seriesSamples: z.array(sampleIdentity).max(maxSeriesSamples).default([]),
  })
  .refine((q) =>
    q.kind === "radarr"
      ? q.seriesSamples.length === 0
      : new Set(q.seriesSamples.map((r) => r.seriesId)).size ===
        q.seriesSamples.length,
  );
type Selection = z.infer<typeof privateMonitoringSummaryInput>;
type Catalogue = Parameters<typeof projectPrivateCataloguePage>[0];
type Episode = NonNullable<
  ReturnType<typeof projectPrivateSonarrEpisodes>
>[number];

const observationCounts = z
  .strictObject({ total: count, monitored: count, unmonitored: count })
  .refine((v) => v.total === v.monitored + v.unmonitored);
const flags = z.strictObject({
  monitored: episodeCount,
  unmonitored: episodeCount,
  unknown: episodeCount,
});
const episodeCoverage = z
  .strictObject({
    coverage: z.enum(["not-requested", "unavailable", "partial", "observed"]),
    requested: z.int().min(0).max(maxSeriesSamples),
    verified: z.int().min(0).max(maxSeriesSamples),
    totalObserved: episodeCount,
    configured: flags,
    effective: flags,
    airedMissingUnmonitored: episodeCount,
    scope: z.literal("selected-series-only"),
  })
  .refine(
    (v) =>
      v.coverage ===
        (v.requested === 0
          ? "not-requested"
          : v.verified === 0
            ? "unavailable"
            : v.verified < v.requested
              ? "partial"
              : "observed") &&
      v.verified <= v.requested &&
      v.totalObserved ===
        v.configured.monitored +
          v.configured.unmonitored +
          v.configured.unknown &&
      v.totalObserved ===
        v.effective.monitored + v.effective.unmonitored + v.effective.unknown &&
      v.effective.monitored <= v.configured.monitored &&
      v.airedMissingUnmonitored <= v.effective.unmonitored,
  );

export const privateMonitoringSummaryOutput = z.union([
  z.strictObject({
    state: z.literal("unavailable"),
    source,
    kind: z.enum(["sonarr", "radarr"]),
    reason: z.enum(["catalogue-unverified", "catalogue-too-large"]),
  }),
  z.strictObject({
    state: z.literal("observed"),
    source,
    kind: z.literal("radarr"),
    observedAt: z.iso.datetime(),
    copies: observationCounts,
    scope: z.literal("verified-source-copies"),
    diskEvidence: z.literal("not-checked"),
  }),
  z.strictObject({
    state: z.literal("observed"),
    source,
    kind: z.literal("sonarr"),
    observedAt: z.iso.datetime(),
    copies: observationCounts,
    scope: z.literal("verified-source-copies"),
    episodes: episodeCoverage,
    diskEvidence: z.literal("not-checked"),
  }),
]);

/** Each sample is tied to one exact native+external series and must be
 * verified against a fresh source binding and full series flag on each side
 * of the episode read by the caller. Missing or contradictory samples are
 * excluded; their absence never means zero episodes. */
export type PrivateMonitoringEpisodeSample = {
  seriesId: number;
  tvdbId: number;
  beforeMonitored: boolean;
  afterMonitored: boolean;
  episodes: readonly Episode[];
};

function flagsFor(value: boolean | null) {
  return value === true
    ? "monitored"
    : value === false
      ? "unmonitored"
      : "unknown";
}
function validEpisodeSample(sample: PrivateMonitoringEpisodeSample) {
  if (sample.episodes.length > maxPrivateSonarrEpisodes) return false;
  const keys = new Set<string>();
  for (const ep of sample.episodes) {
    if (
      !Number.isSafeInteger(ep.seasonNumber) ||
      ep.seasonNumber < 0 ||
      !Number.isSafeInteger(ep.episodeNumber) ||
      ep.episodeNumber < 0 ||
      ![true, false, null].includes(ep.monitored) ||
      ![true, false, null].includes(ep.hasFile)
    )
      return false;
    const key = ep.seasonNumber + ":" + ep.episodeNumber;
    if (keys.has(key)) return false;
    keys.add(key);
  }
  return true;
}

/** Pure projection of a single already-authorized complete native catalogue.
 * Counts are copies, not deduplicated works. The bounded series subset never
 * becomes a whole-library episode total. No file, search or write operation. */
export function projectPrivateMonitoringSummary(
  raw: unknown,
  catalogue: Catalogue | { state: "catalogue-too-large" } | null,
  samples: readonly PrivateMonitoringEpisodeSample[],
  observedAtMs: number,
): z.infer<typeof privateMonitoringSummaryOutput> | null {
  const validated = privateMonitoringSummaryInput.safeParse(raw);
  if (
    !validated.success ||
    samples.length > maxSeriesSamples ||
    !Number.isSafeInteger(observedAtMs) ||
    observedAtMs <= 0 ||
    observedAtMs > 8640000000000000
  )
    return null;
  const q: Selection = validated.data;
  const unavailable = (
    reason: "catalogue-unverified" | "catalogue-too-large",
  ) => ({
    state: "unavailable" as const,
    source: q.source,
    kind: q.kind,
    reason,
  });
  if (!catalogue) return unavailable("catalogue-unverified");
  if ("state" in catalogue) return unavailable("catalogue-too-large");
  if (catalogue.kind !== q.kind) return unavailable("catalogue-unverified");
  const rows =
    catalogue.kind === "sonarr"
      ? catalogue.library.series
      : catalogue.library.movies;
  if (
    rows.length >
    (q.kind === "sonarr"
      ? maxPrivateCatalogueRows
      : maxStreamedRadarrCatalogueRows)
  )
    return unavailable("catalogue-too-large");
  if (
    new Set(rows.map((r) => r.id)).size !== rows.length ||
    rows.some((r) => typeof r.monitored !== "boolean")
  )
    return unavailable("catalogue-unverified");
  const monitored = rows.filter((r) => r.monitored).length;
  const base = {
    state: "observed" as const,
    source: q.source,
    observedAt: new Date(observedAtMs).toISOString(),
    copies: {
      total: rows.length,
      monitored,
      unmonitored: rows.length - monitored,
    },
    scope: "verified-source-copies" as const,
    diskEvidence: "not-checked" as const,
  };
  if (catalogue.kind === "radarr") return { ...base, kind: "radarr" };
  const episodes = {
    requested: q.seriesSamples.length,
    verified: 0,
    totalObserved: 0,
    configured: { monitored: 0, unmonitored: 0, unknown: 0 },
    effective: { monitored: 0, unmonitored: 0, unknown: 0 },
    airedMissingUnmonitored: 0,
    scope: "selected-series-only" as const,
  };
  for (const selected of q.seriesSamples) {
    const row = catalogue.library.series.find(
      (r) => r.id === selected.seriesId && r.canonicalId === selected.tvdbId,
    );
    const matches = samples.filter(
      (r) => r.seriesId === selected.seriesId && r.tvdbId === selected.tvdbId,
    );
    const sample = matches[0];
    if (
      !row ||
      matches.length !== 1 ||
      !sample ||
      sample.beforeMonitored !== row.monitored ||
      sample.afterMonitored !== row.monitored ||
      !validEpisodeSample(sample)
    )
      continue;
    episodes.verified++;
    for (const ep of sample.episodes) {
      episodes.totalObserved++;
      const configured = flagsFor(ep.monitored);
      // A known disabled parent makes any episode ineffective, logically
      // independent of its own flag. Unknown is never counted as enabled.
      const effective = flagsFor(
        row.monitored === false ? false : ep.monitored,
      );
      episodes.configured[configured]++;
      episodes.effective[effective]++;
      if (
        effective === "unmonitored" &&
        classifyPrivateEpisodeAvailability(ep, observedAtMs) === "noFileAired"
      )
        episodes.airedMissingUnmonitored++;
    }
  }
  return {
    ...base,
    kind: "sonarr",
    episodes: {
      ...episodes,
      coverage:
        episodes.requested === 0
          ? "not-requested"
          : episodes.verified === 0
            ? "unavailable"
            : episodes.verified < episodes.requested
              ? "partial"
              : "observed",
    },
  };
}
