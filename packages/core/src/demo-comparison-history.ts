import { isDemoBroadcastInstant } from "./demo-calendar-time.js";
import { demoSourceIdPattern, maxDemoSources } from "./demo-library.js";

export const demoComparisonHistoryLimit = 5;

type Counts = { changes: number; files: number };
export type DemoComparison = {
  generation: number;
  checkedAt: string;
  sources: { id: string; counts: Counts | null }[];
};

const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);
const integer = (x: unknown): x is number =>
  typeof x === "number" && Number.isSafeInteger(x) && x >= 0;

export function readDemoComparisonHistory(
  input: unknown,
): DemoComparison[] | null {
  if (!Array.isArray(input) || input.length > demoComparisonHistoryLimit)
    return null;
  const history: DemoComparison[] = [];
  let previous = Infinity;
  for (const raw of input as unknown[]) {
    if (!isRecord(raw)) return null;
    const { generation, checkedAt, sources } = raw;
    if (
      !integer(generation) ||
      generation === 0 ||
      generation >= previous ||
      !isDemoBroadcastInstant(checkedAt) ||
      !Array.isArray(sources) ||
      sources.length === 0 ||
      sources.length > maxDemoSources
    )
      return null;
    const rows: DemoComparison["sources"] = [];
    const ids = new Set<string>();
    for (const row of sources as unknown[]) {
      if (!isRecord(row)) return null;
      const { id, counts } = row;
      if (
        typeof id !== "string" ||
        !demoSourceIdPattern.test(id) ||
        ids.has(id)
      )
        return null;
      ids.add(id);
      if (counts === null) rows.push({ id, counts });
      else if (
        isRecord(counts) &&
        integer(counts.changes) &&
        integer(counts.files)
      ) {
        rows.push({
          id,
          counts: { changes: counts.changes, files: counts.files },
        });
      } else return null;
    }
    history.push({ generation, checkedAt, sources: rows });
    previous = generation;
  }
  return history;
}
