import { expect, test } from "vitest";
import {
  attachPrivateQualityAssessment,
  projectPrivateQualityProfiles,
  type PrivateQualityAssignment,
} from "./private-arr-quality-profile.js";
import {
  preparePrivateQualityGoal,
  projectPrivateQualityGoalProgress,
} from "./private-quality-goal-projection.js";
const source = "arr-abcdefab-1234-1234-1234-123456789abc";
const other = "arr-abcdefab-1234-1234-1234-123456789abd";
const film = { kind: "film" as const, movieId: 8, tmdbId: 401 };
const episode = {
  kind: "episode" as const,
  seriesId: 9,
  episodeId: 10,
  seasonNumber: 1,
  episodeNumber: 2,
};
const selected = { source, target: film };
const second = { source: other, target: episode };
const now = Date.parse("2026-12-28T22:00:00Z");
const deadline = "2027-01-31";
const leaf = (id: number, allowed: boolean) => ({
  id: 0,
  name: null,
  quality: { id, name: `quality ${id}` },
  allowed,
  items: [],
});
const profile = {
  id: 7,
  name: "Private profile",
  cutoff: 3,
  upgradeAllowed: false,
  items: [leaf(2, true), leaf(3, true), leaf(5, false)],
  minFormatScore: -10,
  cutoffFormatScore: 100,
  minUpgradeFormatScore: 0,
  formatItems: [{ format: 1, name: "Format example", score: 3 }],
};
type FixtureProfile = Omit<
  typeof profile,
  "minFormatScore" | "cutoffFormatScore"
> & { minFormatScore: number | null; cutoffFormatScore: number | null };
const file = {
  fileId: 71,
  sizeBytes: 1200,
  qualityId: 3,
  qualityName: "Example",
  qualitySource: null,
  reportedResolution: 1080 as const,
  customFormatScore: 100,
  customFormatNames: null,
  languageNames: null,
  mediaResolution: null,
};
function evidence(
  entry: typeof selected | typeof second = selected,
  options: {
    profile?: FixtureProfile;
    at?: number;
    state?: "observed" | "none" | "shared" | "ambiguous" | "unavailable";
    qualityId?: number;
    score?: number | null;
    noProfile?: boolean;
  } = {},
) {
  const kind = entry.target.kind === "film" ? "Radarr" : "Sonarr";
  const p = options.profile ?? profile;
  const state = options.state ?? "observed";
  const native = projectPrivateQualityProfiles(
    kind,
    { source: entry.source, profileId: p.id },
    options.noProfile ? [] : [p],
    new Date(options.at ?? now),
  );
  const pointer =
    state === "observed" || state === "unavailable" || state === "ambiguous"
      ? { state: "present" as const, fileId: 71 }
      : { state };
  const assignment: PrivateQualityAssignment = {
    target: entry.target,
    profileId: p.id,
    monitored: false,
    pointer,
  };
  const observation =
    state === "observed"
      ? {
          state,
          file: {
            ...file,
            qualityId: options.qualityId ?? file.qualityId,
            customFormatScore:
              options.score === undefined
                ? file.customFormatScore
                : options.score,
          },
        }
      : { state };
  return attachPrivateQualityAssessment(
    entry.source,
    native,
    assignment,
    observation,
  );
}
const proposal = (
  criterion = "configured-quality-and-format-target",
  targets = [selected, second],
) => ({ criterion, targets, dueOn: deadline });
const fresh = now + 1000;
test("explicit selected film and episode goal tracks all targets; no profile revision or native identifier in progress", () => {
  const g = preparePrivateQualityGoal(
    proposal(),
    [evidence(), evidence(second)],
    now,
  );
  expect(g?.targets.map((x) => x.profileRevision)).toEqual([
    expect.stringMatching(/^[a-f0-9]{64}$/u),
    expect.stringMatching(/^[a-f0-9]{64}$/u),
  ]);
  const out = projectPrivateQualityGoalProgress(
    g,
    [evidence(selected, { at: fresh }), evidence(second, { at: fresh })],
    fresh,
  );
  expect(out).toEqual({
    state: "met",
    criterion: "configured-quality-and-format-target",
    total: 2,
    met: 2,
    notMet: 0,
    unknown: 0,
    profileChanged: 0,
    dueOn: deadline,
    basis: "exact-selected-targets-native-declarations",
    diskEvidence: "not-checked",
    actionability: "not-established",
  });
  expect(JSON.stringify(out)).not.toContain(source);
  expect(JSON.stringify(out)).not.toContain("Private profile");
  expect(JSON.stringify(out)).not.toContain(g?.targets[0]?.profileRevision);
});
test("configured quality is not effective floor, higher unauthorized rank, or unknown metadata", () => {
  const g = preparePrivateQualityGoal(
    proposal("configured-quality-cutoff", [selected]),
    [evidence()],
    now,
  );
  for (const opts of [{ qualityId: 2 }, { qualityId: 5 }, { score: -11 }]) {
    expect(
      projectPrivateQualityGoalProgress(
        g,
        [evidence(selected, { ...opts, at: fresh })],
        fresh,
      ),
    ).toMatchObject({ state: "not-met", met: 0, notMet: 1 });
  }
  for (const opts of [{ qualityId: 900 }, { score: null }]) {
    expect(
      projectPrivateQualityGoalProgress(
        g,
        [evidence(selected, { ...opts, at: fresh })],
        fresh,
      ),
    ).toMatchObject({ state: "indeterminate", unknown: 1, met: 0 });
  }
  expect(
    projectPrivateQualityGoalProgress(
      g,
      [evidence(selected, { score: 99, at: fresh })],
      fresh,
    ),
  ).toMatchObject({ state: "met" });
});
test("missing profile minimum or configured target stays unknown rather than implying compliance", () => {
  const p = { ...profile, minFormatScore: null };
  const g = preparePrivateQualityGoal(
    proposal("configured-quality-cutoff", [selected]),
    [evidence(selected, { profile: p })],
    now,
  );
  expect(
    projectPrivateQualityGoalProgress(
      g,
      [evidence(selected, { profile: p, at: fresh })],
      fresh,
    ),
  ).toMatchObject({ state: "indeterminate", unknown: 1 });
  expect(
    preparePrivateQualityGoal(
      proposal("configured-quality-and-format-target", [selected]),
      [
        evidence(selected, {
          profile: { ...profile, cutoffFormatScore: null },
        }),
      ],
      now,
    ),
  ).toBeNull();
});
test("format goal checks the configured score even when upgrades are disabled", () => {
  const g = preparePrivateQualityGoal(
    proposal("configured-quality-and-format-target", [selected]),
    [evidence()],
    now,
  );
  expect(
    projectPrivateQualityGoalProgress(
      g,
      [evidence(selected, { score: 99, at: fresh })],
      fresh,
    ),
  ).toMatchObject({ state: "not-met", notMet: 1 });
  expect(
    projectPrivateQualityGoalProgress(
      g,
      [evidence(selected, { score: null, at: fresh })],
      fresh,
    ),
  ).toMatchObject({ state: "indeterminate", unknown: 1 });
});
test("changed profile ID or projected definition is not a new successful observation", () => {
  const g = preparePrivateQualityGoal(
    proposal("configured-quality-cutoff", [selected]),
    [evidence()],
    now,
  );
  for (const p of [
    { ...profile, id: 8 },
    { ...profile, cutoff: 2 },
    { ...profile, cutoffFormatScore: 90 },
    { ...profile, upgradeAllowed: true },
    { ...profile, name: "Renamed profile" },
  ]) {
    expect(
      projectPrivateQualityGoalProgress(
        g,
        [evidence(selected, { profile: p, at: fresh })],
        fresh,
      ),
    ).toMatchObject({ state: "review-required", profileChanged: 1, met: 0 });
  }
  expect(
    projectPrivateQualityGoalProgress(
      g,
      [evidence(selected, { at: fresh, noProfile: true })],
      fresh,
    ),
  ).toMatchObject({ state: "indeterminate", unknown: 1 });
});
test("completion is native declaration only and is independent of monitoring or profile", () => {
  const g = preparePrivateQualityGoal(
    proposal("declared-file", [selected]),
    [evidence(selected, { noProfile: true })],
    now,
  );
  expect(g?.targets[0]?.profileRevision).toBeNull();
  expect(
    projectPrivateQualityGoalProgress(
      g,
      [evidence(selected, { noProfile: true, at: fresh })],
      fresh,
    ),
  ).toMatchObject({ state: "met", diskEvidence: "not-checked" });
  expect(
    projectPrivateQualityGoalProgress(
      g,
      [evidence(selected, { state: "none", at: fresh })],
      fresh,
    ),
  ).toMatchObject({ state: "not-met" });
  for (const state of ["shared", "ambiguous", "unavailable"] as const)
    expect(
      projectPrivateQualityGoalProgress(
        g,
        [evidence(selected, { state, at: fresh })],
        fresh,
      ),
    ).toMatchObject({ state: "indeterminate", unknown: 1 });
});
test("partial failure and revoked or mismatched observation never inflate denominator", () => {
  const g = preparePrivateQualityGoal(
    proposal("declared-file"),
    [evidence(), evidence(second)],
    now,
  );
  expect(
    projectPrivateQualityGoalProgress(
      g,
      [evidence(selected, { at: fresh }), { state: "unavailable" }],
      fresh,
    ),
  ).toMatchObject({ state: "indeterminate", total: 2, met: 1, unknown: 1 });
  expect(
    projectPrivateQualityGoalProgress(
      g,
      [evidence(second, { at: fresh }), evidence(selected, { at: fresh })],
      fresh,
    ),
  ).toMatchObject({ state: "indeterminate", total: 2, met: 0, unknown: 2 });
  expect(
    projectPrivateQualityGoalProgress(
      g,
      [
        evidence(selected, { state: "none", at: fresh }),
        { state: "unavailable" },
      ],
      fresh,
    ),
  ).toMatchObject({ state: "not-met", notMet: 1, unknown: 1 });
  expect(projectPrivateQualityGoalProgress(g, [evidence()], fresh)).toBeNull();
});
test("preparation rejects duplicate, overbound, foreign, stale, future or unrecognized scope", () => {
  for (const input of [
    { ...proposal(), targets: [selected, selected] },
    {
      ...proposal(),
      targets: Array.from({ length: 26 }, (_, i) => ({
        source,
        target: { ...film, movieId: i + 1 },
      })),
    },
    { ...proposal(), dueOn: "2027-02-31" },
    { ...proposal(), creatorId: "untrusted" },
  ])
    expect(
      preparePrivateQualityGoal(input, [evidence(), evidence(second)], now),
    ).toBeNull();
  for (const v of [
    evidence(second),
    evidence(selected, { at: now - 30_001 }),
    evidence(selected, { at: now + 1 }),
    { state: "unavailable" },
    evidence(selected, { noProfile: true }),
    evidence(selected, { profile: { ...profile, cutoff: 999 } }),
  ])
    expect(
      preparePrivateQualityGoal(
        proposal("configured-quality-cutoff", [selected]),
        [v],
        now,
      ),
    ).toBeNull();
});
test("freshness is not a past observation and input cannot supply a revision", () => {
  const g = preparePrivateQualityGoal(
    proposal("declared-file", [selected]),
    [evidence(selected, { at: now - 1000 })],
    now,
  );
  for (const at of [now - 1, fresh - 30_001, fresh + 1])
    expect(
      projectPrivateQualityGoalProgress(g, [evidence(selected, { at })], fresh),
    ).toMatchObject({ state: "indeterminate", unknown: 1 });
  expect(
    preparePrivateQualityGoal(
      {
        ...proposal("declared-file", [selected]),
        targets: [{ ...selected, profileRevision: "0".repeat(64) }],
      },
      [evidence()],
      now,
    ),
  ).toBeNull();
  expect(
    projectPrivateQualityGoalProgress(
      { ...g, targets: [{ ...selected, profileRevision: "0".repeat(64) }] },
      [evidence(selected, { at: fresh })],
      fresh,
    ),
  ).toBeNull();
  expect(
    projectPrivateQualityGoalProgress(g, [evidence()], now - 1),
  ).toBeNull();
});
