import type { BusinessSource } from "./private-business-context";
export const historyEvents = [
  "grab-recorded",
  "import-recorded",
  "failure-recorded",
  "ignored-recorded",
  "file-removal-recorded",
  "file-rename-recorded",
  "folder-import-recorded",
  "unknown",
] as const;
export type HistoryEvent = (typeof historyEvents)[number];
export type HistoryFilter = Exclude<HistoryEvent, "unknown">;
export type HistoryRow = {
  eventId: number;
  event: HistoryEvent;
  occurredAt: string | null;
  title: string | null;
  episode: string | null;
  nativeId: number | null;
  reportedResolution: number | null;
};
export type HistoryView = {
  page: number;
  total: number;
  nextPage: number | null;
  beyondPageLimit: boolean;
  observedAt: string;
  rows: HistoryRow[];
  counts: Record<HistoryEvent, number>;
};
const rec = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const exact = (
  v: Record<string, unknown>,
  keys: string[],
  optional: string[] = [],
) =>
  keys.every((k) => Object.hasOwn(v, k)) &&
  Object.keys(v).every((k) => keys.includes(k) || optional.includes(k));
const int = (
  v: unknown,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const timestamp = (v: unknown): v is string =>
  typeof v === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString() === v;
const label = (v: unknown): v is string | null =>
  v === null ||
  (typeof v === "string" &&
    v.length > 0 &&
    v.length <= 300 &&
    !/[\p{Cc}\p{Cf}]/u.test(v));
const nativeId = (v: unknown): v is number | null =>
  v === null || int(v, 1, 2147483647);
const ms = (v: unknown): v is number => int(v, 1, 8640000000000000);
const validEnum = <T extends string>(
  v: unknown,
  values: readonly T[],
): v is T => typeof v === "string" && (values as readonly string[]).includes(v);
export function parseBusinessHistory(
  raw: unknown,
  source: BusinessSource,
  page: number,
  filter: HistoryFilter | null,
): HistoryView | null {
  if (
    !rec(raw) ||
    !exact(
      raw,
      [
        "state",
        "kind",
        "page",
        "totalRecords",
        "nextPage",
        "beyondPageLimit",
        "observedAt",
        "fileEvidence",
        "receiptCorrelation",
        "rows",
      ],
      ["pageSummary", "nativeEventGroups", "appliedFilters"],
    ) ||
    raw.state !== "observed" ||
    raw.kind !== source.kind ||
    raw.page !== page ||
    !int(page, 1, 100) ||
    !int(raw.totalRecords, 0, 2147483647) ||
    raw.nextPage !==
      (page < 100 && page * 25 < raw.totalRecords ? page + 1 : null) ||
    raw.beyondPageLimit !== raw.totalRecords > 2500 ||
    !timestamp(raw.observedAt) ||
    raw.fileEvidence !== "not-checked" ||
    raw.receiptCorrelation !== "not-established" ||
    !Array.isArray(raw.rows) ||
    raw.rows.length !==
      Math.min(25, Math.max(0, raw.totalRecords - (page - 1) * 25))
  )
    return null;
  if (
    filter === null
      ? Object.hasOwn(raw, "appliedFilters")
      : !rec(raw.appliedFilters) ||
        !exact(raw.appliedFilters, ["event"]) ||
        raw.appliedFilters.event !== filter
  )
    return null;
  const rows: HistoryRow[] = [],
    counts = Object.fromEntries(historyEvents.map((e) => [e, 0])) as Record<
      HistoryEvent,
      number
    >;
  for (const row of raw.rows) {
    if (
      !rec(row) ||
      !exact(row, [
        "eventId",
        "event",
        "occurredAt",
        "media",
        "reportedResolution",
      ]) ||
      !int(row.eventId, 1, 2147483647) ||
      rows.some((r) => r.eventId === row.eventId) ||
      !validEnum(row.event, historyEvents) ||
      (filter !== null && row.event !== filter) ||
      !(row.occurredAt === null || timestamp(row.occurredAt)) ||
      !(
        row.reportedResolution === null ||
        [480, 576, 720, 1080, 2160].includes(row.reportedResolution as number)
      ) ||
      !rec(row.media)
    )
      return null;
    const m = row.media;
    if (source.kind === "radarr") {
      if (
        !exact(m, ["kind", "movieId", "title"]) ||
        m.kind !== "movie" ||
        !nativeId(m.movieId) ||
        !label(m.title) ||
        (m.movieId === null && m.title !== null)
      )
        return null;
      rows.push({
        eventId: row.eventId,
        event: row.event,
        occurredAt: row.occurredAt,
        title: m.title,
        episode: null,
        nativeId: m.movieId,
        reportedResolution: row.reportedResolution as number | null,
      });
    } else {
      if (
        !exact(m, [
          "kind",
          "seriesId",
          "episodeId",
          "seriesTitle",
          "episodeTitle",
        ]) ||
        m.kind !== "episode" ||
        !nativeId(m.seriesId) ||
        !nativeId(m.episodeId) ||
        !label(m.seriesTitle) ||
        !label(m.episodeTitle) ||
        (m.seriesId === null && m.seriesTitle !== null) ||
        (m.episodeId === null && m.episodeTitle !== null)
      )
        return null;
      rows.push({
        eventId: row.eventId,
        event: row.event,
        occurredAt: row.occurredAt,
        title: m.seriesTitle,
        episode: m.episodeTitle,
        nativeId: m.episodeId,
        reportedResolution: row.reportedResolution as number | null,
      });
    }
    counts[row.event]++;
  }
  if (Object.hasOwn(raw, "pageSummary")) {
    const p = raw.pageSummary;
    const dates = rows
      .flatMap((r) => (r.occurredAt ? [r.occurredAt] : []))
      .sort();
    if (
      !rec(p) ||
      !exact(p, [
        "scope",
        "entries",
        "events",
        "datedEntries",
        "earliestOccurredAt",
        "latestOccurredAt",
      ]) ||
      p.scope !== "current-page-events" ||
      p.entries !== rows.length ||
      p.datedEntries !== dates.length ||
      p.earliestOccurredAt !== (dates[0] ?? null) ||
      p.latestOccurredAt !== (dates.at(-1) ?? null) ||
      !rec(p.events) ||
      !exact(p.events, [...historyEvents]) ||
      historyEvents.some(
        (e) =>
          p.events && (p.events as Record<string, unknown>)[e] !== counts[e],
      )
    )
      return null;
  }
  // Identity groups are intentionally not projected or displayed: they are not transfer totals.
  return {
    page,
    total: raw.totalRecords,
    nextPage: raw.nextPage as number | null,
    beyondPageLimit: raw.beyondPageLimit,
    observedAt: raw.observedAt,
    rows,
    counts,
  };
}
export const diagnosticCodes = [
  "source-operational",
  "source-degraded",
  "source-unavailable",
  "source-auth-rejected",
  "source-incompatible",
  "source-maintenance",
  "health-missing",
  "health-stale",
  "health-unknown",
  "version-changed",
  "source-incident",
  "native-health-warning",
  "native-health-error",
  "storage-warning",
  "storage-critical",
  "latency-warning",
  "downloads-missing",
  "downloads-stale",
  "downloads-unavailable",
  "downloads-maintenance",
  "queue-incomplete",
  "history-incomplete",
  "queue-blocked",
  "queue-failed",
  "history-failures",
  "possible-stagnation",
] as const;
export const severities = [
  "information",
  "warning",
  "error",
  "critical",
] as const;
export const certainties = [
  "reported",
  "derived",
  "possible",
  "unknown",
] as const;
export const evidences = [
  "health",
  "version",
  "alert",
  "queue",
  "history",
] as const;
export const recommendations = [
  "none",
  "check-source",
  "check-credentials",
  "check-version",
  "check-arr-health",
  "check-storage",
  "check-arr-queue",
  "check-arr-history",
  "wait-for-observation",
] as const;
export type DiagnosticCode = (typeof diagnosticCodes)[number];
export type Finding = {
  code: DiagnosticCode;
  severity: (typeof severities)[number];
  certainty: (typeof certainties)[number];
  evidence: (typeof evidences)[number];
  observedAtMs: number | null;
  count?: number;
  thresholdMinutes?: number;
  recommendation: (typeof recommendations)[number];
};
export type DiagnosticsView = {
  observedAtMs: number;
  partial: boolean;
  findings: Finding[];
};
function envelope(raw: unknown, state: string) {
  return rec(raw) &&
    exact(raw, ["state", "result"]) &&
    raw.state === state &&
    rec(raw.result)
    ? raw.result
    : null;
}
export function parseBusinessDiagnostics(
  raw: unknown,
  source: string,
): DiagnosticsView | null {
  const r = envelope(raw, "source-diagnostics");
  if (
    !r ||
    !exact(r, [
      "source",
      "observedAtMs",
      "evidenceState",
      "findings",
      "basis",
      "limitations",
    ]) ||
    r.source !== source ||
    !ms(r.observedAtMs) ||
    (r.evidenceState !== "observed" && r.evidenceState !== "partial") ||
    r.basis !== "stored-observations-only" ||
    !Array.isArray(r.limitations) ||
    JSON.stringify(r.limitations) !==
      JSON.stringify([
        "no-direct-indexer-or-client-query",
        "no-disk-or-causal-proof",
        "no-search-download-or-write",
      ]) ||
    !Array.isArray(r.findings) ||
    r.findings.length > 32
  )
    return null;
  const findings: Finding[] = [];
  for (const f of r.findings) {
    if (
      !rec(f) ||
      !exact(
        f,
        [
          "code",
          "severity",
          "certainty",
          "evidence",
          "observedAtMs",
          "recommendation",
        ],
        ["count", "thresholdMinutes"],
      ) ||
      !validEnum(f.code, diagnosticCodes) ||
      !validEnum(f.severity, severities) ||
      !validEnum(f.certainty, certainties) ||
      !validEnum(f.evidence, evidences) ||
      !(
        f.observedAtMs === null ||
        (ms(f.observedAtMs) && f.observedAtMs <= r.observedAtMs)
      ) ||
      !validEnum(f.recommendation, recommendations) ||
      (Object.hasOwn(f, "count") && !int(f.count, 0)) ||
      (Object.hasOwn(f, "thresholdMinutes") &&
        !int(f.thresholdMinutes, 1, 1440))
    )
      return null;
    findings.push({
      code: f.code,
      severity: f.severity,
      certainty: f.certainty,
      evidence: f.evidence,
      observedAtMs: f.observedAtMs,
      recommendation: f.recommendation,
      ...(typeof f.count === "number" ? { count: f.count } : {}),
      ...(typeof f.thresholdMinutes === "number"
        ? { thresholdMinutes: f.thresholdMinutes }
        : {}),
    });
  }
  return {
    observedAtMs: r.observedAtMs,
    partial: r.evidenceState === "partial",
    findings,
  };
}
export const incidentCodes = [
  "source-incident",
  "native-health-warning",
  "native-health-error",
  "storage-warning",
  "storage-critical",
  "latency-warning",
  "download-queue-blocked",
  "download-queue-failed",
  "download-possible-stagnation",
] as const;
export const incidentStatuses = [
  "open",
  "acknowledged",
  "resolved",
  "severity-changed",
  "interrupted",
  "condition-ended",
] as const;
export type IncidentCode = (typeof incidentCodes)[number];
export type Incident = {
  id: string;
  code: IncidentCode;
  severity: "warning" | "critical";
  status: (typeof incidentStatuses)[number];
  openedAtMs: number;
  lastSeenMs: number;
  acknowledgedAtMs: number | null;
  closedAtMs: number | null;
  stale: boolean;
  transfer: boolean;
  count: number | null;
};
export type IncidentsView = {
  observedAtMs: number;
  total: number;
  truncated: boolean;
  incidents: Incident[];
  open: number;
  acknowledged: number;
};
const incidentResolutions = [
  "condition-not-observed",
  "observed-recovery",
  "observed-severity-change",
  "activation-ended",
  "restored",
] as const;
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(
    v,
  );
const criticalCodes = [
  "source-incident",
  "native-health-error",
  "storage-critical",
];
export function parseBusinessIncidents(
  raw: unknown,
  source: string,
  days: 1 | 7 | 30 | 365,
): IncidentsView | null {
  const r = envelope(raw, "source-incidents");
  if (
    !r ||
    !exact(r, [
      "source",
      "days",
      "observedAtMs",
      "fromMs",
      "total",
      "truncated",
      "incidents",
      "groups",
      "basis",
    ]) ||
    r.source !== source ||
    r.days !== days ||
    !ms(r.observedAtMs) ||
    !ms(r.fromMs) ||
    r.fromMs !== r.observedAtMs - days * 86400000 ||
    !int(r.total, 0) ||
    typeof r.truncated !== "boolean" ||
    !Array.isArray(r.incidents) ||
    r.incidents.length !== Math.min(r.total, 100) ||
    r.truncated !== r.total > 100 ||
    !Array.isArray(r.groups) ||
    r.groups.length > 9 ||
    r.basis !== "retained-alert-episodes-current-activation"
  )
    return null;
  const groups = new Map<
    IncidentCode,
    { episodes: number; open: number; acknowledgedOpen: number }
  >();
  for (const g of r.groups) {
    if (
      !rec(g) ||
      !exact(g, ["code", "episodes", "open", "acknowledgedOpen"]) ||
      !validEnum(g.code, incidentCodes) ||
      groups.has(g.code) ||
      !int(g.episodes, 1) ||
      !int(g.open, 0, g.episodes) ||
      !int(g.acknowledgedOpen, 0, g.open)
    )
      return null;
    groups.set(g.code, {
      episodes: g.episodes,
      open: g.open,
      acknowledgedOpen: g.acknowledgedOpen,
    });
  }
  if ([...groups.values()].reduce((sum, g) => sum + g.episodes, 0) !== r.total)
    return null;
  const incidents: Incident[] = [];
  for (const row of r.incidents) {
    if (
      !rec(row) ||
      !exact(
        row,
        [
          "id",
          "code",
          "severity",
          "openedAtMs",
          "lastSeenMs",
          "acknowledgedAtMs",
          "closedAtMs",
          "resolution",
          "status",
          "stale",
        ],
        ["scope", "lastObservedCount"],
      ) ||
      !uuid(row.id) ||
      incidents.some((i) => i.id === row.id) ||
      !validEnum(row.code, incidentCodes) ||
      row.severity !==
        (criticalCodes.includes(row.code) ? "critical" : "warning") ||
      !ms(row.openedAtMs) ||
      !ms(row.lastSeenMs) ||
      row.openedAtMs > row.lastSeenMs ||
      row.lastSeenMs > r.observedAtMs ||
      !(
        row.acknowledgedAtMs === null ||
        (ms(row.acknowledgedAtMs) &&
          row.acknowledgedAtMs >= row.openedAtMs &&
          row.acknowledgedAtMs <= r.observedAtMs)
      ) ||
      !(
        row.closedAtMs === null ||
        (ms(row.closedAtMs) &&
          row.closedAtMs >= row.lastSeenMs &&
          row.closedAtMs >= r.fromMs &&
          row.closedAtMs <= r.observedAtMs)
      ) ||
      !(
        row.resolution === null ||
        validEnum(row.resolution, incidentResolutions)
      ) ||
      (row.closedAtMs === null) !== (row.resolution === null) ||
      !validEnum(row.status, incidentStatuses) ||
      row.stale !==
        (row.closedAtMs === null && r.observedAtMs - row.lastSeenMs > 120000) ||
      !groups.has(row.code)
    )
      return null;
    if (
      Object.hasOwn(row, "scope") &&
      (row.scope !== "transfer" ||
        !row.code.startsWith("download-") ||
        row.lastObservedCount !== 1)
    )
      return null;
    if (
      row.code.startsWith("download-")
        ? !int(row.lastObservedCount, 1, 25) ||
          row.resolution === "observed-recovery" ||
          row.resolution === "observed-severity-change"
        : Object.hasOwn(row, "lastObservedCount") ||
          row.resolution === "condition-not-observed"
    )
      return null;
    const status =
      row.closedAtMs === null
        ? row.acknowledgedAtMs === null
          ? "open"
          : "acknowledged"
        : row.resolution === "condition-not-observed"
          ? "condition-ended"
          : row.resolution === "observed-recovery"
            ? "resolved"
            : row.resolution === "observed-severity-change"
              ? "severity-changed"
              : "interrupted";
    if (row.status !== status) return null;
    incidents.push({
      id: row.id,
      code: row.code,
      severity: criticalCodes.includes(row.code) ? "critical" : "warning",
      status: row.status,
      openedAtMs: row.openedAtMs,
      lastSeenMs: row.lastSeenMs,
      acknowledgedAtMs: row.acknowledgedAtMs,
      closedAtMs: row.closedAtMs,
      stale: row.stale,
      transfer: row.scope === "transfer",
      count:
        typeof row.lastObservedCount === "number"
          ? row.lastObservedCount
          : null,
    });
  }
  for (const [code, g] of groups) {
    const shown = incidents.filter((i) => i.code === code),
      open = shown.filter((i) => i.closedAtMs === null);
    if (
      shown.length > g.episodes ||
      (!r.truncated && shown.length !== g.episodes) ||
      open.length !== g.open ||
      open.filter((i) => i.acknowledgedAtMs !== null).length !==
        g.acknowledgedOpen
    )
      return null;
  }
  return {
    observedAtMs: r.observedAtMs,
    total: r.total,
    truncated: r.truncated,
    incidents,
    open: [...groups.values()].reduce((s, g) => s + g.open, 0),
    acknowledged: [...groups.values()].reduce(
      (s, g) => s + g.acknowledgedOpen,
      0,
    ),
  };
}
