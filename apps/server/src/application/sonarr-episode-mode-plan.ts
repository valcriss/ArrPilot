import { createHash } from "node:crypto";
import { z } from "zod";
import {
  episodeMonitoringReadBinding,
  parseEpisodeMonitoringEvidence,
  projectEpisodeMonitoringEvidence,
  type EpisodeMonitoringEvidence,
} from "./sonarr-episode-monitoring-contract.js";

// A mode is a reviewable selection over a fresh, exact, bounded series
// snapshot, not an unrestricted native Sonarr MonitoringOptions preset.
// A replacement may require two separate native commands. This contract does
// not dispatch: later orchestration must authorize both steps, observe the
// first before the second, and stop on ambiguity or changed source/context.
const id = z.int().positive().max(2147483647),
  seasonNumber = z.int().min(0).max(999),
  episodeNumber = z.int().min(0).max(999999),
  digest = z.string().regex(/^[a-f0-9]{64}$/u);
const position = z.strictObject({ seasonNumber, episodeNumber });
const pos = (p: z.infer<typeof position>) =>
  p.seasonNumber + ":" + p.episodeNumber;
const uniquePositions = z
  .array(position)
  .min(1)
  .max(100)
  .refine((rows) => new Set(rows.map(pos)).size === rows.length);
export const sonarrEpisodeMode = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.enum([
      "all",
      "missing-file",
      "existing-file",
      "none",
      "pilot",
      "latest-season",
      "current-season",
    ]),
  }),
  z.strictObject({ kind: z.literal("future"), includeUndated: z.boolean() }),
  z.strictObject({
    kind: z.literal("recent-seasons"),
    count: z.int().min(1).max(128),
  }),
  z.strictObject({ kind: z.literal("custom"), positions: uniquePositions }),
]);
export const sonarrEpisodeModeIntent = episodeMonitoringReadBinding.extend({
  operationId: z.uuidv4(),
  channel: z.enum(["web", "mcp"]),
  strategy: z.enum(["additive", "replacement"]),
  includeSpecials: z.boolean(),
  asOfMs: z.int().positive(),
  mode: sonarrEpisodeMode,
  decisionFence: digest,
  planDigest: digest,
});
const airDate = z.strictObject({
  id,
  seasonNumber,
  episodeNumber,
  airDateMs: z.int().positive().nullable(),
});
const nativeDate = z.object({
  id,
  seriesId: id,
  seasonNumber,
  episodeNumber,
  airDateUtc: z.iso.datetime({ offset: true }).nullable().optional(),
});
const evidenceDateRows = z
  .array(airDate)
  .min(1)
  .max(1500)
  .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length);
const modeEvidenceShape = z.strictObject({
  snapshot: z.unknown(),
  airDates: evidenceDateRows,
});
const hash = (raw: unknown) =>
  createHash("sha256").update(JSON.stringify(raw)).digest("hex");
/** Both projections come from the SAME bounded native response. Missing dates
 * remain unknown, malformed dates cannot be mistaken for unknown. Do not mix
 * date observations from another read, source, or episode identity. */
export function projectSonarrEpisodeModeEvidence(
  binding: unknown,
  series: unknown,
  episodes: unknown,
) {
  const snapshot = projectEpisodeMonitoringEvidence(binding, series, episodes),
    dates = z.array(nativeDate).min(1).max(1500).safeParse(episodes);
  if (
    !snapshot ||
    !dates.success ||
    dates.data.some((e) => e.seriesId !== snapshot.series.id)
  )
    return null;
  const rows = dates.data.map((e) => ({
    id: e.id,
    seasonNumber: e.seasonNumber,
    episodeNumber: e.episodeNumber,
    airDateMs: e.airDateUtc ? Date.parse(e.airDateUtc) : null,
  }));
  return parseSonarrEpisodeModeEvidence({ snapshot, airDates: rows });
}
export function parseSonarrEpisodeModeEvidence(raw: unknown) {
  const parsed = modeEvidenceShape.safeParse(raw);
  if (!parsed.success) return null;
  const snapshot = parseEpisodeMonitoringEvidence(parsed.data.snapshot);
  if (!snapshot || parsed.data.airDates.length !== snapshot.episodes.length)
    return null;
  const airDates = [...parsed.data.airDates].sort((a, b) => a.id - b.id);
  if (
    !airDates.every(
      (r, i) =>
        r.id === snapshot.episodes[i]?.id &&
        r.seasonNumber === snapshot.episodes[i]?.seasonNumber &&
        r.episodeNumber === snapshot.episodes[i]?.episodeNumber,
    )
  )
    return null;
  return { snapshot, airDates };
}
type Episode = EpisodeMonitoringEvidence["episodes"][number];
const visible = (e: Episode, after: boolean, global: boolean) => ({
  seasonNumber: e.seasonNumber,
  episodeNumber: e.episodeNumber,
  hasFile: e.hasFile,
  before: e.monitored,
  after,
  beforeEffective: global && e.monitored,
  afterEffective: global && after,
});
const target = (e: Episode) => ({
  id: e.id,
  tvdbId: e.tvdbId,
  seasonNumber: e.seasonNumber,
  episodeNumber: e.episodeNumber,
});
const denied = { state: "not-verifiable" } as const;
function expectedRows(
  e: EpisodeMonitoringEvidence,
  remove: ReadonlySet<number>,
  add: ReadonlySet<number>,
) {
  return {
    ...e,
    episodes: e.episodes.map((p) =>
      remove.has(p.id)
        ? { ...p, monitored: false }
        : add.has(p.id)
          ? { ...p, monitored: true }
          : p,
    ),
  };
}
export function prepareSonarrEpisodeModePlan(
  rawIntent: unknown,
  rawEvidence: unknown,
) {
  const i = sonarrEpisodeModeIntent.safeParse(rawIntent),
    e = parseSonarrEpisodeModeEvidence(rawEvidence);
  if (!i.success || !e) return denied;
  const v = i.data,
    s = e.snapshot;
  if (
    v.source !== s.source ||
    v.activationId !== s.activationId ||
    v.writeEpoch !== s.writeEpoch ||
    v.revision !== s.revision ||
    v.seriesId !== s.series.id ||
    v.tvdbId !== s.series.tvdbId
  )
    return denied;
  const eligible = s.episodes.filter(
      (p) => v.includeSpecials || p.seasonNumber !== 0,
    ),
    seasons = [
      ...new Set(
        s.series.seasons.map((p) => p.seasonNumber).filter((n) => n > 0),
      ),
    ].sort((a, b) => a - b),
    mode = v.mode;
  const airDates = new Map(e.airDates.map((a) => [a.id, a.airDateMs]));
  let selected: Episode[] = [];
  switch (mode.kind) {
    case "all":
      selected = eligible;
      break;
    case "none":
      selected = [];
      break;
    case "missing-file":
      selected = eligible.filter((p) => !p.hasFile);
      break;
    case "existing-file":
      selected = eligible.filter((p) => p.hasFile);
      break;
    case "future":
      selected = eligible.filter((p) => {
        const time = airDates.get(p.id);
        return time === null
          ? mode.includeUndated
          : time !== undefined && time >= v.asOfMs;
      });
      break;
    case "pilot":
      selected = eligible.filter(
        (p) => p.seasonNumber === seasons[0] && p.episodeNumber === 1,
      );
      if (selected.length !== 1) return denied;
      break;
    case "current-season": {
      // Current means the highest regular season with a known episode airing
      // at or before the captured reference. Future-only or undated seasons
      // cannot be silently assumed to be the current one.
      const current = eligible
        .filter(
          (p) =>
            p.seasonNumber > 0 &&
            airDates.get(p.id) !== null &&
            (airDates.get(p.id) ?? Infinity) <= v.asOfMs,
        )
        .map((p) => p.seasonNumber);
      if (!current.length) return denied;
      const n = Math.max(...current);
      selected = eligible.filter((p) => p.seasonNumber === n);
      break;
    }
    case "latest-season":
      selected = eligible.filter((p) => p.seasonNumber === seasons.at(-1));
      if (!selected.length) return denied;
      break;
    case "recent-seasons": {
      const n = new Set(seasons.slice(-mode.count));
      selected = eligible.filter((p) => n.has(p.seasonNumber));
      if (!selected.length) return denied;
      break;
    }
    case "custom": {
      const chosen = new Set(mode.positions.map(pos));
      selected = eligible.filter((p) => chosen.has(pos(p)));
      if (selected.length !== chosen.size) return denied;
      break;
    }
  }
  const selectedIds = new Set(selected.map((p) => p.id));
  const additions = selected.filter((p) => !p.monitored),
    removals =
      v.strategy === "replacement"
        ? eligible.filter((p) => p.monitored && !selectedIds.has(p.id))
        : [];
  const removed = new Set(removals.map((p) => p.id)),
    added = new Set(additions.map((p) => p.id));
  const totalChanges = removals.length + additions.length;
  const summary = {
    configured: s.episodes.filter((p) => p.monitored).length,
    eligible: eligible.length,
    selected: selected.length,
    additions: additions.length,
    removals: removals.length,
    untouchedSpecials: s.episodes.filter(
      (p) => p.seasonNumber === 0 && !v.includeSpecials,
    ).length,
    eligibleUndated: eligible.filter((p) => airDates.get(p.id) === null).length,
    seriesMonitored: s.series.monitored,
  };
  // The entire intent and original snapshot, including dates, are bound before
  // any native confirmation. Digest creation intentionally omits planDigest.
  const { planDigest: _ignored, ...identity } = v;
  void _ignored;
  const planDigest = hash(["sonarr-episode-mode-plan-v1", identity, e]);
  if (totalChanges > 100)
    return {
      state: "too-many-changes",
      planDigest,
      summary,
      limit: 100,
    } as const;
  if (additions.length && !s.series.monitored)
    return { state: "series-disabled", planDigest, summary } as const;
  const intermediate = expectedRows(s, removed, new Set()),
    after = expectedRows(s, removed, added);
  return {
    state: totalChanges ? "ready" : "already-configured",
    planDigest,
    summary,
    selected: selected.map((p) => visible(p, true, s.series.monitored)),
    changes: [
      ...removals.map((p) => visible(p, false, s.series.monitored)),
      ...additions.map((p) => visible(p, true, s.series.monitored)),
    ],
    // Private targets remain internal. Never expose native IDs through Web/MCP.
    steps: [
      ...(removals.length
        ? [
            {
              operation: "remove-only" as const,
              targets: removals.map(target),
              beforeDigest: hash(s),
              afterDigest: hash(intermediate),
              beforeModeDigest: hash(e),
              afterModeDigest: hash({
                snapshot: intermediate,
                airDates: e.airDates,
              }),
            },
          ]
        : []),
      ...(additions.length
        ? [
            {
              operation: "add-only" as const,
              targets: additions.map(target),
              beforeDigest: hash(intermediate),
              afterDigest: hash(after),
              beforeModeDigest: hash({
                snapshot: intermediate,
                airDates: e.airDates,
              }),
              afterModeDigest: hash({ snapshot: after, airDates: e.airDates }),
            },
          ]
        : []),
    ],
    expectedFinalDigest: hash(after),
    initialObservationDigest: hash(s),
    seriesActivationRequested: false as const,
    seasonFlagsChanged: false as const,
    futurePolicyChanged: false as const,
    searchRequested: false as const,
    fileMoveRequested: false as const,
    downloadCancellation: false as const,
    atomic: false as const,
  } as const;
}
/** Caller must use the exact reviewed digest and current complete observation.
 * This function only validates the plan, never provides dispatch authority. */
export function confirmSonarrEpisodeModePlan(
  rawIntent: unknown,
  rawEvidence: unknown,
) {
  const i = sonarrEpisodeModeIntent.safeParse(rawIntent);
  if (!i.success) return null;
  const p = prepareSonarrEpisodeModePlan(i.data, rawEvidence);
  return p.state === "ready" && p.planDigest === i.data.planDigest ? p : null;
}

/** Require exact dates, full identities, file and monitoring flags before
 * and after every child. A matching native receipt alone is not enough to
 * permit the next child; its evidence includes no airing-date fields. */
export function matchesEpisodeModeStepEvidence(
  expectedModeDigest: unknown,
  raw: unknown,
) {
  const d = digest.safeParse(expectedModeDigest),
    e = parseSonarrEpisodeModeEvidence(raw);
  return d.success && e !== null && d.data === hash(e);
}
