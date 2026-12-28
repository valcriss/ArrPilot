import { z } from "zod";
import {
  matchesPrivateQueuePage,
  privateQueueInput,
  privateQueueLifecycleState,
  privateQueueOutput,
} from "./private-arr-queue.js";
import {
  matchesPrivateHistoryPage,
  privateHistoryOutput,
  privateQueueHistoryAnchor,
} from "./private-arr-history.js";

export const privateDownloadDiagnosticsInput = z.strictObject({
  source: privateQueueInput.shape.source,
  anchor: privateQueueHistoryAnchor,
});
const historyEvent = z.enum([
  "grab-recorded",
  "import-recorded",
  "failure-recorded",
  "ignored-recorded",
  "file-removal-recorded",
  "file-rename-recorded",
  "folder-import-recorded",
  "unknown",
]);
const finding = z.strictObject({
  code: z.enum([
    "queue-state",
    "queue-native-attention",
    "queue-message-reported",
    "queue-progress-unknown",
    "history-unavailable",
    "history-empty",
    "history-page-limited",
    "history-event-reported",
  ]),
  certainty: z.enum(["reported", "derived", "unknown"]),
  severity: z.enum(["information", "warning", "error"]),
  evidence: z.enum(["queue", "history"]),
  observedAt: z.iso.datetime().nullable(),
  queueState: privateQueueLifecycleState.optional(),
  attention: z.enum(["warning", "error"]).optional(),
  event: historyEvent.optional(),
  count: z.int().min(1).max(25).optional(),
  recommendation: z.enum([
    "none",
    "check-arr-queue",
    "check-arr-history",
    "check-arr-client",
    "wait-for-observation",
  ]),
});
export const privateDownloadDiagnosticsOutput = privateDownloadDiagnosticsInput
  .extend({
    kind: z.enum(["sonarr", "radarr"]),
    observedAt: z.iso.datetime(),
    evidenceState: z.enum(["observed", "partial"]),
    progress: z.int().min(0).max(100).nullable(),
    sizeBytes: z.int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(),
    remainingBytes: z
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER)
      .nullable(),
    history: z.enum(["linked-page", "unavailable"]),
    findings: z.array(finding).min(1).max(16),
    basis: z.literal("fresh-queue-anchor-and-exact-native-history-page"),
    limitations: z.tuple([
      z.literal("reported-state-not-final-outcome"),
      z.literal("no-duration-disk-or-causal-proof"),
      z.literal("no-client-query-search-or-write"),
    ]),
  })
  .refine((v) => {
    const has = (code: z.infer<typeof finding>["code"]) =>
      v.findings.some((f) => f.code === code);
    const events = v.findings.filter(
      (f) => f.code === "history-event-reported",
    );
    const keys = v.findings.map((f) => f.code + (f.event ? ":" + f.event : ""));
    return (
      has("queue-state") &&
      new Set(keys).size === keys.length &&
      (v.history === "unavailable") === has("history-unavailable") &&
      (v.progress === null) === has("queue-progress-unknown") &&
      (!has("history-empty") ||
        (!events.length && !has("history-page-limited"))) &&
      (v.history !== "unavailable" ||
        (!events.length &&
          !has("history-empty") &&
          !has("history-page-limited"))) &&
      (v.history !== "linked-page" ||
        events.length > 0 ||
        has("history-empty") ||
        has("history-page-limited")) &&
      v.evidenceState ===
        (v.findings.some(
          (f) => f.certainty === "unknown" || f.code === "history-page-limited",
        )
          ? "partial"
          : "observed") &&
      v.findings.every((f) => {
        const isQueue = f.code.startsWith("queue-");
        const validTime =
          f.observedAt === null
            ? f.code === "history-unavailable"
            : f.code !== "history-unavailable" &&
              Date.parse(v.observedAt) >= Date.parse(f.observedAt) &&
              Date.parse(v.observedAt) - Date.parse(f.observedAt) <= 60000;
        return (
          f.evidence === (isQueue ? "queue" : "history") &&
          validTime &&
          (f.queueState !== undefined) === (f.code === "queue-state") &&
          (f.attention !== undefined) ===
            (f.code === "queue-native-attention") &&
          (f.event !== undefined) === (f.code === "history-event-reported") &&
          (f.count !== undefined) === (f.code === "history-event-reported")
        );
      })
    );
  });
type Finding = z.infer<typeof finding>;
export function matchesPrivateDownloadDiagnostics(
  result: z.infer<typeof privateDownloadDiagnosticsOutput>,
  query: z.infer<typeof privateDownloadDiagnosticsInput>,
) {
  return (
    result.source === query.source &&
    result.anchor.page === query.anchor.page &&
    result.anchor.queueId === query.anchor.queueId &&
    result.anchor.filters?.nativeStatus ===
      query.anchor.filters?.nativeStatus &&
    result.anchor.filters?.protocol === query.anchor.filters?.protocol
  );
}

/** One re-read queue anchor; the related history reader verifies native identity
 * internally. Never join by title, media alone or an ID supplied by the caller. */
export function projectPrivateDownloadDiagnostics(
  input: unknown,
  queue: unknown,
  history: unknown,
  now = new Date(),
) {
  const q = privateDownloadDiagnosticsInput.safeParse(input),
    p = privateQueueOutput.safeParse(queue),
    h = privateHistoryOutput.safeParse(history);
  if (
    !q.success ||
    !p.success ||
    p.data.state !== "observed" ||
    !h.success ||
    !Number.isFinite(now.getTime()) ||
    p.data.comparison ||
    !matchesPrivateQueuePage(
      p.data,
      q.data.anchor.page,
      q.data.anchor.filters,
    ) ||
    !matchesPrivateHistoryPage(h.data, 1, undefined, q.data.anchor)
  )
    return null;
  const observed = p.data;
  const current = (v: string) => {
    const age = now.getTime() - Date.parse(v);
    return Number.isFinite(age) && age >= 0 && age <= 60000;
  };
  if (
    !current(observed.observedAt) ||
    (h.data.state === "observed" &&
      (h.data.kind !== observed.kind ||
        !current(h.data.observedAt) ||
        Date.parse(h.data.observedAt) < Date.parse(observed.observedAt) ||
        h.data.rows.length > h.data.totalRecords ||
        new Set(h.data.rows.map((r) => r.eventId)).size !==
          h.data.rows.length ||
        (h.data.totalRecords <= 25 &&
          h.data.rows.length !== h.data.totalRecords)))
  )
    return null;
  const matches = observed.rows.filter(
    (r) => r.queueId === q.data.anchor.queueId,
  );
  if (matches.length !== 1) return null;
  const row = matches[0]!;
  const findings: Finding[] = [];
  const blocked = [
    "import-blocked",
    "failure",
    "failure-pending",
    "client-unavailable",
  ];
  const caution = ["paused", "delayed", "warning", "fallback", "unknown"];
  const severity = blocked.includes(row.state)
    ? "error"
    : caution.includes(row.state)
      ? "warning"
      : "information";
  findings.push({
    code: "queue-state",
    evidence: "queue",
    observedAt: observed.observedAt,
    severity,
    certainty: row.state === "unknown" ? "unknown" : "reported",
    queueState: row.state,
    recommendation:
      row.state === "client-unavailable"
        ? "check-arr-client"
        : severity !== "information"
          ? "check-arr-queue"
          : "none",
  });
  const t = row.telemetry;
  if (t?.attention === "warning" || t?.attention === "error")
    findings.push({
      code: "queue-native-attention",
      certainty: "reported",
      severity: t.attention,
      evidence: "queue",
      observedAt: observed.observedAt,
      attention: t.attention,
      recommendation: "check-arr-queue",
    });
  if (t?.nativeMessageReported === true)
    findings.push({
      code: "queue-message-reported",
      certainty: "reported",
      severity: "information",
      evidence: "queue",
      observedAt: observed.observedAt,
      recommendation: "check-arr-queue",
    });
  if (row.progress === null)
    findings.push({
      code: "queue-progress-unknown",
      certainty: "unknown",
      severity: "information",
      evidence: "queue",
      observedAt: observed.observedAt,
      recommendation: "wait-for-observation",
    });
  let partial = row.state === "unknown" || row.progress === null;
  if (h.data.state === "unavailable") {
    partial = true;
    findings.push({
      code: "history-unavailable",
      certainty: "unknown",
      severity: "information",
      evidence: "history",
      observedAt: null,
      recommendation: "wait-for-observation",
    });
  } else {
    const history = h.data,
      counts = new Map<z.infer<typeof historyEvent>, number>();
    if (history.rows.length < history.totalRecords) {
      partial = true;
      findings.push({
        code: "history-page-limited",
        certainty: "derived",
        severity: "information",
        evidence: "history",
        observedAt: history.observedAt,
        recommendation: "check-arr-history",
      });
    }
    if (history.totalRecords === 0)
      findings.push({
        code: "history-empty",
        certainty: "reported",
        severity: "information",
        evidence: "history",
        observedAt: history.observedAt,
        recommendation: "none",
      });
    for (const event of history.rows)
      counts.set(event.event, (counts.get(event.event) ?? 0) + 1);
    for (const [event, count] of counts) {
      if (event === "unknown") partial = true;
      findings.push({
        code: "history-event-reported",
        certainty: event === "unknown" ? "unknown" : "reported",
        severity: event === "failure-recorded" ? "warning" : "information",
        evidence: "history",
        observedAt: history.observedAt,
        event,
        count,
        recommendation:
          event === "failure-recorded" ? "check-arr-history" : "none",
      });
    }
  }
  const output = privateDownloadDiagnosticsOutput.safeParse({
    ...q.data,
    kind: observed.kind,
    observedAt: now.toISOString(),
    evidenceState: partial ? "partial" : "observed",
    progress: row.progress,
    sizeBytes: row.sizeBytes,
    remainingBytes: row.remainingBytes,
    history: h.data.state === "observed" ? "linked-page" : "unavailable",
    findings,
    basis: "fresh-queue-anchor-and-exact-native-history-page",
    limitations: [
      "reported-state-not-final-outcome",
      "no-duration-disk-or-causal-proof",
      "no-client-query-search-or-write",
    ],
  });
  return output.success ? output.data : null;
}
