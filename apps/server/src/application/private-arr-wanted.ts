import { z } from "zod";
import {
  targetedSearchRequest,
  targetedSearchPlan,
  validTargetedSearchPlan,
  type SearchQueueCoverage,
} from "./private-targeted-search-plan.js";
import {
  privateQueueOutput,
  privateQueuePageSize,
} from "./private-arr-queue.js";
import {
  isolatedReleaseTarget,
  type IsolatedReleaseTarget,
} from "./isolated-arr-release-projection.js";

export const privateWantedPageSize = 25;
export const privateWantedMaxPage = 100;
const id = z.int().positive().max(2_147_483_647);
const nativePosition = z.int().min(0).max(2_147_483_647);
const title = z.string().min(1).max(300);
const date = z.iso.datetime({ offset: true });
const instant = z.iso.datetime();
const mode = z.enum(["missing", "cutoff"]);
const targetKey = (target: IsolatedReleaseTarget) =>
  target.kind === "film"
    ? JSON.stringify(["film", target.movieId, target.tmdbId])
    : JSON.stringify([
        "episode",
        target.seriesId,
        target.episodeId,
        target.seasonNumber,
        target.episodeNumber,
      ]);
export const privateWantedSelection = z
  .array(isolatedReleaseTarget)
  .min(1)
  .max(25)
  .refine(
    (rows) =>
      new Set(rows.map(targetKey)).size === rows.length &&
      new Set(
        rows.map((t) =>
          t.kind === "film" ? "film:" + t.movieId : "episode:" + t.episodeId,
        ),
      ).size === rows.length,
  );
export const privateWantedInput = z
  .strictObject({
    source: z
      .string()
      .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
    mode,
    monitored: z.boolean().default(true),
    page: z.int().min(1).max(privateWantedMaxPage).default(1),
    triage: z.literal(true).optional(),
    sourceTotals: z.literal(true).optional(),
    selection: privateWantedSelection.optional(),
    targetedSearch: targetedSearchRequest.optional(),
  })
  .refine(
    (value) =>
      (value.selection === undefined || value.triage === true) &&
      (value.targetedSearch === undefined ||
        (value.selection !== undefined &&
          value.triage === true &&
          value.sourceTotals === undefined)),
  );
export type PrivateWantedInput = z.infer<typeof privateWantedInput>;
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
const count = z.int().min(0).max(privateWantedPageSize);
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
const wantedTriageEntry = z.strictObject({
  nativeId: id,
  eligibility: z.enum(eligibilityStates),
  queueRelation: z.enum(queueRelations),
  daysSinceAir: z.int().min(0).max(10_000_000).nullable(),
});
const wantedTriage = z.strictObject({
  scope: z.literal("wanted-page-and-first-queue-page"),
  queueObservedAt: instant.nullable(),
  queueTotalRecords: z.int().min(0).max(2_147_483_647).nullable(),
  queueRowsObserved: z.int().min(0).max(privateQueuePageSize).nullable(),
  rows: z.array(wantedTriageEntry).max(privateWantedPageSize),
  eligibilityCounts: z.record(z.enum(eligibilityStates), count),
  queueCounts: z.record(z.enum(queueRelations), count),
});
const sourceBuckets = [
  { mode: "missing", monitored: true },
  { mode: "missing", monitored: false },
  { mode: "cutoff", monitored: true },
  { mode: "cutoff", monitored: false },
] as const;
const sourceBucket = z
  .strictObject({
    mode,
    monitored: z.boolean(),
    totalRecords: z.int().min(0).max(2_147_483_647).nullable(),
    observedAt: instant.nullable(),
  })
  .refine((row) => (row.totalRecords === null) === (row.observedAt === null));
const sourceSummary = z.strictObject({
  scope: z.literal("source-native-list-counts"),
  state: z.enum(["observed", "partial"]),
  buckets: z.array(sourceBucket).length(4),
});
const selectedWantedRow = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("not-visible-on-page"),
    target: isolatedReleaseTarget,
  }),
  z.strictObject({
    state: z.literal("reviewed"),
    target: isolatedReleaseTarget,
    eligibility: z.enum(eligibilityStates),
    queueRelation: z.enum(queueRelations),
    declaredFile: z.enum(["absent", "present"]),
  }),
]);
const wantedSelectionPreview = z.strictObject({
  scope: z.literal("explicit-selection-on-current-wanted-page"),
  execution: z.literal("not-authorized"),
  items: z.array(selectedWantedRow).min(1).max(25),
});
export const privateWantedOutput = z
  .discriminatedUnion("state", [
    z.strictObject({ state: z.literal("unavailable") }),
    z.strictObject({
      state: z.literal("observed"),
      kind: z.enum(["sonarr", "radarr"]),
      mode,
      monitored: z.boolean(),
      page: z.int().min(1).max(privateWantedMaxPage),
      totalRecords: z.int().min(0).max(2_147_483_647),
      nextPage: z.int().min(1).max(privateWantedMaxPage).nullable(),
      beyondPageLimit: z.boolean(),
      observedAt: instant,
      rows: z.array(row).max(privateWantedPageSize),
      summary,
      transferEvidence: z.enum([
        "not-checked",
        "first-queue-page-checked",
        "queue-page-unavailable",
      ]),
      triage: wantedTriage.optional(),
      sourceSummary: sourceSummary.optional(),
      selectionPreview: wantedSelectionPreview.optional(),
      targetedSearchPlan: targetedSearchPlan.optional(),
      diskEvidence: z.literal("not-checked"),
      actionability: z.literal("not-established"),
    }),
  ])
  .refine((value) => {
    if (value.state !== "observed") return true;
    return (
      value.rows.length ===
        Math.min(
          privateWantedPageSize,
          Math.max(
            0,
            value.totalRecords - (value.page - 1) * privateWantedPageSize,
          ),
        ) &&
      value.nextPage ===
        (value.page < privateWantedMaxPage &&
        value.page * privateWantedPageSize < value.totalRecords
          ? value.page + 1
          : null) &&
      value.beyondPageLimit ===
        value.totalRecords > privateWantedPageSize * privateWantedMaxPage &&
      new Set(
        value.rows.map((r) =>
          r.media.kind === "movie" ? r.media.movieId : r.media.episodeId,
        ),
      ).size === value.rows.length &&
      value.rows.every(
        (r) =>
          r.monitored === value.monitored &&
          (r.media.kind === "movie") === (value.kind === "radarr") &&
          (r.media.kind === "movie" ||
            (r.monitored ===
              (r.media.episodeMonitored && r.media.seriesMonitored) &&
              r.media.airing ===
                airing(r.media.airAt, Date.parse(value.observedAt)))) &&
          r.declaredFile ===
            (value.mode === "missing" ? "absent" : "present") &&
          r.evidence ===
            (value.mode === "missing"
              ? "native-missing"
              : "native-cutoff-unmet"),
      ) &&
      JSON.stringify(value.summary) === JSON.stringify(summarize(value.rows)) &&
      validTriage(
        value.rows,
        value.observedAt,
        value.transferEvidence,
        value.triage,
      ) &&
      validSourceSummary(value) &&
      validSelectionPreview(value.rows, value.triage, value.selectionPreview) &&
      (value.targetedSearchPlan === undefined ||
        validTargetedSearchPlan(value, value.targetedSearchPlan))
    );
  });
export type PrivateWantedOutput = z.infer<typeof privateWantedOutput>;
type Row = z.infer<typeof row>;
const nativePage = z.object({
  page: z.int().positive(),
  pageSize: z.literal(privateWantedPageSize),
  totalRecords: z.int().min(0).max(2_147_483_647),
  records: z.array(z.unknown()).max(privateWantedPageSize),
});
const optionalDate = date.nullable().optional().catch(undefined);
const optionalId = id.nullable().optional().catch(undefined);
const common = {
  id,
  title,
  monitored: z.boolean(),
  hasFile: z.boolean(),
  lastSearchTime: optionalDate,
};
const movie = z.object({
  ...common,
  movieFileId: nativePosition.optional(),
  tmdbId: optionalId,
  qualityProfileId: optionalId,
  isAvailable: z.boolean().nullable().optional().catch(undefined),
  digitalRelease: optionalDate,
  physicalRelease: optionalDate,
});
const episode = z.object({
  ...common,
  episodeFileId: nativePosition.optional(),
  seriesId: id,
  seasonNumber: nativePosition,
  episodeNumber: nativePosition,
  airDateUtc: optionalDate,
  series: z.object({
    id,
    title,
    monitored: z.boolean(),
    qualityProfileId: optionalId,
  }),
});
function normalized(value?: string | null) {
  const n = value ? Date.parse(value) : NaN;
  return Number.isFinite(n) ? new Date(n).toISOString() : null;
}
function airing(value: string | null, now: number) {
  return value === null
    ? ("unknown" as const)
    : Date.parse(value) > now
      ? ("future" as const)
      : ("aired" as const);
}
function summarize(rows: Row[]): z.infer<typeof summary> {
  return {
    scope: "current-page-only",
    entries: rows.length,
    monitored: rows.filter((r) => r.monitored).length,
    unmonitored: rows.filter((r) => !r.monitored).length,
    futureEpisodes: rows.filter(
      (r) => r.media.kind === "episode" && r.media.airing === "future",
    ).length,
    specials: rows.filter(
      (r) => r.media.kind === "episode" && r.media.seasonNumber === 0,
    ).length,
    availabilityUnknown: rows.filter((r) =>
      r.media.kind === "episode"
        ? r.media.airing === "unknown"
        : r.media.availability === "unknown",
    ).length,
  };
}
type Triage = z.infer<typeof wantedTriage>;
type QueueRelation = (typeof queueRelations)[number];
function eligibility(row: Row): (typeof eligibilityStates)[number] {
  if (!row.monitored) return "unmonitored";
  if (row.declaredFile === "present") return "quality-upgrade";
  const media = row.media;
  if (media.kind === "episode") {
    if (media.seasonNumber === 0 || !media.episodeNumber) return "special";
    return media.airing === "future"
      ? "future"
      : media.airing === "aired"
        ? "eligible-metadata"
        : "unknown";
  }
  return media.availability === "reported-available"
    ? "eligible-metadata"
    : media.availability === "reported-not-available"
      ? "not-available"
      : "unknown";
}
function daysSinceAir(row: Row, observedAt: string) {
  const m = row.media;
  if (m.kind !== "episode" || m.airing !== "aired" || m.airAt === null)
    return null;
  const days = Math.floor(
    (Date.parse(observedAt) - Date.parse(m.airAt)) / 86_400_000,
  );
  return Number.isSafeInteger(days) && days >= 0 && days <= 10_000_000
    ? days
    : null;
}
function triageCounts(rows: Triage["rows"]) {
  return {
    eligibilityCounts: Object.fromEntries(
      eligibilityStates.map((s) => [
        s,
        rows.filter((r) => r.eligibility === s).length,
      ]),
    ) as Triage["eligibilityCounts"],
    queueCounts: Object.fromEntries(
      queueRelations.map((s) => [
        s,
        rows.filter((r) => r.queueRelation === s).length,
      ]),
    ) as Triage["queueCounts"],
  };
}
function validTriage(
  rows: Row[],
  observedAt: string,
  transferEvidence:
    "not-checked" | "first-queue-page-checked" | "queue-page-unavailable",
  triage: Triage | undefined,
) {
  if (!triage) return transferEvidence === "not-checked";
  if (transferEvidence === "not-checked" || triage.rows.length !== rows.length)
    return false;
  const checked = transferEvidence === "first-queue-page-checked";
  if (
    checked
      ? triage.queueObservedAt === null ||
        triage.queueTotalRecords === null ||
        triage.queueRowsObserved !==
          Math.min(privateQueuePageSize, triage.queueTotalRecords)
      : triage.queueObservedAt !== null ||
        triage.queueTotalRecords !== null ||
        triage.queueRowsObserved !== null
  )
    return false;
  if (
    !triage.rows.every((t, i) => {
      const row = rows[i]!,
        m = row.media;
      return (
        t.nativeId === (m.kind === "movie" ? m.movieId : m.episodeId) &&
        t.eligibility === eligibility(row) &&
        t.daysSinceAir === daysSinceAir(row, observedAt) &&
        (checked
          ? t.queueRelation !== "unavailable" &&
            (m.kind !== "movie" ||
              t.queueRelation !== "reported-series-only") &&
            (triage.queueRowsObserved! > 0 ||
              t.queueRelation === "not-observed-first-page")
          : t.queueRelation === "unavailable")
      );
    })
  )
    return false;
  const computed = triageCounts(triage.rows);
  return (
    eligibilityStates.every(
      (s) => triage.eligibilityCounts[s] === computed.eligibilityCounts[s],
    ) &&
    queueRelations.every(
      (s) => triage.queueCounts[s] === computed.queueCounts[s],
    )
  );
}
const queueIdentityPage = z.object({
  page: z.literal(1),
  pageSize: z.literal(privateQueuePageSize),
  totalRecords: z.int().min(0).max(2_147_483_647),
  records: z
    .array(
      z.object({
        id,
        movieId: id.optional().catch(undefined),
        seriesId: id.optional().catch(undefined),
        episodeId: id.optional().catch(undefined),
      }),
    )
    .max(privateQueuePageSize),
});
/** Completeness of this one native observation only; not a transfer guarantee. */
export function wantedQueueCoverage(
  wanted: PrivateWantedOutput,
  queueRaw: unknown,
): SearchQueueCoverage {
  if (
    wanted.state !== "observed" ||
    !wanted.triage ||
    wanted.triage.queueTotalRecords === null
  )
    return "unavailable";
  if (wanted.triage.queueTotalRecords !== wanted.triage.queueRowsObserved)
    return "partial";
  const raw = queueIdentityPage
    .extend({
      records: z
        .array(
          z.object({
            id,
            movieId: id.nullish(),
            seriesId: id.nullish(),
            episodeId: id.nullish(),
          }),
        )
        .max(privateQueuePageSize),
    })
    .safeParse(queueRaw);
  if (
    !raw.success ||
    raw.data.totalRecords !== wanted.triage.queueTotalRecords ||
    raw.data.records.length !== wanted.triage.queueRowsObserved
  )
    return "ambiguous";
  return raw.data.records.every((record) =>
    wanted.kind === "radarr"
      ? record.movieId != null &&
        record.seriesId == null &&
        record.episodeId == null
      : record.movieId == null &&
        record.seriesId != null &&
        record.episodeId != null,
  )
    ? "complete-identities"
    : "ambiguous";
}
/** Positive queue identity evidence from a bounded first page. No match is
 * never proof of absence. Do not copy queue titles, raw transfer IDs or paths.
 * A series-only record is ambiguous, not an episode match. */
export function attachPrivateWantedTriage(
  wanted: PrivateWantedOutput,
  queueRaw: unknown,
  queueResult: unknown,
): PrivateWantedOutput {
  if (wanted.state !== "observed") return wanted;
  const raw = queueIdentityPage.safeParse(queueRaw),
    q = privateQueueOutput.safeParse(queueResult);
  const observed =
    raw.success &&
    q.success &&
    q.data.state === "observed" &&
    q.data.kind === wanted.kind &&
    q.data.page === 1 &&
    q.data.appliedFilters === undefined &&
    q.data.totalRecords === raw.data.totalRecords &&
    q.data.rows.length === raw.data.records.length &&
    q.data.rows.length ===
      Math.min(privateQueuePageSize, q.data.totalRecords) &&
    new Set(raw.data.records.map((r) => r.id)).size ===
      raw.data.records.length &&
    q.data.rows.every((r, i) => r.queueId === raw.data.records[i]?.id)
      ? { page: q.data, records: raw.data.records }
      : null;
  const rows = wanted.rows.map((r) => {
    const m = r.media;
    let queueRelation: QueueRelation = "unavailable";
    if (observed) {
      queueRelation = observed.records.some((entry) =>
        m.kind === "movie"
          ? entry.movieId === m.movieId &&
            entry.seriesId === undefined &&
            entry.episodeId === undefined
          : entry.movieId === undefined &&
            entry.seriesId === m.seriesId &&
            entry.episodeId === m.episodeId,
      )
        ? "reported-exact"
        : m.kind === "episode" &&
            observed.records.some(
              (entry) =>
                entry.movieId === undefined &&
                entry.seriesId === m.seriesId &&
                entry.episodeId === undefined,
            )
          ? "reported-series-only"
          : "not-observed-first-page";
    }
    return {
      nativeId: m.kind === "movie" ? m.movieId : m.episodeId,
      eligibility: eligibility(r),
      queueRelation,
      daysSinceAir: daysSinceAir(r, wanted.observedAt),
    };
  });
  const result = privateWantedOutput.safeParse({
    ...wanted,
    transferEvidence: observed
      ? "first-queue-page-checked"
      : "queue-page-unavailable",
    triage: {
      scope: "wanted-page-and-first-queue-page",
      queueObservedAt: observed?.page.observedAt ?? null,
      queueTotalRecords: observed?.page.totalRecords ?? null,
      queueRowsObserved: observed?.page.rows.length ?? null,
      rows,
      ...triageCounts(rows),
    },
  });
  return result.success ? result.data : { state: "unavailable" };
}
type SourceSummary = z.infer<typeof sourceSummary>;
type CountObservation = {
  mode: "missing" | "cutoff";
  monitored: boolean;
  totalRecords: number;
  observedAt: string;
};
function validSourceSummary(
  value: CountObservation & { sourceSummary?: SourceSummary | undefined },
) {
  const summary = value.sourceSummary;
  if (!summary) return true;
  if (summary.buckets.length !== sourceBuckets.length) return false;
  const exact = summary.buckets.every(
    (b, i) =>
      b.mode === sourceBuckets[i]?.mode &&
      b.monitored === sourceBuckets[i]?.monitored,
  );
  const own = summary.buckets.find(
    (b) => b.mode === value.mode && b.monitored === value.monitored,
  );
  return (
    exact &&
    own?.totalRecords === value.totalRecords &&
    own.observedAt === value.observedAt &&
    summary.state ===
      (summary.buckets.every((b) => b.totalRecords !== null)
        ? "observed"
        : "partial")
  );
}
export function otherWantedSourceBuckets(request: PrivateWantedInput) {
  return sourceBuckets
    .filter((b) => b.mode !== request.mode || b.monitored !== request.monitored)
    .map((b) => ({ source: request.source, page: 1, ...b }));
}
/** Four native totals scoped to one verified instance, not a simultaneous
 * snapshot or deduplicated/work-level total. Failed buckets stay unknown. */
export function attachPrivateWantedSourceSummary(
  wanted: PrivateWantedOutput,
  other: readonly PrivateWantedOutput[],
): PrivateWantedOutput {
  if (wanted.state !== "observed") return wanted;
  const observed = [
    wanted,
    ...other.filter(
      (o): o is Extract<PrivateWantedOutput, { state: "observed" }> =>
        o.state === "observed" && o.kind === wanted.kind,
    ),
  ];
  const buckets = sourceBuckets.map((bucket) => {
    const candidates = observed.filter(
      (o) => o.mode === bucket.mode && o.monitored === bucket.monitored,
    );
    const value = candidates.length === 1 ? candidates[0] : undefined;
    return {
      ...bucket,
      totalRecords: value?.totalRecords ?? null,
      observedAt: value?.observedAt ?? null,
    };
  });
  const result = privateWantedOutput.safeParse({
    ...wanted,
    sourceSummary: {
      scope: "source-native-list-counts",
      state: buckets.every((b) => b.totalRecords !== null)
        ? "observed"
        : "partial",
      buckets,
    },
  });
  return result.success ? result.data : { state: "unavailable" };
}
type SelectionPreview = z.infer<typeof wantedSelectionPreview>;
function matchWantedTarget(row: Row, target: IsolatedReleaseTarget) {
  const media = row.media;
  return target.kind === "film"
    ? media.kind === "movie" &&
        media.movieId === target.movieId &&
        media.tmdbId === target.tmdbId
    : media.kind === "episode" &&
        media.seriesId === target.seriesId &&
        media.episodeId === target.episodeId &&
        media.seasonNumber === target.seasonNumber &&
        media.episodeNumber === target.episodeNumber;
}
function selectionEntries(
  rows: Row[],
  triage: Triage,
  targets: readonly IsolatedReleaseTarget[],
): SelectionPreview["items"] {
  return targets.map((target) => {
    const i = rows.findIndex((row) => matchWantedTarget(row, target));
    const r = rows[i],
      e = triage.rows[i];
    return r && e
      ? {
          state: "reviewed" as const,
          target,
          eligibility: e.eligibility,
          queueRelation: e.queueRelation,
          declaredFile: r.declaredFile,
        }
      : { state: "not-visible-on-page" as const, target };
  });
}
function validSelectionPreview(
  rows: Row[],
  triage: Triage | undefined,
  selection: SelectionPreview | undefined,
) {
  if (!selection) return true;
  if (
    !triage ||
    !privateWantedSelection.safeParse(selection.items.map((r) => r.target))
      .success
  )
    return false;
  const expected = selectionEntries(
    rows,
    triage,
    selection.items.map((row) => row.target),
  );
  return expected.every((e, i) => {
    const actual = selection.items[i];
    return (
      actual?.state === e.state &&
      targetKey(actual.target) === targetKey(e.target) &&
      (actual.state === "not-visible-on-page" ||
        (e.state === "reviewed" &&
          actual.eligibility === e.eligibility &&
          actual.queueRelation === e.queueRelation &&
          actual.declaredFile === e.declaredFile))
    );
  });
}
/** Review only the explicit selected identities against a fresh wanted page
 * and its first queue observation. No automatic substitution if a row moved;
 * no reference grants command/search admission. */
export function attachPrivateWantedSelection(
  wanted: PrivateWantedOutput,
  targets: readonly IsolatedReleaseTarget[],
): PrivateWantedOutput {
  if (
    wanted.state !== "observed" ||
    !wanted.triage ||
    !privateWantedSelection.safeParse(targets).success
  )
    return { state: "unavailable" };
  const result = privateWantedOutput.safeParse({
    ...wanted,
    selectionPreview: {
      scope: "explicit-selection-on-current-wanted-page",
      execution: "not-authorized",
      items: selectionEntries(wanted.rows, wanted.triage, targets),
    },
  });
  return result.success ? result.data : { state: "unavailable" };
}
export function matchesPrivateWantedPage(
  value: PrivateWantedOutput,
  request: PrivateWantedInput,
) {
  return (
    value.state === "unavailable" ||
    (value.mode === request.mode &&
      value.page === request.page &&
      value.monitored === request.monitored &&
      (value.triage !== undefined) === (request.triage === true) &&
      (value.sourceSummary !== undefined) === (request.sourceTotals === true) &&
      (value.selectionPreview !== undefined) ===
        (request.selection !== undefined) &&
      (value.targetedSearchPlan !== undefined) ===
        (request.targetedSearch !== undefined) &&
      (!request.targetedSearch ||
        (request.targetedSearch.stage === "prepare"
          ? ["prepared", "blocked"].includes(
              value.targetedSearchPlan?.state ?? "",
            )
          : ["confirmed-preview", "changed", "expired"].includes(
              value.targetedSearchPlan?.state ?? "",
            ) &&
            (value.targetedSearchPlan?.state !== "confirmed-preview" ||
              value.targetedSearchPlan.preparationRef ===
                request.targetedSearch.preparationRef))) &&
      (!request.selection ||
        (value.selectionPreview?.items.length === request.selection.length &&
          value.selectionPreview.items.every(
            (r, i) => targetKey(r.target) === targetKey(request.selection![i]!),
          ))))
  );
}
/** Only the native wanted page is reported. Membership in cutoff is not a
 * missing file; the response never claims actionability, disk or transfer state. */
export function projectPrivateWanted(
  kind: "Sonarr" | "Radarr",
  request: PrivateWantedInput,
  raw: unknown,
  now = new Date(),
): PrivateWantedOutput {
  const unavailable = { state: "unavailable" } as const;
  const query = privateWantedInput.safeParse(request),
    result = nativePage.safeParse(raw);
  if (
    !query.success ||
    !result.success ||
    result.data.page !== request.page ||
    result.data.records.length !==
      Math.min(
        privateWantedPageSize,
        Math.max(
          0,
          result.data.totalRecords - (request.page - 1) * privateWantedPageSize,
        ),
      )
  )
    return unavailable;
  const rows: Row[] = [];
  const file = request.mode === "cutoff";
  const evidence = file ? "native-cutoff-unmet" : "native-missing";
  for (const rawRow of result.data.records) {
    if (kind === "Radarr") {
      const p = movie.safeParse(rawRow);
      if (
        !p.success ||
        p.data.monitored !== request.monitored ||
        p.data.hasFile !== file ||
        (p.data.movieFileId !== undefined && p.data.movieFileId > 0 !== file)
      )
        return unavailable;
      const m = p.data;
      rows.push({
        media: {
          kind: "movie",
          movieId: m.id,
          ...(m.tmdbId ? { tmdbId: m.tmdbId } : {}),
          title: m.title,
          qualityProfileId: m.qualityProfileId ?? null,
          availability:
            m.isAvailable === true
              ? "reported-available"
              : m.isAvailable === false
                ? "reported-not-available"
                : "unknown",
          digitalReleaseAt: normalized(m.digitalRelease),
          physicalReleaseAt: normalized(m.physicalRelease),
        },
        monitored: m.monitored,
        declaredFile: file ? "present" : "absent",
        evidence,
        lastSearchAt: normalized(m.lastSearchTime),
      });
    } else {
      const p = episode.safeParse(rawRow);
      if (
        !p.success ||
        p.data.series.id !== p.data.seriesId ||
        (p.data.monitored && p.data.series.monitored) !== request.monitored ||
        p.data.hasFile !== file ||
        (p.data.episodeFileId !== undefined &&
          p.data.episodeFileId > 0 !== file)
      )
        return unavailable;
      const e = p.data,
        airAt = normalized(e.airDateUtc);
      rows.push({
        media: {
          kind: "episode",
          seriesId: e.seriesId,
          episodeId: e.id,
          seriesTitle: e.series.title,
          episodeTitle: e.title,
          seasonNumber: e.seasonNumber,
          episodeNumber: e.episodeNumber,
          episodeMonitored: e.monitored,
          seriesMonitored: e.series.monitored,
          airAt,
          airing: airing(airAt, now.getTime()),
          qualityProfileId: e.series.qualityProfileId ?? null,
        },
        monitored: e.monitored && e.series.monitored,
        declaredFile: file ? "present" : "absent",
        evidence,
        lastSearchAt: normalized(e.lastSearchTime),
      });
    }
  }
  const { totalRecords } = result.data;
  const output = privateWantedOutput.safeParse({
    state: "observed",
    kind: kind === "Sonarr" ? "sonarr" : "radarr",
    mode: request.mode,
    monitored: request.monitored,
    page: request.page,
    totalRecords,
    nextPage:
      request.page < privateWantedMaxPage &&
      request.page * privateWantedPageSize < totalRecords
        ? request.page + 1
        : null,
    beyondPageLimit:
      totalRecords > privateWantedPageSize * privateWantedMaxPage,
    observedAt: now.toISOString(),
    rows,
    summary: summarize(rows),
    transferEvidence: "not-checked",
    diskEvidence: "not-checked",
    actionability: "not-established",
  });
  return output.success ? output.data : unavailable;
}
