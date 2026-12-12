import type { DemoFuturePolicyPreview } from "./demo-future-season-policy.js";

export const demoSonarrMonitorChoices = ["scope", "none"] as const;
export const demoSonarrSearchChoices = ["now", "later", "none"] as const;
export const demoSonarrIntentStates = [
  "conflict",
  "needs-intent",
  "needs-scope",
  "unavailable",
  "consultative",
] as const;

export type DemoSonarrMonitoring = (typeof demoSonarrMonitorChoices)[number];
export type DemoSonarrSearch = (typeof demoSonarrSearchChoices)[number];
export type DemoSonarrIntentRequest = {
  monitor?: DemoSonarrMonitoring | undefined;
  search?: DemoSonarrSearch | undefined;
};
export type DemoSonarrIntentPreview = {
  monitor: DemoSonarrMonitoring | null;
  search: DemoSonarrSearch | null;
  state: (typeof demoSonarrIntentStates)[number];
  capability: "not-verified";
};

type ScopeFacts = {
  observation: "observed" | "empty" | "unavailable";
  preview?: { state: string } | undefined;
  futurePreview?: DemoFuturePolicyPreview | undefined;
};

/** A read-only interpretation, not a plan the caller may execute. */
export function previewDemoSonarrIntent(
  facts: ScopeFacts,
  { monitor, search }: DemoSonarrIntentRequest,
): DemoSonarrIntentPreview | undefined {
  if (monitor === undefined && search === undefined) return undefined;
  const future = facts.futurePreview?.intent;
  const asksFuture = future === "only" || future === "include";
  const asksSearch = search === "now" || search === "later";
  const contradictory =
    facts.futurePreview?.state === "conflict" ||
    (monitor === "none" && (asksFuture || asksSearch));
  const exact = facts.preview?.state === "resolved";
  const state = contradictory
    ? "conflict"
    : monitor === undefined || search === undefined
      ? "needs-intent"
      : facts.observation === "unavailable"
        ? "unavailable"
        : (asksSearch && !exact) ||
            (monitor === "scope" && !exact && future !== "only")
          ? "needs-scope"
          : "consultative";
  return {
    monitor: monitor ?? null,
    search: search ?? null,
    state,
    capability: "not-verified",
  };
}

export function withDemoSonarrIntent<T extends ScopeFacts>(
  scope: T,
  request: DemoSonarrIntentRequest,
) {
  const intentPreview = previewDemoSonarrIntent(scope, request);
  return {
    ...scope,
    ...(intentPreview === undefined ? {} : { intentPreview }),
  };
}

export function matchesDemoSonarrIntent(
  raw: unknown,
  expected: DemoSonarrIntentPreview | undefined,
): boolean {
  if (typeof raw !== "object" || raw === null) return false;
  if (expected === undefined) return !("intentPreview" in raw);
  if (
    !("intentPreview" in raw) ||
    typeof raw.intentPreview !== "object" ||
    raw.intentPreview === null
  )
    return false;
  const { intentPreview } = raw;
  return (
    "monitor" in intentPreview &&
    intentPreview.monitor === expected.monitor &&
    "search" in intentPreview &&
    intentPreview.search === expected.search &&
    "state" in intentPreview &&
    intentPreview.state === expected.state &&
    "capability" in intentPreview &&
    intentPreview.capability === "not-verified"
  );
}
