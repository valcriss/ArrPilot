import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readDownloadObservations"
>;
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const time = z.int().positive().max(8640000000000000),
  count = z.int().min(0).max(25),
  total = z.int().min(0).max(2147483647),
  bytes = z.int().nonnegative().nullable();
const queue = z
  .strictObject({
    total,
    rows: count,
    waiting: count,
    downloading: count,
    paused: count,
    importing: count,
    blocked: count,
    failed: count,
    other: count,
    sizeKnown: count,
    sizeBytes: bytes,
    remainingKnown: count,
    remainingBytes: bytes,
    stagnation: z
      .strictObject({
        thresholdMinutes: z.int().min(1).max(1440),
        eligible: count,
        possible: count,
      })
      .optional(),
  })
  .refine(
    (v) =>
      v.rows === Math.min(v.total, 25) &&
      v.rows ===
        v.waiting +
          v.downloading +
          v.paused +
          v.importing +
          v.blocked +
          v.failed +
          v.other &&
      v.sizeKnown <= v.rows &&
      v.remainingKnown <= v.rows &&
      (v.sizeKnown !== 0 || v.sizeBytes === null) &&
      (v.remainingKnown !== 0 || v.remainingBytes === null) &&
      (!v.stagnation ||
        (v.rows === v.total &&
          v.stagnation.possible <= v.stagnation.eligible &&
          v.stagnation.eligible <= v.downloading)),
  );
const history = z
  .strictObject({
    total,
    rows: count,
    grabs: count,
    imports: count,
    failures: count,
    other: count,
    dated: count,
  })
  .refine(
    (v) =>
      v.rows === Math.min(v.total, 25) &&
      v.rows === v.grabs + v.imports + v.failures + v.other &&
      v.dated <= v.rows,
  );
const sample = z
  .strictObject({
    observedAtMs: time,
    state: z.enum(["observed", "maintenance", "unavailable"]),
    queue: queue.nullable(),
    history: history.nullable(),
  })
  .refine(
    (v) =>
      (v.state === "observed") === (v.queue !== null || v.history !== null),
  );
const slots = z.int().min(0).max(10080);
const summary = z.strictObject({
  complete: slots,
  partial: slots,
  unavailable: slots,
});
export const privateDownloadObservationsInput = z.strictObject({
  source,
  days: z.union([z.literal(1), z.literal(7)]).default(1),
});
export const privateDownloadObservationsOutput = z
  .strictObject({
    source,
    observedAtMs: time,
    days: z.union([z.literal(1), z.literal(7)]),
    intervalMs: z.literal(60000),
    fromMs: time,
    toMs: time,
    expectedSlots: slots,
    recordedSlots: slots,
    maintenanceSlots: slots,
    missingSlots: slots,
    queue: summary.extend({
      peakReportedTotal: total.nullable(),
      peakDownloadingInPage: count.nullable(),
    }),
    history: summary,
    latest: sample.nullable(),
    latestStale: z.boolean(),
    recent: z.array(sample).max(20),
    basis: z.literal("sampled-page-counts-not-transfer-totals"),
  })
  .refine((v) => {
    const eligible = v.recordedSlots - v.maintenanceSlots;
    return (
      v.toMs === Math.floor(v.observedAtMs / 60000) * 60000 &&
      v.fromMs === v.toMs - v.days * 86400000 &&
      v.expectedSlots === v.days * 1440 &&
      v.recordedSlots + v.missingSlots === v.expectedSlots &&
      eligible >= 0 &&
      v.queue.complete + v.queue.partial + v.queue.unavailable === eligible &&
      v.history.complete + v.history.partial + v.history.unavailable ===
        eligible &&
      (v.queue.peakReportedTotal === null) ===
        (v.queue.complete + v.queue.partial === 0) &&
      (v.queue.peakDownloadingInPage === null) ===
        (v.queue.peakReportedTotal === null) &&
      (v.queue.peakDownloadingInPage === null ||
        v.queue.peakDownloadingInPage <= v.queue.peakReportedTotal!) &&
      JSON.stringify(v.latest) === JSON.stringify(v.recent[0] ?? null) &&
      v.latestStale ===
        (v.latest === null ||
          v.observedAtMs - v.latest.observedAtMs > 120000) &&
      v.recent.every(
        (r, i) =>
          r.observedAtMs >= v.fromMs &&
          r.observedAtMs <= v.observedAtMs &&
          (i === 0 ||
            Math.floor(v.recent[i - 1]!.observedAtMs / 60000) >
              Math.floor(r.observedAtMs / 60000)),
      )
    );
  });
export function matchesDownloadObservations(
  v: z.infer<typeof privateDownloadObservationsOutput>,
  q: z.infer<typeof privateDownloadObservationsInput>,
) {
  return v.source === q.source && v.days === q.days;
}
export function createPrivateDownloadObservations(store: Store) {
  return async (
    actor: string,
    input: unknown,
    p: { signal: AbortSignal; stillSignedIn: () => Promise<boolean> },
  ) => {
    const q = privateDownloadObservationsInput.safeParse(input);
    if (!q.success || p.signal.aborted) return null;
    try {
      if (!(await p.stillSignedIn()) || p.signal.aborted) return null;
      const out = privateDownloadObservationsOutput.safeParse(
        await store.readDownloadObservations(actor, q.data.source, q.data.days),
      );
      return out.success &&
        matchesDownloadObservations(out.data, q.data) &&
        !p.signal.aborted &&
        (await p.stillSignedIn()) &&
        !p.signal.aborted
        ? out.data
        : null;
    } catch {
      return null;
    }
  };
}
