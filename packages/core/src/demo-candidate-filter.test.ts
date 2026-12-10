import { describe, expect, it } from "vitest";
import {
  filterDemoFilmCandidates,
  isDemoCandidateFilter,
} from "./demo-candidate-filter.js";
import type { DemoFilmCandidates } from "./demo-film-candidates.js";

const groups: DemoFilmCandidates[] = [
  {
    source: "radarr-main",
    filmId: 38,
    provenance: "synthetic-release",
    candidates: [
      {
        id: "candidate-1",
        resolution: 2160,
        customFormatScore: 90,
        decision: "rejected",
        reasons: ["quality-profile"],
      },
      {
        id: "candidate-2",
        resolution: 1080,
        customFormatScore: -10,
        decision: "approved",
        reasons: [],
      },
      {
        id: "candidate-3",
        resolution: null,
        customFormatScore: null,
        decision: "temporarily-rejected",
        reasons: null,
      },
      {
        id: "candidate-4",
        resolution: 720,
        customFormatScore: 99,
        decision: "approved",
        reasons: null,
      },
    ],
  },
  {
    source: "radarr-west",
    filmId: 78,
    provenance: "synthetic-release",
    candidates: [
      {
        id: "candidate-1",
        resolution: null,
        customFormatScore: null,
        decision: "unknown",
        reasons: null,
      },
    ],
  },
];

describe("candidate presentation filters", () => {
  it("defaults to declared approvals and counts hidden results", () => {
    const view = filterDemoFilmCandidates(groups);
    expect(view.filter).toBe("compatible");
    expect(view.counts).toEqual({ compatible: 2, rejected: 2, unknown: 1 });
    expect(view.groups).toEqual([
      {
        ...groups[0],
        candidates: [groups[0]?.candidates[1], groups[0]?.candidates[3]],
      },
    ]);
  });

  it("keeps both rejection classes, reasons and native order", () => {
    expect(
      filterDemoFilmCandidates(groups, "rejected").groups[0]?.candidates,
    ).toEqual([groups[0]?.candidates[0], groups[0]?.candidates[2]]);
    expect(filterDemoFilmCandidates(groups, "all").groups).toEqual(groups);
    expect(filterDemoFilmCandidates(groups, "unknown").groups).toEqual([
      groups[1],
    ]);
  });

  it("limits both visible rows and counts to the selected source", () => {
    expect(filterDemoFilmCandidates(groups, "all", "radarr-west")).toEqual({
      filter: "all",
      counts: { compatible: 0, rejected: 0, unknown: 1 },
      groups: [groups[1]],
    });
    expect(filterDemoFilmCandidates(groups, "all", "radarr-unknown")).toEqual({
      filter: "all",
      counts: { compatible: 0, rejected: 0, unknown: 0 },
      groups: [],
    });
    expect(isDemoCandidateFilter("rejected")).toBe(true);
    expect(isDemoCandidateFilter("approved")).toBe(false);
  });
});
