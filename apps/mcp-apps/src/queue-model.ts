import { z } from "zod";

const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const page = z.int().min(1).max(100);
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
const nativeStatus = z.enum([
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
]);
const protocol = z.enum(["torrent", "usenet"]);
const filters = z
  .strictObject({
    nativeStatus: nativeStatus.optional(),
    protocol: protocol.optional(),
  })
  .refine(
    (value) => value.nativeStatus !== undefined || value.protocol !== undefined,
  );
const query = z.strictObject({
  source,
  page: page.default(1),
  filters: filters.optional(),
});
type Query = z.infer<typeof query>;
const bytes = z.int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const telemetry = z.strictObject({
  nativeStatus: nativeStatus.nullable(),
  nativeTrackedState: z
    .enum([
      "downloading",
      "importBlocked",
      "importPending",
      "importing",
      "imported",
      "failedPending",
      "failed",
      "ignored",
    ])
    .nullable(),
  attention: z.enum(["ok", "warning", "error"]).nullable(),
  nativeMessageReported: z.boolean().nullable(),
  protocol: protocol.nullable(),
  reportedResolution: z.literal([480, 576, 720, 1080, 2160]).nullable(),
  addedAt: z.iso.datetime().nullable(),
  estimatedCompletionAt: z.iso.datetime().nullable(),
  estimateProvenance: z.enum(["native", "unknown"]),
});
const row = z.strictObject({
  queueId: z.int().positive().max(2147483647),
  label: z.string().min(1).max(300).nullable(),
  state: z.enum(states),
  progress: z.int().min(0).max(100).nullable(),
  sizeBytes: bytes.nullable(),
  remainingBytes: bytes.nullable(),
  telemetry: telemetry.optional(),
});
const count = z.int().min(0).max(25);
const summary = z.strictObject({
  scope: z.literal("current-page-entries-not-deduplicated"),
  entries: count,
  states: z.record(z.enum(states), count),
  sizeKnownEntries: count,
  sizeBytes: bytes.nullable(),
  remainingKnownEntries: count,
  remainingBytes: bytes.nullable(),
});
const result = z.strictObject({
  state: z.literal("observed"),
  kind: z.enum(["sonarr", "radarr"]),
  page,
  totalRecords: z.int().min(0).max(2147483647),
  nextPage: page.nullable(),
  beyondPageLimit: z.boolean(),
  observedAt: z.iso.datetime(),
  rows: z.array(row).max(25),
  pageSummary: summary.optional(),
  appliedFilters: filters.optional(),
});
type Result = z.infer<typeof result>;
export type QueueRow = z.infer<typeof row>;
export const queueSelectionMeta = "arrpilot/queueSelection";
const equalFilters = (a: Query["filters"], b: Query["filters"]) =>
  a?.nativeStatus === b?.nativeStatus && a?.protocol === b?.protocol;
const sameQuery = (a: Query, b: Query) =>
  a.source === b.source &&
  a.page === b.page &&
  equalFilters(a.filters, b.filters);

function matches(data: Result, q: Query) {
  const hasNext = q.page < 100 && q.page * 25 < data.totalRecords;
  return (
    data.page === q.page &&
    equalFilters(data.appliedFilters, q.filters) &&
    data.nextPage === (hasNext ? q.page + 1 : null) &&
    data.beyondPageLimit === data.totalRecords > 2500 &&
    data.rows.length <=
      Math.max(0, Math.min(25, data.totalRecords - (q.page - 1) * 25)) &&
    data.rows.every((item) => {
      const t = item.telemetry;
      if (
        q.filters?.nativeStatus !== undefined &&
        t?.nativeStatus !== q.filters.nativeStatus
      )
        return false;
      if (
        q.filters?.protocol !== undefined &&
        t?.protocol !== q.filters.protocol
      )
        return false;
      if (!t) return true;
      if (
        (t.estimatedCompletionAt === null) !==
        (t.estimateProvenance === "unknown")
      )
        return false;
      return (
        t.estimatedCompletionAt === null ||
        (item.state === "downloading" &&
          t.attention !== "error" &&
          item.sizeBytes !== null &&
          item.remainingBytes !== null &&
          item.remainingBytes > 0 &&
          item.remainingBytes <= item.sizeBytes &&
          Date.parse(t.estimatedCompletionAt) > Date.parse(data.observedAt))
      );
    })
  );
}

export type QueueState = {
  selection: Query | null;
  data: Result | null;
  status: "awaiting" | "loading" | "ready" | "unavailable";
  version: number;
};
export const emptyQueueState = (): QueueState => ({
  selection: null,
  data: null,
  status: "awaiting",
  version: 0,
});
export function selectQueue(state: QueueState, raw: unknown): QueueState {
  const q = query.safeParse(raw);
  return {
    selection: q.success ? q.data : null,
    data: null,
    status: q.success ? "loading" : "unavailable",
    version: state.version + 1,
  };
}
export function rejectQueue(
  state: QueueState,
  version = state.version,
): QueueState {
  return version === state.version
    ? { ...state, data: null, status: "unavailable" }
    : state;
}
export function acceptQueue(
  state: QueueState,
  raw: unknown,
  version = state.version,
): QueueState {
  if (version !== state.version) return state;
  if (
    !state.selection ||
    !raw ||
    typeof raw !== "object" ||
    !("structuredContent" in raw) ||
    !("_meta" in raw) ||
    !raw._meta ||
    typeof raw._meta !== "object" ||
    !(queueSelectionMeta in raw._meta) ||
    ("isError" in raw && raw.isError !== false && raw.isError !== undefined)
  )
    return rejectQueue(state);
  // Queue data predates Apps and does not embed the requested source. Require
  // the server's normalized selection metadata; a host stripping it must fall
  // back to conversation, rather than display an unbound result.
  const selected = query.safeParse(raw._meta[queueSelectionMeta]);
  const data = result.safeParse(raw.structuredContent);
  return selected.success &&
    sameQuery(selected.data, state.selection) &&
    data.success &&
    matches(data.data, state.selection)
    ? { ...state, data: data.data, status: "ready" }
    : rejectQueue(state);
}

export type QueueAction = "refresh" | "previous" | "next";
export function nextQueueSelection(
  state: QueueState,
  action: QueueAction,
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
