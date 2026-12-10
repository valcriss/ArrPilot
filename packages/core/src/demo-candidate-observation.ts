import { maxDemoSources } from "./demo-library.js";
import {
  projectDemoFilmCandidates,
  type DemoFilmCandidates,
} from "./demo-film-candidates.js";
import type { DemoFilmQuality } from "./demo-film-quality.js";

export const demoCandidateTtlMs = 15 * 60_000;
export const demoCandidateObservationStates = [
  "complete",
  "partial",
  "unavailable",
  "expired",
] as const;
export const demoCandidateSourceStates = [
  "observed",
  "unavailable",
  "expired",
] as const;
export const demoCandidateTimestampPattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;

type Source = { id: string; status: "available" | "unavailable" };
export type DemoCandidateObservation = {
  status: (typeof demoCandidateObservationStates)[number];
  capturedAt: string;
  checkedAt: string;
  sources: {
    id: string;
    status: (typeof demoCandidateSourceStates)[number];
    count: number | null;
  }[];
};
export type DemoCandidateFixture = {
  sourceIds: readonly string[];
  capturedAt: string;
  checkedAt: string;
  candidatesFor: (source: string, id: number) => unknown;
};
type Timing = Pick<DemoCandidateFixture, "capturedAt" | "checkedAt">;

function validTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !demoCandidateTimestampPattern.test(value))
    return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value;
}

function expiry(capturedAt: string, checkedAt: string) {
  return Date.parse(checkedAt) - Date.parse(capturedAt) >= demoCandidateTtlMs;
}

function observe(
  scoped: readonly Source[],
  timing: Timing,
  groups: readonly DemoFilmCandidates[],
): DemoCandidateObservation {
  const { capturedAt, checkedAt } = timing;
  const expired = expiry(capturedAt, checkedAt);
  const sources: DemoCandidateObservation["sources"] = scoped.map(
    ({ id, status }) => {
      if (status === "unavailable")
        return { id, status: "unavailable", count: null };
      if (expired) return { id, status: "expired", count: null };
      const count = groups.reduce(
        (sum, group) =>
          group.source === id ? sum + group.candidates.length : sum,
        0,
      );
      return { id, status: "observed", count };
    },
  );
  const observed = sources.filter(({ status }) => status === "observed").length;
  return {
    status: expired
      ? "expired"
      : observed === 0
        ? "unavailable"
        : observed === sources.length
          ? "complete"
          : "partial",
    capturedAt,
    checkedAt,
    sources,
  };
}

export function projectDemoCandidateObservation(
  sources: readonly Source[],
  quality: readonly DemoFilmQuality[],
  fixture: DemoCandidateFixture,
) {
  const scoped = sources.filter(({ id }) => fixture.sourceIds.includes(id));
  if (
    scoped.length === 0 ||
    !validTimestamp(fixture.capturedAt) ||
    !validTimestamp(fixture.checkedAt) ||
    fixture.checkedAt < fixture.capturedAt
  )
    return {};
  const allowed = new Set(
    scoped.filter(({ status }) => status === "available").map(({ id }) => id),
  );
  const candidateComparisons = expiry(fixture.capturedAt, fixture.checkedAt)
    ? []
    : projectDemoFilmCandidates(
        quality.filter(({ source }) => allowed.has(source)),
        fixture.candidatesFor,
      );
  return {
    candidateComparisons,
    candidateObservation: observe(scoped, fixture, candidateComparisons),
  };
}

export function readDemoCandidateObservation(
  input: unknown,
  sources: readonly Source[],
  groups: readonly DemoFilmCandidates[],
): DemoCandidateObservation | null {
  if (typeof input !== "object" || input === null) return null;
  const {
    status,
    capturedAt,
    checkedAt,
    sources: reported,
  } = input as Record<string, unknown>;
  if (
    !validTimestamp(capturedAt) ||
    !validTimestamp(checkedAt) ||
    checkedAt < capturedAt ||
    !Array.isArray(reported) ||
    reported.length < 1 ||
    reported.length > maxDemoSources
  )
    return null;
  const allowed = new Map(sources.map((source) => [source.id, source]));
  const scoped: Source[] = [];
  for (const row of reported) {
    if (typeof row !== "object" || row === null || typeof row.id !== "string")
      return null;
    const source = allowed.get(row.id);
    if (!source) return null;
    allowed.delete(source.id);
    scoped.push(source);
  }
  const expected = observe(scoped, { capturedAt, checkedAt }, groups);
  const observedIds = new Set(
    expected.sources
      .filter(({ status }) => status === "observed")
      .map(({ id }) => id),
  );
  if (
    groups.some(({ source }) => !observedIds.has(source)) ||
    status !== expected.status ||
    expected.sources.some(
      (row, i) =>
        row.status !== reported[i].status || row.count !== reported[i].count,
    )
  )
    return null;
  return expected;
}
