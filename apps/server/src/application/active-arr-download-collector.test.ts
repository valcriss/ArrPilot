import { expect, test, vi } from "vitest";
import {
  createActiveArrDownloadCollector,
  projectDownloadQueue,
  projectDownloadHistory,
} from "./active-arr-download-collector.js";
const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  queue: vi.fn(),
  history: vi.fn(),
}));
vi.mock("./verified-arr-status.js", () => ({
  createVerifiedArrStatus: () => mocks.status,
  createVerifiedPrivateQueueReader: () => mocks.queue,
  createVerifiedPrivateHistoryReader: () => mocks.history,
}));
const at = new Date().toISOString();
const q = {
  state: "observed",
  kind: "radarr",
  page: 1,
  totalRecords: 3,
  nextPage: null,
  beyondPageLimit: false,
  observedAt: at,
  rows: [
    {
      queueId: 1,
      label: "PRIVATE",
      state: "downloading",
      progress: 40,
      sizeBytes: 100,
      remainingBytes: 60,
    },
    {
      queueId: 2,
      label: "PRIVATE2",
      state: "import-blocked",
      progress: null,
      sizeBytes: null,
      remainingBytes: null,
    },
    {
      queueId: 3,
      label: null,
      state: "paused",
      progress: null,
      sizeBytes: 20,
      remainingBytes: 20,
    },
  ],
};
const h = {
  state: "observed",
  kind: "radarr",
  page: 1,
  totalRecords: 2,
  nextPage: null,
  beyondPageLimit: false,
  observedAt: at,
  fileEvidence: "not-checked",
  receiptCorrelation: "not-established",
  rows: [
    {
      eventId: 1,
      event: "import-recorded",
      occurredAt: at,
      media: { kind: "movie", movieId: 8, title: "PRIVATE" },
      reportedResolution: null,
    },
    {
      eventId: 2,
      event: "failure-recorded",
      occurredAt: null,
      media: { kind: "movie", movieId: 8, title: "PRIVATE" },
      reportedResolution: null,
    },
  ],
};
const source = "arr-11111111-2222-4333-8444-555555555555",
  activationId = "11111111-2222-4333-8444-555555555555";
function fixture() {
  const initial = {
    sourceId: source,
    activationId,
    kind: "radarr" as const,
    version: "7.0.3.10918",
    actorId: "admin",
  };
  let b: typeof initial | null = initial;
  const record = vi.fn(async () => "recorded");
  const opts = {
    store: {
      listHealthCollectorSources: async () => [source, "ignored"],
      readHealthCollectorBinding: vi.fn(async () => b),
      recordDownloadObservation: record,
      readActiveArrBinding: vi.fn(async () => ({
        id: source,
        kind: "radarr",
        revision: "revision",
        baseUrl: "https://fixture.invalid/",
      })),
      readActiveArrKey: vi.fn(),
    },
    approval: {
      find: (id: string) =>
        id === source
          ? {
              baseUrl: "https://fixture.invalid/",
              address: "192.168.10.2",
              keySha256: "b".repeat(64),
            }
          : null,
      admit: vi.fn(),
    },
    openEnvelope: vi.fn(),
  };
  const run = createActiveArrDownloadCollector(
    opts as unknown as Parameters<typeof createActiveArrDownloadCollector>[0],
  );
  mocks.status
    .mockReset()
    .mockResolvedValue({ state: "reachable", version: initial.version });
  mocks.queue.mockReset().mockResolvedValue(q);
  mocks.history.mockReset().mockResolvedValue(h);
  return {
    record,
    set: (v: typeof b) => (b = v),
    run: () => run(new AbortController().signal),
  };
}
test("summary is exact unfiltered first page, retains only normalized counts and bounded totals", () => {
  expect(projectDownloadQueue("radarr", q)).toEqual({
    total: 3,
    rows: 3,
    waiting: 0,
    downloading: 1,
    paused: 1,
    importing: 0,
    blocked: 1,
    failed: 0,
    other: 0,
    sizeKnown: 2,
    sizeBytes: 120,
    remainingKnown: 2,
    remainingBytes: 80,
  });
  expect(projectDownloadHistory("radarr", h)).toEqual({
    total: 2,
    rows: 2,
    grabs: 0,
    imports: 1,
    failures: 1,
    other: 0,
    dated: 1,
  });
  expect(projectDownloadQueue("sonarr", q)).toBeNull();
  expect(projectDownloadQueue("radarr", { ...q, totalRecords: 5 })).toBeNull();
  expect(
    projectDownloadQueue("radarr", {
      ...q,
      rows: [q.rows[0], q.rows[0], q.rows[2]],
    }),
  ).toBeNull();
  expect(
    projectDownloadHistory("radarr", {
      ...h,
      appliedFilters: { event: "import-recorded" },
    }),
  ).toBeNull();
  expect(
    projectDownloadHistory("radarr", { ...h, rows: [h.rows[0], h.rows[0]] }),
  ).toBeNull();
  const big = {
    ...q,
    rows: Array.from({ length: 25 }, (_, i) => ({
      ...q.rows[0],
      queueId: i + 1,
      sizeBytes: Number.MAX_SAFE_INTEGER,
    })),
    totalRecords: 30,
    nextPage: 2,
  };
  expect(projectDownloadQueue("radarr", big)).toMatchObject({
    total: 30,
    rows: 25,
    sizeKnown: 25,
    sizeBytes: null,
  });
  expect(JSON.stringify(projectDownloadQueue("radarr", q))).not.toContain(
    "PRIVATE",
  );
});
test("independent collection samples both pages, version mismatch is unknown and revoked binding does not record", async () => {
  const f = fixture();
  await f.run();
  expect(f.record).toHaveBeenLastCalledWith(
    expect.objectContaining({ sourceId: source, activationId }),
    expect.objectContaining({
      queue: expect.objectContaining({ downloading: 1 }),
      history: expect.objectContaining({ imports: 1 }),
    }),
  );
  mocks.status.mockResolvedValueOnce({
    state: "reachable",
    version: "different",
  });
  await f.run();
  expect(f.record).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ queue: null, history: null }),
  );
  mocks.queue.mockResolvedValueOnce({ state: "unavailable" });
  await f.run();
  expect(f.record).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({
      queue: null,
      history: expect.objectContaining({ imports: 1 }),
    }),
  );
  mocks.status
    .mockResolvedValueOnce({ state: "reachable", version: "7.0.3.10918" })
    .mockResolvedValueOnce({
      state: "reachable",
      version: "version-changed-during-read",
    });
  await f.run();
  expect(f.record).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ queue: null, history: null }),
  );
  mocks.queue.mockImplementationOnce(async () => {
    f.set(null);
    return q;
  });
  await f.run();
  expect(f.record).toHaveBeenCalledTimes(4);
});
