import { z } from "zod";
import type {
  CustomSourceReadAuthorization,
  acquireStartupDatabase,
} from "@arrpilot/database";
import {
  matchesHealthHistory,
  privateHealthHistoryOutput,
} from "./private-health-history.js";
import {
  matchesDownloadObservations,
  privateDownloadObservationsOutput,
} from "./private-download-observations.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readSourceDiagnosticEvidence"
>;
export const privateSourceDiagnosticsInput = z.strictObject({
  source: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
});
const time = z.int().positive().max(8640000000000000);
const code = z.enum([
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
]);
const finding = z.strictObject({
  code,
  severity: z.enum(["information", "warning", "error", "critical"]),
  certainty: z.enum(["reported", "derived", "possible", "unknown"]),
  evidence: z.enum(["health", "version", "alert", "queue", "history"]),
  observedAtMs: time.nullable(),
  count: z.int().nonnegative().optional(),
  thresholdMinutes: z.int().min(1).max(1440).optional(),
  recommendation: z.enum([
    "none",
    "check-source",
    "check-credentials",
    "check-version",
    "check-arr-health",
    "check-storage",
    "check-arr-queue",
    "check-arr-history",
    "wait-for-observation",
  ]),
});
export const privateSourceDiagnosticsOutput = z.strictObject({
  source: privateSourceDiagnosticsInput.shape.source,
  observedAtMs: time,
  evidenceState: z.enum(["observed", "partial"]),
  findings: z.array(finding).max(32),
  basis: z.literal("stored-observations-only"),
  limitations: z.tuple([
    z.literal("no-direct-indexer-or-client-query"),
    z.literal("no-disk-or-causal-proof"),
    z.literal("no-search-download-or-write"),
  ]),
});
type Finding = z.infer<typeof finding>;
export function projectPrivateSourceDiagnostics(
  input: unknown,
  evidence: unknown,
  now: number,
) {
  const q = privateSourceDiagnosticsInput.safeParse(input);
  const e = z
    .strictObject({
      health: privateHealthHistoryOutput,
      downloads: privateDownloadObservationsOutput,
    })
    .safeParse(evidence);
  if (!q.success || !e.success || !time.safeParse(now).success) return null;
  const { health, downloads } = e.data;
  if (
    !matchesHealthHistory(health, { ...q.data, days: 1 }) ||
    !matchesDownloadObservations(downloads, { ...q.data, days: 1 }) ||
    health.observedAtMs !== downloads.observedAtMs ||
    health.observedAtMs > now
  )
    return null;

  const findings: Finding[] = [];
  const add = (
    code: Finding["code"],
    severity: Finding["severity"],
    certainty: Finding["certainty"],
    evidence: Finding["evidence"],
    observedAtMs: number | null,
    recommendation: Finding["recommendation"],
    extras: Pick<Finding, "count" | "thresholdMinutes"> = {},
  ) =>
    findings.push({
      code,
      severity,
      certainty,
      evidence,
      observedAtMs,
      recommendation,
      ...extras,
    });
  let complete = true;
  const h = health.latest;
  if (!h || now - h.observedAtMs > 60000 || h.state === "unknown") {
    complete = false;
    add(
      !h
        ? "health-missing"
        : now - h.observedAtMs > 60000
          ? "health-stale"
          : "health-unknown",
      "warning",
      "unknown",
      "health",
      h?.observedAtMs ?? null,
      "wait-for-observation",
    );
  } else {
    const status = {
      operational: ["source-operational", "information", "none"],
      degraded: ["source-degraded", "warning", "check-arr-health"],
      unavailable: ["source-unavailable", "error", "check-source"],
      "auth-rejected": ["source-auth-rejected", "error", "check-credentials"],
      incompatible: ["source-incompatible", "error", "check-version"],
      maintenance: ["source-maintenance", "information", "none"],
    } as const;
    const [c, s, r] = status[h.state];
    add(c, s, "reported", "health", h.observedAtMs, r);
    if (h.state === "maintenance") complete = false;
  }
  if (
    health.versions?.observed &&
    now - health.versions.observed.observedAtMs <= 60000 &&
    health.versions.activationCompatibility === "changed-since-activation"
  )
    add(
      "version-changed",
      "warning",
      "derived",
      "version",
      health.versions.observed.observedAtMs,
      "check-version",
    );
  for (const a of health.alerts ?? []) {
    if (now - a.lastSeenMs > 120000) continue;
    add(
      a.code,
      a.severity,
      a.code === "source-incident" || a.code === "latency-warning"
        ? "derived"
        : "reported",
      "alert",
      a.lastSeenMs,
      a.code.startsWith("storage-") ? "check-storage" : "check-arr-health",
    );
  }
  const d = downloads.latest;
  if (!d || now - d.observedAtMs > 120000 || d.state !== "observed") {
    complete = false;
    add(
      !d
        ? "downloads-missing"
        : now - d.observedAtMs > 120000
          ? "downloads-stale"
          : d.state === "maintenance"
            ? "downloads-maintenance"
            : "downloads-unavailable",
      "information",
      "unknown",
      "queue",
      d?.observedAtMs ?? null,
      "wait-for-observation",
    );
  } else {
    if (!d.queue || d.queue.rows !== d.queue.total) {
      complete = false;
      add(
        "queue-incomplete",
        "information",
        "unknown",
        "queue",
        d.observedAtMs,
        "check-arr-queue",
      );
    }
    if (!d.history || d.history.rows !== d.history.total) {
      complete = false;
      add(
        "history-incomplete",
        "information",
        "unknown",
        "history",
        d.observedAtMs,
        "check-arr-history",
      );
    }
    if (d.queue?.blocked)
      add(
        "queue-blocked",
        "warning",
        "reported",
        "queue",
        d.observedAtMs,
        "check-arr-queue",
        { count: d.queue.blocked },
      );
    if (d.queue?.failed)
      add(
        "queue-failed",
        "error",
        "reported",
        "queue",
        d.observedAtMs,
        "check-arr-queue",
        { count: d.queue.failed },
      );
    if (d.history?.failures)
      add(
        "history-failures",
        "warning",
        "reported",
        "history",
        d.observedAtMs,
        "check-arr-history",
        { count: d.history.failures },
      );
    if (d.queue?.stagnation?.possible)
      add(
        "possible-stagnation",
        "warning",
        "possible",
        "queue",
        d.observedAtMs,
        "check-arr-queue",
        {
          count: d.queue.stagnation.possible,
          thresholdMinutes: d.queue.stagnation.thresholdMinutes,
        },
      );
  }
  const out = privateSourceDiagnosticsOutput.safeParse({
    source: q.data.source,
    observedAtMs: now,
    evidenceState: complete ? "observed" : "partial",
    findings,
    basis: "stored-observations-only",
    limitations: [
      "no-direct-indexer-or-client-query",
      "no-disk-or-causal-proof",
      "no-search-download-or-write",
    ],
  });
  return out.success ? out.data : null;
}
export function createPrivateSourceDiagnostics(store: Store) {
  return async (
    actor: string,
    input: unknown,
    p: {
      signal: AbortSignal;
      stillSignedIn: () => Promise<boolean>;
      customRead?: CustomSourceReadAuthorization | undefined;
    },
  ) => {
    const q = privateSourceDiagnosticsInput.safeParse(input);
    if (!q.success || p.signal.aborted) return null;
    try {
      if (!(await p.stillSignedIn()) || p.signal.aborted) return null;
      const evidence = await store.readSourceDiagnosticEvidence(
        actor,
        q.data.source,
        ...(p.customRead ? ([p.customRead] as const) : []),
      );
      if (p.signal.aborted || !(await p.stillSignedIn()) || p.signal.aborted)
        return null;
      return projectPrivateSourceDiagnostics(q.data, evidence, Date.now());
    } catch {
      return null;
    }
  };
}
