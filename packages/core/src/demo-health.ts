import { demoSourceIdPattern, maxDemoSources } from "./demo-library.js";

export const demoHealthPath = "/api/v1/demo/library/health";

type Identity = { id: string; kind: "sonarr" | "radarr" };
export type DemoHealthRow = Identity &
  (
    | { state: "unknown"; checkedAt: null; itemCount: null }
    | { state: "unavailable"; checkedAt: string; itemCount: null }
    | { state: "available"; checkedAt: string; itemCount: number }
  );
export type DemoHealthResult = { sources: DemoHealthRow[] };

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
        "itemCount" in row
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
    if (state === "unknown" && checkedAt === null && itemCount === null) {
      sources.push({ id, kind, state, checkedAt, itemCount });
      continue;
    }
    if (
      typeof checkedAt !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(checkedAt)
    )
      return null;
    const ms = Date.parse(checkedAt);
    if (!Number.isFinite(ms) || new Date(ms).toISOString() !== checkedAt)
      return null;
    if (state === "unavailable" && itemCount === null)
      sources.push({ id, kind, state, checkedAt, itemCount });
    else if (
      state === "available" &&
      typeof itemCount === "number" &&
      Number.isInteger(itemCount) &&
      itemCount >= 0 &&
      itemCount <= 20
    )
      sources.push({ id, kind, state, checkedAt, itemCount });
    else return null;
  }
  return { sources };
}
