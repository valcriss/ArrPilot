import { z } from "zod";
export type PreparationKind = "movie" | "series";
const id = z.int().positive().max(2147483647),
  season = z.int().min(0).max(999),
  year = z.int().min(1800).max(9999);
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const unique = (v: readonly number[]) => new Set(v).size === v.length;
const seasons = z.array(season).max(128).refine(unique);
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
const profileLabel = z.union([z.literal("HD - 720p/1080p"), label]);
const title = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((v) => !/\p{C}/u.test(v));
const ref = z.strictObject({ id, label }),
  profileRef = z.strictObject({ id, label: profileLabel });
const distinct = (r: readonly { id: number }[]) => unique(r.map((x) => x.id));
const refs = z.strictObject({
  profiles: z.array(profileRef).max(64).refine(distinct),
  folders: z.array(ref).max(64).refine(distinct),
  tags: z.array(ref).max(128).refine(distinct),
});
const seriesRefs = z.strictObject({
  profiles: z.array(ref).max(64).refine(distinct),
  folders: z.array(ref).max(64).refine(distinct),
  tags: z.array(ref).max(128).refine(distinct),
});
const mode = z.enum([
  "automatic-search",
  "manual-later",
  "monitor-only",
  "unmonitored",
]);
const seriesType = z.enum(["standard", "anime", "daily"]);
const common = {
  profileId: id,
  folderId: id,
  tagIds: z.array(id).max(30).refine(unique),
  mode,
};
export const movieSelection = z.strictObject({
  ...common,
  minimumAvailability: z.enum(["announced", "inCinemas", "released"]),
});
const seasonSelection = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("all") }),
  z.strictObject({ kind: z.literal("first") }),
  z.strictObject({ kind: z.literal("last") }),
  z.strictObject({ kind: z.literal("last-n"), count: z.int().min(1).max(128) }),
  z.strictObject({
    kind: z.literal("exact"),
    seasons: z.array(season).min(1).max(128).refine(unique),
  }),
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
export const seriesSelection = z.strictObject({
  ...common,
  seriesType,
  seasonFolder: z.boolean(),
  seasonSelection,
  includeSpecials: z.boolean(),
  futureSeasons: z.boolean(),
});
export type MovieSelection = z.infer<typeof movieSelection>;
export type SeriesSelection = z.infer<typeof seriesSelection>;
export type PreparationSelection = MovieSelection | SeriesSelection;
const movieQuery = z.strictObject({
  source,
  tmdbId: id,
  selection: movieSelection.optional(),
});
const seriesQuery = z.strictObject({
  source,
  tvdbId: id,
  selection: seriesSelection.optional(),
});
type Query = z.infer<typeof movieQuery> | z.infer<typeof seriesQuery>;
const movieBase = { source, tmdbId: id },
  seriesBase = { source, tvdbId: id };
const movie = z.strictObject({
  tmdbId: id,
  title,
  year: year.nullable(),
  imdbId: z
    .string()
    .regex(/^tt[0-9]{7,12}$/u)
    .nullable(),
});
const series = z.strictObject({
  tvdbId: id,
  title,
  year: year.nullable(),
  seriesType: seriesType.nullable(),
  seasons: seasons.nullable(),
});
const flag = z.strictObject({ seasonNumber: season, monitored: z.boolean() });
const flags = z
  .array(flag)
  .max(128)
  .refine((v) => unique(v.map((x) => x.seasonNumber)));
const plan = z.strictObject({
  selectedSeasons: seasons,
  seasonFlags: flags,
  monitorNewItems: z.enum(["all", "none"]),
  nativeMonitor: z.enum(["skip", "none"]),
  monitored: z.boolean(),
  searchForMissingEpisodes: z.boolean(),
  searchForCutoffUnmetEpisodes: z.literal(false),
});
const movieReady = {
  ...movieBase,
  movie,
  references: refs,
  registration: z.literal("not-observed"),
  authorization: z.literal("not-granted"),
  observedAtMs: z.int().positive(),
};
const seriesReady = {
  ...seriesBase,
  series,
  references: seriesRefs,
  registration: z.literal("not-observed"),
  authorization: z.literal("not-granted"),
  observedAtMs: z.int().positive(),
};
const movieSettings = z.strictObject({
  profile: profileRef,
  folder: ref,
  tags: z.array(ref).max(30).refine(distinct),
  minimumAvailability: movieSelection.shape.minimumAvailability,
  mode,
  monitored: z.boolean(),
  searchForMovie: z.boolean(),
  futureAutomaticSearchPossible: z.boolean(),
});
const seriesSettings = z.strictObject({
  profile: ref,
  folder: ref,
  tags: z.array(ref).max(30).refine(distinct),
  seriesType,
  seasonFolder: z.boolean(),
  mode,
  plan,
  authorization: z.literal("not-granted"),
});
const movieResult = z.union([
  z.strictObject({
    ...movieBase,
    state: z.enum([
      "unavailable",
      "incompatible",
      "metadata-not-resolved",
      "registration-conflict",
      "metadata-excluded",
    ]),
  }),
  z.strictObject({
    ...movieBase,
    state: z.literal("existing"),
    movie: z.strictObject({
      nativeId: id,
      tmdbId: id,
      title,
      year: year.nullable(),
      monitored: z.boolean().nullable(),
      profileId: id.nullable(),
      fileState: z.enum(["reported", "none", "unknown"]),
      quality: label.nullable(),
    }),
    registration: z.literal("observed"),
    authorization: z.literal("not-granted"),
  }),
  z.strictObject({
    ...movieReady,
    state: z.enum(["choose-settings", "settings-unavailable"]),
  }),
  z.strictObject({
    ...movieReady,
    state: z.literal("prepared"),
    settings: movieSettings,
  }),
]);
const seriesResult = z.union([
  z.strictObject({
    ...seriesBase,
    state: z.enum([
      "unavailable",
      "incompatible",
      "metadata-not-resolved",
      "registration-conflict",
    ]),
  }),
  z.strictObject({
    ...seriesBase,
    state: z.literal("existing"),
    series: z.strictObject({
      nativeId: id,
      tvdbId: id,
      title,
      year: year.nullable(),
      monitored: z.boolean().nullable(),
      profileId: id.nullable(),
      seasons: flags.nullable(),
    }),
    registration: z.literal("observed"),
    authorization: z.literal("not-granted"),
  }),
  z.strictObject({
    ...seriesReady,
    state: z.enum(["choose-settings", "settings-unavailable"]),
  }),
  z.strictObject({
    ...seriesReady,
    state: z.literal("selection-blocked"),
    reason: z.enum([
      "season-metadata-unavailable",
      "season-selection-unavailable",
      "specials-not-confirmed",
      "inconsistent-monitoring-mode",
      "episode-selection-not-qualified",
    ]),
  }),
  z.strictObject({
    ...seriesReady,
    state: z.literal("prepared"),
    settings: seriesSettings,
  }),
]);
type Result = z.infer<typeof movieResult> | z.infer<typeof seriesResult>;
export type PreparationState = {
  selection: Query | null;
  data: Result | null;
  status: "awaiting" | "loading" | "ready" | "unavailable";
  version: number;
};
export const emptyPreparationState = (): PreparationState => ({
  selection: null,
  data: null,
  status: "awaiting",
  version: 0,
});
export const prepSelectionMeta = "arrpilot/preparationSelection";
const sameSet = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((x) => b.includes(x));
function expectedPlan(available: number[] | null, s: SeriesSelection) {
  if (!available?.length || s.seasonSelection.kind === "episodes") return null;
  const k = s.seasonSelection,
    normal = available.filter((x) => x > 0).sort((a, b) => a - b);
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
      return null;
  } else {
    if (s.mode === "unmonitored") return null;
    switch (k.kind) {
      case "all":
        picked = [...normal];
        break;
      case "first":
        picked = normal.slice(0, 1);
        break;
      case "last":
        picked = normal.slice(-1);
        break;
      case "last-n":
        if (k.count > normal.length) return null;
        picked = normal.slice(-k.count);
        break;
      case "exact":
        if (
          k.seasons.some((n) => !available.includes(n)) ||
          k.seasons.includes(0) !== s.includeSpecials
        )
          return null;
        picked = [...k.seasons];
        break;
    }
    if (k.kind !== "exact" && s.includeSpecials) {
      if (!available.includes(0)) return null;
      picked.push(0);
    }
    if (!picked.length) return null;
  }
  return {
    picked: picked.sort((a, b) => a - b),
    monitored: picked.length > 0 || s.futureSeasons,
  };
}
function matches(d: Result, q: Query) {
  if (d.source !== q.source) return false;
  if ("tmdbId" in q) {
    if (
      !("tmdbId" in d) ||
      d.tmdbId !== q.tmdbId ||
      ("movie" in d && d.movie.tmdbId !== q.tmdbId)
    )
      return false;
  } else if (
    !("tvdbId" in d) ||
    d.tvdbId !== q.tvdbId ||
    ("series" in d && d.series.tvdbId !== q.tvdbId)
  )
    return false;
  if (d.state === "choose-settings") return q.selection === undefined;
  if (d.state === "settings-unavailable" || d.state === "selection-blocked")
    return q.selection !== undefined;
  if (d.state !== "prepared") return true;
  const chosen = q.selection,
    s = d.settings;
  if (
    !chosen ||
    s.profile.id !== chosen.profileId ||
    s.folder.id !== chosen.folderId ||
    s.mode !== chosen.mode ||
    !sameSet(
      s.tags.map((t) => t.id),
      chosen.tagIds,
    )
  )
    return false;
  const same = (
    a: { id: number; label: string },
    b: { id: number; label: string },
  ) => a.id === b.id && a.label === b.label;
  if (
    !d.references.profiles.some((x) => same(x, s.profile)) ||
    !d.references.folders.some((x) => same(x, s.folder)) ||
    !s.tags.every((t) => d.references.tags.some((x) => same(x, t)))
  )
    return false;
  if (
    "tmdbId" in d &&
    "minimumAvailability" in chosen &&
    "minimumAvailability" in s
  )
    return (
      s.minimumAvailability === chosen.minimumAvailability &&
      s.monitored === (chosen.mode !== "unmonitored") &&
      s.futureAutomaticSearchPossible === s.monitored &&
      s.searchForMovie === (chosen.mode === "automatic-search")
    );
  if ("tvdbId" in d && "seriesType" in chosen && "plan" in s) {
    const expected = expectedPlan(d.series.seasons, chosen),
      p = s.plan;
    return (
      !!expected &&
      s.seriesType === chosen.seriesType &&
      s.seasonFolder === chosen.seasonFolder &&
      sameSet(p.selectedSeasons, expected.picked) &&
      !!d.series.seasons &&
      sameSet(
        p.seasonFlags.map((f) => f.seasonNumber),
        d.series.seasons,
      ) &&
      p.seasonFlags.every(
        (f) => f.monitored === expected.picked.includes(f.seasonNumber),
      ) &&
      p.monitored === expected.monitored &&
      p.monitorNewItems === (chosen.futureSeasons ? "all" : "none") &&
      p.nativeMonitor === (expected.monitored ? "skip" : "none") &&
      p.searchForMissingEpisodes === (chosen.mode === "automatic-search")
    );
  }
  return false;
}
export function createPreparationModel(kind: PreparationKind) {
  const query = kind === "movie" ? movieQuery : seriesQuery,
    result = kind === "movie" ? movieResult : seriesResult;
  const meta = z.strictObject({ kind: z.literal(kind), input: query });
  const select = (state: PreparationState, raw: unknown): PreparationState => {
    const q = query.safeParse(raw);
    return {
      selection: q.success ? q.data : null,
      data: null,
      status: q.success ? "loading" : "unavailable",
      version: state.version + 1,
    };
  };
  const reject = (
    state: PreparationState,
    version = state.version,
  ): PreparationState =>
    version === state.version
      ? { ...state, data: null, status: "unavailable" }
      : state;
  const accept = (
    state: PreparationState,
    raw: unknown,
    version = state.version,
  ): PreparationState => {
    if (version !== state.version) return state;
    if (
      !state.selection ||
      !raw ||
      typeof raw !== "object" ||
      !("structuredContent" in raw) ||
      !("_meta" in raw) ||
      !raw._meta ||
      typeof raw._meta !== "object" ||
      !(prepSelectionMeta in raw._meta) ||
      ("isError" in raw && raw.isError !== false && raw.isError !== undefined)
    )
      return reject(state);
    const binding = meta.safeParse(raw._meta[prepSelectionMeta]),
      d = result.safeParse(raw.structuredContent);
    return binding.success &&
      JSON.stringify(binding.data.input) === JSON.stringify(state.selection) &&
      d.success &&
      matches(d.data, state.selection)
      ? { ...state, status: "ready", data: d.data }
      : reject(state);
  };
  const next = (
    state: PreparationState,
    selection: PreparationSelection,
  ): Query | null => {
    const d = state.data;
    if (state.status !== "ready" || !d || !("references" in d)) return null;
    if (
      !d.references.profiles.some((x) => x.id === selection.profileId) ||
      !d.references.folders.some((x) => x.id === selection.folderId) ||
      !selection.tagIds.every((id) =>
        d.references.tags.some((x) => x.id === id),
      )
    )
      return null;
    if (kind === "movie" && "tmdbId" in d) {
      const parsed = movieSelection.safeParse(selection);
      return parsed.success
        ? { source: d.source, tmdbId: d.tmdbId, selection: parsed.data }
        : null;
    }
    if (kind === "series" && "tvdbId" in d && "series" in d) {
      const parsed = seriesSelection.safeParse(selection);
      return parsed.success && expectedPlan(d.series.seasons, parsed.data)
        ? { source: d.source, tvdbId: d.tvdbId, selection: parsed.data }
        : null;
    }
    return null;
  };
  return { select, reject, accept, next };
}
