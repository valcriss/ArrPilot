import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
import {
  privateSourceDiagnosticsInput,
  privateSourceDiagnosticsOutput,
  projectPrivateSourceDiagnostics,
} from "./private-source-diagnostics.js";
import {
  privateHealthHistoryOutput,
  matchesHealthHistory,
} from "./private-health-history.js";
import {
  privateDownloadObservationsOutput,
  matchesDownloadObservations,
} from "./private-download-observations.js";
import { privateSourceIncidentsOutput } from "./private-source-incidents.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readSourceDiagnosticReport"
>;
const time = z.int().positive().max(8640000000000000),
  count = z.int().nonnegative();
export const privateDiagnosticReportInput =
  privateSourceDiagnosticsInput.extend({
    days: z.union([z.literal(1), z.literal(7)]).default(1),
  });
const downloads = z.strictObject({
  fromMs: privateDownloadObservationsOutput.shape.fromMs,
  toMs: privateDownloadObservationsOutput.shape.toMs,
  expectedSlots: privateDownloadObservationsOutput.shape.expectedSlots,
  recordedSlots: privateDownloadObservationsOutput.shape.recordedSlots,
  maintenanceSlots: privateDownloadObservationsOutput.shape.maintenanceSlots,
  missingSlots: privateDownloadObservationsOutput.shape.missingSlots,
  queue: privateDownloadObservationsOutput.shape.queue,
  history: privateDownloadObservationsOutput.shape.history,
  latestStale: privateDownloadObservationsOutput.shape.latestStale,
});
const incidents = z.strictObject({
  fromMs: time,
  total: count,
  open: count,
  acknowledgedOpen: count,
  groups: privateSourceIncidentsOutput.shape.groups,
  detailTruncated: z.boolean(),
});
const ratio = z.number().min(0).max(1);
const scheduledRow = z
  .strictObject({
    period: z.enum(["hour", "day"]),
    slotStartMs: time,
    capturedAtMs: time,
    healthState: z.enum([
      "operational",
      "degraded",
      "unavailable",
      "auth-rejected",
      "incompatible",
      "maintenance",
      "unknown",
    ]),
    healthObservedAtMs: time,
    downloadState: z.enum([
      "observed",
      "partial",
      "unavailable",
      "maintenance",
      "unknown",
    ]),
    downloadObservedAtMs: time.nullable(),
    openIncidents: count,
    coverage: z
      .strictObject({
        healthRatio: ratio,
        availableRatio: ratio.nullable(),
        downloadSlots: count.max(1440),
        queueCompleteSlots: count.max(1440),
        historyCompleteSlots: count.max(1440),
        incidentEpisodes: count,
      })
      .nullable(),
  })
  .refine((r) => {
    const span = r.period === "hour" ? 3600000 : 86400000;
    return (
      r.slotStartMs % span === 0 &&
      r.capturedAtMs >= r.slotStartMs &&
      r.capturedAtMs < r.slotStartMs + span &&
      r.healthObservedAtMs >= r.slotStartMs &&
      r.healthObservedAtMs <= r.capturedAtMs &&
      r.capturedAtMs - r.healthObservedAtMs <= 60000 &&
      (r.downloadState === "unknown") === (r.downloadObservedAtMs === null) &&
      (r.downloadObservedAtMs === null ||
        (r.downloadObservedAtMs <= r.capturedAtMs &&
          r.capturedAtMs - r.downloadObservedAtMs <= 120000)) &&
      (r.period === "hour"
        ? r.coverage === null
        : r.coverage !== null &&
          r.coverage.queueCompleteSlots <= r.coverage.downloadSlots &&
          r.coverage.historyCompleteSlots <= r.coverage.downloadSlots &&
          r.openIncidents <= r.coverage.incidentEpisodes)
    );
  });
const scheduled = z
  .strictObject({
    hour: z.array(scheduledRow).max(24),
    day: z.array(scheduledRow).max(7),
    basis: z.literal("captured-utc-slots-no-backfill"),
  })
  .refine((s) =>
    (["hour", "day"] as const).every((p) =>
      s[p].every(
        (r, i) =>
          r.period === p &&
          (i === 0 || r.slotStartMs < s[p][i - 1]!.slotStartMs),
      ),
    ),
  );
export const privateDiagnosticReportOutput = z
  .strictObject({
    source: privateDiagnosticReportInput.shape.source,
    days: privateDiagnosticReportInput.shape.days.unwrap(),
    observedAtMs: time,
    evidenceState: z.enum(["observed", "partial"]),
    current: privateSourceDiagnosticsOutput,
    health: privateHealthHistoryOutput.shape.statistics,
    downloads,
    incidents,
    scheduled: scheduled.optional(),
    basis: z.literal("single-stored-snapshot-current-activation"),
    limitations: z.tuple([
      z.literal("coverage-is-observed-time-not-guaranteed-uptime"),
      z.literal("sampled-pages-not-transfer-totals"),
      z.literal("retained-alert-episodes-not-all-incidents"),
      z.literal("no-native-refresh-search-or-write"),
    ]),
  })
  .refine((v) => {
    const d = v.downloads,
      h = v.health,
      i = v.incidents;
    const eligible = d.recordedSlots - d.maintenanceSlots;
    return (
      (!v.scheduled ||
        [...v.scheduled.hour, ...v.scheduled.day].every(
          (r) => r.capturedAtMs <= v.observedAtMs,
        )) &&
      v.current.source === v.source &&
      v.current.observedAtMs === v.observedAtMs &&
      h.toMs === v.observedAtMs &&
      h.fromMs === v.observedAtMs - v.days * 86400000 &&
      d.toMs === Math.floor(v.observedAtMs / 60000) * 60000 &&
      d.fromMs === d.toMs - v.days * 86400000 &&
      d.expectedSlots === v.days * 1440 &&
      d.recordedSlots + d.missingSlots === d.expectedSlots &&
      eligible >= 0 &&
      d.queue.complete + d.queue.partial + d.queue.unavailable === eligible &&
      d.history.complete + d.history.partial + d.history.unavailable ===
        eligible &&
      i.fromMs === h.fromMs &&
      i.total === i.groups.reduce((n, g) => n + g.episodes, 0) &&
      i.open === i.groups.reduce((n, g) => n + g.open, 0) &&
      i.acknowledgedOpen ===
        i.groups.reduce((n, g) => n + g.acknowledgedOpen, 0) &&
      i.groups.every(
        (g) => g.acknowledgedOpen <= g.open && g.open <= g.episodes,
      ) &&
      new Set(i.groups.map((g) => g.code)).size === i.groups.length &&
      i.detailTruncated === i.total > 100 &&
      v.evidenceState ===
        (v.current.evidenceState === "partial" ||
        h.coverageRatio < 1 ||
        d.missingSlots > 0 ||
        d.queue.partial > 0 ||
        d.queue.unavailable > 0 ||
        d.history.partial > 0 ||
        d.history.unavailable > 0 ||
        d.latestStale ||
        i.detailTruncated
          ? "partial"
          : "observed")
    );
  });
const evidence = z.strictObject({
  health: privateHealthHistoryOutput,
  downloads: privateDownloadObservationsOutput,
});
export function projectPrivateDiagnosticReport(
  input: unknown,
  raw: unknown,
  now = Date.now(),
) {
  const q = privateDiagnosticReportInput.safeParse(input),
    p = z
      .strictObject({
        current: evidence,
        period: evidence,
        incidents: privateSourceIncidentsOutput,
        scheduled: scheduled.optional(),
      })
      .safeParse(raw);
  if (!q.success || !p.success || !time.safeParse(now).success) return null;
  const { current, period, incidents: i } = p.data;
  const snapshot = current.health.observedAtMs;
  if (
    now - snapshot < 0 ||
    now - snapshot > 10000 ||
    current.downloads.observedAtMs !== snapshot ||
    period.health.observedAtMs !== snapshot ||
    period.downloads.observedAtMs !== snapshot ||
    i.observedAtMs !== snapshot ||
    !matchesHealthHistory(period.health, q.data) ||
    !matchesDownloadObservations(period.downloads, q.data) ||
    i.source !== q.data.source ||
    i.days !== q.data.days
  )
    return null;
  const diagnosis = projectPrivateSourceDiagnostics(
    { source: q.data.source },
    current,
    snapshot,
  );
  if (!diagnosis) return null;
  const d = period.downloads,
    h = period.health.statistics;
  const partial =
    diagnosis.evidenceState === "partial" ||
    h.coverageRatio < 1 ||
    d.missingSlots > 0 ||
    d.queue.partial > 0 ||
    d.queue.unavailable > 0 ||
    d.history.partial > 0 ||
    d.history.unavailable > 0 ||
    d.latestStale ||
    i.truncated;
  const result = privateDiagnosticReportOutput.safeParse({
    ...q.data,
    observedAtMs: snapshot,
    evidenceState: partial ? "partial" : "observed",
    current: diagnosis,
    health: h,
    downloads: {
      fromMs: d.fromMs,
      toMs: d.toMs,
      expectedSlots: d.expectedSlots,
      recordedSlots: d.recordedSlots,
      maintenanceSlots: d.maintenanceSlots,
      missingSlots: d.missingSlots,
      queue: d.queue,
      history: d.history,
      latestStale: d.latestStale,
    },
    incidents: {
      fromMs: i.fromMs,
      total: i.total,
      open: i.groups.reduce((n, g) => n + g.open, 0),
      acknowledgedOpen: i.groups.reduce((n, g) => n + g.acknowledgedOpen, 0),
      groups: i.groups,
      detailTruncated: i.truncated,
    },
    ...(p.data.scheduled ? { scheduled: p.data.scheduled } : {}),
    basis: "single-stored-snapshot-current-activation",
    limitations: [
      "coverage-is-observed-time-not-guaranteed-uptime",
      "sampled-pages-not-transfer-totals",
      "retained-alert-episodes-not-all-incidents",
      "no-native-refresh-search-or-write",
    ],
  });
  return result.success ? result.data : null;
}
export function createPrivateDiagnosticReport(store: Store) {
  return async (
    actor: string,
    input: unknown,
    p: { signal: AbortSignal; stillSignedIn: () => Promise<boolean> },
  ) => {
    const q = privateDiagnosticReportInput.safeParse(input);
    if (!q.success || p.signal.aborted) return null;
    try {
      if (!(await p.stillSignedIn()) || p.signal.aborted) return null;
      const snapshot = await store.readSourceDiagnosticReport(
        actor,
        q.data.source,
        q.data.days,
      );
      if (p.signal.aborted || !(await p.stillSignedIn()) || p.signal.aborted)
        return null;
      return projectPrivateDiagnosticReport(q.data, snapshot);
    } catch {
      return null;
    }
  };
}
