import { describe, expect, it, vi } from "vitest";
import {
  projectDemoEpisodeCandidateScopes,
  readDemoEpisodeCandidateScopes,
} from "./demo-episode-candidate-scopes.js";
import type { DemoMissingEpisode } from "./demo-missing-episodes.js";

const target: DemoMissingEpisode = {
  source: "sonarr-main",
  series: { id: 23, title: "Test", year: 2020, monitored: true },
  genres: null,
  season: 1,
  episode: 2,
  monitored: true,
  inProgress: false,
  airedOn: "2026-12-09",
  state: "eligible",
};
const release = {
  id: "candidate-1",
  fullSeason: false,
  seasonNumber: 1,
  episodeNumbers: [2],
};
const projected = (
  candidates: unknown,
  rows: DemoMissingEpisode[] = [target],
) => projectDemoEpisodeCandidateScopes(rows, () => candidates);

describe("Sonarr fixture scope", () => {
  it("distinguishes an exact declared episode, multiple episodes, and a season pack", () => {
    const groups = projected([
      { ...release, path: "/fixture/private-episode-scope" },
      { ...release, id: "candidate-2", episodeNumbers: [2, 3] },
      { ...release, id: "candidate-3", fullSeason: true },
      { ...release, id: "candidate-4", fullSeason: true, episodeNumbers: [] },
    ]);
    expect(groups).toEqual([
      {
        source: "sonarr-main",
        seriesId: 23,
        season: 1,
        episode: 2,
        provenance: "synthetic-sonarr-release",
        candidates: [
          { ...release, kind: "single", match: "exact" },
          {
            ...release,
            id: "candidate-2",
            episodeNumbers: [2, 3],
            kind: "multi",
            match: "broader",
          },
          {
            ...release,
            id: "candidate-3",
            fullSeason: true,
            kind: "season-pack",
            match: "broader",
          },
          {
            ...release,
            id: "candidate-4",
            fullSeason: true,
            episodeNumbers: [],
            kind: "season-pack",
            match: "unconfirmed",
          },
        ],
      },
    ]);
    expect(readDemoEpisodeCandidateScopes(groups, [target])).toEqual(groups);
  });

  it("does not infer absence, season, or correspondence from incomplete or ambiguous evidence", () => {
    for (const candidate of [
      { ...release, episodeNumbers: [1, 3] },
      { ...release, seasonNumber: 2 },
      { ...release, fullSeason: undefined },
      { ...release, episodeNumbers: [2, 2] },
      { ...release, episodeNumbers: [0] },
      { ...release, seasonNumber: 0 },
      { ...release, episodeNumbers: "2" },
    ]) {
      expect(projected([candidate])[0]?.candidates[0]?.match).toBe(
        "unconfirmed",
      );
    }
  });

  it("does not read out-of-scope targets, or accept altered wire decisions or groups", () => {
    const fixture = vi.fn(() => [release]);
    expect(projectDemoEpisodeCandidateScopes([], fixture)).toEqual([]);
    expect(
      projectDemoEpisodeCandidateScopes([{ ...target, season: 0 }], fixture),
    ).toEqual([]);
    expect(fixture).not.toHaveBeenCalled();
    const [group] = projected([release]);
    expect(group).toBeDefined();
    for (const invalid of [
      [null],
      [group, group],
      [{ ...group, source: "sonarr-east" }],
      [{ ...group, episode: 3 }],
      [{ ...group, provenance: "indexer" }],
      [{ ...group, candidates: [] }],
      [
        {
          ...group,
          candidates: group?.candidates.map((row) => ({
            ...row,
            match: "broader",
          })),
        },
      ],
      [
        {
          ...group,
          candidates: group?.candidates.map((row) => ({
            ...row,
            episodeNumbers: [0],
          })),
        },
      ],
      [
        {
          ...group,
          candidates: group?.candidates.map((row) => ({
            ...row,
            fullSeason: undefined,
          })),
        },
      ],
    ]) {
      expect(readDemoEpisodeCandidateScopes(invalid, [target])).toBeNull();
    }
    expect(readDemoEpisodeCandidateScopes([group], [])).toBeNull();
    expect(projected([release, release])).toEqual([]);
  });
});
