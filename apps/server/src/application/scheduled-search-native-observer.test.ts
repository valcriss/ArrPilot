import { createHash } from "node:crypto";
import { expect, test, vi, beforeEach } from "vitest";
import type { SchedulerRunBinding } from "@arrpilot/database";
const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  profile: vi.fn(),
  wanted: vi.fn(),
  queue: vi.fn(),
}));
vi.mock("./verified-arr-status.js", () => ({
  createVerifiedArrStatus: () => mocks.status,
  createVerifiedPrivateQualityAssessmentReader: () => mocks.profile,
  createVerifiedPrivateWantedReader: () => mocks.wanted,
  createVerifiedPrivateQueueReader: () => mocks.queue,
}));
import { createScheduledSearchNativeObserver } from "./scheduled-search-native-observer.js";
import {
  attachPrivateQualityAssessment,
  projectPrivateQualityProfiles,
} from "./private-arr-quality-profile.js";
import { projectPrivateWanted } from "./private-arr-wanted.js";
import { projectPrivateQueue } from "./private-arr-queue.js";
const source = "arr-abcdefab-1234-1234-1234-123456789abc",
  activation = "550e8400-e29b-41d4-a716-446655440000",
  epoch = "550e8400-e29b-41d4-a716-446655440001";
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
const movie = {
  id: 42,
  tmdbId: 123,
  title: "Fixture",
  monitored: true,
  hasFile: false,
  isAvailable: true,
  qualityProfileId: 7,
  digitalRelease: "2024-01-02T00:00:00Z",
};
const file = {
  fileId: 71,
  sizeBytes: 1200,
  qualityId: 3,
  qualityName: "HD",
  qualitySource: null,
  reportedResolution: 1080 as const,
  customFormatScore: 0,
  customFormatNames: null,
  languageNames: null,
  mediaResolution: null,
};
const page = (records: unknown[], number = 1, total = records.length) => ({
  page: number,
  pageSize: 25,
  totalRecords: total,
  records,
});
function quality({
  hasFile = false,
  changed = false,
  monitored = true,
  score = 0,
} = {}) {
  const x = projectPrivateQualityProfiles("Radarr", { source, profileId: 7 }, [
    { ...profile, name: changed ? "Changed native profile" : profile.name },
  ]);
  return attachPrivateQualityAssessment(
    source,
    x,
    {
      target,
      profileId: 7,
      monitored,
      pointer: hasFile ? { state: "present", fileId: 71 } : { state: "none" },
    },
    hasFile
      ? { state: "observed", file: { ...file, customFormatScore: score } }
      : { state: "none" },
  );
}
function fixture(mode: "missing" | "upgrade" = "missing") {
  const detail = projectPrivateQualityProfiles(
    "Radarr",
    { source, profileId: 7 },
    [profile],
  );
  if (detail.state !== "observed" || detail.selected.state !== "observed")
    throw Error("fixture");
  const profileRevision = createHash("sha256")
    .update(JSON.stringify(detail.selected.profile))
    .digest("hex");
  const selected = {
    key: "a".repeat(64),
    target,
    profileRevision,
    priority: 50,
  };
  const run: SchedulerRunBinding = {
    ruleId: "rule",
    runId: "run",
    startedAtMs: Date.now(),
    draft: {
      id: "draft",
      creatorId: "owner",
      sourceId: source,
      activationId: activation,
      writeEpoch: epoch,
      version: 1,
      status: "draft",
      createdAtMs: Date.now() - 1,
      nextRunMs: Date.now(),
      intervalMs: 86400000,
      perRun: 10,
      perDay: 50,
      cooldownMs: 86400000,
      mode,
      targets: [selected],
      execution: "not-attempted",
    },
  };
  const current = vi.fn(async () => run as SchedulerRunBinding | null);
  const binding = vi.fn(async () => ({
    id: source,
    revision: "b".repeat(64),
    writeEpoch: epoch,
    kind: "radarr" as const,
    baseUrl: "https://fixture.invalid/",
  }));
  const preferences = vi.fn(async () => ({
    state: "page" as const,
    entries: [{ target, effectiveExclusion: "none" }],
  }));
  const options = {
    store: {
      readSchedulerRun: current,
      readActiveArrWriteBinding: binding,
      readActiveArrWriteKey: vi.fn(async () => Buffer.from("fake")),
      runPersonalMediaPreference: preferences,
    },
    approval: {
      find: () => ({
        baseUrl: "https://fixture.invalid/",
        address: "192.168.10.2",
        keySha256: "c".repeat(64),
      }),
      admit: vi.fn(),
    },
    openEnvelope: vi.fn(),
  } as unknown as Parameters<typeof createScheduledSearchNativeObserver>[0];
  const observe = createScheduledSearchNativeObserver(options);
  return {
    observe: () =>
      observe(run, "claim", selected, new AbortController().signal),
    run,
    selected,
    current,
    binding,
    preferences,
  };
}
beforeEach(() => {
  mocks.status.mockReset().mockResolvedValue({ state: "reachable" });
  mocks.profile.mockReset().mockImplementation(async () => quality());
  mocks.wanted
    .mockReset()
    .mockImplementation(async (_i, _p, q) =>
      projectPrivateWanted(
        "Radarr",
        q,
        page([{ ...movie, hasFile: q.mode === "cutoff" }], q.page),
      ),
    );
  mocks.queue
    .mockReset()
    .mockImplementation(async (_i, _p, _page, _native, _filters, observe) => {
      const raw = page([]),
        projected = projectPrivateQueue("Radarr", 1, raw);
      observe(raw, projected);
      return projected;
    });
});
test("scheduler reads exact assigned native profile and complete queue with current consent, no browser token", async () => {
  const f = fixture();
  expect(await f.observe()).toMatchObject({
    state: "eligible",
    targetKey: f.selected.key,
  });
  expect(f.preferences).toHaveBeenCalledWith(
    "owner",
    "page",
    expect.objectContaining({ source, targets: [target] }),
  );
  expect(mocks.profile).toHaveBeenCalledOnce();
  expect(mocks.queue).toHaveBeenCalledOnce();
});
test("actual file and cutoff evidence distinguish achieved from missing or eligible upgrade", async () => {
  const missing = fixture();
  mocks.profile.mockResolvedValue(quality({ hasFile: true }));
  expect((await missing.observe()).state).toBe("achieved");
  const upgrade = fixture("upgrade");
  expect((await upgrade.observe()).state).toBe("eligible");
  mocks.profile.mockResolvedValue(quality({ hasFile: true, score: 10 }));
  expect((await upgrade.observe()).state).toBe("achieved");
});
test("changed profile, unavailable file and revoked claim fail closed before native search", async () => {
  const f = fixture();
  mocks.profile.mockResolvedValue(quality({ changed: true }));
  expect((await f.observe()).state).toBe("profile-changed");
  mocks.profile.mockResolvedValue(quality({ monitored: false }));
  expect((await f.observe()).state).toBe("skip");
  mocks.profile.mockResolvedValue({ state: "unavailable" });
  expect((await f.observe()).state).toBe("unavailable");
  f.current.mockResolvedValue(null);
  expect((await f.observe()).state).toBe("invalid-evidence");
});
test("queue uncertainty, recent native attempt and personal exclusion never become eligible", async () => {
  const f = fixture();
  mocks.queue.mockImplementation(
    async (_i, _p, _page, _native, _filters, observe) => {
      const raw = page([{ id: 1, movieId: 42, status: "downloading" }]),
        p = projectPrivateQueue("Radarr", 1, raw);
      observe(raw, p);
      return p;
    },
  );
  expect((await f.observe()).state).toBe("skip");
  mocks.queue.mockImplementation(
    async (_i, _p, _page, _native, _filters, observe) => {
      const raw = page([]),
        p = projectPrivateQueue("Radarr", 1, raw);
      observe(raw, p);
      return p;
    },
  );
  mocks.wanted.mockImplementation(async (_i, _p, q) =>
    projectPrivateWanted(
      "Radarr",
      q,
      page([
        { ...movie, lastSearchTime: new Date(Date.now() - 1000).toISOString() },
      ]),
    ),
  );
  expect((await f.observe()).state).toBe("skip");
  mocks.wanted.mockImplementation(async (_i, _p, q) =>
    projectPrivateWanted("Radarr", q, page([movie])),
  );
  f.preferences.mockResolvedValue({
    state: "page",
    entries: [{ target, effectiveExclusion: "ignored" }],
  });
  expect((await f.observe()).state).toBe("skip");
});
test("no exact wanted item is not proof of availability and incomplete native reads never allow a dispatch", async () => {
  const f = fixture();
  mocks.wanted.mockImplementation(async (_i, _p, q) =>
    projectPrivateWanted("Radarr", q, page([], q.page)),
  );
  expect((await f.observe()).state).toBe("skip");
  mocks.wanted.mockResolvedValue({ state: "unavailable" });
  expect((await f.observe()).state).toBe("unavailable");
  mocks.status.mockResolvedValue({ state: "unreachable" });
  expect((await f.observe()).state).toBe("unavailable");
});
