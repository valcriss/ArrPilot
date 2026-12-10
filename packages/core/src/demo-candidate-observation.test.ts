import { describe, expect, it, vi } from "vitest";
import {
  projectDemoCandidateObservation,
  readDemoCandidateObservation,
  type DemoCandidateFixture,
} from "./demo-candidate-observation.js";
import type { DemoFilmQuality } from "./demo-film-quality.js";

const sources = [
  { id: "radarr-main", status: "available" },
  { id: "radarr-west", status: "unavailable" },
  { id: "radarr-other", status: "available" },
] as const;
const present = (source: string): DemoFilmQuality => ({
  source,
  film: { id: 38, title: "Test", year: 2026, hasFile: true, monitored: true },
  target: 1080,
  observed: 1080,
  state: "meets-target",
});
const quality = sources.map(({ id }) => present(id));
const candidate = {
  id: "candidate-1",
  resolution: 2160,
  customFormatScore: -40,
  decision: "rejected",
  reasons: ["minimum-score"],
};
const fixture: DemoCandidateFixture = {
  sourceIds: ["radarr-main", "radarr-west"],
  capturedAt: "2026-12-09T12:00:00.000Z",
  checkedAt: "2026-12-09T12:14:59.999Z",
  candidatesFor: () => [candidate],
};

describe("synthetic candidate observation", () => {
  it("counts only visible, available and supported sources", () => {
    const candidatesFor = vi.fn(fixture.candidatesFor);
    const result = projectDemoCandidateObservation(sources, quality, {
      ...fixture,
      candidatesFor,
    });
    expect(candidatesFor).toHaveBeenCalledExactlyOnceWith("radarr-main", 38);
    expect(result.candidateObservation).toMatchObject({
      status: "partial",
      sources: [
        { id: "radarr-main", status: "observed", count: 1 },
        { id: "radarr-west", status: "unavailable", count: null },
      ],
    });
    expect(result.candidateComparisons).toHaveLength(1);
    expect(
      readDemoCandidateObservation(
        result.candidateObservation,
        sources,
        result.candidateComparisons ?? [],
      ),
    ).toEqual(result.candidateObservation);
  });

  it("distinguishes an empty observation from all sources unavailable", () => {
    const empty = projectDemoCandidateObservation([sources[0]], [], fixture);
    expect(empty.candidateObservation).toMatchObject({
      status: "complete",
      sources: [{ id: "radarr-main", status: "observed", count: 0 }],
    });
    expect(
      projectDemoCandidateObservation([sources[1]], [], fixture)
        .candidateObservation,
    ).toMatchObject({
      status: "unavailable",
      sources: [{ id: "radarr-west", status: "unavailable", count: null }],
    });
    expect(
      projectDemoCandidateObservation([sources[2]], quality, fixture),
    ).toEqual({});
  });

  it("removes all fixture candidates at the exact expiry without a lookup", () => {
    const candidatesFor = vi.fn(fixture.candidatesFor);
    const result = projectDemoCandidateObservation(sources, quality, {
      ...fixture,
      candidatesFor,
      checkedAt: "2026-12-09T12:15:00.000Z",
    });
    expect(candidatesFor).not.toHaveBeenCalled();
    expect(result.candidateComparisons).toEqual([]);
    expect(result.candidateObservation).toMatchObject({
      status: "expired",
      sources: [
        { id: "radarr-main", status: "expired", count: null },
        { id: "radarr-west", status: "unavailable", count: null },
      ],
    });
    const good =
      projectDemoCandidateObservation(sources, quality, fixture)
        .candidateComparisons ?? [];
    expect(
      readDemoCandidateObservation(result.candidateObservation, sources, good),
    ).toBeNull();
  });

  it("rejects contradictory timestamps, counts, states and duplicate or hidden sources", () => {
    const result = projectDemoCandidateObservation(sources, quality, fixture);
    const observation = result.candidateObservation;
    expect(observation).toBeDefined();
    const groups = result.candidateComparisons ?? [];
    const row = observation?.sources[0];
    for (const invalid of [
      null,
      { ...observation, capturedAt: "2026-02-31T12:00:00.000Z" },
      { ...observation, checkedAt: "2026-12-09T11:59:59.999Z" },
      { ...observation, status: "complete" },
      { ...observation, sources: [] },
      { ...observation, sources: [row, row] },
      { ...observation, sources: [{ ...row, count: 0 }] },
      { ...observation, sources: [{ ...row, id: "radarr-hidden" }] },
    ]) {
      expect(readDemoCandidateObservation(invalid, sources, groups)).toBeNull();
    }
  });
});
