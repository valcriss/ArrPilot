import { expect, test } from "vitest";
import { projectDemoRadarrNativeProfiles } from "./demo-radarr-native-profiles.js";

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
