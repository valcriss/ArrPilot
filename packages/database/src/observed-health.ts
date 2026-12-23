/** Service observations are evidence, not a reconstruction of host uptime.
 * Durations are bounded by the observation interval and the next observation;
 * no unavailable period is invented across a monitor outage. */
export type ObservedHealthState =
  | "operational"
  | "degraded"
  | "unavailable"
  | "auth-rejected"
  | "incompatible"
  | "maintenance"
  | "unknown";

export type HealthSample = Readonly<{
  observedAtMs: number;
  state: ObservedHealthState;
  latencyMs: number | null;
}>;

export const healthObservationIntervalMs = 60_000;
const maxDetailedSamples = 10_100; // at most 7 days at one sample/minute
const states: readonly ObservedHealthState[] = [
  "operational",
  "degraded",
  "unavailable",
  "auth-rejected",
  "incompatible",
  "maintenance",
  "unknown",
];
function validSample(s: HealthSample) {
  return (
    Number.isSafeInteger(s.observedAtMs) &&
    s.observedAtMs > 0 &&
    states.includes(s.state) &&
    (s.latencyMs === null ||
      (Number.isSafeInteger(s.latencyMs) &&
        s.latencyMs >= 0 &&
        s.latencyMs <= 60_000))
  );
}

export function aggregateObservedHealth(
  samples: readonly HealthSample[],
  fromMs: number,
  toMs: number,
  intervalMs = healthObservationIntervalMs,
) {
  if (
    !Number.isSafeInteger(fromMs) ||
    fromMs <= 0 ||
    !Number.isSafeInteger(toMs) ||
    toMs <= fromMs ||
    !Number.isSafeInteger(intervalMs) ||
    intervalMs < 1000 ||
    intervalMs > 300000 ||
    samples.length > maxDetailedSamples ||
    samples.some(
      (s, i) =>
        !validSample(s) ||
        (i > 0 && s.observedAtMs <= samples[i - 1]!.observedAtMs),
    )
  )
    return null;
  const duration: Record<ObservedHealthState, number> = {
    operational: 0,
    degraded: 0,
    unavailable: 0,
    "auth-rejected": 0,
    incompatible: 0,
    maintenance: 0,
    unknown: 0,
  };
  const latencies: number[] = [];
  let errors = 0,
    measured = 0,
    covered = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!;
    if (s.observedAtMs >= toMs) break;
    const end = Math.min(
      toMs,
      s.observedAtMs + intervalMs,
      samples[i + 1]?.observedAtMs ?? toMs,
    );
    const start = Math.max(fromMs, s.observedAtMs);
    if (end > start) {
      duration[s.state] += end - start;
      covered += end - start;
    }
    if (
      s.observedAtMs < fromMs ||
      s.state === "maintenance" ||
      s.state === "unknown"
    )
      continue;
    measured++;
    if (
      s.state === "unavailable" ||
      s.state === "auth-rejected" ||
      s.state === "incompatible"
    )
      errors++;
    if (s.latencyMs !== null) latencies.push(s.latencyMs);
  }
  duration.unknown += toMs - fromMs - covered;
  const observed = toMs - fromMs - duration.unknown;
  const eligible = observed - duration.maintenance;
  const available = duration.operational + duration.degraded;
  const ordered = latencies.sort((a, b) => a - b);
  const mid = Math.floor(ordered.length / 2);
  return {
    fromMs,
    toMs,
    duration,
    coverageRatio: observed / (toMs - fromMs),
    availableRatio: eligible === 0 ? null : available / eligible,
    operationalRatio: eligible === 0 ? null : duration.operational / eligible,
    eligibleObservedMs: eligible,
    observedChecks: measured,
    errorRatio: measured === 0 ? null : errors / measured,
    latency:
      ordered.length === 0
        ? null
        : {
            count: ordered.length,
            minMs: ordered[0]!,
            maxMs: ordered.at(-1)!,
            meanMs: ordered.reduce((a, b) => a + b, 0) / ordered.length,
            medianMs:
              ordered.length % 2 === 0
                ? (ordered[mid - 1]! + ordered[mid]!) / 2
                : ordered[mid]!,
            p95Ms: ordered[Math.ceil(ordered.length * 0.95) - 1]!,
          },
  };
}

/** Incident state distinguishes a failed observation, a possible outage and a
 * confirmed outage. Maintenance and missing coverage break a failure streak;
 * neither resolves a previously opened incident. Only observed recovery does. */
export type HealthIncidentTracker = Readonly<{
  consecutiveFailures: number;
  lastObservationMs: number | null;
  suspectedSinceMs: number | null;
  incidentSinceMs: number | null;
}>;
export const initialHealthIncident: HealthIncidentTracker = {
  consecutiveFailures: 0,
  lastObservationMs: null,
  suspectedSinceMs: null,
  incidentSinceMs: null,
};
export function trackHealthIncident(
  current: HealthIncidentTracker,
  observation: HealthSample,
  intervalMs = healthObservationIntervalMs,
): {
  tracker: HealthIncidentTracker;
  transition: "none" | "retest" | "potential" | "opened" | "recovered";
} | null {
  if (
    !validSample(observation) ||
    !Number.isSafeInteger(intervalMs) ||
    intervalMs < 1000 ||
    intervalMs > 300000 ||
    (current.lastObservationMs !== null &&
      observation.observedAtMs <= current.lastObservationMs)
  )
    return null;
  const at = observation.observedAtMs;
  const stale =
    current.lastObservationMs === null ||
    at - current.lastObservationMs > intervalMs * 2;
  const base = { ...current, lastObservationMs: at };
  if (observation.state === "maintenance" || observation.state === "unknown") {
    return {
      tracker: { ...base, consecutiveFailures: 0, suspectedSinceMs: null },
      transition: "none",
    };
  }
  if (observation.state === "operational" || observation.state === "degraded") {
    return {
      tracker: {
        ...base,
        consecutiveFailures: 0,
        suspectedSinceMs: null,
        incidentSinceMs: null,
      },
      transition: current.incidentSinceMs === null ? "none" : "recovered",
    };
  }
  const fails = stale ? 1 : Math.min(3, current.consecutiveFailures + 1);
  const since = stale ? at : (current.suspectedSinceMs ?? at);
  const immediate =
    observation.state === "auth-rejected" ||
    observation.state === "incompatible";
  const opens = current.incidentSinceMs === null && (immediate || fails >= 3);
  return {
    tracker: {
      ...base,
      consecutiveFailures: fails,
      suspectedSinceMs: since,
      incidentSinceMs: opens ? since : current.incidentSinceMs,
    },
    transition: opens
      ? "opened"
      : current.incidentSinceMs !== null
        ? "none"
        : fails === 1
          ? "retest"
          : "potential",
  };
}
