import { expect, test } from "vitest";
import {
  projectPrivateMediaEvidence,
  privateMediaEvidenceInput,
} from "./private-arr-media-evidence.js";
test("file state is a declaration of the exact native resource, never inferred", () => {
  expect(
    projectPrivateMediaEvidence("Radarr", 8, {
      id: 7,
      title: "Same",
      hasFile: true,
    }),
  ).toBeNull();
  expect(
    projectPrivateMediaEvidence("Radarr", 8, {
      id: 8,
      title: "Film",
      hasFile: false,
    }),
  ).toMatchObject({ fileState: "none", episodeFileCount: null });
  expect(
    projectPrivateMediaEvidence("Radarr", 8, {
      id: 8,
      title: "Film",
      hasFile: "true",
    }),
  ).toMatchObject({ fileState: "unknown" });
  expect(
    projectPrivateMediaEvidence("Sonarr", 8, {
      id: 8,
      title: "Series",
      hasFile: true,
    }),
  ).toMatchObject({ fileState: "unknown", episodeFileCount: null });
  expect(
    projectPrivateMediaEvidence("Sonarr", 8, {
      id: 8,
      title: "Series",
      statistics: { episodeFileCount: 0 },
    }),
  ).toMatchObject({ fileState: "none", episodeFileCount: 0 });
  expect(
    projectPrivateMediaEvidence("Sonarr", 8, {
      id: 8,
      title: "Series",
      statistics: { episodeFileCount: 3 },
      path: "/private",
    }),
  ).toMatchObject({ fileState: "reported", episodeFileCount: 3 });
});
test("rejects arbitrary paths, unsafe IDs and pages", () => {
  const base = {
    source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
    kind: "radarr",
    nativeId: 8,
  };
  expect(privateMediaEvidenceInput.safeParse(base).success).toBe(true);
  for (const other of [
    { nativeId: -1 },
    { nativeId: 2147483648 },
    { queuePage: 101 },
    { historyPage: 0 },
    { path: "/api/v3/movie" },
  ])
    expect(
      privateMediaEvidenceInput.safeParse({ ...base, ...other }).success,
    ).toBe(false);
});
