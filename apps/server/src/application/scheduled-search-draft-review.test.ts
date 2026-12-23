import { expect, test, vi } from "vitest";
import { createWebSessionToken } from "@arrpilot/security";
import type {
  ScheduledSearchDraft,
  ScheduledSearchDraftBinding,
} from "@arrpilot/database";
import {
  createScheduledSearchDraftReview,
  prepareScheduledDraftInput,
  saveScheduledDraftInput,
} from "./scheduled-search-draft-review.js";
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
const req = prepareScheduledDraftInput.parse({
  action: "scheduled-draft-prepare",
  draftId: source,
  mode: "missing",
  selection: [{ target, priority: 50 }],
  intervalDays: 1,
  perRun: 10,
  perDay: 50,
  cooldownDays: 1,
});
function fixture() {
  const binding: ScheduledSearchDraftBinding = {
    sourceId: source,
    kind: "radarr",
    activationId: "550e8400-e29b-41d4-a716-446655440000",
    writeEpoch: "550e8400-e29b-41d4-a716-446655440001",
    revision: "a".repeat(64),
  };
  let b: ScheduledSearchDraftBinding | null = binding,
    p = profile,
    now = 100,
    monitored = true,
    hasFile = false;
  const wall = Date.now();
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
    createdAtMs: wall,
    sourceId: source,
    activationId: binding.activationId,
    writeEpoch: binding.writeEpoch,
    mode: "missing",
    nextRunMs: wall + 86400000,
    intervalMs: 86400000,
    perRun: 10,
    perDay: 50,
    cooldownMs: 86400000,
    targets: [
      {
        target,
        key: "1".repeat(64),
        profileRevision: "a".repeat(64),
        priority: 50,
      },
    ],
    execution: "not-attempted",
  };
  const create = vi.fn(async () => draft),
    read = vi.fn(async () => draft),
    list = vi.fn(async () => [
      { id: ruleId, createdAtMs: wall, visibility: "current" as const },
    ]),
    cancel = vi.fn(async () => true);
  const pin = vi.fn(async () => binding.revision);
  const run = createScheduledSearchDraftReview(
    {
      readScheduledSearchDraftBinding: async () => b,
      createScheduledSearchDraft: create,
      readScheduledSearchDraft: read,
      listScheduledSearchDrafts: list,
      cancelScheduledSearchDraft: cancel,
    },
    observe,
    pin,
    () => now,
    () => wall,
  );
  const token = createWebSessionToken().token,
    other = createWebSessionToken().token;
  const permission = {
    signal: new AbortController().signal,
    stillSignedIn: vi.fn(async () => true),
  };
  return {
    run,
    token,
    other,
    permission,
    create,
    read,
    list,
    cancel,
    pin,
    observe,
    ruleId,
    binding,
    setBinding: (v: ScheduledSearchDraftBinding | null) => (b = v),
    changeProfile: () => (p = { ...p, name: "Changed native profile" }),
    advance: (ms: number) => (now += ms),
    setMonitored: (v: boolean) => (monitored = v),
    setFile: (v: boolean) => (hasFile = v),
    disableUpgrades: () => (p = { ...p, upgradeAllowed: false }),
  };
}
test("explicit disabled draft one-use proof, exact source and current native profile observation", async () => {
  const f = fixture(),
    call = (
      input: Parameters<typeof f.run>[3],
      scope = "local",
      token = f.token,
    ) => f.run("admin", token, scope, input, f.permission);
  const p = await call(req);
  expect(p).toMatchObject({
    state: "scheduled-draft-preview",
    effect: "save-disabled-draft-only",
    execution: "not-attempted",
    items: [{ target, profileId: 7, priority: 50 }],
  });
  expect(f.create).not.toHaveBeenCalled();
  if (p.state !== "scheduled-draft-preview") throw Error("fixture");
  const save = saveScheduledDraftInput.parse({
    action: "scheduled-draft-save",
    draftId: source,
    proof: p.proof,
  });
  expect(await call(save, "other")).toEqual({ state: "scheduled-draft-stale" });
  expect(await call(save, "local", f.other)).toEqual({
    state: "scheduled-draft-stale",
  });
  expect(await call(save)).toMatchObject({
    state: "scheduled-draft-saved",
    ruleId: f.ruleId,
    status: "draft",
    execution: "not-attempted",
  });
  expect(f.observe).toHaveBeenCalledTimes(2);
  expect(f.create).toHaveBeenCalledWith(
    "admin",
    expect.objectContaining({
      sourceId: source,
      activationId: f.binding.activationId,
      writeEpoch: f.binding.writeEpoch,
      targets: [
        {
          target,
          priority: 50,
          profileRevision: expect.stringMatching(/^[a-f0-9]{64}$/u),
        },
      ],
    }),
    expect.any(Uint8Array),
  );
  expect(await call(save)).toEqual({ state: "scheduled-draft-stale" });
  expect(f.create).toHaveBeenCalledOnce();
});
test.each(["profile", "epoch", "expiry", "withdrawn", "unmonitored"] as const)(
  "fails closed after %s changes",
  async (change) => {
    const f = fixture();
    const p = await f.run("admin", f.token, "local", req, f.permission);
    if (p.state !== "scheduled-draft-preview") throw Error("fixture");
    if (change === "profile") f.changeProfile();
    if (change === "epoch")
      f.setBinding({
        ...f.binding,
        writeEpoch: "550e8400-e29b-41d4-a716-446655440009",
      });
    if (change === "expiry") f.advance(120000);
    if (change === "withdrawn") f.setBinding(null);
    if (change === "unmonitored") f.setMonitored(false);
    expect(
      await f.run(
        "admin",
        f.token,
        "local",
        saveScheduledDraftInput.parse({
          action: "scheduled-draft-save",
          draftId: source,
          proof: p.proof,
        }),
        f.permission,
      ),
    ).toEqual({ state: "scheduled-draft-stale" });
    expect(f.create).not.toHaveBeenCalled();
  },
);
test("rejects caller-supplied profile or activation, missing source and upgrade without a file; list and cancel are explicit", async () => {
  const f = fixture(),
    call = (input: Parameters<typeof f.run>[3]) =>
      f.run("admin", f.token, "local", input, f.permission);
  expect(
    prepareScheduledDraftInput.safeParse({
      ...req,
      activationId: f.binding.activationId,
    }).success,
  ).toBe(false);
  expect(
    prepareScheduledDraftInput.safeParse({
      ...req,
      selection: [{ target, priority: 50, profileRevision: "a".repeat(64) }],
    }).success,
  ).toBe(false);
  expect(await call({ ...req, mode: "upgrade" })).toEqual({ state: "denied" });
  f.pin.mockResolvedValueOnce(null as unknown as string);
  expect(await call(req)).toEqual({ state: "denied" });
  expect(
    await call({ action: "scheduled-draft-list", draftId: source }),
  ).toMatchObject({ state: "scheduled-drafts", rules: [{ id: f.ruleId }] });
  const read = await call({
    action: "scheduled-draft-read",
    draftId: source,
    ruleId: f.ruleId,
  });
  expect(read).toMatchObject({
    state: "scheduled-draft",
    draft: { id: f.ruleId, status: "draft" },
  });
  expect(JSON.stringify(read)).not.toContain(f.binding.activationId);
  expect(
    await call({
      action: "scheduled-draft-cancel",
      draftId: source,
      ruleId: f.ruleId,
    }),
  ).toMatchObject({
    state: "scheduled-draft-cancelled",
    execution: "not-attempted",
  });
  expect(f.cancel).toHaveBeenCalledOnce();
  f.list.mockResolvedValueOnce([]);
  expect(
    await call({
      action: "scheduled-draft-cancel",
      draftId: source,
      ruleId: f.ruleId,
    }),
  ).toEqual({ state: "denied" });
  expect(f.create).not.toHaveBeenCalled();
});

test("a native below-target declared file can be reviewed as an upgrade draft without enabling it", async () => {
  const f = fixture();
  f.setFile(true);
  expect(await f.run("admin", f.token, "local", req, f.permission)).toEqual({
    state: "denied",
  });
  const upgrade = { ...req, mode: "upgrade" as const };
  const preview = await f.run("admin", f.token, "local", upgrade, f.permission);
  expect(preview).toMatchObject({
    state: "scheduled-draft-preview",
    mode: "upgrade",
    execution: "not-attempted",
  });
  expect(f.create).not.toHaveBeenCalled();
  f.disableUpgrades();
  if (preview.state !== "scheduled-draft-preview") throw Error("fixture");
  expect(
    await f.run(
      "admin",
      f.token,
      "local",
      { action: "scheduled-draft-save", draftId: source, proof: preview.proof },
      f.permission,
    ),
  ).toEqual({ state: "scheduled-draft-stale" });
  expect(f.create).not.toHaveBeenCalled();
});
