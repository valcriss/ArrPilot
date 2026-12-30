import { z } from "zod";

const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const days = z.literal([1, 7, 30, 365]);
const input = z.strictObject({ source, days: days.default(1) });
type Query = z.infer<typeof input>;
const time = z.int().positive().max(8640000000000000);
const duration = z.int().nonnegative();
const rate = z.number().min(0).max(1);
const latency = z.number().min(0).max(60000);
const states = [
  "operational",
  "degraded",
  "unavailable",
  "auth-rejected",
  "incompatible",
  "maintenance",
  "unknown",
] as const;
const state = z.enum(states);
const durations = z.strictObject({
  operational: duration,
  degraded: duration,
  unavailable: duration,
  "auth-rejected": duration,
  incompatible: duration,
  maintenance: duration,
  unknown: duration,
});
const latencySummary = z.strictObject({
  count: z.int().positive(),
  minMs: latency,
  maxMs: latency,
  meanMs: latency,
  medianMs: latency,
  p95Ms: latency,
});
const incident = z.strictObject({
  id: z.uuidv4(),
  suspectedAtMs: time,
  openedAtMs: time,
  closedAtMs: time.nullable(),
  reason: z.enum(["unavailable", "auth-rejected", "incompatible"]),
  resolution: z
    .enum(["observed-recovery", "activation-ended", "restored"])
    .nullable(),
});
// Only a whitelisted projection of the existing tool response is consumed.
// Versions, calendar/notification fields and any extra host data are never
// stored or rendered by this App. Detailed trends remain conversational.
const output = z.object({
  source,
  days,
  observedAtMs: time,
  windowBasis: z.literal("utc-calendar-days").optional(),
  quantilePrecisionMs: z.literal(100).optional(),
  statistics: z.strictObject({
    fromMs: time,
    toMs: time,
    duration: durations,
    coverageRatio: rate,
    availableRatio: rate.nullable(),
    operationalRatio: rate.nullable(),
    eligibleObservedMs: duration,
    observedChecks: duration,
    errorRatio: rate.nullable(),
    latency: latencySummary.nullable(),
  }),
  latest: z
    .strictObject({
      state,
      observedAtMs: time,
      latencyMs: latency.nullable(),
      stale: z.boolean(),
    })
    .nullable(),
  incidents: z.array(incident).max(100),
  incidentsTruncated: z.boolean(),
  trend: z.never().optional(),
});
type Result = z.infer<typeof output>;
export type HealthStatus = z.infer<typeof state>;
export type HealthIncident = z.infer<typeof incident>;

function matches(result: Result, q: Query) {
  const v = result.statistics,
    d = v.duration,
    long = q.days > 7,
    expectedFrom = long
      ? Math.floor(result.observedAtMs / 86400000) * 86400000 -
        (q.days - 1) * 86400000
      : result.observedAtMs - q.days * 86400000,
    span = result.observedAtMs - expectedFrom,
    observed = span - d.unknown,
    eligible = observed - d.maintenance,
    l = v.latency;
  return (
    result.source === q.source &&
    result.days === q.days &&
    v.fromMs === expectedFrom &&
    v.toMs === result.observedAtMs &&
    (long
      ? result.windowBasis === "utc-calendar-days" &&
        result.quantilePrecisionMs === 100
      : result.windowBasis === undefined &&
        result.quantilePrecisionMs === undefined) &&
    span > 0 &&
    Object.values(d).reduce((a, b) => a + b, 0) === span &&
    v.coverageRatio === observed / span &&
    eligible >= 0 &&
    v.eligibleObservedMs === eligible &&
    v.availableRatio ===
      (eligible === 0 ? null : (d.operational + d.degraded) / eligible) &&
    v.operationalRatio === (eligible === 0 ? null : d.operational / eligible) &&
    (v.observedChecks === 0 ? v.errorRatio === null : v.errorRatio !== null) &&
    (!l ||
      (l.count <= v.observedChecks &&
        l.minMs <= l.meanMs &&
        l.meanMs <= l.maxMs &&
        l.minMs <= l.medianMs &&
        l.medianMs <= l.maxMs &&
        l.minMs <= l.p95Ms &&
        l.p95Ms <= l.maxMs)) &&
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

export type HealthState = {
  selection: Query | null;
  data: Result | null;
  status: "awaiting" | "loading" | "ready" | "unavailable";
  version: number;
};
export const emptyHealthState = (): HealthState => ({
  selection: null,
  data: null,
  status: "awaiting",
  version: 0,
});
export function selectHealth(s: HealthState, raw: unknown): HealthState {
  const q = input.safeParse(raw);
  return {
    selection: q.success ? q.data : null,
    data: null,
    status: q.success ? "loading" : "unavailable",
    version: s.version + 1,
  };
}
export function rejectHealth(s: HealthState, version = s.version): HealthState {
  return version === s.version
    ? { ...s, data: null, status: "unavailable" }
    : s;
}
export function acceptHealth(
  s: HealthState,
  raw: unknown,
  version = s.version,
): HealthState {
  if (version !== s.version) return s;
  if (
    !s.selection ||
    !raw ||
    typeof raw !== "object" ||
    !("structuredContent" in raw) ||
    ("isError" in raw && raw.isError !== false && raw.isError !== undefined)
  )
    return rejectHealth(s);
  const out = output.safeParse(raw.structuredContent);
  return out.success && matches(out.data, s.selection)
    ? { ...s, data: out.data, status: "ready" }
    : rejectHealth(s);
}
export type HealthAction = "refresh" | 1 | 7 | 30 | 365;
export function nextHealthSelection(
  s: HealthState,
  action: HealthAction,
): Query | null {
  const q = s.selection;
  if (!q || s.status === "loading" || s.status === "awaiting") return null;
  if (action === "refresh") return { ...q };
  if (s.status !== "ready") return null;
  const period = days.safeParse(action);
  return period.success && period.data !== q.days
    ? { ...q, days: period.data }
    : null;
}
