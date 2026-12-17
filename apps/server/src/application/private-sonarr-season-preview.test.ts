import { describe, expect, it } from "vitest";
import {
  previewPrivateSonarrSeasons,
  privateSonarrSeasonChoice,
} from "./private-sonarr-season-preview.js";

const coverage = [8, 0, 3, 5].map((seasonNumber) => ({
  seasonNumber,
  total: 3,
  reported: 1,
  noFileAired: 1,
  noFileFuture: 1,
  noFileDateUnknown: 0,
  unknown: 0,
}));

describe("private Sonarr observed-season preview", () => {
  it("chooses latest observed regular seasons across numbering gaps", () => {
    expect(
      previewPrivateSonarrSeasons(coverage, {
        mode: "latest",
        count: 2,
        includeSpecials: false,
      }),
    ).toEqual({ state: "observed", rows: [coverage[3], coverage[0]] });
  });

  it("adds specials separately without changing the regular count", () => {
    expect(
      previewPrivateSonarrSeasons(coverage, {
        mode: "latest",
        count: 1,
        includeSpecials: true,
      }),
    ).toEqual({ state: "observed", rows: [coverage[1], coverage[0]] });
  });

  it("defaults to regular seasons and permits explicitly selecting season 0", () => {
    expect(
      previewPrivateSonarrSeasons(
        coverage,
        privateSonarrSeasonChoice.parse({ mode: "all-observed" }),
      ),
    ).toEqual({
      state: "observed",
      rows: [coverage[2], coverage[3], coverage[0]],
    });
    expect(
      previewPrivateSonarrSeasons(coverage, { mode: "exact", seasons: [8, 0] }),
    ).toEqual({ state: "observed", rows: [coverage[1], coverage[0]] });
  });

  it("does not give a partial successful preview for an unobserved request", () => {
    expect(
      previewPrivateSonarrSeasons(coverage, {
        mode: "exact",
        seasons: [8, 7, 1],
      }),
    ).toEqual({ state: "not-observed", seasons: [1, 7] });
    expect(
      previewPrivateSonarrSeasons([], {
        mode: "all-observed",
        includeSpecials: false,
      }),
    ).toEqual({ state: "observed", rows: [] });
  });

  it("rejects duplicated and out-of-range choices", () => {
    for (const raw of [
      { mode: "exact", seasons: [0, 0] },
      { mode: "exact", seasons: [-1] },
      { mode: "latest", count: 0 },
      { mode: "latest", count: 21 },
      { mode: "all-observed", search: true },
    ])
      expect(privateSonarrSeasonChoice.safeParse(raw).success).toBe(false);
  });
});
