import {
  privateQueueComparisonInput,
  privateQueueComparison,
  validQueueComparison,
} from "./private-arr-queue-comparison.js";
import { z } from "zod";

export const privateQueuePageSize = 25;
export const privateQueueMaxPage = 100;
export const maxPrivateQueueBytes = 512 * 1024;
const id = z.int().positive().max(2_147_483_647);
const bytes = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const states = [
  "queued",
  "delayed",
  "downloading",
  "paused",
  "import-blocked",
  "import-pending",
  "importing",
  "import-reported",
  "transfer-reported-complete",
  "failure-pending",
  "failure",
  "ignored",
  "client-unavailable",
  "warning",
  "fallback",
  "unknown",
] as const;
type QueueState = (typeof states)[number];
export const privateQueueLifecycleState = z.enum(states);
const nativeStatuses = [
  "unknown",
  "queued",
  "paused",
  "downloading",
  "completed",
  "failed",
  "warning",
  "delay",
  "downloadClientUnavailable",
  "fallback",
] as const;
const nativeTrackedStates = [
  "downloading",
  "importBlocked",
  "importPending",
  "importing",
  "imported",
  "failedPending",
  "failed",
  "ignored",
] as const;
const nativeAttention = ["ok", "warning", "error"] as const;
const nativeResolution = z.literal([480, 576, 720, 1080, 2160]);
const telemetry = z
  .strictObject({
    nativeStatus: z.enum(nativeStatuses).nullable(),
    nativeTrackedState: z.enum(nativeTrackedStates).nullable(),
    attention: z.enum(nativeAttention).nullable(),
    nativeMessageReported: z.boolean().nullable(),
    protocol: z.enum(["torrent", "usenet"]).nullable(),
    reportedResolution: nativeResolution.nullable(),
    addedAt: z.iso.datetime().nullable(),
    estimatedCompletionAt: z.iso.datetime().nullable(),
    estimateProvenance: z.enum(["native", "unknown"]),
  })
  .refine(
    (value) =>
      (value.estimatedCompletionAt === null) ===
      (value.estimateProvenance === "unknown"),
  );
const pageCount = z.int().min(0).max(privateQueuePageSize);
const queuePageSummary = z.strictObject({
  scope: z.literal("current-page-entries-not-deduplicated"),
  entries: pageCount,
  states: z.record(z.enum(states), pageCount),
  sizeKnownEntries: pageCount,
  sizeBytes: bytes.nullable(),
  remainingKnownEntries: pageCount,
  remainingBytes: bytes.nullable(),
});

export const privateQueueFilters = z
  .strictObject({
    nativeStatus: z.enum(nativeStatuses).optional(),
    protocol: z.enum(["torrent", "usenet"]).optional(),
  })
  .refine(
    (value) => value.nativeStatus !== undefined || value.protocol !== undefined,
  );

export type PrivateQueueFilters = z.infer<typeof privateQueueFilters>;

export function equalPrivateQueueFilters(
  left: PrivateQueueFilters | undefined,
  right: PrivateQueueFilters | undefined,
) {
  return (
    left?.nativeStatus === right?.nativeStatus &&
    left?.protocol === right?.protocol
  );
}

export const privateQueueInput = z.strictObject({
  source: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  page: z.int().min(1).max(privateQueueMaxPage).default(1),
  filters: privateQueueFilters.optional(),
  comparison: privateQueueComparisonInput.optional(),
});
const queueRow = z.strictObject({
  queueId: id,
  label: z.string().min(1).max(300).nullable(),
  state: privateQueueLifecycleState,
  progress: z.int().min(0).max(100).nullable(),
  sizeBytes: bytes.nullable(),
  remainingBytes: bytes.nullable(),
  telemetry: telemetry.optional(),
});
export const privateQueueOutput = z
  .discriminatedUnion("state", [
    z.strictObject({ state: z.literal("unavailable") }),
    z.strictObject({
      state: z.literal("observed"),
      kind: z.enum(["sonarr", "radarr"]),
      page: z.int().min(1).max(privateQueueMaxPage),
      totalRecords: z.int().min(0).max(2_147_483_647),
      nextPage: z.int().positive().max(privateQueueMaxPage).nullable(),
      beyondPageLimit: z.boolean(),
      observedAt: z.iso.datetime(),
      rows: z.array(queueRow).max(privateQueuePageSize),
      pageSummary: queuePageSummary.optional(),
      appliedFilters: privateQueueFilters.optional(),
      comparison: privateQueueComparison.optional(),
    }),
  ])
  .refine((value) => {
    if (value.state !== "observed") return true;
    if (
      value.comparison !== undefined &&
      !validQueueComparison(value.comparison, value)
    )
      return false;
    if (
      value.appliedFilters &&
      value.rows.some(
        (row) =>
          (value.appliedFilters?.nativeStatus !== undefined &&
            row.telemetry?.nativeStatus !==
              value.appliedFilters.nativeStatus) ||
          (value.appliedFilters?.protocol !== undefined &&
            row.telemetry?.protocol !== value.appliedFilters.protocol),
      )
    )
      return false;
    if (value.pageSummary !== undefined) {
      const expected = summarizeQueuePage(value.rows),
        actual = value.pageSummary;
      if (
        actual.entries !== expected.entries ||
        actual.sizeKnownEntries !== expected.sizeKnownEntries ||
        actual.remainingKnownEntries !== expected.remainingKnownEntries ||
        actual.sizeBytes !== expected.sizeBytes ||
        actual.remainingBytes !== expected.remainingBytes ||
        states.some((state) => actual.states[state] !== expected.states[state])
      )
        return false;
    }
    return value.rows.every((row) => {
      const telemetry = row.telemetry;
      if (!telemetry || telemetry.estimatedCompletionAt === null) return true;
      return (
        row.state === "downloading" &&
        telemetry.attention !== "error" &&
        row.sizeBytes !== null &&
        row.remainingBytes !== null &&
        row.remainingBytes > 0 &&
        row.remainingBytes <= row.sizeBytes &&
        Date.parse(telemetry.estimatedCompletionAt) >
          Date.parse(value.observedAt)
      );
    });
  });
type Output = z.infer<typeof privateQueueOutput>;
export function matchesPrivateQueuePage(
  value: Output,
  page: number,
  filters?: PrivateQueueFilters,
  comparisonRequest?: z.infer<typeof privateQueueComparisonInput>,
) {
  return (
    value.state === "unavailable" ||
    (value.page === page &&
      equalPrivateQueueFilters(value.appliedFilters, filters) &&
      (value.comparison === undefined ||
        (comparisonRequest !== undefined &&
          (value.comparison.state === "baseline-captured") ===
            (comparisonRequest.baseline === undefined))))
  );
}

const unavailable = { state: "unavailable" } as const;

const nativePage = z.object({
  page: z.int().positive(),
  pageSize: z.literal(privateQueuePageSize),
  totalRecords: z.int().min(0).max(2_147_483_647),
  records: z.array(z.unknown()).max(privateQueuePageSize),
});
const nativeRow = z.object({
  id,
  movieId: id.optional().catch(undefined),
  seriesId: id.optional().catch(undefined),
  title: z.string().min(1).max(300).optional().catch(undefined),
  status: z.string().max(40).optional().catch(undefined),
  trackedDownloadState: z.string().max(40).optional().catch(undefined),
  size: bytes.optional().catch(undefined),
  sizeleft: bytes.optional().catch(undefined),
  trackedDownloadStatus: z.enum(nativeAttention).optional().catch(undefined),
  protocol: z.enum(["torrent", "usenet"]).optional().catch(undefined),
  added: z.iso.datetime({ offset: true }).optional().catch(undefined),
  estimatedCompletionTime: z.iso
    .datetime({ offset: true })
    .optional()
    .catch(undefined),
  quality: z
    .object({ quality: z.object({ resolution: nativeResolution }) })
    .optional()
    .catch(undefined),
  statusMessages: z.array(z.unknown()).max(100).optional().catch(undefined),
  errorMessage: z.string().max(4096).optional().catch(undefined),
});

function normalize(status?: string, tracked?: string): QueueState {
  // Native reports are not verified file existence or a verified import.
  if (status === "failed" || tracked === "failed") return "failure";
  if (tracked === "failedPending") return "failure-pending";
  if (tracked === "ignored") return "ignored";
  if (tracked === "importBlocked") return "import-blocked";
  if (tracked === "importPending") return "import-pending";
  if (tracked === "importing") return "importing";
  if (tracked === "imported") return "import-reported";
  if (status === "completed") return "transfer-reported-complete";
  if (status === "paused") return "paused";
  if (status === "downloadClientUnavailable") return "client-unavailable";
  if (status === "warning") return "warning";
  if (status === "fallback") return "fallback";
  if (status === "delay") return "delayed";
  if (status === "queued") return "queued";
  if (status === "downloading" || tracked === "downloading")
    return "downloading";
  return "unknown";
}

function normalizedDate(value: string | undefined) {
  const millis = value === undefined ? NaN : Date.parse(value);
  return Number.isFinite(millis) ? new Date(millis).toISOString() : null;
}

function projectTelemetry(
  row: z.infer<typeof nativeRow>,
  state: QueueState,
  coherent: boolean,
  now: Date,
): z.infer<typeof telemetry> {
  const status = z.enum(nativeStatuses).safeParse(row.status);
  const tracked = z
    .enum(nativeTrackedStates)
    .safeParse(row.trackedDownloadState);
  const added = normalizedDate(row.added);
  const estimate = normalizedDate(row.estimatedCompletionTime);
  const declaredEstimate =
    state === "downloading" &&
    row.trackedDownloadStatus !== "error" &&
    coherent &&
    (row.sizeleft ?? 0) > 0 &&
    estimate !== null &&
    Date.parse(estimate) > now.getTime()
      ? estimate
      : null;
  const hasMessage =
    (row.statusMessages?.length ?? 0) > 0 ||
    (row.errorMessage?.trim().length ?? 0) > 0;
  return {
    nativeStatus: status.success ? status.data : null,
    nativeTrackedState: tracked.success ? tracked.data : null,
    attention: row.trackedDownloadStatus ?? null,
    nativeMessageReported: hasMessage
      ? true
      : row.statusMessages !== undefined || row.errorMessage !== undefined
        ? false
        : null,
    protocol: row.protocol ?? null,
    reportedResolution: row.quality?.quality.resolution ?? null,
    addedAt:
      added !== null && Date.parse(added) <= now.getTime() ? added : null,
    estimatedCompletionAt: declaredEstimate,
    estimateProvenance: declaredEstimate === null ? "unknown" : "native",
  };
}

function summarizeQueuePage(
  rows: z.infer<typeof queueRow>[],
): z.infer<typeof queuePageSummary> {
  const counts = Object.fromEntries(
    states.map((state) => [state, 0]),
  ) as Record<QueueState, number>;
  let sizeKnownEntries = 0,
    remainingKnownEntries = 0;
  let sizeBytes = 0n,
    remainingBytes = 0n;
  for (const row of rows) {
    counts[row.state]++;
    if (row.sizeBytes !== null && row.sizeBytes > 0) {
      sizeKnownEntries++;
      sizeBytes += BigInt(row.sizeBytes);
    }
    if (row.remainingBytes !== null) {
      remainingKnownEntries++;
      remainingBytes += BigInt(row.remainingBytes);
    }
  }
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  return {
    scope: "current-page-entries-not-deduplicated",
    entries: rows.length,
    states: counts,
    sizeKnownEntries,
    sizeBytes:
      sizeKnownEntries > 0 && sizeBytes <= max ? Number(sizeBytes) : null,
    remainingKnownEntries,
    remainingBytes:
      remainingKnownEntries > 0 && remainingBytes <= max
        ? Number(remainingBytes)
        : null,
  };
}

/** Fresh native page, not a snapshot. No client names, paths, credentials,
 * download ids, free-form status messages or claims of disk availability. */
export function projectPrivateQueue(
  kind: "Sonarr" | "Radarr",
  page: number,
  raw: unknown,
  now = new Date(),
  nativeId?: number,
  filters?: PrivateQueueFilters,
): Output {
  const result = nativePage.safeParse(raw);
  if (
    !result.success ||
    result.data.page !== page ||
    page < 1 ||
    page > privateQueueMaxPage
  )
    return unavailable;
  const { totalRecords, records } = result.data;
  if (
    records.length !==
    Math.min(
      privateQueuePageSize,
      Math.max(0, totalRecords - (page - 1) * privateQueuePageSize),
    )
  )
    return unavailable;
  const seen = new Set<number>();
  const rows: z.infer<typeof queueRow>[] = [];
  for (const record of records) {
    const row = nativeRow.safeParse(record);
    if (
      !row.success ||
      seen.has(row.data.id) ||
      (nativeId !== undefined &&
        (kind === "Radarr" ? row.data.movieId : row.data.seriesId) !== nativeId)
    )
      return unavailable;
    if (
      filters &&
      ((filters.nativeStatus !== undefined &&
        row.data.status !== filters.nativeStatus) ||
        (filters.protocol !== undefined &&
          row.data.protocol !== filters.protocol))
    )
      return unavailable;
    const {
      id: queueId,
      title,
      status,
      trackedDownloadState,
      size,
      sizeleft,
    } = row.data;
    seen.add(queueId);
    const coherent =
      size !== undefined &&
      size > 0 &&
      sizeleft !== undefined &&
      sizeleft <= size;
    const state = normalize(status, trackedDownloadState);
    rows.push({
      queueId,
      label: title ?? null,
      state,
      progress: coherent ? Math.floor(((size - sizeleft) / size) * 100) : null,
      sizeBytes: size ?? null,
      remainingBytes: coherent ? sizeleft : null,
      telemetry: projectTelemetry(row.data, state, coherent, now),
    });
  }
  return {
    state: "observed",
    kind: kind === "Sonarr" ? "sonarr" : "radarr",
    page,
    totalRecords,
    nextPage:
      page < privateQueueMaxPage && page * privateQueuePageSize < totalRecords
        ? page + 1
        : null,
    beyondPageLimit: totalRecords > privateQueuePageSize * privateQueueMaxPage,
    observedAt: now.toISOString(),
    rows,
    pageSummary: summarizeQueuePage(rows),
    ...(filters ? { appliedFilters: filters } : {}),
  };
}

export const privateQueuePairInput = z
  .strictObject({
    firstSource: privateQueueInput.shape.source,
    secondSource: privateQueueInput.shape.source,
    firstPage: privateQueueInput.shape.page,
    secondPage: privateQueueInput.shape.page,
    filters: privateQueueFilters.optional(),
  })
  .refine(({ firstSource, secondSource }) => firstSource !== secondSource);

export const privateQueuePairOutput = z
  .strictObject({
    state: z.enum(["observed", "partial", "unavailable"]),
    first: privateQueueOutput,
    second: privateQueueOutput,
    reportedEntries: z.int().min(0).max(4_294_967_294).nullable(),
    observedSources: z.int().min(0).max(2),
    identity: z.literal("per-source-not-deduplicated"),
  })
  .refine(({ first, second, observedSources, reportedEntries, state }) => {
    const available = [first, second].filter(
      (part) => part.state === "observed",
    );
    return (
      available.every((part) => part.comparison === undefined) &&
      observedSources === available.length &&
      state ===
        (available.length === 2
          ? "observed"
          : available.length === 1
            ? "partial"
            : "unavailable") &&
      reportedEntries ===
        (available.length
          ? available.reduce((sum, part) => sum + part.totalRecords, 0)
          : null)
    );
  });

/** Queue ids and labels do not establish that two sources reference the same
 * transfer. Keep both observations, and never count an unavailable source. */
export function projectPrivateQueuePair(
  first: Output,
  second: Output,
): z.infer<typeof privateQueuePairOutput> {
  const available = [first, second].filter((part) => part.state === "observed");
  return {
    state:
      available.length === 2
        ? "observed"
        : available.length === 1
          ? "partial"
          : "unavailable",
    first,
    second,
    observedSources: available.length,
    reportedEntries:
      available.length === 0
        ? null
        : available.reduce((sum, part) => sum + part.totalRecords, 0),
    identity: "per-source-not-deduplicated",
  };
}
