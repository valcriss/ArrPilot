import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readLibraryDailyGrowth"
>;
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const months = z.literal([1, 3, 12, 24]);
const page = z.int().min(1).max(37);
const time = z.int().positive().max(8640000000000000);
const days = z.int().min(0).max(732);
const count = z.int().min(0).max(10000);
const day = 86400000;
function monthsBefore(at: number, months: number) {
  const d = new Date(at),
    date = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  const end = new Date(d.getTime());
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  d.setUTCDate(Math.min(date, end.getUTCDate()));
  return d.getTime();
}

export const privateLibraryGrowthInput = z.strictObject({
  source,
  months: months.default(3),
  page: page.default(1),
});
const row = z
  .strictObject({
    dayStartMs: time,
    capturedAtMs: time,
    kind: z.literal(["radarr", "sonarr"]),
    titles: count,
    monitored: count,
    reported: count,
    noFile: count,
    unknownFile: count,
    metricKnown: count,
    metricUnknown: count,
    declaredTotal: z
      .string()
      .regex(/^(0|[1-9][0-9]{0,20})$/u)
      .nullable(),
    metric: z.literal(["declared-file-bytes", "declared-episode-files"]),
  })
  .refine(
    (v) =>
      v.dayStartMs % day === 0 &&
      v.capturedAtMs >= v.dayStartMs &&
      v.capturedAtMs < v.dayStartMs + day &&
      v.monitored <= v.titles &&
      v.reported + v.noFile + v.unknownFile === v.titles &&
      (v.metricKnown === 0
        ? v.declaredTotal === (v.metricUnknown > 0 ? null : "0")
        : v.declaredTotal !== null) &&
      (v.kind === "radarr"
        ? v.metric === "declared-file-bytes" &&
          v.unknownFile === 0 &&
          v.metricKnown + v.metricUnknown === v.reported &&
          (v.metricKnown === 0 || v.declaredTotal !== "0")
        : v.metric === "declared-episode-files" &&
          v.metricKnown === v.reported + v.noFile &&
          v.metricUnknown === v.unknownFile &&
          (v.reported === 0 || v.declaredTotal !== "0")),
  );
export const privateLibraryGrowthOutput = z
  .strictObject({
    source,
    scope: z.literal("current-activation-source-copies"),
    observedAtMs: time,
    months,
    fromDayMs: time,
    throughDayMs: time,
    expectedDays: days,
    recordedDays: days,
    missingDays: days,
    page,
    total: days,
    nextPage: page.nullable(),
    rows: z.array(row).max(20),
  })
  .refine(
    (v) =>
      v.fromDayMs % day === 0 &&
      v.throughDayMs === Math.floor(v.observedAtMs / day) * day &&
      v.throughDayMs >= v.fromDayMs &&
      v.fromDayMs === monthsBefore(v.throughDayMs, v.months) &&
      v.expectedDays === (v.throughDayMs - v.fromDayMs) / day + 1 &&
      v.recordedDays + v.missingDays === v.expectedDays &&
      v.total === v.recordedDays &&
      v.rows.length ===
        Math.max(0, Math.min(20, v.total - (v.page - 1) * 20)) &&
      v.nextPage === (v.page * 20 < v.total ? v.page + 1 : null) &&
      v.rows.every((r, i) => {
        return (
          r.dayStartMs >= v.fromDayMs &&
          r.dayStartMs <= v.throughDayMs &&
          r.capturedAtMs <= v.observedAtMs &&
          (i === 0 || v.rows[i - 1]!.dayStartMs > r.dayStartMs) &&
          r.kind === v.rows[0]!.kind
        );
      }),
  );
export function matchesLibraryGrowth(
  v: z.infer<typeof privateLibraryGrowthOutput>,
  q: z.infer<typeof privateLibraryGrowthInput>,
) {
  return v.source === q.source && v.months === q.months && v.page === q.page;
}
export function createPrivateLibraryGrowth(store: Store) {
  return async (
    actor: string,
    input: unknown,
    p: { signal: AbortSignal; stillSignedIn: () => Promise<boolean> },
  ) => {
    const q = privateLibraryGrowthInput.safeParse(input);
    if (!q.success || p.signal.aborted) return null;
    try {
      if (!(await p.stillSignedIn()) || p.signal.aborted) return null;
      const out = privateLibraryGrowthOutput.safeParse(
        await store.readLibraryDailyGrowth(
          actor,
          q.data.source,
          q.data.months,
          q.data.page,
        ),
      );
      return out.success &&
        matchesLibraryGrowth(out.data, q.data) &&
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
