import type { BusinessSource } from "./private-business-context";
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const int = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const id = (v: unknown): v is number => int(v, 1, 2147483647);
const title = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= 200 && !/\p{C}/u.test(v);
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const strings = <T extends string>(v: unknown, allowed: readonly T[]): v is T =>
  typeof v === "string" && allowed.includes(v as T);
// Production review routes return the projected observation directly, not the
// internal service wrapper or any native provider payload.
const wrap = (raw: unknown, source: BusinessSource) =>
  record(raw) && raw.source === source.id ? raw : null;
const canonicalKey = (source: BusinessSource) =>
  source.kind === "radarr" ? "tmdbId" : "tvdbId";
export type MetadataQuery =
  | { mode: "title"; title: string; year?: number }
  | { mode: "tmdb" | "tvdb"; id: number }
  | { mode: "imdb"; id: string };
export type LookupRequest = {
  query: MetadataQuery;
  page: number;
  pageSize: number;
  sessionId?: string;
  verifyPresenceId?: number;
};
export type MetadataCandidate = {
  id: number;
  title: string;
  year: number | null;
  excluded: boolean;
  status: string | null;
  imdbId: string | null;
  originalTitle: string | null;
  overview: string | null;
  genres: string[] | null;
  runtime: number | null;
  rating: {
    provider: "tmdb" | "sonarr-reported";
    tenths: number;
    votes: number;
  } | null;
  collection: { id: number; title: string } | null;
  seasons: number[] | null;
  nextAiring: string | null;
};
export type MetadataPage =
  | {
      state: "observed";
      candidates: MetadataCandidate[];
      sessionId: string;
      page: number;
      pageSize: number;
      total: number;
      nextPage: number | null;
      conflicting: number;
      observedAtMs: number;
      presence?: {
        id: number;
        state: "unavailable" | "registered" | "not-observed";
        nativeId?: number;
        profileId?: number | null;
        monitored?: boolean | null;
        fileState?: "reported" | "none" | "unknown";
        quality?: string | null;
      };
    }
  | { state: "unavailable" | "incompatible" };
export function parseMetadataPage(
  raw: unknown,
  source: BusinessSource,
  req: LookupRequest,
): MetadataPage | null {
  const v = wrap(raw, source);
  if (!v) return null;
  if (v.state === "unavailable" || v.state === "incompatible")
    return { state: v.state };
  if (
    v.state !== "observed" ||
    v.lookupVersion !==
      (source.kind === "radarr" ? "7.0.3.10918" : "4.0.20.3014") ||
    !int(v.observedAtMs, 1, 8640000000000000) ||
    !int(v.matching, 0, 128) ||
    !int(v.conflicting, 0, v.matching) ||
    v.presence !== "not-checked" ||
    !record(v.pagination) ||
    !Array.isArray(v.candidates)
  )
    return null;
  const p = v.pagination,
    start = (req.page - 1) * req.pageSize;
  const total = v.matching - v.conflicting;
  if (
    typeof p.sessionId !== "string" ||
    !uuid.test(p.sessionId) ||
    (req.sessionId !== undefined && p.sessionId !== req.sessionId) ||
    p.page !== req.page ||
    p.pageSize !== req.pageSize ||
    p.total !== total ||
    (total === 0 ? req.page !== 1 : start >= total) ||
    p.nextPage !== (start + req.pageSize < total ? req.page + 1 : null) ||
    v.truncated !== total > v.candidates.length ||
    v.candidates.length !== Math.min(req.pageSize, Math.max(0, total - start))
  )
    return null;
  const candidates: MetadataCandidate[] = [];
  for (const row of v.candidates) {
    if (
      !record(row) ||
      !id(row[canonicalKey(source)]) ||
      !title(row.title) ||
      !(row.year === null || int(row.year, 1800, 9999)) ||
      row.registration !== "not-checked"
    )
      return null;
    const candidateId = row[canonicalKey(source)] as number;
    if (candidates.some((x) => x.id === candidateId)) return null;
    if (
      (req.query.mode === "tmdb" || req.query.mode === "tvdb") &&
      req.query.id !== candidateId
    )
      return null;
    if (req.query.mode === "imdb" && row.imdbId !== req.query.id) return null;
    if (
      req.query.mode === "title" &&
      req.query.year !== undefined &&
      req.query.year !== row.year
    )
      return null;
    const status = source.kind === "radarr" ? row.reportedStatus : row.status;
    if (!(
      status === null ||
      strings(status, [
        "tba",
        "announced",
        "inCinemas",
        "released",
        "deleted",
        "continuing",
        "ended",
        "upcoming",
      ])
    ))
      return null;
    const film = source.kind === "radarr";
    const originalTitle = title(row.originalTitle) ? row.originalTitle : null,
      imdbId =
        typeof row.imdbId === "string" && /^tt[0-9]{7,12}$/u.test(row.imdbId)
          ? row.imdbId
          : null,
      overview =
        typeof row.overview === "string" &&
        [...row.overview].length <= 500 &&
        !/\p{C}/u.test(row.overview)
          ? row.overview
          : null,
      genres =
        Array.isArray(row.genres) &&
        row.genres.length <= 20 &&
        row.genres.every(title)
          ? row.genres
          : null,
      runtime = int(row.runtime, 1, 1440) ? row.runtime : null;
    const rating =
      record(row.rating) &&
      row.rating.provider === (film ? "tmdb" : "sonarr-reported") &&
      int(row.rating.tenths, 0, 100) &&
      id(row.rating.votes)
        ? {
            provider: row.rating.provider as "tmdb" | "sonarr-reported",
            tenths: row.rating.tenths,
            votes: row.rating.votes,
          }
        : null;
    const collection =
      film &&
      record(row.collection) &&
      id(row.collection.tmdbId) &&
      title(row.collection.title)
        ? { id: row.collection.tmdbId, title: row.collection.title }
        : null;
    const nextAiring =
      !film &&
      typeof row.nextAiring === "string" &&
      row.nextAiring.length <= 40 &&
      Number.isFinite(Date.parse(row.nextAiring))
        ? row.nextAiring
        : null;
    candidates.push({
      id: candidateId,
      title: row.title,
      year: row.year,
      excluded: row.excluded === true,
      status,
      imdbId,
      originalTitle,
      overview,
      genres,
      runtime,
      rating,
      collection,
      seasons: !film && seasons(row.seasons) ? row.seasons : null,
      nextAiring,
    });
  }
  let presence: Extract<MetadataPage, { state: "observed" }>["presence"];
  if (req.verifyPresenceId !== undefined) {
    const c = v.presenceCheck;
    if (
      !record(c) ||
      c.candidateId !== req.verifyPresenceId ||
      !candidates.some((r) => r.id === c.candidateId) ||
      !strings(c.state, ["unavailable", "registered", "not-observed"] as const)
    )
      return null;
    if (c.state === "registered") {
      if (
        !id(c.nativeId) ||
        !(c.profileId === null || id(c.profileId)) ||
        !(c.monitored === null || typeof c.monitored === "boolean") ||
        !strings(c.fileState, ["reported", "none", "unknown"] as const) ||
        !(c.quality === null || title(c.quality)) ||
        (c.fileState !== "reported" && c.quality !== null)
      )
        return null;
      presence = {
        id: req.verifyPresenceId,
        state: c.state,
        nativeId: c.nativeId,
        profileId: c.profileId,
        monitored: c.monitored,
        fileState: c.fileState,
        quality: c.quality,
      };
    } else presence = { id: req.verifyPresenceId, state: c.state };
  } else if (v.presenceCheck !== undefined) return null;
  return {
    state: "observed",
    candidates,
    sessionId: p.sessionId,
    page: req.page,
    pageSize: req.pageSize,
    total,
    nextPage: p.nextPage as number | null,
    conflicting: v.conflicting,
    observedAtMs: v.observedAtMs,
    ...(presence ? { presence } : {}),
  };
}
export const metadataModes = [
  "automatic-search",
  "manual-later",
  "monitor-only",
  "unmonitored",
] as const;
export type MetadataMode = (typeof metadataModes)[number];
export const availabilities = ["announced", "inCinemas", "released"] as const;
export const seriesTypes = ["standard", "anime", "daily"] as const;
type Reference = { id: number; label: string };
export type MetadataReferences = {
  profiles: Reference[];
  folders: Reference[];
  tags: Reference[];
};
type CommonSelection = {
  profileId: number;
  folderId: number;
  tagIds: number[];
  mode: MetadataMode;
};
export type FilmSelection = CommonSelection & {
  minimumAvailability: (typeof availabilities)[number];
};
export type SeasonSelection =
  | { kind: "all" | "first" | "last" | "future-seasons-only" | "none" }
  | { kind: "last-n"; count: number }
  | { kind: "exact"; seasons: number[] };
export type SeriesSelection = CommonSelection & {
  seriesType: (typeof seriesTypes)[number];
  seasonFolder: boolean;
  seasonSelection: SeasonSelection;
  includeSpecials: boolean;
  futureSeasons: boolean;
};
export type MetadataSelection = FilmSelection | SeriesSelection;
type PreparationBase = {
  id: number;
  title: string;
  year: number | null;
  references: MetadataReferences;
  seasons: number[] | null;
};
type PreparedPlan = {
  profile: Reference;
  folder: Reference;
  tags: Reference[];
  mode: MetadataMode;
  monitored: boolean;
  search: boolean;
  future: boolean;
  seasons: number[] | null;
  minimumAvailability?: FilmSelection["minimumAvailability"];
  seriesType?: SeriesSelection["seriesType"];
  seasonFolder?: boolean;
};
export type MetadataPreparation =
  | {
      state:
        | "unavailable"
        | "incompatible"
        | "metadata-not-resolved"
        | "registration-conflict"
        | "metadata-excluded"
        | "existing";
    }
  | (PreparationBase & {
      state: "choose-settings" | "settings-unavailable" | "selection-blocked";
      reason?: string;
    })
  | (PreparationBase & { state: "prepared"; plan: PreparedPlan });
const ref = (v: unknown, profile = false): Reference | null => {
  if (
    !record(v) ||
    !id(v.id) ||
    typeof v.label !== "string" ||
    !v.label.trim() ||
    v.label.length > 120 ||
    Object.keys(v).length !== 2 ||
    (!(profile && v.label === "HD - 720p/1080p") &&
      /[\p{C}<>\\/]/u.test(v.label)) ||
    /(?:api[ _-]?key|password|token)\s*[:=]/iu.test(v.label)
  )
    return null;
  return { id: v.id, label: v.label };
};
const refs = (v: unknown, max: number, profile = false): Reference[] | null => {
  if (!Array.isArray(v) || v.length > max) return null;
  const out: Reference[] = [];
  for (const item of v) {
    const r = ref(item, profile);
    if (!r || out.some((x) => x.id === r.id)) return null;
    out.push(r);
  }
  return out;
};
const seasons = (v: unknown): v is number[] =>
  Array.isArray(v) &&
  v.length <= 128 &&
  v.every((x) => int(x, 0, 999)) &&
  new Set(v).size === v.length;
const same = (a: Reference, b: Reference) =>
  a.id === b.id && a.label === b.label;
export function parseMetadataPreparation(
  raw: unknown,
  source: BusinessSource,
  candidateId: number,
  selection?: MetadataSelection,
): MetadataPreparation | null {
  const v = wrap(raw, source),
    key = canonicalKey(source);
  if (!v || v[key] !== candidateId) return null;
  if (
    strings(v.state, [
      "unavailable",
      "incompatible",
      "metadata-not-resolved",
      "registration-conflict",
      "metadata-excluded",
    ] as const)
  )
    return { state: v.state };
  if (v.authorization !== "not-granted") return null;
  const film = source.kind === "radarr",
    media = film ? v.movie : v.series;
  if (
    !record(media) ||
    media[key] !== candidateId ||
    !title(media.title) ||
    !(media.year === null || int(media.year, 1800, 9999))
  )
    return null;
  if (v.state === "existing")
    return v.registration === "observed" && id(media.nativeId)
      ? { state: "existing" }
      : null;
  if (
    v.registration !== "not-observed" ||
    !int(v.observedAtMs, 1, 8640000000000000) ||
    !record(v.references)
  )
    return null;
  const profiles = refs(v.references.profiles, 64, true),
    folders = refs(v.references.folders, 64),
    tags = refs(v.references.tags, 128);
  if (
    !profiles ||
    !folders ||
    !tags ||
    (!film && media.seasons !== null && !seasons(media.seasons))
  )
    return null;
  const base: PreparationBase = {
    id: candidateId,
    title: media.title,
    year: media.year,
    references: { profiles, folders, tags },
    seasons: film ? null : (media.seasons as number[] | null),
  };
  if (v.state === "choose-settings" || v.state === "settings-unavailable")
    return { ...base, state: v.state };
  if (
    v.state === "selection-blocked" &&
    strings(v.reason, [
      "season-metadata-unavailable",
      "season-selection-unavailable",
      "specials-not-confirmed",
      "inconsistent-monitoring-mode",
      "episode-selection-not-qualified",
    ])
  )
    return { ...base, state: v.state, reason: v.reason };
  if (v.state !== "prepared" || !selection || !record(v.settings)) return null;
  const s = v.settings,
    profile = ref(s.profile, true),
    folder = ref(s.folder),
    selectedTags = refs(s.tags, 30);
  if (
    !profile ||
    !folder ||
    !selectedTags ||
    s.mode !== selection.mode ||
    profile.id !== selection.profileId ||
    folder.id !== selection.folderId ||
    !profiles.some((x) => same(x, profile)) ||
    !folders.some((x) => same(x, folder)) ||
    selectedTags.length !== selection.tagIds.length ||
    !selectedTags.every(
      (t) => selection.tagIds.includes(t.id) && tags.some((x) => same(x, t)),
    )
  )
    return null;
  const monitored = selection.mode !== "unmonitored",
    search = selection.mode === "automatic-search";
  if (film) {
    if (
      !("minimumAvailability" in selection) ||
      s.minimumAvailability !== selection.minimumAvailability ||
      s.monitored !== monitored ||
      s.searchForMovie !== search ||
      s.futureAutomaticSearchPossible !== monitored
    )
      return null;
    return {
      ...base,
      state: "prepared",
      plan: {
        profile,
        folder,
        tags: selectedTags,
        mode: selection.mode,
        monitored,
        search,
        future: monitored,
        seasons: null,
        minimumAvailability: selection.minimumAvailability,
      },
    };
  }
  if (
    !("seriesType" in selection) ||
    s.authorization !== "not-granted" ||
    s.seriesType !== selection.seriesType ||
    s.seasonFolder !== selection.seasonFolder ||
    !record(s.plan) ||
    !base.seasons
  )
    return null;
  const p = s.plan,
    picked = p.selectedSeasons;
  if (
    !seasons(picked) ||
    !picked.every((n) => base.seasons!.includes(n)) ||
    p.monitored !== monitored ||
    p.searchForMissingEpisodes !== search ||
    p.searchForCutoffUnmetEpisodes !== false ||
    p.monitorNewItems !== (selection.futureSeasons ? "all" : "none") ||
    p.nativeMonitor !== (monitored ? "skip" : "none") ||
    !Array.isArray(p.seasonFlags) ||
    p.seasonFlags.length !== base.seasons.length ||
    !base.seasons.every(
      (n) =>
        p.seasonFlags instanceof Array &&
        p.seasonFlags.filter(
          (f) =>
            record(f) &&
            f.seasonNumber === n &&
            f.monitored === picked.includes(n),
        ).length === 1,
    )
  )
    return null;
  const normal = base.seasons.filter((n) => n > 0).sort((a, b) => a - b);
  const k = selection.seasonSelection;
  let expected: number[] = [];
  switch (k.kind) {
    case "all":
      expected = normal;
      break;
    case "first":
      expected = normal.slice(0, 1);
      break;
    case "last":
      expected = normal.slice(-1);
      break;
    case "last-n":
      expected = normal.slice(-k.count);
      break;
    case "exact":
      expected = k.seasons;
      break;
  }
  if (selection.includeSpecials && !expected.includes(0))
    expected = [...expected, 0];
  if (
    expected.length !== picked.length ||
    !expected.every((n) => picked.includes(n))
  )
    return null;
  return {
    ...base,
    state: "prepared",
    plan: {
      profile,
      folder,
      tags: selectedTags,
      mode: selection.mode,
      monitored,
      search,
      future: selection.futureSeasons,
      seasons: picked,
      seriesType: selection.seriesType,
      seasonFolder: selection.seasonFolder,
    },
  };
}
