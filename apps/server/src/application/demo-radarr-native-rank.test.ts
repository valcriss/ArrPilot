import { expect, test } from "vitest";
import {
  classifyDemoRadarrNativeQuality,
  projectDemoRadarrRank,
} from "./demo-radarr-native-rank.js";
import { projectDemoRadarrFile } from "./demo-radarr-movie-file.js";

const leaf = (id: number, allowed: boolean) => ({
  quality: { id },
  allowed,
  items: [],
});
const low = leaf(20, true);
const highButForbidden = leaf(2, false);
const group = {
  id: 1000,
  allowed: true,
  quality: null,
  items: [leaf(7, false), leaf(8, true)],
};
const profile = {
  id: 7,
  name: "Example",
  cutoff: 1000,
  cutoffName: null,
  upgradeAllowed: true,
  minFormatScore: 0,
  cutoffFormatScore: 60,
};

test("uses native order and group permission, independently from IDs, names or resolution", () => {
  const ranks = projectDemoRadarrRank([low, group, highButForbidden]);
  expect(ranks).toEqual([
    { allowed: true, qualityIds: [20] },
    { allowed: true, groupId: 1000, qualityIds: [7, 8] },
    { allowed: false, qualityIds: [2] },
  ]);
  expect(classifyDemoRadarrNativeQuality(profile, ranks, 20)).toBe(
    "below-cutoff",
  );
  expect(classifyDemoRadarrNativeQuality(profile, ranks, 7)).toBe(
    "meets-cutoff",
  );
  expect(classifyDemoRadarrNativeQuality(profile, ranks, 8)).toBe(
    "meets-cutoff",
  );
  expect(classifyDemoRadarrNativeQuality(profile, ranks, 2)).toBe(
    "not-allowed",
  );
  expect(
    classifyDemoRadarrNativeQuality(
      { ...profile, upgradeAllowed: false },
      ranks,
      20,
    ),
  ).toBe("meets-cutoff");
  for (const id of [undefined, -1, 0, 1000, 999])
    expect(classifyDemoRadarrNativeQuality(profile, ranks, id)).toBe("unknown");
  expect(classifyDemoRadarrNativeQuality(undefined, ranks, 7)).toBe("unknown");
  expect(classifyDemoRadarrNativeQuality(profile, null, 7)).toBe("unknown");
  expect(
    classifyDemoRadarrNativeQuality({ ...profile, cutoff: 2 }, ranks, 7),
  ).toBe("unknown");
  expect(
    classifyDemoRadarrNativeQuality({ ...profile, cutoff: 111 }, ranks, 7),
  ).toBe("unknown");
  expect(
    classifyDemoRadarrNativeQuality({ ...profile, cutoff: 8 }, ranks, 7),
  ).toBe("meets-cutoff");
});

test("rejects ambiguous or malformed ordering and can observe a native ID without a resolution", () => {
  for (const items of [
    [],
    [null],
    [low, low],
    [group, leaf(7, true)],
    [leaf(1000, true), group],
    [{ ...group, items: [group] }],
    [{ ...group, allowed: "true" }],
    [{ ...group, quality: { id: 31 } }],
    [{ ...group, id: -1 }],
    [leaf(-1, false)],
    [leaf(0.5, false)],
    Array(81).fill(group),
  ])
    expect(projectDemoRadarrRank(items)).toBeNull();
  const file = (id: unknown, resolution?: number) => ({
    id: 1,
    movieId: 31,
    quality: { quality: { id, resolution } },
  });
  expect(projectDemoRadarrFile(31, [file(7)])).toEqual({ qualityId: 7 });
  expect(projectDemoRadarrFile(31, [file(7, 1080)])).toEqual({
    qualityId: 7,
    resolution: 1080,
  });
  expect(projectDemoRadarrFile(31, [file(0, 2160)])).toEqual({
    resolution: 2160,
  });
  expect(projectDemoRadarrFile(31, [file("7", 480)])).toBeNull();
});
