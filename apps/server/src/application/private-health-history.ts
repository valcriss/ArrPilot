import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readHealthHistory"
>;
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const time = z.int().positive().max(8_640_000_000_000_000);
const duration = z.int().nonnegative();
const rate = z.number().min(0).max(1);
const latency = z.number().min(0).max(60000);
const state = z.enum([
  "operational",
  "degraded",
  "unavailable",
  "auth-rejected",
  "incompatible",
  "maintenance",
  "unknown",
]);
export const privateHealthHistoryInput = z.strictObject({
  source,
  days: z.union([z.literal(1), z.literal(7)]).default(1),
});
export const privateHealthHistoryOutput = z.strictObject({
  source,
  observedAtMs: time,
  days: z.union([z.literal(1), z.literal(7)]),
  statistics: z.strictObject({
    fromMs: time,
    toMs: time,
    duration: z.strictObject({
      operational: duration,
      degraded: duration,
      unavailable: duration,
      "auth-rejected": duration,
      incompatible: duration,
      maintenance: duration,
      unknown: duration,
    }),
    coverageRatio: rate,
    availableRatio: rate.nullable(),
    operationalRatio: rate.nullable(),
    eligibleObservedMs: duration,
    observedChecks: duration,
    errorRatio: rate.nullable(),
    latency: z
      .strictObject({
        count: z.int().positive(),
        minMs: latency,
        maxMs: latency,
        meanMs: latency,
        medianMs: latency,
        p95Ms: latency,
      })
      .nullable(),
  }),
  latest: z
    .strictObject({
      state,
      observedAtMs: time,
      latencyMs: latency.nullable(),
      stale: z.boolean(),
    })
    .nullable(),
  incidents: z
    .array(
      z.strictObject({
        id: z.uuidv4(),
        suspectedAtMs: time,
        openedAtMs: time,
        closedAtMs: time.nullable(),
        reason: z.enum(["unavailable", "auth-rejected", "incompatible"]),
        resolution: z
          .enum(["observed-recovery", "activation-ended", "restored"])
          .nullable(),
      }),
    )
    .max(100),
  incidentsTruncated: z.boolean(),
});
export function matchesHealthHistory(
  result: z.infer<typeof privateHealthHistoryOutput>,
  input: z.infer<typeof privateHealthHistoryInput>,
) {
  const v = result.statistics,
    d = v.duration,
    span = input.days * 86400000,
    observed = span - d.unknown,
    eligible = observed - d.maintenance;
  return (
    result.source === input.source &&
    result.days === input.days &&
    v.toMs === result.observedAtMs &&
    v.toMs - v.fromMs === span &&
    Object.values(d).reduce((a, b) => a + b, 0) === span &&
    v.coverageRatio === observed / span &&
    v.eligibleObservedMs === eligible &&
    v.availableRatio ===
      (eligible === 0 ? null : (d.operational + d.degraded) / eligible) &&
    v.operationalRatio === (eligible === 0 ? null : d.operational / eligible) &&
    (v.observedChecks === 0 ? v.errorRatio === null : v.errorRatio !== null) &&
    (!v.latency ||
      (v.latency.count <= v.observedChecks &&
        v.latency.minMs <= v.latency.meanMs &&
        v.latency.meanMs <= v.latency.maxMs &&
        v.latency.minMs <= v.latency.medianMs &&
        v.latency.medianMs <= v.latency.maxMs &&
        v.latency.minMs <= v.latency.p95Ms &&
        v.latency.p95Ms <= v.latency.maxMs)) &&
    (!result.latest ||
      (result.latest.observedAtMs <= result.observedAtMs &&
        result.latest.stale ===
          result.observedAtMs - result.latest.observedAtMs > 60000)) &&
    result.incidents.every(
      (i) =>
        i.suspectedAtMs <= i.openedAtMs &&
        i.openedAtMs <= result.observedAtMs &&
        (i.closedAtMs === null
          ? i.resolution === null
          : i.resolution !== null &&
            i.closedAtMs >= i.openedAtMs &&
            i.closedAtMs <= result.observedAtMs),
    )
  );
}
type Permission = {
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
};
export function createPrivateHealthHistory(store: Store) {
  return async (actor: string, input: unknown, p: Permission) => {
    const q = privateHealthHistoryInput.safeParse(input);
    if (!q.success || p.signal.aborted) return null;
    try {
      if (!(await p.stillSignedIn()) || p.signal.aborted) return null;
      const out = privateHealthHistoryOutput.safeParse(
        await store.readHealthHistory(actor, q.data.source, q.data.days),
      );
      return out.success &&
        matchesHealthHistory(out.data, q.data) &&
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
