import { z } from "zod";

export const privateQueuePageSize = 25;
export const privateQueueMaxPage = 100;
export const maxPrivateQueueBytes = 512 * 1024;
const id = z.int().positive().max(2_147_483_647);
const bytes = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const states = [
  "queued",
  "downloading",
  "paused",
  "import-pending",
  "importing",
  "import-reported",
  "transfer-reported-complete",
  "failure",
  "unknown",
] as const;
type QueueState = (typeof states)[number];
export const privateQueueInput = z.strictObject({
  source: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  page: z.int().min(1).max(privateQueueMaxPage).default(1),
});
const queueRow = z.strictObject({
  queueId: id,
  label: z.string().min(1).max(300).nullable(),
  state: z.enum(states),
  progress: z.int().min(0).max(100).nullable(),
  sizeBytes: bytes.nullable(),
  remainingBytes: bytes.nullable(),
});
export const privateQueueOutput = z.discriminatedUnion("state", [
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
  }),
]);
type Output = z.infer<typeof privateQueueOutput>;
const unavailable = { state: "unavailable" } as const;

const nativePage = z.object({
  page: z.int().positive(),
  pageSize: z.literal(privateQueuePageSize),
  totalRecords: z.int().min(0).max(2_147_483_647),
  records: z.array(z.unknown()).max(privateQueuePageSize),
});
const nativeRow = z.object({
  id,
  title: z.string().min(1).max(300).optional().catch(undefined),
  status: z.string().max(40).optional().catch(undefined),
  trackedDownloadState: z.string().max(40).optional().catch(undefined),
  size: bytes.optional().catch(undefined),
  sizeleft: bytes.optional().catch(undefined),
});

function normalize(status?: string, tracked?: string): QueueState {
  // Native reports are not verified file existence or a verified import.
  if (status === "failed" || tracked === "failed") return "failure";
  if (tracked === "importPending") return "import-pending";
  if (tracked === "importing") return "importing";
  if (tracked === "imported") return "import-reported";
  if (status === "completed") return "transfer-reported-complete";
  if (status === "paused") return "paused";
  if (status === "downloading" || tracked === "downloading")
    return "downloading";
  if (status === "queued" || status === "delay") return "queued";
  return "unknown";
}

/** Fresh native page, not a snapshot. No client names, paths, credentials,
 * download ids, free-form status messages or claims of disk availability. */
export function projectPrivateQueue(
  kind: "Sonarr" | "Radarr",
  page: number,
  raw: unknown,
  now = new Date(),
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
    if (!row.success || seen.has(row.data.id)) return unavailable;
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
    rows.push({
      queueId,
      label: title ?? null,
      state: normalize(status, trackedDownloadState),
      progress: coherent ? Math.floor(((size - sizeleft) / size) * 100) : null,
      sizeBytes: size ?? null,
      remainingBytes: coherent ? sizeleft : null,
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
  };
}
