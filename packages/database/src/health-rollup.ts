import {
  aggregateObservedHealth,
  type HealthSample,
  type ObservedHealthState,
} from "./observed-health.js";
export const healthHourMs = 3600000,
  healthDayMs = 86400000;
export const latencyBinMs = 100,
  latencyBinCount = 601;
const knownStates = [
  "operational",
  "degraded",
  "unavailable",
  "auth-rejected",
  "incompatible",
  "maintenance",
] as const;
type KnownState = (typeof knownStates)[number];
export type HealthRollup = Readonly<{
  duration: Readonly<Record<KnownState, number>>;
  checks: number;
  errors: number;
  latencyCount: number;
  latencySumMs: number;
  latencyMinMs: number | null;
  latencyMaxMs: number | null;
  histogram: readonly number[];
}>;
const nonnegative = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
export const emptyHealthRollup = (): HealthRollup => ({
  duration: {
    operational: 0,
    degraded: 0,
    unavailable: 0,
    "auth-rejected": 0,
    incompatible: 0,
    maintenance: 0,
  },
  checks: 0,
  errors: 0,
  latencyCount: 0,
  latencySumMs: 0,
  latencyMinMs: null,
  latencyMaxMs: null,
  histogram: Array.from({ length: latencyBinCount }, () => 0),
});
export function validHealthRollup(
  value: unknown,
  spanMs: number,
): value is HealthRollup {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    !Number.isSafeInteger(spanMs) ||
    spanMs <= 0
  )
    return false;
  const r = value as HealthRollup;
  if (
    Object.keys(r).length !== 8 ||
    typeof r.duration !== "object" ||
    r.duration === null ||
    Object.keys(r.duration).length !== knownStates.length ||
    !knownStates.every((s) => nonnegative(r.duration[s])) ||
    Object.values(r.duration).reduce((a, b) => a + b, 0) > spanMs ||
    !nonnegative(r.checks) ||
    r.checks > Math.ceil(spanMs / 60000) + 1 ||
    !nonnegative(r.errors) ||
    r.errors > r.checks ||
    !nonnegative(r.latencyCount) ||
    r.latencyCount > r.checks ||
    !nonnegative(r.latencySumMs) ||
    !Array.isArray(r.histogram) ||
    r.histogram.length !== latencyBinCount ||
    !r.histogram.every(nonnegative) ||
    r.histogram.reduce((a, b) => a + b, 0) !== r.latencyCount
  )
    return false;
  if (r.latencyCount === 0)
    return (
      r.latencySumMs === 0 && r.latencyMinMs === null && r.latencyMaxMs === null
    );
  if (
    !nonnegative(r.latencyMinMs) ||
    !nonnegative(r.latencyMaxMs) ||
    r.latencyMinMs > r.latencyMaxMs ||
    r.latencyMaxMs > 60000 ||
    r.latencySumMs < r.latencyMinMs * r.latencyCount ||
    r.latencySumMs > r.latencyMaxMs * r.latencyCount
  )
    return false;
  const first = r.histogram.findIndex((x) => x > 0),
    last = r.histogram.findLastIndex((x) => x > 0);
  return (
    first === Math.floor(r.latencyMinMs / latencyBinMs) &&
    last === Math.floor(r.latencyMaxMs / latencyBinMs)
  );
}
/** Only the evidence actually covered in a UTC interval is accumulated.
 * The sum does not include unknown duration; missing buckets remain unknown. */
export function buildHealthRollup(
  samples: readonly HealthSample[],
  fromMs: number,
  toMs: number,
): HealthRollup | null {
  const summary = aggregateObservedHealth(samples, fromMs, toMs);
  if (!summary) return null;
  const histogram = Array.from({ length: latencyBinCount }, () => 0);
  let count = 0,
    sum = 0,
    min: number | null = null,
    max: number | null = null,
    checks = 0,
    errors = 0;
  for (const s of samples) {
    if (
      s.observedAtMs < fromMs ||
      s.observedAtMs >= toMs ||
      s.state === "unknown" ||
      s.state === "maintenance"
    )
      continue;
    checks++;
    if (
      s.state === "unavailable" ||
      s.state === "auth-rejected" ||
      s.state === "incompatible"
    )
      errors++;
    if (s.latencyMs === null) continue;
    const value = s.latencyMs,
      bin = Math.floor(value / latencyBinMs);
    histogram[bin] = (histogram[bin] ?? 0) + 1;
    count++;
    sum += value;
    min = min === null ? value : Math.min(min, value);
    max = max === null ? value : Math.max(max, value);
  }
  const r: HealthRollup = {
    duration: {
      operational: summary.duration.operational,
      degraded: summary.duration.degraded,
      unavailable: summary.duration.unavailable,
      "auth-rejected": summary.duration["auth-rejected"],
      incompatible: summary.duration.incompatible,
      maintenance: summary.duration.maintenance,
    },
    checks,
    errors,
    latencyCount: count,
    latencySumMs: sum,
    latencyMinMs: min,
    latencyMaxMs: max,
    histogram,
  };
  return validHealthRollup(r, toMs - fromMs) ? r : null;
}
/** Addition is used only for disjoint complete UTC hour contributions and
 * the nonoverlapping detailed tail. Histograms combine, never percentiles. */
export function addHealthRollups(
  a: HealthRollup,
  b: HealthRollup,
): HealthRollup {
  return {
    duration: {
      operational: a.duration.operational + b.duration.operational,
      degraded: a.duration.degraded + b.duration.degraded,
      unavailable: a.duration.unavailable + b.duration.unavailable,
      "auth-rejected":
        a.duration["auth-rejected"] + b.duration["auth-rejected"],
      incompatible: a.duration.incompatible + b.duration.incompatible,
      maintenance: a.duration.maintenance + b.duration.maintenance,
    },
    checks: a.checks + b.checks,
    errors: a.errors + b.errors,
    latencyCount: a.latencyCount + b.latencyCount,
    latencySumMs: a.latencySumMs + b.latencySumMs,
    latencyMinMs:
      a.latencyMinMs === null
        ? b.latencyMinMs
        : b.latencyMinMs === null
          ? a.latencyMinMs
          : Math.min(a.latencyMinMs, b.latencyMinMs),
    latencyMaxMs:
      a.latencyMaxMs === null
        ? b.latencyMaxMs
        : b.latencyMaxMs === null
          ? a.latencyMaxMs
          : Math.max(a.latencyMaxMs, b.latencyMaxMs),
    histogram: a.histogram.map((n, i) => n + b.histogram[i]!),
  };
}
function estimateQuantile(value: HealthRollup, rank: number) {
  let seen = 0;
  for (let i = 0; i < value.histogram.length; i++) {
    seen += value.histogram[i]!;
    if (seen >= rank)
      return Math.min(
        value.latencyMaxMs!,
        Math.max(value.latencyMinMs!, i * latencyBinMs + latencyBinMs / 2),
      );
  }
  throw Error("HEALTH_HISTOGRAM");
}
export function summarizeHealthRollup(
  value: HealthRollup,
  fromMs: number,
  toMs: number,
) {
  const span = toMs - fromMs;
  if (!validHealthRollup(value, span)) return null;
  const observed = Object.values(value.duration).reduce((a, b) => a + b, 0);
  const duration: Record<ObservedHealthState, number> = {
    ...value.duration,
    unknown: span - observed,
  };
  const eligible = observed - duration.maintenance;
  const count = value.latencyCount;
  return {
    fromMs,
    toMs,
    duration,
    coverageRatio: observed / span,
    availableRatio:
      eligible === 0
        ? null
        : (duration.operational + duration.degraded) / eligible,
    operationalRatio: eligible === 0 ? null : duration.operational / eligible,
    eligibleObservedMs: eligible,
    observedChecks: value.checks,
    errorRatio: value.checks === 0 ? null : value.errors / value.checks,
    latency:
      count === 0
        ? null
        : {
            count,
            minMs: value.latencyMinMs!,
            maxMs: value.latencyMaxMs!,
            meanMs: value.latencySumMs / count,
            medianMs:
              count % 2 === 0
                ? (estimateQuantile(value, count / 2) +
                    estimateQuantile(value, count / 2 + 1)) /
                  2
                : estimateQuantile(value, Math.ceil(count / 2)),
            p95Ms: estimateQuantile(value, Math.ceil(count * 0.95)),
          },
  };
}
