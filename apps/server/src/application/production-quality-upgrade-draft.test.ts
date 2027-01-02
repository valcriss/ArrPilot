import { expect, test, vi } from "vitest";
import type {
  ScheduledSearchDraft,
  ScheduledSearchDraftBinding,
  ProductionUpgradeDraftAuthority,
} from "@arrpilot/database";
import { createProductionQualityUpgradeDraftReview } from "./production-quality-upgrade-draft.js";
import {
  attachPrivateQualityAssessment,
  projectPrivateQualityProfiles,
} from "./private-arr-quality-profile.js";
const source = "arr-abcdefab-1234-1234-1234-123456789abc";
const target = { kind: "film" as const, movieId: 42, tmdbId: 123 };
const profile = {
  id: 7,
  name: "Example profile",
  cutoff: 3,
  upgradeAllowed: true,
  items: [
    {
      id: 0,
      name: null,
      quality: { id: 3, name: "HD" },
      allowed: true,
      items: [],
    },
  ],
  minFormatScore: 0,
  cutoffFormatScore: 10,
  minUpgradeFormatScore: 0,
  formatItems: [],
};
const req = { source, target, priority: 50, intervalDays: 1, cooldownDays: 1 };
function fixture() {
  const wall = Date.now();
  let time = 100,
    p = profile,
    hasFile = true,
    monitored = true;
  const bound: ScheduledSearchDraftBinding = {
    sourceId: source,
    kind: "radarr",
    activationId: "550e8400-e29b-41d4-a716-446655440000",
    writeEpoch: "550e8400-e29b-41d4-a716-446655440001",
    revision: "a".repeat(64),
  };
  let b: ScheduledSearchDraftBinding | null = bound;
  const observe = vi.fn(async () =>
    attachPrivateQualityAssessment(
      source,
      projectPrivateQualityProfiles(
        "Radarr",
        { source, profileId: 7 },
        [p],
        new Date(wall),
      ),
      {
        target,
        profileId: 7,
        monitored,
        pointer: hasFile ? { state: "present", fileId: 71 } : { state: "none" },
      },
      hasFile
        ? {
            state: "observed",
            file: {
              fileId: 71,
              sizeBytes: 1200,
              qualityId: 3,
              qualityName: "HD",
              qualitySource: null,
              reportedResolution: 1080,
              customFormatScore: 0,
              customFormatNames: null,
              languageNames: null,
              mediaResolution: null,
            },
          }
        : { state: "none" },
    ),
  );
  const ruleId = "550e8400-e29b-41d4-a716-446655440002";
  const draft: ScheduledSearchDraft = {
    id: ruleId,
    creatorId: "admin",
    status: "draft",
    version: 1,
    execution: "not-attempted",
    sourceId: source,
    createdAtMs: wall,
    activationId: bound.activationId,
    writeEpoch: bound.writeEpoch,
    mode: "upgrade",
    nextRunMs: wall + 86400000,
    intervalMs: 86400000,
    cooldownMs: 86400000,
    perRun: 1,
    perDay: 1,
    targets: [
      {
        target,
        key: "1".repeat(64),
        profileRevision: "a".repeat(64),
        priority: 50,
      },
    ],
  };
  const save = vi.fn(async () => draft);
  const review = createProductionQualityUpgradeDraftReview(
    {
      readProductionQualityUpgradeDraftBinding: async () => b,
      createProductionQualityUpgradeDraft: save,
      readProductionQualityUpgradeDraft: async () => draft,
      listProductionQualityUpgradeDrafts: async () => [
        { id: ruleId, createdAtMs: wall, visibility: "current" as const },
      ],
    },
    observe,
    async () => bound.revision,
    () => time,
    () => wall,
  );
  const principal = {
    actor: "admin",
    client: "fixture-client",
    consent: "fixture-grant",
  };
  const authority: ProductionUpgradeDraftAuthority = () => null; // only the mocked store accepts the internal type
  const pmt = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
  };
  return {
    review,
    principal,
    authority,
    pmt,
    save,
    observe,
    ruleId,
    setProfile: (x: typeof profile) => {
      p = x;
    },
    expire: () => {
      time += 120000;
    },
    setFile: (x: boolean) => {
      hasFile = x;
    },
    setMonitored: (x: boolean) => {
      monitored = x;
    },
    revoke: () => {
      b = null;
    },
  };
}
test("exact upgrade draft preview and explicit one-shot save; no native execution or implicit scheduling", async () => {
  const f = fixture(),
    { review, principal, authority, pmt } = f;
  const preview = await review.prepare(principal, req, pmt, authority);
  expect(preview).toMatchObject({
    state: "preview",
    effect: "save-disabled-draft-only",
    execution: "not-attempted",
    perRun: 1,
    perDay: 1,
    profileId: 7,
  });
  expect(f.save).not.toHaveBeenCalled();
  const confirm = {
    source,
    proof: preview!.proof,
    planDigest: preview!.planDigest,
    confirmedByUser: true,
  };
  expect(
    await review.save(
      { ...principal, consent: "other" },
      confirm,
      pmt,
      authority,
    ),
  ).toBeNull();
  expect(
    await review.save(
      principal,
      { ...confirm, confirmedByUser: false },
      pmt,
      authority,
    ),
  ).toBeNull();
  expect(
    await review.save(
      principal,
      { ...confirm, planDigest: "0".repeat(64) },
      pmt,
      authority,
    ),
  ).toBeNull();
  expect(f.save).not.toHaveBeenCalled();
  expect(await review.save(principal, confirm, pmt, authority)).toMatchObject({
    state: "saved",
    ruleId: f.ruleId,
    status: "draft",
    execution: "not-attempted",
  });
  expect(f.save).toHaveBeenCalledTimes(1);
  expect(await review.save(principal, confirm, pmt, authority)).toBeNull();
  expect(
    await review.list(principal, { source }, pmt, authority),
  ).toMatchObject({ state: "listed", rules: [{ id: f.ruleId }] });
  expect(
    await review.read(principal, { source, ruleId: f.ruleId }, pmt, authority),
  ).toMatchObject({ state: "draft", execution: "not-attempted" });
});
test("stale profile, expired preview, missing file, unmonitored item, source revocation and no upgrade refuse persistence", async () => {
  for (const stop of [
    "profile",
    "expire",
    "missing",
    "unmonitored",
    "revoke",
    "disabled",
  ]) {
    const f = fixture(),
      { review, principal, authority, pmt } = f;
    const prep = await review.prepare(principal, req, pmt, authority);
    expect(prep).not.toBeNull();
    if (stop === "profile") f.setProfile({ ...profile, cutoffFormatScore: 20 });
    if (stop === "expire") f.expire();
    if (stop === "missing") f.setFile(false);
    if (stop === "unmonitored") f.setMonitored(false);
    if (stop === "revoke") f.revoke();
    if (stop === "disabled")
      f.setProfile({ ...profile, upgradeAllowed: false });
    expect(
      await review.save(
        principal,
        {
          source,
          proof: prep!.proof,
          planDigest: prep!.planDigest,
          confirmedByUser: true,
        },
        pmt,
        authority,
      ),
    ).toBeNull();
    expect(f.save).not.toHaveBeenCalled();
  }
});
