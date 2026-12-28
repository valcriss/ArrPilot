import { z } from "zod";
import {
  privateSonarrLookupInput,
  privateSonarrLookupOutput,
} from "./private-sonarr-title-lookup.js";
import { readRadarrPreparationReferences } from "./private-radarr-movie-preparation.js";
// Sonarr v4.0.20.3014: AddSeriesService applies explicit seasons;
// RefreshSeriesService preserves existing season flags and independently
// applies MonitorNewItems to new seasons; EpisodeMonitoredService.Skip
// leaves initial episode flags derived from season information. This is
// a consultative plan, not permission to send a native POST.
const source = privateSonarrLookupInput.shape.source,
  id = z.int().positive().max(2147483647);
const season = z.int().min(0).max(999);
const seasons = z
  .array(season)
  .max(128)
  .refine((a) => new Set(a).size === a.length);
const label = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine(
    (v) =>
      !/[\p{C}<>\\/]/u.test(v) &&
      !/(?:api[ _-]?key|password|token)\s*[:=]/iu.test(v),
  );
const title = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((v) => !/\p{C}/u.test(v));
const ref = z.strictObject({ id, label });
const refs = z
  .strictObject({
    profiles: z.array(ref).max(64),
    folders: z.array(ref).max(64),
    tags: z.array(ref).max(128),
  })
  .refine((r) =>
    Object.values(r).every(
      (a) => new Set(a.map((x) => x.id)).size === a.length,
    ),
  );
const seriesType = z.enum(["standard", "anime", "daily"]);
const mode = z.enum([
  "automatic-search",
  "manual-later",
  "monitor-only",
  "unmonitored",
]);
const selectionKind = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("all") }),
  z.strictObject({ kind: z.literal("first") }),
  z.strictObject({ kind: z.literal("last") }),
  z.strictObject({ kind: z.literal("last-n"), count: z.int().min(1).max(128) }),
  z.strictObject({ kind: z.literal("exact"), seasons: seasons.min(1) }),
  z.strictObject({ kind: z.literal("future-seasons-only") }),
  z.strictObject({ kind: z.literal("none") }),
  z.strictObject({
    kind: z.literal("episodes"),
    episodes: z
      .array(
        z.strictObject({
          seasonNumber: season,
          episodeNumber: z.int().min(0).max(999999),
        }),
      )
      .min(1)
      .max(100)
      .refine(
        (v) =>
          new Set(v.map((e) => e.seasonNumber + ":" + e.episodeNumber)).size ===
          v.length,
      ),
  }),
]);
export const seriesAdditionSelection = z.strictObject({
  profileId: id,
  folderId: id,
  tagIds: z
    .array(id)
    .max(30)
    .refine((a) => new Set(a).size === a.length),
  seriesType,
  seasonFolder: z.boolean(),
  mode,
  seasonSelection: selectionKind,
  includeSpecials: z.boolean(),
  futureSeasons: z.boolean(),
});
export const privateSonarrSeriesPreparationInput = z.strictObject({
  source,
  tvdbId: id,
  selection: seriesAdditionSelection.optional(),
});
const reason = z.enum([
  "season-metadata-unavailable",
  "season-selection-unavailable",
  "specials-not-confirmed",
  "inconsistent-monitoring-mode",
  "episode-selection-not-qualified",
]);
const seasonFlag = z.strictObject({
  seasonNumber: season,
  monitored: z.boolean(),
});
const seasonFlags = z
  .array(seasonFlag)
  .max(128)
  .refine((a) => new Set(a.map((x) => x.seasonNumber)).size === a.length);
const plan = z
  .strictObject({
    selectedSeasons: seasons,
    seasonFlags,
    monitorNewItems: z.enum(["all", "none"]),
    nativeMonitor: z.enum(["skip", "none"]),
    monitored: z.boolean(),
    searchForMissingEpisodes: z.boolean(),
    searchForCutoffUnmetEpisodes: z.literal(false),
  })
  .refine(
    (v) =>
      v.selectedSeasons.length ===
        v.seasonFlags.filter((x) => x.monitored).length &&
      v.seasonFlags.every(
        (x) => x.monitored === v.selectedSeasons.includes(x.seasonNumber),
      ) &&
      v.monitored ===
        (v.selectedSeasons.length > 0 || v.monitorNewItems === "all") &&
      (v.nativeMonitor === "none") === !v.monitored &&
      (!v.searchForMissingEpisodes || v.selectedSeasons.length > 0),
  );
type Plan = z.infer<typeof plan>;
type Reason = z.infer<typeof reason>;
export function resolveSonarrSeasonPlan(
  known: unknown,
  raw: unknown,
): { state: "planned"; plan: Plan } | { state: "blocked"; reason: Reason } {
  const valid = seriesAdditionSelection.safeParse(raw);
  if (!valid.success)
    return { state: "blocked", reason: "inconsistent-monitoring-mode" };
  const s = valid.data,
    k = s.seasonSelection;
  if (k.kind === "episodes")
    return { state: "blocked", reason: "episode-selection-not-qualified" };
  const knownParsed = seasons.min(1).safeParse(known);
  if (!knownParsed.success)
    return { state: "blocked", reason: "season-metadata-unavailable" };
  const available = [...knownParsed.data].sort((a, b) => a - b),
    normal = available.filter((x) => x > 0);
  let picked: number[] = [];
  if (k.kind === "none" || k.kind === "future-seasons-only") {
    if (
      s.includeSpecials ||
      (k.kind === "none"
        ? s.mode !== "unmonitored" || s.futureSeasons
        : !s.futureSeasons ||
          s.mode === "unmonitored" ||
          s.mode === "automatic-search")
    )
      return { state: "blocked", reason: "inconsistent-monitoring-mode" };
  } else {
    if (s.mode === "unmonitored")
      return { state: "blocked", reason: "inconsistent-monitoring-mode" };
    if (k.kind === "exact") {
      if (k.seasons.some((n) => !available.includes(n)))
        return { state: "blocked", reason: "season-selection-unavailable" };
      if (k.seasons.includes(0) !== s.includeSpecials)
        return { state: "blocked", reason: "specials-not-confirmed" };
      picked = [...k.seasons];
    } else {
      switch (k.kind) {
        case "all":
          picked = normal;
          break;
        case "first":
          picked = normal.slice(0, 1);
          break;
        case "last":
          picked = normal.slice(-1);
          break;
        case "last-n":
          if (k.count > normal.length)
            return { state: "blocked", reason: "season-selection-unavailable" };
          picked = normal.slice(-k.count);
          break;
      }
      if (s.includeSpecials) {
        if (!available.includes(0))
          return { state: "blocked", reason: "season-selection-unavailable" };
        picked = [...picked, 0];
      }
    }
    if (!picked.length)
      return { state: "blocked", reason: "season-selection-unavailable" };
  }
  picked.sort((a, b) => a - b);
  const monitored = picked.length > 0 || s.futureSeasons;
  const proposal = plan.parse({
    selectedSeasons: picked,
    seasonFlags: available.map((seasonNumber) => ({
      seasonNumber,
      monitored: picked.includes(seasonNumber),
    })),
    monitorNewItems: s.futureSeasons ? "all" : "none",
    nativeMonitor: monitored ? "skip" : "none",
    monitored,
    searchForMissingEpisodes: s.mode === "automatic-search",
    searchForCutoffUnmetEpisodes: false,
  });
  return { state: "planned", plan: proposal };
}
const existing = z.strictObject({
  nativeId: id,
  tvdbId: id,
  title,
  year: z.int().min(1800).max(9999).nullable(),
  monitored: z.boolean().nullable(),
  profileId: id.nullable(),
  seasons: seasonFlags.nullable(),
});
const nativeExisting = z.object({
  id,
  tvdbId: id,
  title,
  year: z.union([z.int().min(1800).max(9999), z.literal(0)]).nullish(),
  monitored: z.boolean().nullish(),
  qualityProfileId: z.union([id, z.literal(0)]).nullish(),
  seasons: z
    .array(z.object({ seasonNumber: season, monitored: z.boolean() }))
    .max(128)
    .nullish(),
});
export function readExactSonarrRegistration(tvdbId: number, bytes: Uint8Array) {
  if (!id.safeParse(tvdbId).success || bytes.byteLength > 256 * 1024)
    return null;
  try {
    const rows = z
      .array(nativeExisting)
      .max(1)
      .safeParse(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
      );
    if (!rows.success) return null;
    const r = rows.data[0];
    if (!r) return { state: "not-observed" as const };
    if (r.tvdbId !== tvdbId) return null;
    const a = existing.safeParse({
      nativeId: r.id,
      tvdbId: r.tvdbId,
      title: r.title,
      year: r.year || null,
      monitored: r.monitored ?? null,
      profileId: r.qualityProfileId || null,
      seasons: r.seasons ?? null,
    });
    return a.success ? { state: "existing" as const, series: a.data } : null;
  } catch {
    return null;
  }
}
export const readSonarrPreparationReferences = readRadarrPreparationReferences;
const series = z.strictObject({
  tvdbId: id,
  title,
  year: z.int().min(1800).max(9999).nullable(),
  seriesType: seriesType.nullable(),
  seasons: seasons.nullable(),
});
const base = { source, tvdbId: id };
const ready = {
  ...base,
  series,
  references: refs,
  registration: z.literal("not-observed"),
  authorization: z.literal("not-granted"),
  observedAtMs: z.int().positive(),
};
const settings = z.strictObject({
  profile: ref,
  folder: ref,
  tags: z.array(ref).max(30),
  seriesType,
  seasonFolder: z.boolean(),
  mode,
  plan,
  authorization: z.literal("not-granted"),
});
export const privateSonarrSeriesPreparationOutput = z
  .discriminatedUnion("state", [
    z.strictObject({ state: z.literal("unavailable"), ...base }),
    z.strictObject({ state: z.literal("incompatible"), ...base }),
    z.strictObject({
      state: z.literal("existing"),
      ...base,
      series: existing,
      registration: z.literal("observed"),
      authorization: z.literal("not-granted"),
    }),
    z.strictObject({ state: z.literal("metadata-not-resolved"), ...base }),
    z.strictObject({ state: z.literal("registration-conflict"), ...base }),
    z.strictObject({ state: z.literal("choose-settings"), ...ready }),
    z.strictObject({ state: z.literal("settings-unavailable"), ...ready }),
    z.strictObject({ state: z.literal("selection-blocked"), ...ready, reason }),
    z.strictObject({ state: z.literal("prepared"), ...ready, settings }),
  ])
  .refine((v) => {
    if ("series" in v && v.series.tvdbId !== v.tvdbId) return false;
    if (v.state !== "prepared") return true;
    const s = v.settings;
    const same = (
      x: { id: number; label: string },
      y: { id: number; label: string },
    ) => x.id === y.id && x.label === y.label;
    return (
      v.references.profiles.some((x) => same(x, s.profile)) &&
      v.references.folders.some((x) => same(x, s.folder)) &&
      s.tags.every((x) => v.references.tags.some((y) => same(x, y))) &&
      s.plan.monitored === (s.mode !== "unmonitored") &&
      s.plan.searchForMissingEpisodes === (s.mode === "automatic-search") &&
      v.series.seasons !== null &&
      s.plan.seasonFlags.length === v.series.seasons.length &&
      s.plan.seasonFlags.every((x) =>
        v.series.seasons?.includes(x.seasonNumber),
      )
    );
  });
export function projectSonarrSeriesPreparation(
  raw: unknown,
  registration: ReturnType<typeof readExactSonarrRegistration>,
  lookup: unknown,
  referenceRows: unknown,
  observedAtMs = Date.now(),
): z.infer<typeof privateSonarrSeriesPreparationOutput> | null {
  const q = privateSonarrSeriesPreparationInput.safeParse(raw);
  if (!q.success || !Number.isSafeInteger(observedAtMs) || observedAtMs <= 0)
    return null;
  const { source, tvdbId, selection } = q.data,
    base = { source, tvdbId };
  if (!registration) return { state: "unavailable", ...base };
  if (registration.state === "existing") {
    if (registration.series.tvdbId !== tvdbId)
      return { state: "unavailable", ...base };
    return {
      state: "existing",
      ...base,
      series: registration.series,
      registration: "observed",
      authorization: "not-granted",
    };
  }
  const lookupResult = privateSonarrLookupOutput.safeParse(lookup);
  if (
    !lookupResult.success ||
    lookupResult.data.source !== source ||
    lookupResult.data.state === "unavailable"
  )
    return { state: "unavailable", ...base };
  if (lookupResult.data.state === "incompatible")
    return { state: "incompatible", ...base };
  const v = lookupResult.data,
    candidate = v.candidates[0];
  if (
    v.conflicting ||
    v.truncated ||
    v.candidates.length !== 1 ||
    candidate?.tvdbId !== tvdbId
  )
    return { state: "metadata-not-resolved", ...base };
  if (candidate.reportedNativeId !== null)
    return { state: "registration-conflict", ...base };
  const references = refs.safeParse(referenceRows);
  if (!references.success) return { state: "unavailable", ...base };
  const prepared = {
    ...base,
    series: {
      tvdbId,
      title: candidate.title,
      year: candidate.year,
      seasons: candidate.seasons,
      seriesType: candidate.seriesType,
    },
    references: references.data,
    registration: "not-observed" as const,
    authorization: "not-granted" as const,
    observedAtMs,
  };
  if (!selection) return { state: "choose-settings", ...prepared };
  const profile = prepared.references.profiles.find(
      (r) => r.id === selection.profileId,
    ),
    folder = prepared.references.folders.find(
      (r) => r.id === selection.folderId,
    ),
    tags = prepared.references.tags.filter((r) =>
      selection.tagIds.includes(r.id),
    );
  if (!profile || !folder || tags.length !== selection.tagIds.length)
    return { state: "settings-unavailable", ...prepared };
  const resolved = resolveSonarrSeasonPlan(candidate.seasons, selection);
  if (resolved.state === "blocked")
    return { state: "selection-blocked", ...prepared, reason: resolved.reason };
  const output = privateSonarrSeriesPreparationOutput.safeParse({
    state: "prepared",
    ...prepared,
    settings: {
      profile,
      folder,
      tags,
      seriesType: selection.seriesType,
      seasonFolder: selection.seasonFolder,
      mode: selection.mode,
      plan: resolved.plan,
      authorization: "not-granted",
    },
  });
  return output.success ? output.data : null;
}
