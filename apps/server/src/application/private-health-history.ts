import {
  notificationInbox,
  notificationDigest,
  matchesNotificationEvents,
} from "./private-notifications.js";
import { z } from "zod";
import {
  branchFamily,
  testedReadReference,
} from "./service-version-projection.js";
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
const durationShape = z.strictObject({
  operational: duration,
  degraded: duration,
  unavailable: duration,
  "auth-rejected": duration,
  incompatible: duration,
  maintenance: duration,
  unknown: duration,
});
const latencyShape = z
  .strictObject({
    count: z.int().positive(),
    minMs: latency,
    maxMs: latency,
    meanMs: latency,
    medianMs: latency,
    p95Ms: latency,
  })
  .nullable();
const trendBucket = z.strictObject({
  fromMs: time,
  toMs: time,
  duration: durationShape,
  coverageRatio: rate,
  availableRatio: rate.nullable(),
  observedChecks: duration,
  errorRatio: rate.nullable(),
  latency: latencyShape,
  quantilePrecisionMs: z.union([z.literal(0), z.literal(100)]),
});
const serviceVersion = z.string().regex(/^(?:\d{1,5}\.){3}\d{1,5}$/u);
const serviceBranch = z.enum([
  "main",
  "master",
  "stable",
  "develop",
  "beta",
  "nightly",
  "dev",
  "unknown",
]);
const versionObservation = z.strictObject({
  version: serviceVersion,
  branch: serviceBranch,
  observedAtMs: time,
});
export const privateVersionSummaryOutput = z.strictObject({
  kind: z.enum(["sonarr", "radarr"]),
  activationVersion: serviceVersion,
  observed: versionObservation.extend({ stale: z.boolean() }).nullable(),
  activationCompatibility: z.enum([
    "matches-activation",
    "changed-since-activation",
    "unknown",
  ]),
  update: z.strictObject({
    state: z.enum(["available", "current", "unknown"]),
    checkedAtMs: time.nullable(),
    checkedVersion: serviceVersion.nullable(),
    checkedBranch: serviceBranch.nullable(),
    candidateVersion: serviceVersion.nullable(),
    stale: z.boolean(),
  }),
  history: z.array(versionObservation).max(30),
  historyTruncated: z.boolean(),
  referenceVersion: serviceVersion.optional(),
  referenceState: z
    .enum(["pinned-read-reference", "not-pinned", "unknown"])
    .optional(),
  configuredBranchFamily: z
    .enum(["stable", "beta", "development", "unknown"])
    .optional(),
  officialReleasesUrl: z
    .enum([
      "https://github.com/Sonarr/Sonarr/releases",
      "https://github.com/Radarr/Radarr/releases",
    ])
    .optional(),
});
export const privateVersionInput = z.strictObject({ source });
export const privateVersionToolOutput = privateVersionSummaryOutput.extend({
  source,
  observedAtMs: time,
});
function compareVersions(a: string, b: string) {
  const aa = a.split(".").map(Number),
    bb = b.split(".").map(Number);
  for (let i = 0; i < 4; i++) {
    const diff = aa[i]! - bb[i]!;
    if (diff) return Math.sign(diff);
  }
  return 0;
}
function withReference(v: z.infer<typeof privateVersionSummaryOutput>) {
  const current = v.observed && !v.observed.stale ? v.observed : null;
  return {
    ...v,
    referenceVersion: testedReadReference[v.kind],
    referenceState: current
      ? current.version === testedReadReference[v.kind]
        ? ("pinned-read-reference" as const)
        : ("not-pinned" as const)
      : ("unknown" as const),
    officialReleasesUrl:
      v.kind === "sonarr"
        ? ("https://github.com/Sonarr/Sonarr/releases" as const)
        : ("https://github.com/Radarr/Radarr/releases" as const),
    configuredBranchFamily: current
      ? branchFamily(current.branch)
      : ("unknown" as const),
  };
}
function matchesVersions(
  v: z.infer<typeof privateVersionSummaryOutput>,
  now: number,
) {
  const o = v.observed,
    u = v.update;
  if (
    o &&
    (o.observedAtMs > now || (!o.stale && now - o.observedAtMs > 120000))
  )
    return false;
  if (
    v.activationCompatibility !==
    (!o || o.stale
      ? "unknown"
      : o.version === v.activationVersion
        ? "matches-activation"
        : "changed-since-activation")
  )
    return false;
  if (
    v.history.some(
      (h, i) =>
        h.observedAtMs > now ||
        (i > 0 && h.observedAtMs >= v.history[i - 1]!.observedAtMs),
    )
  )
    return false;
  if (
    (u.checkedAtMs === null) !== (u.checkedVersion === null) ||
    (u.checkedAtMs === null) !== (u.checkedBranch === null)
  )
    return false;
  const expectedStale =
    u.checkedAtMs !== null &&
    (!o ||
      o.stale ||
      o.version !== u.checkedVersion ||
      o.branch !== u.checkedBranch ||
      now - u.checkedAtMs >= 86400000);
  if (
    (u.checkedAtMs !== null && u.checkedAtMs > now) ||
    u.stale !== expectedStale ||
    (u.state === "available" &&
      (!o ||
        o.stale ||
        u.stale ||
        u.checkedAtMs === null ||
        u.checkedBranch === "unknown" ||
        !u.candidateVersion ||
        compareVersions(u.candidateVersion, o.version) <= 0)) ||
    (u.state === "current" &&
      (!o ||
        o.stale ||
        u.stale ||
        u.checkedAtMs === null ||
        u.checkedBranch === "unknown")) ||
    (u.state !== "available" && u.candidateVersion !== null)
  )
    return false;
  const reference = withReference(v);
  return (
    (v.referenceVersion === undefined ||
      v.referenceVersion === reference.referenceVersion) &&
    (v.referenceState === undefined ||
      v.referenceState === reference.referenceState) &&
    (v.configuredBranchFamily === undefined ||
      v.configuredBranchFamily === reference.configuredBranchFamily) &&
    (v.officialReleasesUrl === undefined ||
      v.officialReleasesUrl === reference.officialReleasesUrl)
  );
}
export const privateHealthHistoryInput = z.strictObject({
  source,
  days: z
    .union([z.literal(1), z.literal(7), z.literal(30), z.literal(365)])
    .default(1),
  trendPage: z.int().min(1).max(13).optional(),
});
export const privateHealthHistoryOutput = z.strictObject({
  source,
  observedAtMs: time,
  versions: privateVersionSummaryOutput.optional(),
  notifications: notificationInbox.optional(),
  calendarChanges: notificationInbox.optional(),
  dailyDigest: notificationDigest.optional(),
  weeklyDigest: notificationDigest.optional(),
  days: z.union([z.literal(1), z.literal(7), z.literal(30), z.literal(365)]),
  windowBasis: z.literal("utc-calendar-days").optional(),
  quantilePrecisionMs: z.literal(100).optional(),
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
  alerts: z
    .array(
      z.strictObject({
        id: z.uuidv4(),
        code: z.enum([
          "source-incident",
          "native-health-warning",
          "native-health-error",
          "storage-warning",
          "storage-critical",
          "latency-warning",
        ]),
        severity: z.enum(["warning", "critical"]),
        openedAtMs: time,
        lastSeenMs: time,
        stale: z.boolean(),
      }),
    )
    .max(6)
    .optional(),
  incidentsTruncated: z.boolean(),
  incidentTotals: z
    .strictObject({
      count: duration,
      open: duration,
      observedRecoveries: duration,
      interrupted: duration,
      elapsedMs: duration,
      meanElapsedMs: z.number().nonnegative().nullable(),
      maxElapsedMs: duration.nullable(),
      lastOpenedAtMs: time.nullable(),
      observedUnavailableMs: duration,
    })
    .optional(),
  trend: z
    .strictObject({
      page: z.int().min(1).max(13),
      total: z.int().positive().max(366),
      nextPage: z.int().min(2).max(13).nullable(),
      granularity: z.enum(["hour", "day"]),
      buckets: z.array(trendBucket).min(1).max(31),
    })
    .optional(),
});
function matchesTrend(
  result: z.infer<typeof privateHealthHistoryOutput>,
  input: z.infer<typeof privateHealthHistoryInput>,
) {
  if (input.trendPage === undefined) return result.trend === undefined;
  const t = result.trend;
  if (!t || t.page !== input.trendPage) return false;
  const { fromMs, toMs } = result.statistics,
    step = input.days === 1 ? 3600000 : 86400000;
  const newest = Math.floor((toMs - 1) / step) * step,
    oldest = Math.floor(fromMs / step) * step;
  const total = (newest - oldest) / step + 1;
  if (
    t.granularity !== (input.days === 1 ? "hour" : "day") ||
    t.total !== total ||
    t.nextPage !== (t.page * 31 < total ? t.page + 1 : null) ||
    t.buckets.length !== Math.min(31, total - (t.page - 1) * 31)
  )
    return false;
  const detailedFrom = Math.floor(toMs / 86400000) * 86400000 - 6 * 86400000;
  return t.buckets.every((b, i) => {
    const start = newest - ((t.page - 1) * 31 + i) * step,
      span = b.toMs - b.fromMs;
    const observed = span - b.duration.unknown,
      eligible = observed - b.duration.maintenance;
    return (
      b.fromMs === Math.max(start, fromMs) &&
      b.toMs === Math.min(start + step, toMs) &&
      Object.values(b.duration).reduce((a, c) => a + c, 0) === span &&
      b.coverageRatio === observed / span &&
      b.availableRatio ===
        (eligible === 0
          ? null
          : (b.duration.operational + b.duration.degraded) / eligible) &&
      (b.observedChecks === 0
        ? b.errorRatio === null
        : b.errorRatio !== null) &&
      b.quantilePrecisionMs ===
        (input.days > 7 && b.fromMs < detailedFrom ? 100 : 0) &&
      (!b.latency || b.latency.count <= b.observedChecks)
    );
  });
}
function matchesIncidentTotals(
  result: z.infer<typeof privateHealthHistoryOutput>,
) {
  const t = result.incidentTotals,
    d = result.statistics.duration;
  if (!t) return true;
  return (
    t.count === t.open + t.observedRecoveries + t.interrupted &&
    t.count >= result.incidents.length &&
    t.observedUnavailableMs ===
      d.unavailable + d["auth-rejected"] + d.incompatible &&
    (t.count === 0
      ? t.elapsedMs === 0 &&
        t.meanElapsedMs === null &&
        t.maxElapsedMs === null &&
        t.lastOpenedAtMs === null
      : t.meanElapsedMs === t.elapsedMs / t.count &&
        t.maxElapsedMs !== null &&
        t.maxElapsedMs >= t.meanElapsedMs &&
        t.maxElapsedMs <= t.elapsedMs &&
        t.lastOpenedAtMs !== null &&
        t.lastOpenedAtMs <= result.observedAtMs)
  );
}
export function matchesHealthHistory(
  result: z.infer<typeof privateHealthHistoryOutput>,
  input: z.infer<typeof privateHealthHistoryInput>,
) {
  const v = result.statistics,
    d = v.duration,
    long = input.days === 30 || input.days === 365,
    expectedFrom = long
      ? Math.floor(result.observedAtMs / 86400000) * 86400000 -
        (input.days - 1) * 86400000
      : result.observedAtMs - input.days * 86400000,
    span = result.observedAtMs - expectedFrom,
    observed = span - d.unknown,
    eligible = observed - d.maintenance;
  return (
    result.source === input.source &&
    result.days === input.days &&
    (!result.versions ||
      matchesVersions(result.versions, result.observedAtMs)) &&
    (!result.notifications ||
      (result.notifications.source === result.source &&
        matchesNotificationEvents(
          result.notifications.items,
          result.source,
          result.notifications.observedAtMs,
        ))) &&
    (!result.calendarChanges ||
      (result.calendarChanges.source === result.source &&
        result.calendarChanges.items.every(
          (i) =>
            i.category === "calendar" && i.code === "calendar-date-changed",
        ) &&
        matchesNotificationEvents(
          result.calendarChanges.items,
          result.source,
          result.calendarChanges.observedAtMs,
        ))) &&
    (!result.dailyDigest ||
      (result.dailyDigest.source === result.source &&
        result.dailyDigest.period === "daily" &&
        result.dailyDigest.count >= result.dailyDigest.items.length &&
        result.dailyDigest.unread <= result.dailyDigest.count &&
        matchesNotificationEvents(
          result.dailyDigest.items,
          result.source,
          result.dailyDigest.observedAtMs,
        ))) &&
    (!result.weeklyDigest ||
      (result.weeklyDigest.source === result.source &&
        result.weeklyDigest.period === "weekly" &&
        result.weeklyDigest.count >= result.weeklyDigest.items.length &&
        result.weeklyDigest.unread <= result.weeklyDigest.count &&
        matchesNotificationEvents(
          result.weeklyDigest.items,
          result.source,
          result.weeklyDigest.observedAtMs,
        ))) &&
    matchesTrend(result, input) &&
    matchesIncidentTotals(result) &&
    (!result.alerts ||
      (new Set(result.alerts.map((a) => a.code)).size ===
        result.alerts.length &&
        result.alerts.every(
          (a) =>
            a.openedAtMs <= a.lastSeenMs &&
            a.lastSeenMs <= result.observedAtMs &&
            a.stale === result.observedAtMs - a.lastSeenMs > 120000 &&
            a.severity ===
              (a.code === "source-incident" ||
              a.code === "native-health-error" ||
              a.code === "storage-critical"
                ? "critical"
                : "warning"),
        ))) &&
    v.toMs === result.observedAtMs &&
    v.fromMs === expectedFrom &&
    (long
      ? result.windowBasis === "utc-calendar-days" &&
        result.quantilePrecisionMs === 100
      : result.windowBasis === undefined &&
        result.quantilePrecisionMs === undefined) &&
    span > 0 &&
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
        await (q.data.trendPage === undefined
          ? store.readHealthHistory(actor, q.data.source, q.data.days)
          : store.readHealthHistory(
              actor,
              q.data.source,
              q.data.days,
              q.data.trendPage,
            )),
      );
      if (out.success && out.data.versions)
        out.data.versions = withReference(out.data.versions);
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
