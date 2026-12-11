import {
  readDemoSeriesSeasons,
  type DemoSeriesSeasons,
} from "./demo-series-seasons.js";

export const maxDemoSeasonChoice = 20;
export const demoSeasonScopeStates = [
  "resolved",
  "unavailable",
  "no-known-seasons",
  "unknown-season",
  "not-enough-seasons",
] as const;
export type DemoSeasonChoice =
  | { mode: "all"; includeSpecials?: boolean | undefined }
  | { mode: "latest"; count: number; includeSpecials?: boolean | undefined }
  | { mode: "exact"; numbers: readonly number[] };
type State = (typeof demoSeasonScopeStates)[number];
export type DemoSeasonScope = {
  state: State;
  numbers: number[] | null;
};

export function readExactDemoSeasonNumbers(raw: string): number[] | null {
  if (!raw.trim() || raw.length > 200) return null;
  const cells = raw.split(",").map((part) => part.trim());
  if (
    cells.length > maxDemoSeasonChoice ||
    cells.some((part) => !/^(?:0|[1-9][0-9]{0,3})$/.test(part))
  )
    return null;
  const numbers = cells.map(Number);
  return new Set(numbers).size === numbers.length ? numbers : null;
}

/** Only preview a complete selection from evidence for this exact copy.
 * Latest N counts regular seasons; S00 may be included explicitly, never as one of N. */
export function previewDemoSeasonScope(
  snapshot: DemoSeriesSeasons,
  choice: DemoSeasonChoice,
): DemoSeasonScope {
  if (snapshot.seasons === null) return { state: "unavailable", numbers: null };
  const known = snapshot.seasons;
  if (known.length === 0) return { state: "no-known-seasons", numbers: null };
  if (choice.mode === "exact") {
    const requested = readExactDemoSeasonNumbers(choice.numbers.join(","));
    if (requested === null || requested.some((n) => !known.includes(n)))
      return { state: "unknown-season", numbers: null };
    return { state: "resolved", numbers: requested.sort((a, b) => a - b) };
  }
  if (choice.includeSpecials && !known.includes(0))
    return { state: "unknown-season", numbers: null };
  const regular = known.filter((n) => n !== 0);
  if (
    choice.mode === "latest" &&
    (!Number.isInteger(choice.count) ||
      choice.count < 1 ||
      choice.count > maxDemoSeasonChoice ||
      choice.count > regular.length)
  )
    return { state: "not-enough-seasons", numbers: null };
  const selected =
    choice.mode === "all" ? regular : regular.slice(-choice.count);
  if (choice.includeSpecials) selected.unshift(0);
  return selected.length === 0
    ? { state: "no-known-seasons", numbers: null }
    : { state: "resolved", numbers: selected };
}

/** Validate the server preview against the observation that accompanied it. */
export function readDemoSeasonScope(value: unknown, choice: DemoSeasonChoice) {
  const snapshot = readDemoSeriesSeasons(value);
  if (
    snapshot === null ||
    typeof value !== "object" ||
    value === null ||
    !("preview" in value) ||
    typeof value.preview !== "object" ||
    value.preview === null ||
    !("state" in value.preview) ||
    !("numbers" in value.preview)
  )
    return null;
  const expected = previewDemoSeasonScope(snapshot, choice);
  const actual = value.preview.numbers;
  if (value.preview.state !== expected.state) return null;
  if (expected.numbers === null)
    return actual === null ? { snapshot, preview: expected } : null;
  if (
    !Array.isArray(actual) ||
    actual.length !== expected.numbers.length ||
    expected.numbers.some((n, i) => n !== actual[i])
  )
    return null;
  return { snapshot, preview: expected };
}
