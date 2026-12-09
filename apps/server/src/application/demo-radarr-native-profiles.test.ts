import { expect, test } from "vitest";
import {
  linkDemoRadarrFormatPoints,
  projectDemoRadarrNativeProfiles,
} from "./demo-radarr-native-profiles.js";

const leaf = {
  quality: { id: 7, name: "BluRay-1080p" },
  allowed: true,
  items: [],
};
const group = {
  id: 1000,
  name: "HD group",
  quality: null,
  allowed: true,
  items: [leaf],
};
const raw = {
  id: 7,
  name: "Cinema",
  cutoff: 1000,
  upgradeAllowed: false,
  minFormatScore: -10,
  cutoffFormatScore: 60,
  items: [group],
  unneeded: "exclude me",
};

test("reads only native profile facts, distinguishing a grouped cutoff from a quality", () => {
  expect(projectDemoRadarrNativeProfiles([raw])?.get(7)).toMatchObject({
    id: 7,
    name: "Cinema",
    cutoff: 1000,
    cutoffName: "HD group",
    upgradeAllowed: false,
    minFormatScore: -10,
    cutoffFormatScore: 60,
  });
  expect(
    projectDemoRadarrNativeProfiles([
      { ...raw, cutoff: 7, items: [leaf] },
    ])?.get(7)?.cutoffName,
  ).toBe("BluRay-1080p");
  for (const items of [
    [group, group],
    [leaf],
    [{ ...group, name: " " }],
    [{ ...group, name: "a\u0000b" }],
  ]) {
    expect(
      projectDemoRadarrNativeProfiles([{ ...raw, items }])?.get(7)?.cutoffName,
    ).toBeNull();
  }
  expect(projectDemoRadarrNativeProfiles([])?.size).toBe(0);
});

test("rejects malformed, oversized and duplicate profile observations", () => {
  for (const value of [
    null,
    [null],
    Array(33).fill(raw),
    [raw, raw],
    [{ ...raw, id: -1 }],
    [{ ...raw, cutoff: "1000" }],
    [{ ...raw, name: "\u202E" }],
    [{ ...raw, cutoffFormatScore: Infinity }],
    [{ ...raw, upgradeAllowed: "false" }],
    [{ ...raw, items: null }],
    [{ ...raw, items: [null] }],
    [{ ...raw, items: Array(81).fill(group) }],
    [{ ...raw, items: [{ ...group, items: Array(81).fill(leaf) }] }],
  ])
    expect(projectDemoRadarrNativeProfiles(value)).toBeNull();
});

test("links signed points by same-profile ID and agreeing names, not inferred defaults", () => {
  const formatItems = [
    { format: 14, name: "Negative", score: -5 },
    { format: 19, name: "Zero", score: 0 },
    { format: 29, name: "Other", score: 4 },
    { format: 88, name: "Private", score: 42 },
  ];
  const matched = [
    { id: 14, name: "Negative" },
    { id: 19, name: "Zero" },
    { id: 29, name: "Different" },
    { id: 44, name: "Negative" },
  ];
  const loaded = projectDemoRadarrNativeProfiles([
    { ...raw, formatItems },
  ])?.get(7);
  expect(linkDemoRadarrFormatPoints(matched, loaded?.formatPoints)).toEqual([
    { ...matched[0], configuredPoints: -5 },
    { ...matched[1], configuredPoints: 0 },
    { ...matched[2], configuredPoints: null },
    { ...matched[3], configuredPoints: null },
  ]);
  expect(
    linkDemoRadarrFormatPoints(undefined, loaded?.formatPoints),
  ).toBeNull();
  expect(linkDemoRadarrFormatPoints([], loaded?.formatPoints)).toEqual([]);
  expect(linkDemoRadarrFormatPoints(matched, undefined)).toEqual(
    matched.map((x) => ({ ...x, configuredPoints: null })),
  );
  for (const invalid of [
    undefined,
    [],
    [null],
    [...formatItems, formatItems[0]],
    [{ format: 14, name: "Negative", score: Infinity }],
    [{ format: 0, name: "Negative", score: 0 }],
    [{ format: 14, name: " ", score: 0 }],
    Array(129).fill(formatItems[0]),
  ]) {
    const profile = projectDemoRadarrNativeProfiles([
      { ...raw, formatItems: invalid },
    ])?.get(7);
    expect(profile?.minFormatScore).toBe(-10);
    expect(profile?.ranks).toHaveLength(1);
    expect(linkDemoRadarrFormatPoints(matched, profile?.formatPoints)).toEqual(
      matched.map((x) => ({ ...x, configuredPoints: null })),
    );
  }
});
