import { expect, test, vi } from "vitest";
import {
  createPrivateLibraryQualityGoals,
  recommendQualityGoal,
} from "./private-library-quality-goals.js";
import {
  attachPrivateQualityAssessment,
  projectPrivateQualityProfiles,
} from "./private-arr-quality-profile.js";
const mocks = vi.hoisted(() => ({
  withActive: vi.fn(),
  status: vi.fn(),
  assessment: vi.fn(),
  filmRegistration: vi.fn(),
  seriesRegistration: vi.fn(),
  seriesSample: vi.fn(),
}));
vi.mock("./private-arr-draft-inspection.js", () => ({
  createPrivateRead: () => mocks.withActive,
}));
vi.mock("./verified-arr-status.js", () => ({
  createVerifiedArrStatus: () => mocks.status,
  createVerifiedPrivateQualityAssessmentReader: () => mocks.assessment,
  createVerifiedRadarrMovieRegistrationObservation: () =>
    mocks.filmRegistration,
  createVerifiedSonarrSeriesRegistrationObservation: () =>
    mocks.seriesRegistration,
  createVerifiedPrivateSonarrMonitoringSampleReader: () => mocks.seriesSample,
}));
const source = "arr-00000000-0000-0000-0000-000000000001",
  other = "arr-00000000-0000-0000-0000-000000000002",
  id = "44444444-4444-4444-8444-444444444444";
const t = { kind: "film" as const, movieId: 21, tmdbId: 401 };
const selected = { source, target: t },
  revision = "a".repeat(64),
  profileRevision = "b".repeat(64);
const query = { goalId: id, sources: [source] };
const auth = { sessionDigest: new Uint8Array(32) },
  guard = { authorize: () => new Uint8Array(32) };
function makeEvidence(at = Date.now()) {
  const p = {
    id: 11,
    name: "Fixture profile",
    cutoff: 5,
    upgradeAllowed: true,
    items: [
      {
        id: 0,
        name: null,
        quality: { id: 5, name: "Fixture" },
        allowed: true,
        items: [],
      },
    ],
    minFormatScore: -10,
    cutoffFormatScore: 0,
    minUpgradeFormatScore: 0,
    formatItems: [],
  };
  return attachPrivateQualityAssessment(
    source,
    projectPrivateQualityProfiles(
      "Radarr",
      { source, profileId: 11 },
      [p],
      new Date(at),
    ),
    {
      target: t,
      profileId: 11,
      monitored: true,
      pointer: { state: "present", fileId: 71 },
    },
    {
      state: "observed",
      file: {
        fileId: 71,
        sizeBytes: 1200,
        qualityId: 5,
        qualityName: null,
        qualitySource: null,
        reportedResolution: 1080,
        customFormatScore: -5,
        customFormatNames: null,
        languageNames: null,
        mediaResolution: null,
      },
    },
  );
}
function fixture(schedulerEnabled = false) {
  const now = Date.now() - 1000;
  const definition = {
    id,
    status: "active" as const,
    canEdit: true,
    version: 1,
    createdAtMs: now,
    updatedAtMs: now,
    criterion: "declared-file" as const,
    dueOn: null,
    targets: [
      {
        ...selected,
        activationId: "11111111-1111-4111-8111-111111111111",
        sourceRevision: revision,
        profileRevision: null,
      },
    ],
    progress: null,
  };
  const created = vi.fn(async () => ({
    state: "created" as const,
    goalId: id,
    version: 1 as const,
  }));
  const load = vi.fn(async () => ({ state: "loaded" as const, definition }));
  const list = vi.fn(async () => ({
    state: "listed" as const,
    page: 1,
    total: 1,
    canEdit: true,
    definitions: [definition],
  }));
  const headers = vi.fn(async () => ({
    state: "headers" as const,
    page: 1,
    total: 1,
    canEdit: true,
    headers: [
      {
        id,
        criterion: "declared-file",
        dueOn: null,
        status: "active",
        version: 1,
      },
    ],
  }));
  const record = vi.fn(async (_a: unknown, _i: unknown, p: unknown) => ({
    state: "recorded" as const,
    progress: p,
  }));
  const manage = vi.fn(async () => ({
    state: "updated" as const,
    id,
    version: 2,
  }));
  const schedule = vi.fn(async () => ({
    state: "schedule" as const,
    schedule: null,
  }));
  const configureSchedule = vi.fn(async () => ({
    state: "configured" as const,
    schedule: {
      version: 1,
      definitionVersion: 1,
      intervalDays: 1,
      status: "enabled",
      reason: "configured",
      nextDueAtMs: Date.now() + 86400000,
    },
  }));
  const store = {
    runLibraryPersonalList: vi.fn(async (): Promise<unknown> => ({
      state: "unavailable" as const,
    })),
    createLibraryQualityGoal: created,
    loadLibraryQualityGoal: load,
    listLibraryQualityGoals: list,
    listOwnedLibraryQualityGoalHeaders: headers,
    recordLibraryQualityGoalProgress: record,
    manageLibraryQualityGoal: manage,
    readLibraryQualityGoalSchedule: schedule,
    configureLibraryQualityGoalSchedule: configureSchedule,
  };
  const permission = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
  };
  mocks.withActive.mockReset().mockImplementation(async (_a, _s, _p, fn) => ({
    state: "available",
    value: await fn(
      {},
      { kind: "Radarr" },
      { canContinue: async () => true },
      revision,
    ),
  }));
  mocks.status.mockReset().mockResolvedValue({ state: "reachable" });
  mocks.assessment.mockReset().mockImplementation(async () => makeEvidence());
  return {
    service: createPrivateLibraryQualityGoals({
      store,
      qualityGoalSchedulerAvailable: () => schedulerEnabled,
    } as unknown as Parameters<typeof createPrivateLibraryQualityGoals>[0]),
    definition,
    created,
    load,
    list,
    headers,
    record,
    manage,
    schedule,
    configureSchedule,
    permission,
    personalList: store.runLibraryPersonalList,
  };
}
const proposal = {
  criterion: "declared-file",
  dueOn: null,
  targets: [selected],
  confirmedByUser: true,
};
test("explicit creation binds verified exact observation and no caller revision or activation", async () => {
  const f = fixture();
  expect(
    await f.service.create(
      "owner",
      { ...proposal, confirmedByUser: false },
      f.permission,
      auth,
    ),
  ).toEqual({ state: "unavailable" });
  expect(f.created).not.toHaveBeenCalled();
  expect(
    await f.service.create("owner", proposal, f.permission, auth),
  ).toMatchObject({ state: "created" });
  expect(f.created).toHaveBeenCalledWith(
    "owner",
    expect.objectContaining({
      criterion: "declared-file",
      targets: [
        {
          ...selected,
          sourceRevision: revision,
          activationId: null,
          profileRevision: null,
        },
      ],
    }),
    auth,
  );
  expect(mocks.assessment).toHaveBeenCalledTimes(1);
  mocks.status.mockResolvedValue({ state: "unavailable" });
  expect(await f.service.create("owner", proposal, f.permission, auth)).toEqual(
    { state: "unavailable" },
  );
  expect(f.created).toHaveBeenCalledTimes(1);
});
test("read/list project only approved local goal and never return internal revisions", async () => {
  const f = fixture();
  const result = await f.service.read("owner", query, f.permission, auth);
  expect(result).toMatchObject({
    state: "visible",
    goal: { id, targets: [selected], progress: null },
  });
  expect(JSON.stringify(result)).not.toMatch(
    /activationId|sourceRevision|profileRevision/u,
  );
  expect(
    await f.service.read(
      "owner",
      { ...query, sources: [other] },
      f.permission,
      auth,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    await f.service.list(
      "owner",
      { sources: [source], page: 1 },
      f.permission,
      auth,
    ),
  ).toMatchObject({ state: "listed", total: 1 });
  expect(
    await f.service.list(
      "owner",
      { sources: [other], page: 1 },
      f.permission,
      auth,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    await f.service.headers("owner", { page: 1 }, f.permission, auth),
  ).toMatchObject({ state: "headers", total: 1 });
  expect(mocks.assessment).not.toHaveBeenCalled();
});
test("fresh exact evaluation writes only normalized counts, revision changes refuse, unavailable stays unknown", async () => {
  const f = fixture();
  const input = { ...query, expectedVersion: 1, confirmedByUser: true };
  expect(
    await f.service.refresh("owner", input, f.permission, auth),
  ).toMatchObject({
    state: "visible",
    goal: { progress: { met: 1, total: 1, unknown: 0 } },
  });
  expect(f.record).toHaveBeenCalledWith(
    "owner",
    id,
    expect.objectContaining({
      total: 1,
      met: 1,
      notMet: 0,
      unknown: 0,
      profileChanged: 0,
      definitionVersion: 1,
    }),
    auth,
  );
  mocks.withActive.mockResolvedValueOnce({
    state: "available",
    value: { evidence: makeEvidence(), revision: profileRevision },
  });
  expect(await f.service.refresh("owner", input, f.permission, auth)).toEqual({
    state: "unavailable",
  });
  expect(f.record).toHaveBeenCalledTimes(1);
  mocks.withActive.mockResolvedValueOnce({ state: "unavailable" });
  expect(
    await f.service.refresh("owner", input, f.permission, auth),
  ).toMatchObject({
    state: "visible",
    goal: { progress: { met: 0, total: 1, unknown: 1 } },
  });
  expect(
    await f.service.refresh(
      "owner",
      { ...input, expectedVersion: 2 },
      f.permission,
      auth,
    ),
  ).toEqual({ state: "unavailable" });
});
test("same-source OAuth management or local Web housekeeping, no implicit Arr observation", async () => {
  const f = fixture();
  const input = {
    ...query,
    expectedVersion: 1,
    confirmedByUser: true,
    action: "pause",
  };
  expect(
    await f.service.manage(
      "owner",
      { ...input, sources: [other] },
      f.permission,
      guard,
    ),
  ).toEqual({ state: "unavailable" });
  expect(f.manage).not.toHaveBeenCalled();
  expect(
    await f.service.manage("owner", input, f.permission, guard),
  ).toMatchObject({ state: "updated" });
  expect(f.manage).toHaveBeenCalledWith(
    "owner",
    { id, action: "pause", expectedVersion: 1 },
    guard,
  );
  expect(
    await f.service.manage(
      "owner",
      { ...input, sources: [other] },
      f.permission,
      auth,
    ),
  ).toMatchObject({ state: "updated" });
  expect(mocks.assessment).not.toHaveBeenCalled();
});

test("periodic goal opt-in is separate from creation, guarded by exact source and server runner", async () => {
  const input = {
    ...query,
    expectedDefinitionVersion: 1,
    expectedScheduleVersion: 0,
    mode: "daily",
    confirmedByUser: true,
  };
  const disabled = fixture(false);
  expect(
    await disabled.service.schedule("owner", query, disabled.permission, auth),
  ).toEqual({
    state: "schedule",
    goalId: id,
    runnerAvailable: false,
    schedule: null,
  });
  expect(
    await disabled.service.configureSchedule(
      "owner",
      input,
      disabled.permission,
      auth,
    ),
  ).toEqual({ state: "unavailable" });
  expect(disabled.configureSchedule).not.toHaveBeenCalled();
  const f = fixture(true);
  expect(
    await f.service.configureSchedule(
      "owner",
      { ...input, confirmedByUser: false },
      f.permission,
      auth,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    await f.service.configureSchedule(
      "owner",
      { ...input, sources: [other] },
      f.permission,
      auth,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    await f.service.configureSchedule(
      "owner",
      { ...input, expectedDefinitionVersion: 2 },
      f.permission,
      auth,
    ),
  ).toEqual({ state: "unavailable" });
  expect(f.configureSchedule).not.toHaveBeenCalled();
  expect(
    await f.service.configureSchedule("owner", input, f.permission, auth),
  ).toMatchObject({
    state: "configured",
    goalId: id,
    runnerAvailable: true,
    schedule: { version: 1, status: "enabled" },
  });
  expect(f.configureSchedule).toHaveBeenCalledWith(
    "owner",
    {
      goalId: id,
      mode: "daily",
      expectedDefinitionVersion: 1,
      expectedScheduleVersion: 0,
      confirmedByUser: true,
    },
    auth,
  );
  expect(mocks.assessment).not.toHaveBeenCalled();
});

test("recommendation distinguishes missing, uncertain, unmet and changed evidence without actionability", () => {
  const base = { status: "active" as const, progress: null };
  const progress = {
    definitionVersion: 1,
    evaluatedAtMs: Date.now(),
    total: 2,
    met: 2,
    notMet: 0,
    unknown: 0,
    profileChanged: 0,
  };
  expect(recommendQualityGoal(base)).toBe("evaluate");
  expect(recommendQualityGoal({ ...base, status: "paused" })).toBe("paused");
  expect(recommendQualityGoal({ ...base, progress })).toBe("observed-met");
  expect(
    recommendQualityGoal({
      ...base,
      progress: { ...progress, met: 1, notMet: 1 },
    }),
  ).toBe("inspect-unmet");
  expect(
    recommendQualityGoal({
      ...base,
      progress: { ...progress, met: 1, unknown: 1 },
    }),
  ).toBe("verify-unknown");
  expect(
    recommendQualityGoal({
      ...base,
      progress: { ...progress, met: 1, profileChanged: 1 },
    }),
  ).toBe("review-profile");
  expect(
    recommendQualityGoal({
      ...base,
      group: {
        reference: { kind: "radarr-instance", source },
        state: "review-required",
        checkedAtMs: Date.now(),
      },
    }),
  ).toBe("review-membership");
});

test("mixed group preview reauthorizes both exact sources and never samples if one scope is missing", async () => {
  const f = fixture(),
    listId = "22222222-2222-4222-8222-222222222222";
  const ref = {
    kind: "mixed-personal-list",
    listId,
    filmSource: source,
    seriesSource: other,
  };
  const episode = {
    kind: "episode",
    seriesId: 31,
    episodeId: 41,
    seasonNumber: 1,
    episodeNumber: 1,
  };
  const series = [
    { seriesId: 31, tvdbId: 401 },
    { seriesId: 32, tvdbId: 402 },
  ];
  mocks.filmRegistration
    .mockReset()
    .mockResolvedValue({ nativeMovieId: 21, tmdbId: 401 });
  mocks.seriesRegistration
    .mockReset()
    .mockImplementation(async (_input, _permit, id) => ({
      nativeSeriesId: id - 370,
      tvdbId: id,
    }));
  mocks.seriesSample
    .mockReset()
    .mockImplementation(async (_input, _permit, seriesId) => ({
      episodes: seriesId === 31 ? [episode] : [],
    }));
  const scopeGuard = vi.fn((_actor: string, id: string, rev: string) =>
    id === source ? rev === revision : rev === "c".repeat(64),
  );
  mocks.withActive.mockImplementation(async (_a, id, _p, fn) => ({
    state: "available",
    value: await fn(
      {},
      { kind: id === source ? "Radarr" : "Sonarr", instanceId: id },
      { signal: f.permission.signal, canContinue: async () => true },
      id === source ? revision : "c".repeat(64),
    ),
  }));
  f.personalList.mockResolvedValue({
    state: "visible",
    list: { id: listId, owned: true, version: 1, itemCount: 3 },
    page: 1,
    total: 3,
    nextPage: null,
    items: [
      { kind: "film", canonicalId: 401, position: 1 },
      { kind: "series", canonicalId: 401, position: 2 },
      { kind: "series", canonicalId: 402, position: 3 },
    ],
  });
  expect(
    await f.service.previewGroup(
      "owner",
      ref,
      f.permission,
      (_actor, id) => id === source,
    ),
  ).toMatchObject({ state: "unavailable" });
  expect(mocks.filmRegistration).not.toHaveBeenCalled();
  expect(mocks.seriesRegistration).not.toHaveBeenCalled();
  const result = await f.service.previewGroup(
    "owner",
    ref,
    f.permission,
    scopeGuard,
  );
  expect(result).toEqual({
    state: "observed",
    reference: { ...ref, series },
    targets: [selected, { source: other, target: episode }],
    knownCount: 2,
  });
  expect(scopeGuard).toHaveBeenCalledWith("owner", source, revision);
  expect(scopeGuard).toHaveBeenCalledWith("owner", other, "c".repeat(64));
  expect(f.created).not.toHaveBeenCalled();
  expect(f.personalList).toHaveBeenCalledWith(
    "owner",
    "read",
    expect.objectContaining({
      source: other,
      revision: "c".repeat(64),
      listId,
    }),
  );
  const customRead = {
    sessionDigest: auth.sessionDigest,
    roleKey: "custom:quality-reader",
    roleRevision: 1,
    assignmentRevision: 2,
    permissions: ["library:read", "preferences:read", "quality:read"] as const,
  };
  f.personalList.mockClear();
  expect(
    await f.service.previewGroup(
      "owner",
      ref,
      { ...f.permission, customRead },
      scopeGuard,
    ),
  ).toEqual(result);
  expect(f.personalList).toHaveBeenCalledWith(
    "owner",
    "read",
    expect.objectContaining({ source: other, listId }),
    undefined,
    undefined,
    customRead,
  );
});
