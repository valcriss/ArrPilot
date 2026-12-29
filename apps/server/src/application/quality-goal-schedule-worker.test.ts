import { expect, test, vi } from "vitest";
import { createQualityGoalScheduleWorker } from "./quality-goal-schedule-worker.js";
import {
  attachPrivateQualityAssessment,
  projectPrivateQualityProfiles,
} from "./private-arr-quality-profile.js";
const mocks = vi.hoisted(() => ({ status: vi.fn(), assessment: vi.fn() }));
vi.mock("./verified-arr-status.js", () => ({
  createVerifiedArrStatus: (options: unknown) => {
    mocks.status.mockImplementationOnce(async (_input, permit) => {
      expect(await permit.canContinue()).toBe(true);
      expect(options).toHaveProperty("readKey");
      return { state: "reachable" };
    });
    return mocks.status;
  },
  createVerifiedPrivateQualityAssessmentReader: () => mocks.assessment,
}));
const id = "44444444-4444-4444-8444-444444444444",
  source = "arr-00000000-0000-0000-0000-000000000001",
  claim = { goalId: id, claimId: "11111111-1111-4111-8111-111111111111" },
  target = { kind: "film" as const, movieId: 21, tmdbId: 401 };
function evidence() {
  return attachPrivateQualityAssessment(
    source,
    projectPrivateQualityProfiles(
      "Radarr",
      { source, profileId: 11 },
      [
        {
          id: 11,
          name: "Fixture",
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
        },
      ],
      new Date(),
    ),
    {
      target,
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
        customFormatScore: 0,
        customFormatNames: null,
        languageNames: null,
        mediaResolution: null,
      },
    },
  );
}
function fixture(qualified = true) {
  const d = {
    id,
    status: "active" as const,
    canEdit: true,
    version: 1,
    createdAtMs: Date.now() - 1000,
    updatedAtMs: Date.now() - 1000,
    criterion: "declared-file" as const,
    dueOn: null,
    targets: [
      {
        source,
        target,
        activationId: "22222222-2222-4222-8222-222222222222",
        sourceRevision: "a".repeat(64),
        profileRevision: null,
      },
    ],
    progress: null,
  };
  const owner = { actor: "owner", definition: d };
  const store = {
    runLibraryPersonalList: vi.fn(async () => ({
      state: "unavailable" as const,
    })),
    claimLibraryQualityGoalSchedule: vi.fn(async () => ({
      state: "claimed" as const,
      claim,
      ...owner,
    })),
    preflightLibraryQualityGoalSchedule: vi.fn(async () => ({
      state: "authorized" as const,
      ...owner,
    })),
    finishLibraryQualityGoalSchedule: vi.fn(async () => ({
      state: "finished" as const,
    })),
    suspendLibraryQualityGoalSchedule: vi.fn(async () => ({
      state: "suspended" as const,
    })),
    readLibraryQualityGoalScheduleKey: vi.fn(async () =>
      Buffer.from("fixture"),
    ),
  };
  const pin = {
    baseUrl: "https://fixture.invalid/",
    address: "192.168.10.2",
    keySha256: "a".repeat(64),
  };
  const find = vi.fn(() => pin);
  const approval = { find, admit: vi.fn() };
  mocks.status.mockReset();
  mocks.assessment.mockReset().mockImplementation(async () => evidence());
  const worker = createQualityGoalScheduleWorker({
    store,
    approval,
    openEnvelope: () => null,
    qualified: () => qualified,
  } as unknown as Parameters<typeof createQualityGoalScheduleWorker>[0]);
  return { worker, store, find, d };
}
test("global worker is disabled by default; exact opt-in claim freezes local aggregate", async () => {
  const off = fixture(false);
  expect(await off.worker()).toEqual({ state: "disabled" });
  expect(off.store.claimLibraryQualityGoalSchedule).not.toHaveBeenCalled();
  const f = fixture();
  expect(await f.worker()).toEqual({ state: "finished" });
  expect(f.store.finishLibraryQualityGoalSchedule).toHaveBeenCalledWith(claim, {
    progress: {
      definitionVersion: 1,
      total: 1,
      met: 1,
      notMet: 0,
      unknown: 0,
      profileChanged: 0,
      evaluatedAtMs: expect.any(Number),
    },
  });
  expect(mocks.assessment).toHaveBeenCalledTimes(1);
});
test("missing pin suspends rather than using a fallback, and revocation suppresses all late observations", async () => {
  const missing = fixture();
  missing.find.mockReturnValueOnce(
    null as unknown as ReturnType<typeof missing.find>,
  );
  expect(await missing.worker()).toEqual({ state: "suspended" });
  expect(missing.store.suspendLibraryQualityGoalSchedule).toHaveBeenCalledWith(
    claim,
  );
  expect(mocks.assessment).not.toHaveBeenCalled();
  const f = fixture();
  let revoke = false;
  mocks.assessment.mockImplementationOnce(async () => {
    revoke = true;
    return evidence();
  });
  f.store.preflightLibraryQualityGoalSchedule.mockImplementation(async () =>
    revoke
      ? ({ state: "not-visible" } as unknown as Awaited<
          ReturnType<typeof f.store.preflightLibraryQualityGoalSchedule>
        >)
      : { state: "authorized", actor: "owner", definition: f.d },
  );
  expect(await f.worker()).toEqual({ state: "unavailable" });
  expect(f.store.finishLibraryQualityGoalSchedule).not.toHaveBeenCalled();
});
test("worker refuses overlap and respects cancellation", async () => {
  const f = fixture();
  let resolve:
    | ((
        v: Awaited<ReturnType<typeof f.store.claimLibraryQualityGoalSchedule>>,
      ) => void)
    | undefined;
  f.store.claimLibraryQualityGoalSchedule.mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const controller = new AbortController();
  const running = f.worker(controller.signal);
  expect(await f.worker()).toEqual({ state: "busy" });
  controller.abort();
  resolve?.({ state: "claimed", claim, actor: "owner", definition: f.d });
  expect(await running).toEqual({ state: "unavailable" });
  expect(f.store.finishLibraryQualityGoalSchedule).not.toHaveBeenCalled();
});
