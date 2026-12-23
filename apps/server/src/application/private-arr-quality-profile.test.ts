import { expect, test } from "vitest";
import {
  privateQualityProfileInput,
  privateQualityProfileOutput,
  projectPrivateQualityProfiles,
  matchesPrivateQualityProfile,
} from "./private-arr-quality-profile.js";
const source = "arr-abcdefab-1234-1234-1234-123456789abc";
const req = { source, profileId: 7 };
const leaf = (id: number, name: string, allowed: boolean) => ({
  id: 0,
  name: null,
  quality: { id, name },
  allowed,
  items: [],
});
const profile = {
  id: 7,
  name: "Example profile",
  cutoff: 1001,
  upgradeAllowed: true,
  items: [
    leaf(0, "Unknown", false),
    {
      id: 1001,
      name: "1080p group",
      allowed: true,
      quality: null,
      items: [leaf(3, "HDTV-1080p", true), leaf(7, "Bluray-1080p", false)],
    },
  ],
  minFormatScore: -10,
  cutoffFormatScore: 500,
  minUpgradeFormatScore: 3,
  formatItems: [{ id: 0, format: 12, name: "Example format", score: -5 }],
  secret: "private token",
};
test("native profile list and detail preserve vendor group order, allowed flags and signed format points", () => {
  for (const kind of ["Sonarr", "Radarr"] as const) {
    const list = projectPrivateQualityProfiles(kind, { source }, [profile]);
    expect(list).toMatchObject({
      state: "observed",
      profiles: [
        {
          id: 7,
          name: "Example profile",
          upgradeAllowed: true,
          cutoffId: 1001,
        },
      ],
      selected: { state: "not-requested" },
      compliance: "not-evaluated",
    });
    const detail = projectPrivateQualityProfiles(kind, req, [profile]);
    expect(detail).toMatchObject({
      state: "observed",
      selected: {
        state: "observed",
        profile: {
          cutoff: {
            kind: "group",
            id: 1001,
            name: "1080p group",
            allowed: true,
          },
          orderedItems: [
            { kind: "quality", quality: { id: 0, allowed: false } },
            {
              kind: "group",
              qualities: [
                { id: 3, allowed: true },
                { id: 7, allowed: false },
              ],
            },
          ],
          minFormatScore: -10,
          cutoffFormatScore: 500,
          minUpgradeFormatScore: 3,
          formatScores: [{ id: 12, name: "Example format", score: -5 }],
        },
      },
    });
    expect(JSON.stringify(detail)).not.toContain("private token");
    expect(matchesPrivateQualityProfile(detail, req)).toBe(true);
    expect(matchesPrivateQualityProfile(detail, { source, profileId: 8 })).toBe(
      false,
    );
    expect(
      projectPrivateQualityProfiles(kind, { source, profileId: 8 }, [profile]),
    ).toMatchObject({
      state: "observed",
      selected: { state: "not-observed", profileId: 8 },
    });
  }
});
test("absence or conflicting detail never becomes a compliance or rank claim", () => {
  expect(
    projectPrivateQualityProfiles("Sonarr", req, [profile, profile]),
  ).toEqual({ state: "unavailable" });
  expect(
    projectPrivateQualityProfiles("Sonarr", req, [
      { ...profile, items: [leaf(3, "HD", true), leaf(3, "repeat", true)] },
    ]),
  ).toMatchObject({
    state: "observed",
    selected: { state: "detail-unavailable", profileId: 7 },
  });
  expect(
    projectPrivateQualityProfiles("Sonarr", req, [{ ...profile, cutoff: 7 }]),
  ).toMatchObject({
    state: "observed",
    selected: {
      state: "observed",
      profile: { cutoff: { kind: "unknown", id: 7 } },
    },
  });
  expect(
    projectPrivateQualityProfiles("Sonarr", req, [
      {
        ...profile,
        formatItems: [
          { format: 12, name: "A", score: 1 },
          { format: 12, name: "B", score: 2 },
        ],
      },
    ]),
  ).toMatchObject({
    state: "observed",
    selected: { state: "observed", profile: { formatScores: null } },
  });
  expect(
    privateQualityProfileInput.safeParse({
      source,
      profileId: 7,
      path: "/qualityprofile/7",
    }).success,
  ).toBe(false);
  const result = projectPrivateQualityProfiles("Radarr", req, [profile]);
  expect(
    privateQualityProfileOutput.safeParse({ ...result, compliance: "achieved" })
      .success,
  ).toBe(false);
});

test("native profile names with a slash are valid descriptions, not paths", () => {
  const value = projectPrivateQualityProfiles("Sonarr", req, [
    { ...profile, name: "HD - 720p/1080p" },
  ]);
  expect(value).toMatchObject({
    state: "observed",
    selected: { state: "observed", profile: { name: "HD - 720p/1080p" } },
  });
  expect(
    projectPrivateQualityProfiles("Sonarr", req, [
      { ...profile, name: "/private/location" },
    ]),
  ).toEqual({ state: "unavailable" });
});
