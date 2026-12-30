import { z } from "zod";

// The host chooses the exact two to eight sources. No source selector or write is
// available in the view. Validate every stored finding independently.
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const time = z.int().positive().max(8640000000000000);
const input = z.strictObject({
  sources: z
    .array(source)
    .min(2)
    .max(8)
    .refine((v) => new Set(v).size === v.length),
});
type Query = z.infer<typeof input>;
const severity = z.enum(["information", "warning", "error", "critical"]);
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
  severity,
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
export type Finding = z.infer<typeof finding>;
const report = z.strictObject({
  source,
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
const entry = z.discriminatedUnion("state", [
  z.strictObject({
    source,
    state: z.literal("observed"),
    result: report,
    highestSeverity: severity,
  }),
  z.strictObject({ source, state: z.literal("unavailable") }),
]);
const result = z.strictObject({
  observedAtMs: time,
  sources: z.array(entry).min(2).max(8),
  observedSources: z.int().min(1).max(8),
  partialSources: z.int().min(0).max(8),
  unavailableSources: z.int().min(0).max(7),
  basis: z.enum([
    "two-selected-sources-same-stored-snapshot",
    "selected-sources-same-stored-snapshot",
  ]),
  limitations: z.tuple([
    z.literal("no-global-or-transfer-total"),
    z.literal("no-search-download-or-write"),
  ]),
});
type Result = z.infer<typeof result>;
function matches(o: Result, q: Query) {
  const observed = o.sources.filter((s) => s.state === "observed");
  return (
    o.sources.length === q.sources.length &&
    o.basis ===
      (o.sources.length === 2
        ? "two-selected-sources-same-stored-snapshot"
        : "selected-sources-same-stored-snapshot") &&
    o.sources.every((s, i) => s.source === q.sources[i]) &&
    observed.length === o.observedSources &&
    o.sources.length - observed.length === o.unavailableSources &&
    observed.filter((s) => s.result.evidenceState === "partial").length ===
      o.partialSources &&
    observed.every(
      (s) =>
        s.result.source === s.source &&
        s.result.observedAtMs === o.observedAtMs &&
        s.result.findings.every(
          (f) => f.observedAtMs === null || f.observedAtMs <= o.observedAtMs,
        ) &&
        severity.options.indexOf(s.highestSeverity) ===
          Math.max(
            0,
            ...s.result.findings.map((f) =>
              severity.options.indexOf(f.severity),
            ),
          ),
    )
  );
}
export type DiagnosticsState = {
  selection: Query | null;
  data: Result | null;
  status: "awaiting" | "loading" | "ready" | "unavailable";
  version: number;
};
export const emptyDiagnosticsState = (): DiagnosticsState => ({
  selection: null,
  data: null,
  status: "awaiting",
  version: 0,
});
export function selectDiagnostics(
  state: DiagnosticsState,
  raw: unknown,
): DiagnosticsState {
  const q = input.safeParse(raw);
  return {
    selection: q.success ? q.data : null,
    data: null,
    status: q.success ? "loading" : "unavailable",
    version: state.version + 1,
  };
}
export function rejectDiagnostics(
  state: DiagnosticsState,
  version = state.version,
): DiagnosticsState {
  return version === state.version
    ? { ...state, data: null, status: "unavailable" }
    : state;
}
export function acceptDiagnostics(
  state: DiagnosticsState,
  raw: unknown,
  version = state.version,
): DiagnosticsState {
  if (version !== state.version) return state;
  if (
    !state.selection ||
    !raw ||
    typeof raw !== "object" ||
    !("structuredContent" in raw) ||
    ("isError" in raw && raw.isError !== false && raw.isError !== undefined)
  )
    return rejectDiagnostics(state);
  const out = result.safeParse(raw.structuredContent);
  return out.success && matches(out.data, state.selection)
    ? { ...state, data: out.data, status: "ready" }
    : rejectDiagnostics(state);
}
export type DiagnosticsAction = "refresh";
export function nextDiagnosticsSelection(
  state: DiagnosticsState,
  action: DiagnosticsAction,
): Query | null {
  return action === "refresh" &&
    state.selection &&
    (state.status === "ready" || state.status === "unavailable")
    ? { ...state.selection }
    : null;
}
