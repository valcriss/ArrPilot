import { z } from "zod";

export const demoFollowupQueueState = z.enum([
  "observed",
  "empty",
  "other-request",
  "unknown",
]);

/** Classify a complete, already validated fixture page for one exact binding.
 * A contradiction or duplicate prevents a claim even if an exact row exists. */
export function classifyDemoFollowupQueue<Row extends { id: number }>(
  rows: readonly Row[],
  compare: (row: Row) => "exact" | "other" | "conflict",
): z.infer<typeof demoFollowupQueueState> {
  if (rows.length === 0) return "empty";
  const ids = new Set<number>();
  let exact = false;
  for (const row of rows) {
    if (ids.has(row.id)) return "unknown";
    ids.add(row.id);
    const relation = compare(row);
    if (relation === "conflict") return "unknown";
    if (relation === "exact") {
      if (exact) return "unknown";
      exact = true;
    }
  }
  return exact ? "observed" : "other-request";
}
