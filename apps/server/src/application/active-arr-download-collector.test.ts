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
function fixture(
  transferFingerprints?: Parameters<
    typeof createActiveArrDownloadCollector
  >[0]["transferFingerprints"],
) {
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
    ...(transferFingerprints ? { transferFingerprints } : {}),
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

test("stagnation candidates require exact native identity, active warning-free coherent row and complete page", async () => {
  const { downloadStagnationCandidates } =
    await import("./active-arr-download-collector.js");
  const { projectPrivateQueue } = await import("./private-arr-queue.js");
  const added = new Date(Date.now() - 10000).toISOString();
  const row = {
    id: 1,
    movieId: 8,
    downloadId: "PRIVATE",
    status: "downloading",
    trackedDownloadState: "downloading",
    trackedDownloadStatus: "ok",
    size: 100,
    sizeleft: 50,
    protocol: "torrent",
    added,
    statusMessages: [],
  };
  const raw = { page: 1, pageSize: 25, totalRecords: 1, records: [row] };
  const key = Buffer.alloc(32, 7),
    scope = ["source", "activation", "actor", "version", "revision"];
  const candidate = (v: unknown, s = scope) =>
    downloadStagnationCandidates(
      "radarr",
      v,
      projectPrivateQueue("Radarr", 1, v, new Date()),
      key,
      s,
      120,
    );
  const a = candidate(raw)!;
  expect(a.candidates).toHaveLength(1);
  expect(JSON.stringify(a)).not.toContain("PRIVATE");
  expect(candidate(raw)).toEqual(a);
  expect(candidate(raw, [...scope, "changed"])).not.toEqual(a);
  for (const changed of [
    { ...row, added: new Date(Date.now() - 20000).toISOString() },
    { ...row, downloadId: "different" },
    { ...row, movieId: 9 },
  ])
    expect(candidate({ ...raw, records: [changed] })).not.toEqual(a);
  for (const changed of [
    { ...row, status: "paused" },
    { ...row, trackedDownloadStatus: "warning" },
    { ...row, statusMessages: [{}] },
    { ...row, downloadId: undefined },
    { ...row, sizeleft: 110 },
    { ...row, added: undefined },
  ])
    expect(candidate({ ...raw, records: [changed] })?.candidates).toEqual([]);
  expect(
    candidate({ ...raw, totalRecords: 2, records: [row, { ...row, id: 2 }] })
      ?.candidates,
  ).toEqual([]);
  expect(
    candidate({
      ...raw,
      totalRecords: 26,
      records: Array.from({ length: 25 }, (_, i) => ({
        ...row,
        id: i + 1,
        movieId: i + 1,
      })),
    }),
  ).toBeUndefined();
});

test("Sonarr requires an exact episode and fingerprints never cross process secrets", async () => {
  const { downloadStagnationCandidates } =
    await import("./active-arr-download-collector.js");
  const { projectPrivateQueue } = await import("./private-arr-queue.js");
  const row = {
    id: 1,
    seriesId: 8,
    episodeId: 3,
    downloadId: "PRIVATE",
    status: "downloading",
    trackedDownloadState: "downloading",
    trackedDownloadStatus: "ok",
    size: 100,
    sizeleft: 50,
    protocol: "usenet",
    added: new Date(Date.now() - 10000).toISOString(),
    statusMessages: [],
  };
  const raw = { page: 1, pageSize: 25, totalRecords: 1, records: [row] };
  const read = (r: unknown, key: Buffer) =>
    downloadStagnationCandidates(
      "sonarr",
      r,
      projectPrivateQueue("Sonarr", 1, r, new Date()),
      key,
      ["source", "activation"],
      120,
    );
  expect(read(raw, Buffer.alloc(32, 7))?.candidates).toHaveLength(1);
  expect(read(raw, Buffer.alloc(32, 7))).not.toEqual(
    read(raw, Buffer.alloc(32, 8)),
  );
  expect(
    read(
      { ...raw, records: [{ ...row, episodeId: undefined }] },
      Buffer.alloc(32, 7),
    )?.candidates,
  ).toEqual([]);
});

test("collector passes masked transfer evidence only after final version and authorization recheck", async () => {
  const transferFingerprints = vi.fn(() => ({
    scope: "a".repeat(64),
    rows: [{ key: "b".repeat(64), state: "blocked" as const }],
  }));
  const f = fixture(transferFingerprints);
  const raw = { records: [] };
  mocks.queue.mockImplementation(async (...args: unknown[]) => {
    (args[5] as (a: unknown, b: unknown) => void)(raw, q);
    return q;
  });
  await f.run();
  expect(transferFingerprints).toHaveBeenCalledTimes(1);
  expect(f.record).toHaveBeenCalledWith(
    expect.objectContaining({ sourceId: source }),
    expect.objectContaining({ queue: expect.objectContaining({ blocked: 1 }) }),
    expect.anything(),
    expect.objectContaining({ scope: "a".repeat(64) }),
  );
  mocks.status
    .mockResolvedValueOnce({ state: "reachable", version: "7.0.3.10918" })
    .mockResolvedValueOnce({ state: "reachable", version: "changed" });
  await f.run();
  expect(f.record).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ queue: null, history: null }),
  );
});
