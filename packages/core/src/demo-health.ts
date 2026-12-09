import { demoSourceIdPattern, maxDemoSources } from "./demo-library.js";

export const demoHealthPath = "/api/v1/demo/library/health";

type Identity = { id: string; kind: "sonarr" | "radarr" };
type ObservedState = "available" | "unavailable";
export const maxDemoHealthChanges = 4;
export type DemoHealthChange = {
  at: string;
  from: ObservedState | null;
  to: ObservedState;
};
export type DemoHealthRow = Identity &
  (
    | { state: "unknown"; checkedAt: null; itemCount: null; changes: [] }
    | {
        state: "unavailable";
        checkedAt: string;
        itemCount: null;
        changes: DemoHealthChange[];
      }
    | {
        state: "available";
        checkedAt: string;
        itemCount: number;
        changes: DemoHealthChange[];
      }
  );
export type DemoHealthResult = { sources: DemoHealthRow[] };

function iso(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value)
  )
    return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value;
}

function observed(value: unknown): value is ObservedState {
  return value === "available" || value === "unavailable";
}

function readChanges(
  value: unknown,
  state: ObservedState,
  checkedAt: string,
): DemoHealthChange[] | null {
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > maxDemoHealthChanges
  )
    return null;
  let latest = checkedAt;
  let current: ObservedState | null = state;
  const result: DemoHealthChange[] = [];
  for (const change of value as unknown[]) {
    if (
      typeof change !== "object" ||
      change === null ||
      !("at" in change && "from" in change && "to" in change)
    )
      return null;
    const { at, from, to } = change;
    if (
      !iso(at) ||
      at > latest ||
      !observed(to) ||
      to !== current ||
      (from !== null && !observed(from)) ||
      from === to
    )
      return null;
    result.push({ at, from, to });
    latest = at;
    current = from;
  }
  return result;
}

/** Records observations only, never the inferred start or duration of an outage. */
export function recordDemoHealthChange(
  prior: DemoHealthChange[],
  to: ObservedState,
  at: string,
): DemoHealthChange[] {
  const from = prior[0]?.to ?? null;
  if (from === to) return prior;
  return [{ at, from, to }, ...prior.slice(0, maxDemoHealthChanges - 1)];
}

export function readDemoHealth(value: unknown): DemoHealthResult | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("sources" in value) ||
    !Array.isArray(value.sources) ||
    value.sources.length > maxDemoSources
  )
    return null;
  const sources: DemoHealthRow[] = [];
  const seen = new Set<string>();
  for (const row of value.sources as unknown[]) {
    if (
      typeof row !== "object" ||
      row === null ||
      !(
        "id" in row &&
        "kind" in row &&
        "state" in row &&
        "checkedAt" in row &&
        "itemCount" in row &&
        "changes" in row
      )
    )
      return null;
    const { id, kind, state, checkedAt, itemCount } = row;
    if (
      typeof id !== "string" ||
      !demoSourceIdPattern.test(id) ||
      seen.has(id) ||
      (kind !== "sonarr" && kind !== "radarr")
    )
      return null;
    seen.add(id);
    if (
      state === "unknown" &&
      checkedAt === null &&
      itemCount === null &&
      Array.isArray(row.changes) &&
      row.changes.length === 0
    ) {
      sources.push({ id, kind, state, checkedAt, itemCount, changes: [] });
      continue;
    }
    if (!iso(checkedAt) || !observed(state)) return null;
    const changes = readChanges(row.changes, state, checkedAt);
    if (changes === null) return null;
    if (state === "unavailable" && itemCount === null)
      sources.push({ id, kind, state, checkedAt, itemCount, changes });
    else if (
      state === "available" &&
      typeof itemCount === "number" &&
      Number.isInteger(itemCount) &&
      itemCount >= 0 &&
      itemCount <= 20
    )
      sources.push({ id, kind, state, checkedAt, itemCount, changes });
    else return null;
  }
  return { sources };
}
