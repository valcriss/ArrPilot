import type { DemoFilmQuality } from "./demo-film-quality.js";

type Source = { id: string; status: "available" | "unavailable" };
type Counts = { reached: number; below: number; unknown: number };
export type DemoFilmQualitySummary = {
  source: string;
  observations: {
    covered: number;
    resolution: Counts;
    nativeQuality: Counts & { notAllowed: number };
    scoreMinimum: Counts;
    scoreTarget: Counts;
  } | null;
};

const emptyCounts = (): Counts => ({ reached: 0, below: 0, unknown: 0 });

function add(counts: Counts, reached: boolean | null | undefined): void {
  if (reached === true) counts.reached++;
  else if (reached === false) counts.below++;
  else counts.unknown++;
}

/** One observation per present, targeted film copy from the authorized report.
 * A source whose catalogue is unavailable has no meaningful denominator. */
export function summarizeDemoFilmQuality(
  sources: readonly Source[],
  rows: readonly DemoFilmQuality[],
): DemoFilmQualitySummary[] {
  return sources.map(({ id, status }) => {
    if (status === "unavailable") return { source: id, observations: null };
    const resolution = emptyCounts();
    const nativeQuality = { ...emptyCounts(), notAllowed: 0 };
    const scoreMinimum = emptyCounts();
    const scoreTarget = emptyCounts();
    let covered = 0;
    for (const row of rows) {
      if (row.source !== id) continue;
      covered++;
      const native = row.nativeQuality?.state;
      add(
        resolution,
        row.state === "unknown" ? null : row.state === "meets-target",
      );
      if (native === "not-allowed") nativeQuality.notAllowed++;
      else
        add(
          nativeQuality,
          native === "meets-cutoff"
            ? true
            : native === "below-cutoff"
              ? false
              : null,
        );
      add(scoreMinimum, row.formatScore?.meetsMinimum);
      add(scoreTarget, row.formatScore?.meetsTarget);
    }
    return {
      source: id,
      observations: {
        covered,
        resolution,
        nativeQuality,
        scoreMinimum,
        scoreTarget,
      },
    };
  });
}

// Compare the redundant wire projection to the report it describes. Do not
// accept counters or sources that are not backed by the validated detail.
function equals(expected: unknown, candidate: unknown): boolean {
  if (expected === candidate) return true;
  if (
    typeof expected !== "object" ||
    expected === null ||
    typeof candidate !== "object" ||
    candidate === null
  )
    return false;
  const keys = Object.keys(expected);
  if (Object.keys(candidate).length !== keys.length) return false;
  return keys.every(
    (key) =>
      Object.hasOwn(candidate, key) &&
      equals(
        (expected as Record<string, unknown>)[key],
        (candidate as Record<string, unknown>)[key],
      ),
  );
}

export function readDemoFilmQualitySummary(
  value: unknown,
  sources: readonly Source[],
  rows: readonly DemoFilmQuality[],
): DemoFilmQualitySummary[] | null {
  const expected = summarizeDemoFilmQuality(sources, rows);
  return Array.isArray(value) &&
    value.length === expected.length &&
    expected.every((item, index) => equals(item, value[index]))
    ? expected
    : null;
}
