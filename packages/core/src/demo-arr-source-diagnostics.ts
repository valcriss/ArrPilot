import { isDemoBroadcastInstant } from "./demo-calendar-time.js";
import { demoSourceIdPattern, maxDemoSources } from "./demo-library.js";

export const demoArrSourceDiagnosticsPath =
  "/api/v1/demo/library/source-diagnostics";

export const demoArrDiagnosticFailureReasons = [
  "auth-rejected",
  "unexpected-service",
  "probe-timeout",
  "probe-unavailable",
  "version-unverified",
  "catalogue-unavailable",
] as const;
export type DemoArrDiagnosticFailureReason =
  (typeof demoArrDiagnosticFailureReasons)[number];

export const demoArrDiagnosticQueueStates = [
  "observed",
  "unavailable",
  "unknown",
] as const;
export const demoArrDiagnosticVersionPattern = /^(?:\d{1,5}\.){3}\d{1,5}$/u;

type Common = {
  id: string;
  kind: "sonarr" | "radarr";
  observedVersion: string | null;
};

export type DemoArrDiagnosticSource = Common &
  (
    | {
        state: "catalogue-observed";
        itemCount: number;
        queue: (typeof demoArrDiagnosticQueueStates)[number];
      }
    | {
        state: "unavailable";
        reason: DemoArrDiagnosticFailureReason;
      }
  );

export type DemoArrDiagnosticReport = {
  checkedAt: string;
  sources: DemoArrDiagnosticSource[];
};

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function contains<T>(values: readonly T[], value: unknown): value is T {
  return values.some((candidate) => candidate === value);
}

/** Browser boundary: return only the agreed reason codes and non-sensitive
 * evidence. Invalid or duplicate rows invalidate the report, never a count. */
export function readDemoArrDiagnosticReport(
  value: unknown,
): DemoArrDiagnosticReport | null {
  if (
    !object(value) ||
    !isDemoBroadcastInstant(value["checkedAt"]) ||
    !Array.isArray(value["sources"]) ||
    value["sources"].length > maxDemoSources
  )
    return null;
  const seen = new Set<string>();
  const sources: DemoArrDiagnosticSource[] = [];
  for (const raw of value["sources"] as readonly unknown[]) {
    if (!object(raw)) return null;
    const { id, kind, observedVersion, state, itemCount, queue, reason } = raw;
    if (
      typeof id !== "string" ||
      !demoSourceIdPattern.test(id) ||
      seen.has(id) ||
      (kind !== "sonarr" && kind !== "radarr") ||
      (observedVersion !== null &&
        (typeof observedVersion !== "string" ||
          !demoArrDiagnosticVersionPattern.test(observedVersion)))
    )
      return null;
    seen.add(id);
    if (
      state === "catalogue-observed" &&
      typeof itemCount === "number" &&
      Number.isSafeInteger(itemCount) &&
      itemCount >= 0 &&
      contains(demoArrDiagnosticQueueStates, queue)
    ) {
      sources.push({ id, kind, observedVersion, state, itemCount, queue });
    } else if (
      state === "unavailable" &&
      contains(demoArrDiagnosticFailureReasons, reason)
    ) {
      sources.push({ id, kind, observedVersion, state, reason });
    } else return null;
  }
  return { checkedAt: value["checkedAt"], sources };
}
