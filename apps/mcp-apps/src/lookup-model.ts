import { z } from "zod";
export type LookupKind = "radarr" | "sonarr";
const id = z.int().positive().max(2147483647);
const year = z.int().min(1800).max(9999);
const title = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((v) => !/[\p{C}\u2028\u2029]/u.test(v));
const searchTitle = title.refine(
  (v) =>
    v.length >= 2 &&
    v.length <= 100 &&
    !/(?:https?:\/\/|(?:tmdb|imdb|tvdb)(?:id)?\s*:|(?:imdb\.com|themoviedb\.org)\/)/iu.test(
      v,
    ),
);
const imdb = z.string().regex(/^tt[0-9]{7,12}$/u);
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const titleQuery = z.strictObject({
  mode: z.literal("title"),
  title: searchTitle,
  year: year.optional(),
});
const imdbQuery = z.strictObject({ mode: z.literal("imdb"), id: imdb });
const pageFields = {
  sessionId: z.uuidv4().optional(),
  page: z.int().min(1).max(128).optional(),
  pageSize: z.int().min(1).max(30).optional(),
  verifyPresenceId: id.optional(),
};
const pagination = z.strictObject({
  sessionId: z.uuidv4(),
  page: z.int().min(1).max(128),
  pageSize: z.int().min(1).max(30),
  total: z.int().min(0).max(128),
  nextPage: z.int().min(2).max(128).nullable(),
});
function validPageInput(input: {
  sessionId?: string | undefined;
  page?: number | undefined;
  verifyPresenceId?: number | undefined;
}) {
  return input.sessionId === undefined
    ? input.verifyPresenceId === undefined &&
        (input.page === undefined || input.page === 1)
    : input.page !== undefined;
}
const radarrQuery = z
  .strictObject({
    source,
    ...pageFields,
    query: z.discriminatedUnion("mode", [
      titleQuery,
      imdbQuery,
      z.strictObject({ mode: z.literal("tmdb"), id }),
    ]),
  })
  .refine(validPageInput);
const sonarrQuery = z
  .strictObject({
    source,
    ...pageFields,
    query: z.discriminatedUnion("mode", [
      titleQuery,
      imdbQuery,
      z.strictObject({ mode: z.literal("tvdb"), id }),
    ]),
  })
  .refine(validPageInput);
type Query = z.infer<typeof radarrQuery> | z.infer<typeof sonarrQuery>;
const common = {
  imdbId: imdb.nullable(),
  title,
  originalTitle: title.nullable(),
  year: year.nullable(),
  overview: z
    .string()
    .max(1000)
    .refine((s) => [...s].length <= 500 && !/\p{C}/u.test(s))
    .nullable(),
  genres: z.array(title).max(20).nullable(),
  runtime: z.int().min(1).max(1440).nullable(),
  reportedNativeId: id.nullable(),
  registration: z.literal("not-checked"),
};
const ratingFields = { tenths: z.int().min(0).max(100), votes: id };
const movie = z.strictObject({
  ...common,
  tmdbId: id,
  rating: z
    .strictObject({ provider: z.literal("tmdb"), ...ratingFields })
    .nullable(),
  reportedStatus: z
    .enum(["tba", "announced", "inCinemas", "released", "deleted"])
    .nullable(),
  collection: z.strictObject({ tmdbId: id, title }).nullable(),
  excluded: z.boolean().nullable(),
});
const series = z.strictObject({
  ...common,
  tvdbId: id,
  rating: z
    .strictObject({ provider: z.literal("sonarr-reported"), ...ratingFields })
    .nullable(),
  status: z.enum(["continuing", "ended", "upcoming", "deleted"]).nullable(),
  seriesType: z.enum(["standard", "anime", "daily"]).nullable(),
  seasons: z
    .array(z.int().min(0).max(999))
    .max(128)
    .nullable()
    .refine((v) => v === null || v.every((n, i) => i === 0 || n > v[i - 1]!)),
  nextAiring: z.iso.datetime({ offset: true }).nullable(),
});
const presenceBase = { candidateId: id };
const presenceObserved = {
  ...presenceBase,
  observedAtMs: z.int().positive().max(8640000000000000),
};
const presenceCheck = z.discriminatedUnion("state", [
  z.strictObject({ ...presenceBase, state: z.literal("unavailable") }),
  z.strictObject({ ...presenceObserved, state: z.literal("not-observed") }),
  z
    .strictObject({
      ...presenceObserved,
      state: z.literal("registered"),
      nativeId: id,
      profileId: id.nullable(),
      monitored: z.boolean().nullable(),
      fileState: z.enum(["reported", "none", "unknown"]),
      quality: z
        .string()
        .trim()
        .min(1)
        .max(120)
        .refine(
          (v) =>
            !/[\p{C}<>\\/]/u.test(v) &&
            !/(?:api[ _-]?key|password|token)\s*[:=]/iu.test(v),
        )
        .nullable(),
    })
    .refine((v) => v.fileState === "reported" || v.quality === null),
]);
const observed = {
  state: z.literal("observed"),
  source,
  observedAtMs: z.int().positive().max(8640000000000000),
  matching: z.int().min(0).max(128),
  conflicting: z.int().min(0).max(128),
  truncated: z.boolean(),
  pagination: pagination.optional(),
  presence: z.literal("not-checked"),
  presenceCheck: presenceCheck.optional(),
};
const radarrResult = z.strictObject({
  ...observed,
  lookupVersion: z.literal("7.0.3.10918"),
  candidates: z.array(movie).max(30),
});
const sonarrResult = z.strictObject({
  ...observed,
  lookupVersion: z.literal("4.0.20.3014"),
  candidates: z.array(series).max(30),
});
type Result = z.infer<typeof radarrResult> | z.infer<typeof sonarrResult>;
export type LookupCandidate = z.infer<typeof movie> | z.infer<typeof series>;
export const lookupSelectionMeta = "arrpilot/lookupSelection";
export const canonicalId = (c: LookupCandidate) =>
  "tmdbId" in c ? c.tmdbId : c.tvdbId;
export type LookupState = {
  selection: Query | null;
  data: Result | null;
  status: "awaiting" | "loading" | "ready" | "unavailable";
  version: number;
};
export const emptyLookupState = (): LookupState => ({
  selection: null,
  data: null,
  status: "awaiting",
  version: 0,
});
export type LookupAction = "previous" | "next" | { verifyPresenceId: number };
export function nextLookupPage(
  state: LookupState,
  action: LookupAction,
): Record<string, unknown> | null {
  const d = state.data,
    q = state.selection,
    p = d?.pagination;
  if (state.status !== "ready" || !d || !q || !p) return null;
  if (typeof action === "object") {
    if (!d.candidates.some((c) => canonicalId(c) === action.verifyPresenceId))
      return null;
    return {
      source: q.source,
      query: q.query,
      sessionId: p.sessionId,
      page: p.page,
      pageSize: p.pageSize,
      verifyPresenceId: action.verifyPresenceId,
    };
  }
  const page =
    action === "previous"
      ? p.page > 1
        ? p.page - 1
        : null
      : action === "next"
        ? p.nextPage
        : null;
  return page === null
    ? null
    : {
        source: q.source,
        sessionId: p.sessionId,
        page,
        pageSize: p.pageSize,
        query: q.query,
      };
}
function matches(d: Result, q: Query) {
  const p = d.pagination;
  if (
    d.presenceCheck?.candidateId !== q.verifyPresenceId ||
    (d.presenceCheck &&
      (!p ||
        !d.candidates.some(
          (c) => canonicalId(c) === d.presenceCheck?.candidateId,
        )))
  )
    return false;
  if (
    d.lookupVersion === "4.0.20.3014" &&
    d.presenceCheck?.state === "registered" &&
    (d.presenceCheck.fileState !== "unknown" ||
      d.presenceCheck.quality !== null)
  )
    return false;
  if (p) {
    const start = (p.page - 1) * p.pageSize;
    if (
      p.page !== (q.page ?? 1) ||
      p.pageSize !== (q.pageSize ?? 10) ||
      (q.sessionId !== undefined && p.sessionId !== q.sessionId) ||
      p.total !== d.matching - d.conflicting ||
      (p.total === 0 ? p.page !== 1 : start >= p.total) ||
      d.candidates.length !==
        Math.min(p.pageSize, Math.max(0, p.total - start)) ||
      p.nextPage !== (start + p.pageSize < p.total ? p.page + 1 : null)
    )
      return false;
  } else if (
    q.sessionId !== undefined ||
    q.page !== undefined ||
    q.pageSize !== undefined
  )
    return false;
  return (
    d.source === q.source &&
    d.matching >= d.candidates.length + d.conflicting &&
    d.truncated === d.matching - d.conflicting > d.candidates.length &&
    new Set(d.candidates.map(canonicalId)).size === d.candidates.length &&
    d.candidates.every((c) => {
      const x = q.query;
      if (x.mode === "title") return x.year === undefined || c.year === x.year;
      if (x.mode === "imdb") return c.imdbId === x.id;
      return canonicalId(c) === x.id;
    })
  );
}
export function createLookupModel(kind: LookupKind) {
  const query = kind === "radarr" ? radarrQuery : sonarrQuery;
  const result = kind === "radarr" ? radarrResult : sonarrResult;
  const selection = z.strictObject({ kind: z.literal(kind), input: query });
  const select = (state: LookupState, raw: unknown): LookupState => {
    const checked = query.safeParse(raw);
    return {
      selection: checked.success ? checked.data : null,
      data: null,
      status: checked.success ? "loading" : "unavailable",
      version: state.version + 1,
    };
  };
  const reject = (state: LookupState, version = state.version): LookupState =>
    version === state.version
      ? { ...state, data: null, status: "unavailable" }
      : state;
  const accept = (
    state: LookupState,
    raw: unknown,
    version = state.version,
  ): LookupState => {
    if (version !== state.version) return state;
    if (
      !state.selection ||
      !raw ||
      typeof raw !== "object" ||
      !("structuredContent" in raw) ||
      !("_meta" in raw) ||
      !raw._meta ||
      typeof raw._meta !== "object" ||
      !(lookupSelectionMeta in raw._meta) ||
      ("isError" in raw && raw.isError !== false && raw.isError !== undefined)
    )
      return reject(state);
    const bound = selection.safeParse(raw._meta[lookupSelectionMeta]),
      data = result.safeParse(raw.structuredContent);
    return bound.success &&
      JSON.stringify(bound.data.input) === JSON.stringify(state.selection) &&
      data.success &&
      matches(data.data, state.selection)
      ? { ...state, data: data.data, status: "ready" }
      : reject(state);
  };
  return { select, reject, accept };
}
