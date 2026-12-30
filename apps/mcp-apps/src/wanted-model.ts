import { z } from "zod";

const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const page = z.int().min(1).max(100);
const mode = z.enum(["missing", "cutoff"]);
const id = z.int().positive().max(2147483647);
const nativePosition = z.int().min(0).max(2147483647);
const count = z.int().min(0).max(25);
const total = z.int().min(0).max(2147483647);
const instant = z.iso.datetime();
const title = z.string().min(1).max(300);
const query = z.strictObject({
  source,
  mode,
  monitored: z.boolean().default(true),
  page: page.default(1),
  triage: z.literal(true).optional(),
  sourceTotals: z.literal(true).optional(),
});
type Query = z.infer<typeof query>;
const media = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("movie"),
    movieId: id,
    tmdbId: id.optional(),
    title,
    qualityProfileId: id.nullable(),
    availability: z.enum([
      "reported-available",
      "reported-not-available",
      "unknown",
    ]),
    digitalReleaseAt: instant.nullable(),
    physicalReleaseAt: instant.nullable(),
  }),
  z.strictObject({
    kind: z.literal("episode"),
    seriesId: id,
    episodeId: id,
    seriesTitle: title,
    episodeTitle: title,
    seasonNumber: nativePosition,
    episodeNumber: nativePosition,
    episodeMonitored: z.boolean(),
    seriesMonitored: z.boolean(),
    airAt: instant.nullable(),
    airing: z.enum(["aired", "future", "unknown"]),
    qualityProfileId: id.nullable(),
  }),
]);
const row = z.strictObject({
  media,
  monitored: z.boolean(),
  declaredFile: z.enum(["absent", "present"]),
  evidence: z.enum(["native-missing", "native-cutoff-unmet"]),
  lastSearchAt: instant.nullable(),
});
export type WantedRow = z.infer<typeof row>;
const summary = z.strictObject({
  scope: z.literal("current-page-only"),
  entries: count,
  monitored: count,
  unmonitored: count,
  futureEpisodes: count,
  specials: count,
  availabilityUnknown: count,
});
const eligibilityStates = [
  "unmonitored",
  "quality-upgrade",
  "special",
  "future",
  "not-available",
  "unknown",
  "eligible-metadata",
] as const;
const queueRelations = [
  "reported-exact",
  "reported-series-only",
  "not-observed-first-page",
  "unavailable",
] as const;
const triage = z.strictObject({
  scope: z.literal("wanted-page-and-first-queue-page"),
  queueObservedAt: instant.nullable(),
  queueTotalRecords: total.nullable(),
  queueRowsObserved: count.nullable(),
  rows: z
    .array(
      z.strictObject({
        nativeId: id,
        eligibility: z.enum(eligibilityStates),
        queueRelation: z.enum(queueRelations),
        daysSinceAir: z.int().min(0).max(10000000).nullable(),
      }),
    )
    .max(25),
  eligibilityCounts: z.record(z.enum(eligibilityStates), count),
  queueCounts: z.record(z.enum(queueRelations), count),
});
const sourceSummary = z.strictObject({
  scope: z.literal("source-native-list-counts"),
  state: z.enum(["observed", "partial"]),
  buckets: z
    .array(
      z
        .strictObject({
          mode,
          monitored: z.boolean(),
          totalRecords: total.nullable(),
          observedAt: instant.nullable(),
        })
        .refine(
          (row) => (row.totalRecords === null) === (row.observedAt === null),
        ),
    )
    .length(4),
});
const result = z.strictObject({
  state: z.literal("observed"),
  kind: z.enum(["sonarr", "radarr"]),
  mode,
  monitored: z.boolean(),
  page,
  totalRecords: total,
  nextPage: page.nullable(),
  beyondPageLimit: z.boolean(),
  observedAt: instant,
  rows: z.array(row).max(25),
  summary,
  transferEvidence: z.enum([
    "not-checked",
    "first-queue-page-checked",
    "queue-page-unavailable",
  ]),
  triage: triage.optional(),
  sourceSummary: sourceSummary.optional(),
  diskEvidence: z.literal("not-checked"),
  actionability: z.literal("not-established"),
});
type Result = z.infer<typeof result>;
export const wantedSelectionMeta = "arrpilot/wantedSelection";
const nativeId = (r: WantedRow) =>
  r.media.kind === "movie" ? r.media.movieId : r.media.episodeId;
function expectedEligibility(r: WantedRow): (typeof eligibilityStates)[number] {
  if (!r.monitored) return "unmonitored";
  if (r.declaredFile === "present") return "quality-upgrade";
  const m = r.media;
  if (m.kind === "episode") {
    if (m.seasonNumber === 0 || !m.episodeNumber) return "special";
    return m.airing === "future"
      ? "future"
      : m.airing === "aired"
        ? "eligible-metadata"
        : "unknown";
  }
  return m.availability === "reported-available"
    ? "eligible-metadata"
    : m.availability === "reported-not-available"
      ? "not-available"
      : "unknown";
}
const sameQuery = (a: Query, b: Query) =>
  a.source === b.source &&
  a.mode === b.mode &&
  a.monitored === b.monitored &&
  a.page === b.page &&
  a.triage === b.triage &&
  a.sourceTotals === b.sourceTotals;
function matches(d: Result, q: Query) {
  const next = q.page < 100 && q.page * 25 < d.totalRecords ? q.page + 1 : null;
  if (
    d.mode !== q.mode ||
    d.monitored !== q.monitored ||
    d.page !== q.page ||
    d.nextPage !== next ||
    d.beyondPageLimit !== d.totalRecords > 2500 ||
    d.rows.length !==
      Math.min(25, Math.max(0, d.totalRecords - (q.page - 1) * 25)) ||
    new Set(d.rows.map(nativeId)).size !== d.rows.length ||
    d.rows.some(
      (r) =>
        r.monitored !== q.monitored ||
        (r.media.kind === "movie") !== (d.kind === "radarr") ||
        r.declaredFile !== (q.mode === "missing" ? "absent" : "present") ||
        r.evidence !==
          (q.mode === "missing" ? "native-missing" : "native-cutoff-unmet") ||
        (r.media.kind === "episode" &&
          (r.monitored !==
            (r.media.episodeMonitored && r.media.seriesMonitored) ||
            r.media.airing !==
              (r.media.airAt === null
                ? "unknown"
                : Date.parse(r.media.airAt) > Date.parse(d.observedAt)
                  ? "future"
                  : "aired"))),
    )
  )
    return false;
  const s = d.summary;
  if (
    s.entries !== d.rows.length ||
    s.monitored !== d.rows.filter((r) => r.monitored).length ||
    s.unmonitored !== d.rows.filter((r) => !r.monitored).length ||
    s.futureEpisodes !==
      d.rows.filter(
        (r) => r.media.kind === "episode" && r.media.airing === "future",
      ).length ||
    s.specials !==
      d.rows.filter(
        (r) => r.media.kind === "episode" && r.media.seasonNumber === 0,
      ).length ||
    s.availabilityUnknown !==
      d.rows.filter((r) =>
        r.media.kind === "episode"
          ? r.media.airing === "unknown"
          : r.media.availability === "unknown",
      ).length
  )
    return false;
  if (
    (d.triage !== undefined) !== (q.triage === true) ||
    (d.sourceSummary !== undefined) !== (q.sourceTotals === true)
  )
    return false;
  const t = d.triage;
  if (!t && d.transferEvidence !== "not-checked") return false;
  if (t) {
    if (d.transferEvidence === "not-checked" || t.rows.length !== d.rows.length)
      return false;
    const checked = d.transferEvidence === "first-queue-page-checked";
    if (
      checked
        ? t.queueObservedAt === null ||
          t.queueTotalRecords === null ||
          t.queueRowsObserved !== Math.min(25, t.queueTotalRecords)
        : t.queueObservedAt !== null ||
          t.queueTotalRecords !== null ||
          t.queueRowsObserved !== null
    )
      return false;
    if (
      t.rows.some((entry, i) => {
        const r = d.rows[i]!,
          m = r.media;
        const days =
          m.kind === "episode" && m.airing === "aired" && m.airAt !== null
            ? Math.floor(
                (Date.parse(d.observedAt) - Date.parse(m.airAt)) / 86400000,
              )
            : null;
        return (
          entry.nativeId !== nativeId(r) ||
          entry.eligibility !== expectedEligibility(r) ||
          entry.daysSinceAir !==
            (days !== null &&
            Number.isSafeInteger(days) &&
            days >= 0 &&
            days <= 10000000
              ? days
              : null) ||
          (checked
            ? entry.queueRelation === "unavailable" ||
              (m.kind === "movie" &&
                entry.queueRelation === "reported-series-only") ||
              (t.queueRowsObserved === 0 &&
                entry.queueRelation !== "not-observed-first-page")
            : entry.queueRelation !== "unavailable")
        );
      }) ||
      eligibilityStates.some(
        (s) =>
          t.eligibilityCounts[s] !==
          t.rows.filter((r) => r.eligibility === s).length,
      ) ||
      queueRelations.some(
        (s) =>
          t.queueCounts[s] !==
          t.rows.filter((r) => r.queueRelation === s).length,
      )
    )
      return false;
  }
  if (d.sourceSummary) {
    const b = d.sourceSummary.buckets;
    const selected = b.find(
      (r) => r.mode === d.mode && r.monitored === d.monitored,
    );
    if (
      new Set(b.map((r) => r.mode + ":" + r.monitored)).size !== 4 ||
      d.sourceSummary.state !==
        (b.some((r) => r.totalRecords === null) ? "partial" : "observed") ||
      selected?.totalRecords !== d.totalRecords ||
      selected.observedAt !== d.observedAt
    )
      return false;
  }
  return true;
}

export type WantedState = {
  selection: Query | null;
  data: Result | null;
  status: "awaiting" | "loading" | "ready" | "unavailable";
  version: number;
};
export const emptyWantedState = (): WantedState => ({
  selection: null,
  data: null,
  status: "awaiting",
  version: 0,
});
export function selectWanted(state: WantedState, raw: unknown): WantedState {
  const q = query.safeParse(raw);
  return {
    selection: q.success ? q.data : null,
    data: null,
    status: q.success ? "loading" : "unavailable",
    version: state.version + 1,
  };
}
export function rejectWanted(
  state: WantedState,
  version = state.version,
): WantedState {
  return version === state.version
    ? { ...state, data: null, status: "unavailable" }
    : state;
}
export function acceptWanted(
  state: WantedState,
  raw: unknown,
  version = state.version,
): WantedState {
  if (version !== state.version) return state;
  if (
    !state.selection ||
    !raw ||
    typeof raw !== "object" ||
    !("structuredContent" in raw) ||
    !("_meta" in raw) ||
    !raw._meta ||
    typeof raw._meta !== "object" ||
    !(wantedSelectionMeta in raw._meta) ||
    ("isError" in raw && raw.isError !== false && raw.isError !== undefined)
  )
    return rejectWanted(state);
  const selected = query.safeParse(raw._meta[wantedSelectionMeta]);
  const data = result.safeParse(raw.structuredContent);
  return selected.success &&
    sameQuery(selected.data, state.selection) &&
    data.success &&
    matches(data.data, state.selection)
    ? { ...state, data: data.data, status: "ready" }
    : rejectWanted(state);
}
export type WantedAction = "refresh" | "previous" | "next";
export function nextWantedSelection(
  state: WantedState,
  action: WantedAction,
): Query | null {
  const q = state.selection;
  if (!q || state.status === "loading" || state.status === "awaiting")
    return null;
  if (action === "refresh") return { ...q };
  if (state.status !== "ready" || !state.data) return null;
  if (action === "previous")
    return q.page > 1 ? { ...q, page: q.page - 1 } : null;
  if (action === "next")
    return state.data.nextPage === null
      ? null
      : { ...q, page: state.data.nextPage };
  return null;
}
