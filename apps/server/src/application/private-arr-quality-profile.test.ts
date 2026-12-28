import { expect, test } from "vitest";
import {
  privateQualityProfileInput,
  privateQualityProfileMcpInput,
  privateQualityProfileOutput,
  projectPrivateQualityProfiles,
  matchesPrivateQualityProfile,
  compareDeclaredQuality,
  attachPrivateQualityAssessment,
  projectPrivateQualityAssignment,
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

const file = {
  fileId: 71,
  sizeBytes: 1200,
  qualityId: 7,
  qualityName: "Example",
  qualitySource: null,
  reportedResolution: 1080 as const,
  customFormatScore: -5,
  customFormatNames: null,
  languageNames: null,
  mediaResolution: null,
};
const assigned = { kind: "film" as const, movieId: 8, tmdbId: 401 };
const movie = {
  id: 8,
  tmdbId: 401,
  monitored: false,
  qualityProfileId: 7,
  movieFileId: 71,
  hasFile: true,
};
test("declared file axes keep grouped quality, signed scores and configured/effective cutoffs separate", () => {
  const v = projectPrivateQualityProfiles("Radarr", req, [profile]);
  if (v.state !== "observed" || v.selected.state !== "observed")
    throw new Error("profile fixture not observed");
  expect(compareDeclaredQuality(v.selected.profile, file)).toEqual({
    qualityAllowed: "allowed",
    configuredQualityCutoff: "met",
    effectiveQualityCutoff: "met",
    minimumFormatScore: "met",
    configuredFormatTarget: "below",
    effectiveFormatTarget: "below",
  });
  const result = projectPrivateQualityProfiles("Radarr", req, [
    {
      ...profile,
      upgradeAllowed: false,
      items: [leaf(2, "SD", true), ...profile.items],
    },
  ]);
  if (result.state !== "observed" || result.selected.state !== "observed")
    throw new Error("profile fixture not observed");
  expect(
    compareDeclaredQuality(result.selected.profile, { ...file, qualityId: 2 }),
  ).toEqual({
    qualityAllowed: "allowed",
    configuredQualityCutoff: "below",
    effectiveQualityCutoff: "met",
    minimumFormatScore: "met",
    configuredFormatTarget: "below",
    effectiveFormatTarget: "met",
  });
  expect(
    compareDeclaredQuality(result.selected.profile, {
      ...file,
      qualityId: 999,
      customFormatScore: null,
    }),
  ).toEqual({
    qualityAllowed: "unknown",
    configuredQualityCutoff: "unknown",
    effectiveQualityCutoff: "unknown",
    minimumFormatScore: "unknown",
    configuredFormatTarget: "unknown",
    effectiveFormatTarget: "unknown",
  });
  expect(
    compareDeclaredQuality(v.selected.profile, {
      ...file,
      customFormatScore: -11,
    }),
  ).toMatchObject({ minimumFormatScore: "below" });
  const disallowed = projectPrivateQualityProfiles("Radarr", req, [
    {
      ...profile,
      items: [...profile.items, leaf(8, "Disallowed higher rank", false)],
    },
  ]);
  if (
    disallowed.state !== "observed" ||
    disallowed.selected.state !== "observed"
  )
    throw new Error("profile fixture not observed");
  expect(
    compareDeclaredQuality(disallowed.selected.profile, {
      ...file,
      qualityId: 8,
    }),
  ).toMatchObject({
    qualityAllowed: "not-allowed",
    configuredQualityCutoff: "met",
  });
  expect(compareDeclaredQuality(v.selected.profile, null)).toMatchObject({
    qualityAllowed: "unknown",
    minimumFormatScore: "unknown",
  });
});

test("assignment comes from native media identity, monitoring and stable file pointer, not caller profile", () => {
  const assignment = projectPrivateQualityAssignment("Radarr", assigned, movie);
  expect(assignment).toEqual({
    target: assigned,
    profileId: 7,
    monitored: false,
    pointer: { state: "present", fileId: 71 },
  });
  expect(
    projectPrivateQualityAssignment(
      "Radarr",
      { ...assigned, tmdbId: 402 },
      movie,
    ),
  ).toBeNull();
  expect(
    projectPrivateQualityAssignment("Radarr", assigned, {
      ...movie,
      qualityProfileId: 0,
    }),
  ).toBeNull();
  expect(
    projectPrivateQualityAssignment("Radarr", assigned, {
      ...movie,
      hasFile: false,
    }),
  ).toMatchObject({ pointer: { state: "ambiguous" } });
  const lookup = {
    kind: "episode" as const,
    seriesId: 8,
    episodeId: 91,
    seasonNumber: 1,
    episodeNumber: 1,
  };
  const series = { id: 8, monitored: false, qualityProfileId: 7 };
  const ep = {
    id: 91,
    seriesId: 8,
    seasonNumber: 1,
    episodeNumber: 1,
    monitored: true,
    hasFile: true,
    episodeFileId: 71,
  };
  expect(
    projectPrivateQualityAssignment("Sonarr", lookup, series, [ep]),
  ).toEqual({
    target: lookup,
    profileId: 7,
    monitored: false,
    pointer: { state: "present", fileId: 71 },
    targetFacts: {
      kind: "episode",
      seriesMonitored: false,
      episodeMonitored: true,
      airDateUtc: null,
      airDate: null,
    },
  });
  expect(
    projectPrivateQualityAssignment("Sonarr", lookup, series, [
      ep,
      { ...ep, id: 92, episodeNumber: 2 },
    ]),
  ).toMatchObject({ pointer: { state: "shared" } });
  expect(
    projectPrivateQualityAssignment("Sonarr", lookup, series, [
      ep,
      { ...ep, id: 92 },
    ]),
  ).toBeNull();
  expect(
    projectPrivateQualityAssignment(
      "Sonarr",
      { ...lookup, episodeId: 99 },
      series,
      [ep],
    ),
  ).toBeNull();
  expect(
    privateQualityProfileInput.safeParse({
      source,
      profileId: 7,
      target: assigned,
    }).success,
  ).toBe(false);
  expect(
    privateQualityProfileInput.safeParse({ source, target: assigned }).success,
  ).toBe(true);
});

test("review response binds source/target/profile and refuses altered axes", () => {
  const v = projectPrivateQualityProfiles("Radarr", req, [profile]);
  const assignment = projectPrivateQualityAssignment(
    "Radarr",
    assigned,
    movie,
  )!;
  const result = attachPrivateQualityAssessment(source, v, assignment, {
    state: "observed",
    file,
  });
  expect(result).toMatchObject({
    state: "observed",
    compliance: "declared-file-axes",
    assessment: {
      source,
      target: assigned,
      profileId: 7,
      monitored: false,
      file: { state: "observed" },
      diskEvidence: "not-checked",
      actionability: "not-established",
    },
  });
  expect(
    matchesPrivateQualityProfile(result, {
      source,
      target: { kind: "film", movieId: 8 },
    }),
  ).toBe(true);
  expect(
    matchesPrivateQualityProfile(result, {
      source,
      target: { kind: "film", movieId: 9 },
    }),
  ).toBe(false);
  expect(matchesPrivateQualityProfile(result, { source, profileId: 7 })).toBe(
    false,
  );
  expect(result.state).toBe("observed");
  if (result.state !== "observed" || !result.assessment)
    throw new Error("missing assessment");
  expect(
    privateQualityProfileOutput.safeParse({
      ...result,
      assessment: {
        ...result.assessment,
        axes: { ...result.assessment.axes, configuredFormatTarget: "met" },
      },
    }).success,
  ).toBe(false);
  expect(
    attachPrivateQualityAssessment(source, v, assignment, {
      state: "observed",
      file: { ...file, fileId: 72 },
    }),
  ).toEqual({ state: "unavailable" });
  expect(
    attachPrivateQualityAssessment(source, v, assignment, { state: "none" }),
  ).toEqual({ state: "unavailable" });
  const none = attachPrivateQualityAssessment(
    source,
    v,
    { ...assignment, pointer: { state: "none" } },
    { state: "none" },
  );
  expect(none).toMatchObject({
    assessment: {
      file: { state: "none" },
      axes: {
        qualityAllowed: "unknown",
        configuredQualityCutoff: "unknown",
        effectiveFormatTarget: "unknown",
      },
    },
  });
});

test("exact episode quality diagnosis explains non-monitoring, future air dates and profile limits without implicit search", async () => {
  const { projectPrivateQualityDiagnostics } =
    await import("./private-quality-diagnostics.js");
  const target = {
    kind: "episode" as const,
    seriesId: 8,
    episodeId: 91,
    seasonNumber: 1,
    episodeNumber: 1,
  };
  const series = { id: 8, monitored: false, qualityProfileId: 7 };
  const episode = {
    id: 91,
    seriesId: 8,
    seasonNumber: 1,
    episodeNumber: 1,
    monitored: false,
    hasFile: false,
    episodeFileId: 0,
    airDateUtc: "2099-01-03T00:00:00+00:00",
    airDate: "2099-01-03",
  };
  const assignment = projectPrivateQualityAssignment("Sonarr", target, series, [
    episode,
  ])!;
  const profiles = projectPrivateQualityProfiles("Sonarr", req, [profile]);
  const result = attachPrivateQualityAssessment(source, profiles, assignment, {
    state: "none",
  });
  const report = projectPrivateQualityDiagnostics({ source, target }, result)!;
  expect(report.target).toEqual(target);
  expect(report.diagnosis.findings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        code: "effective-monitoring-off",
        certainty: "derived",
      }),
      expect.objectContaining({
        code: "series-monitoring-off",
        certainty: "reported",
      }),
      expect.objectContaining({
        code: "episode-monitoring-off",
        certainty: "reported",
      }),
      expect.objectContaining({
        code: "future-air-instant",
        declaredDate: "2099-01-03T00:00:00.000Z",
      }),
      expect.objectContaining({
        code: "declared-file-missing",
        certainty: "reported",
      }),
    ]),
  );
  expect(report.diagnosis.limitations).toContain("no-search-download-or-write");
  expect(
    projectPrivateQualityDiagnostics(
      { source, target: { ...target, episodeId: 92 } },
      result,
    ),
  ).toBeNull();
  if (result.state !== "observed" || !result.assessment || !result.diagnosis)
    throw Error("missing diagnosis");
  expect(
    privateQualityProfileOutput.safeParse({
      ...result,
      assessment: {
        ...result.assessment,
        targetFacts: {
          ...assignment.targetFacts,
          seriesMonitored: true,
          episodeMonitored: true,
        },
      },
    }).success,
  ).toBe(false);
  expect(
    privateQualityProfileOutput.safeParse({
      ...result,
      diagnosis: {
        ...result.diagnosis,
        findings: result.diagnosis.findings.slice(1),
      },
    }).success,
  ).toBe(false);
});
test("quality diagnosis separates configured vs effective targets and format scores", async () => {
  const { projectPrivateQualityDiagnostics } =
    await import("./private-quality-diagnostics.js");
  const disabled = { ...profile, upgradeAllowed: false };
  const profiles = projectPrivateQualityProfiles("Radarr", req, [disabled]);
  const assignment = projectPrivateQualityAssignment("Radarr", assigned, {
    ...movie,
    digitalRelease: "2099-01-03T00:00:00Z",
  })!;
  const result = attachPrivateQualityAssessment(source, profiles, assignment, {
    state: "observed",
    file: { ...file, customFormatScore: -100 },
  });
  const report = projectPrivateQualityDiagnostics(
    { source, target: assigned },
    result,
  )!;
  expect(report.diagnosis.findings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "upgrades-disabled" }),
      expect.objectContaining({ code: "future-digital-day" }),
      expect.objectContaining({ code: "format-minimum-below" }),
      expect.objectContaining({ code: "format-target-effective-below" }),
    ]),
  );
  expect(report.diagnosis.limitations).toContain(
    "no-candidate-compatibility-or-upgrade-eligibility",
  );
});

test("only explicit MCP profile metadata accepts observation reuse, never target or Web input", () => {
  expect(
    privateQualityProfileInput.safeParse({ source, reuseObservation: true })
      .success,
  ).toBe(false);
  expect(
    privateQualityProfileMcpInput.safeParse({ source, reuseObservation: true })
      .success,
  ).toBe(true);
  expect(
    privateQualityProfileMcpInput.safeParse({
      source,
      profileId: 7,
      reuseObservation: true,
    }).success,
  ).toBe(true);
  expect(
    privateQualityProfileMcpInput.safeParse({
      source,
      target: { kind: "film", movieId: 1 },
      reuseObservation: true,
    }).success,
  ).toBe(false);
  expect(
    privateQualityProfileMcpInput.safeParse({ source, reuseObservation: false })
      .success,
  ).toBe(false);
  const fresh = projectPrivateQualityProfiles("Radarr", { source }, [profile]);
  if (fresh.state !== "observed") throw Error("Expected fictional profile");
  const observed = {
    ...fresh,
    observation: {
      observedAt: fresh.observedAt,
      reuse: "cached" as const,
      warning: "not-current-state-proof" as const,
    },
  };
  expect(
    matchesPrivateQualityProfile(observed, { source, reuseObservation: true }),
  ).toBe(true);
  expect(matchesPrivateQualityProfile(observed, { source })).toBe(false);
  expect(
    matchesPrivateQualityProfile(fresh, { source, reuseObservation: true }),
  ).toBe(false);
  expect(
    privateQualityProfileOutput.safeParse({
      ...observed,
      observation: {
        ...observed.observation,
        observedAt: "2026-01-01T00:00:00.000Z",
      },
    }).success,
  ).toBe(false);
});
