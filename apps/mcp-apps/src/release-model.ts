import { z } from "zod";
const positive = z.int().min(1).max(2147483647),
  nonnegative = z.int().min(0).max(2147483647),
  signed = z.int().nullable(),
  count = z.int().min(0).max(120),
  rank = count.min(1),
  resolution = z.literal([480, 576, 720, 1080, 2160]);
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const filmBase = { kind: z.literal("film"), movieId: positive };
const episodeBase = {
  kind: z.literal("episode"),
  seriesId: positive,
  seasonNumber: nonnegative,
  episodeNumber: positive,
};
const lookup = z.discriminatedUnion("kind", [
  z.strictObject({ ...filmBase, tmdbId: positive.optional() }),
  z.strictObject({ ...episodeBase, episodeId: positive.optional() }),
]);
const target = z.discriminatedUnion("kind", [
  z.strictObject({ ...filmBase, tmdbId: positive }),
  z.strictObject({ ...episodeBase, episodeId: positive }),
]);
const filter = z.enum(["compatible", "all", "rejected", "pack"]);
const pair = z.tuple([rank, rank]).refine(([a, b]) => a !== b);
const query = z
  .strictObject({
    source,
    target: lookup,
    page: rank.default(1),
    pageSize: z.int().min(1).max(30).default(10),
    filter: filter.default("compatible"),
    sessionId: z.uuidv4().optional(),
    compareRanks: pair.optional(),
  })
  .refine(
    (v) =>
      v.sessionId !== undefined ||
      (v.page === 1 && v.compareRanks === undefined),
  );
type Query = z.infer<typeof query>;
const safe = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(
      (v) =>
        !Array.from(v).some((ch) => {
          const code = ch.charCodeAt(0);
          return code < 32 || code === 127 || "<>/\\".includes(ch);
        }) && !/(?:api[ _-]?key|password|token)\s*[:=]/iu.test(v),
    );
const reason = z.enum([
  "Has same torrent hash as a grabbed and imported release",
  "Has same release name as a grabbed and imported release",
  "Release is blocklisted",
  "Full season release rejected. All episodes haven't aired yet.",
  "Multi-season releases are not supported",
  "Sample",
  "Usenet is not enabled for this series",
  "Torrent is not enabled for this series",
  "Usenet is not enabled for this movie",
  "Torrent is not enabled for this movie",
  "Existing file and the Quality profile does not allow upgrades",
  "Raw Bluray/DVD release",
  "Raw DVD release",
  "Raw Bluray release",
]);
const row = z
  .strictObject({
    rank,
    scope: z.enum(["film", "episode", "pack"]),
    decision: z.enum(["approved", "rejected", "temporary", "unverified"]),
    qualityId: positive.nullable(),
    customFormatScore: z.int().min(-2147483648).max(2147483647).nullable(),
    sizeBytes: z.int().min(0).nullable(),
    rejectionCount: z.int().min(0).max(32).nullable(),
    title: safe(300).nullable(),
    indexer: safe(120).nullable(),
    protocol: z.enum(["torrent", "usenet"]).nullable(),
    ageDays: nonnegative.nullable(),
    qualityName: safe(120).nullable(),
    qualitySource: safe(80).nullable().optional(),
    publishedAt: z.iso.datetime().nullable().optional(),
    releaseGroup: safe(120).nullable().optional(),
    languageNames: z.array(safe(80)).max(32).nullable().optional(),
    knownRejections: z.array(reason).max(32).nullable().optional(),
    reportedResolution: resolution.nullable(),
    customFormatNames: z.array(safe(120)).max(32).nullable(),
    mappedEpisodeNumbers: z.array(positive).max(120).nullable(),
    fullSeason: z.boolean().nullable(),
  })
  .refine(
    (v) =>
      v.knownRejections == null ||
      (v.rejectionCount !== null &&
        v.knownRejections.length <= v.rejectionCount),
  );
export type ReleaseRow = z.infer<typeof row>;
const comparison = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("unavailable"), ranks: pair }),
  z.strictObject({
    status: z.literal("observed"),
    ranks: pair,
    first: row,
    second: row,
    difference: z.strictObject({
      sizeBytes: signed,
      customFormatScore: signed,
      resolution: signed,
    }),
  }),
]);
const summary = z
  .strictObject({
    basis: z.literal("bounded-observation-not-indexer-health"),
    rejectedCandidates: count,
    temporaryCandidates: count,
    reasonCountUnknownCandidates: count,
    noReasonReportedCandidates: count,
    unexposedReasonEntries: z.int().min(0).max(3840),
    known: z
      .array(z.strictObject({ reason, candidates: count.min(1) }))
      .max(reason.options.length),
  })
  .refine((v) => {
    const total = v.rejectedCandidates + v.temporaryCandidates,
      known =
        total - v.reasonCountUnknownCandidates - v.noReasonReportedCandidates;
    return (
      total <= 120 &&
      known >= 0 &&
      v.unexposedReasonEntries <= 32 * known &&
      new Set(v.known.map((k) => k.reason)).size === v.known.length &&
      v.known.every((k) => k.candidates <= known)
    );
  });
const result = z.strictObject({
  status: z.enum(["empty", "observed", "partial"]),
  source,
  target,
  sessionId: z.uuidv4(),
  observedAt: z.iso.datetime(),
  feedHealth: z.literal("unverified"),
  filter,
  page: rank,
  pageSize: z.int().min(1).max(30),
  nextPage: z.int().min(2).max(120).nullable(),
  total: count,
  compatible: count,
  rejected: count,
  packs: count,
  observedRows: count,
  omitted: count,
  truncated: z.boolean(),
  nativeRows: z.int().min(0).max(1048576),
  rows: z.array(row).max(30),
  rejectionSummary: summary.optional(),
  comparison: comparison.optional(),
});
type Result = z.infer<typeof result>;
export const releaseSelectionMeta = "arrpilot/releaseSelection";
const scopeMatches = (r: ReleaseRow, t: Result["target"]) =>
  t.kind === "film"
    ? r.scope === "film" &&
      r.mappedEpisodeNumbers === null &&
      r.fullSeason === null
    : r.scope !== "film" &&
      r.mappedEpisodeNumbers?.includes(t.episodeNumber) === true &&
      new Set(r.mappedEpisodeNumbers).size === r.mappedEpisodeNumbers.length &&
      r.fullSeason !== null &&
      r.scope ===
        (r.fullSeason || r.mappedEpisodeNumbers.length > 1
          ? "pack"
          : "episode");
const accepts = (r: ReleaseRow, f: Query["filter"]) =>
  f === "all" ||
  (f === "compatible" && r.scope !== "pack" && r.decision === "approved") ||
  (f === "rejected" &&
    (r.decision === "rejected" || r.decision === "temporary")) ||
  (f === "pack" && r.scope === "pack");
const delta = (a: number | null, b: number | null) =>
  a === null || b === null || !Number.isSafeInteger(b - a) ? null : b - a;
function matches(d: Result, q: Query) {
  const a = q.target,
    b = d.target;
  if (
    d.source !== q.source ||
    d.page !== q.page ||
    d.pageSize !== q.pageSize ||
    d.filter !== q.filter ||
    (q.sessionId !== undefined && d.sessionId !== q.sessionId) ||
    a.kind !== b.kind
  )
    return false;
  if (
    a.kind === "film" &&
    b.kind === "film" &&
    (a.movieId !== b.movieId ||
      (a.tmdbId !== undefined && a.tmdbId !== b.tmdbId))
  )
    return false;
  if (
    a.kind === "episode" &&
    b.kind === "episode" &&
    (a.seriesId !== b.seriesId ||
      a.seasonNumber !== b.seasonNumber ||
      a.episodeNumber !== b.episodeNumber ||
      (a.episodeId !== undefined && a.episodeId !== b.episodeId))
  )
    return false;
  const processed = Math.min(d.nativeRows, 120);
  if (
    d.truncated !== d.nativeRows > 120 ||
    d.observedRows + d.omitted !== processed ||
    d.compatible > d.observedRows ||
    d.rejected > d.observedRows ||
    d.packs > d.observedRows ||
    d.compatible + d.rejected > d.observedRows ||
    d.compatible + d.packs > d.observedRows ||
    d.status !==
      (d.nativeRows === 0
        ? "empty"
        : d.truncated || d.omitted > 0
          ? "partial"
          : "observed") ||
    d.total !==
      (d.filter === "all"
        ? d.observedRows
        : d.filter === "compatible"
          ? d.compatible
          : d.filter === "rejected"
            ? d.rejected
            : d.packs) ||
    d.rows.length !==
      Math.min(d.pageSize, Math.max(0, d.total - (d.page - 1) * d.pageSize)) ||
    d.nextPage !== (d.page * d.pageSize < d.total ? d.page + 1 : null) ||
    !d.rows.every(
      (r, i) =>
        accepts(r, d.filter) &&
        r.rank <= processed &&
        (i === 0 || d.rows[i - 1]!.rank < r.rank) &&
        scopeMatches(r, d.target),
    )
  )
    return false;
  if (
    d.rejectionSummary &&
    (d.filter !== "rejected" ||
      d.rejectionSummary.rejectedCandidates +
        d.rejectionSummary.temporaryCandidates !==
        d.rejected)
  )
    return false;
  const c = d.comparison;
  if (!q.compareRanks) return c === undefined;
  if (!c || JSON.stringify(c.ranks) !== JSON.stringify(q.compareRanks))
    return false;
  if (c.status === "unavailable") return true;
  return (
    c.first.rank === c.ranks[0] &&
    c.second.rank === c.ranks[1] &&
    [c.first, c.second].every(
      (r) =>
        r.rank <= processed &&
        scopeMatches(r, d.target) &&
        (!d.rows.some((x) => x.rank === r.rank) ||
          JSON.stringify(d.rows.find((x) => x.rank === r.rank)) ===
            JSON.stringify(r)),
    ) &&
    c.difference.sizeBytes === delta(c.first.sizeBytes, c.second.sizeBytes) &&
    c.difference.customFormatScore ===
      delta(c.first.customFormatScore, c.second.customFormatScore) &&
    c.difference.resolution ===
      delta(c.first.reportedResolution, c.second.reportedResolution)
  );
}
export type ReleaseState = {
  selection: Query | null;
  data: Result | null;
  status: "awaiting" | "loading" | "ready" | "unavailable";
  version: number;
};
export const emptyReleaseState = (): ReleaseState => ({
  selection: null,
  data: null,
  status: "awaiting",
  version: 0,
});
export function selectRelease(state: ReleaseState, raw: unknown): ReleaseState {
  const q = query.safeParse(raw);
  return {
    selection: q.success ? q.data : null,
    data: null,
    status: q.success ? "loading" : "unavailable",
    version: state.version + 1,
  };
}
export function rejectRelease(
  state: ReleaseState,
  version = state.version,
): ReleaseState {
  return version === state.version
    ? { ...state, data: null, status: "unavailable" }
    : state;
}
export function acceptRelease(
  state: ReleaseState,
  raw: unknown,
  version = state.version,
): ReleaseState {
  if (version !== state.version) return state;
  if (
    !state.selection ||
    !raw ||
    typeof raw !== "object" ||
    !("structuredContent" in raw) ||
    !("_meta" in raw) ||
    !raw._meta ||
    typeof raw._meta !== "object" ||
    !(releaseSelectionMeta in raw._meta) ||
    ("isError" in raw && raw.isError !== false && raw.isError !== undefined)
  )
    return rejectRelease(state);
  const bound = query.safeParse(raw._meta[releaseSelectionMeta]),
    d = result.safeParse(raw.structuredContent);
  return bound.success &&
    JSON.stringify(bound.data) === JSON.stringify(state.selection) &&
    d.success &&
    matches(d.data, state.selection)
    ? { ...state, data: d.data, status: "ready" }
    : rejectRelease(state);
}
export type ReleaseAction =
  | "next"
  | "previous"
  | { kind: "filter"; filter: Query["filter"] }
  | { kind: "compare"; ranks: [number, number] };
export function nextReleaseSelection(
  state: ReleaseState,
  action: ReleaseAction,
): Query | null {
  const d = state.data;
  if (state.status !== "ready" || !d || !state.selection) return null;
  const q: Query = {
    source: d.source,
    target: d.target,
    sessionId: d.sessionId,
    page: d.page,
    pageSize: d.pageSize,
    filter: d.filter,
  };
  if (action === "next" || action === "previous") {
    const p = action === "next" ? d.nextPage : d.page - 1;
    return p && p >= 1 ? { ...q, page: p } : null;
  }
  if (action.kind === "filter") return { ...q, page: 1, filter: action.filter };
  if (
    action.kind === "compare" &&
    action.ranks[0] !== action.ranks[1] &&
    action.ranks.every((n) => d.rows.some((r) => r.rank === n))
  )
    return { ...q, compareRanks: action.ranks };
  return null;
}
