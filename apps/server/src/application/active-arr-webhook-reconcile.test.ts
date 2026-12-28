import { expect, test, vi } from "vitest";
import { createActiveArrWebhookReconciler } from "./active-arr-webhook-reconcile.js";
const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  media: vi.fn(),
  queue: vi.fn(),
  history: vi.fn(),
  health: vi.fn(),
  storage: vi.fn(),
}));
vi.mock("./verified-arr-status.js", () => ({
  createVerifiedArrStatus: () => mocks.status,
  createVerifiedArrVersionStatus: () => mocks.status,
  createVerifiedArrUpdates: () => vi.fn(),
  createVerifiedPrivateMediaEvidenceReader: () => mocks.media,
  createVerifiedPrivateQueueReader: () => mocks.queue,
  createVerifiedPrivateHistoryReader: () => mocks.history,
  createVerifiedSupervisionHealth: () => mocks.health,
  createVerifiedSupervisionStorage: () => mocks.storage,
}));
const sourceId = "arr-11111111-2222-4333-8444-555555555555",
  activationId = "11111111-2222-4333-8444-555555555555";
function fixture() {
  const initial = {
    sourceId,
    activationId,
    kind: "radarr" as const,
    version: "7.0.3.10918",
    actorId: "admin",
  };
  let binding: typeof initial | null = initial;
  const record = vi.fn(async () => "recorded");
  const opts = {
    store: {
      listHealthCollectorSources: async () => [sourceId],
      readHealthCollectorBinding: vi.fn(async () => binding),
      recordHealthObservation: record,
      readServiceUpdateDue: vi.fn(async () => false),
      readActiveArrBinding: vi.fn(async () => ({
        id: sourceId,
        kind: "radarr",
        revision: "revision",
        baseUrl: "https://fixture.invalid/",
      })),
      readActiveArrKey: vi.fn(),
    },
    approval: {
      find: (id: string) =>
        id === sourceId
          ? {
              baseUrl: "https://fixture.invalid/",
              address: "192.168.10.2",
              keySha256: "b".repeat(64),
              webhook: { activationId, secretSha256: "c".repeat(64) },
            }
          : null,
      admit: vi.fn(),
    },
    openEnvelope: vi.fn(),
  };
  const reconcile = createActiveArrWebhookReconciler(
    opts as unknown as Parameters<typeof createActiveArrWebhookReconciler>[0],
  );
  mocks.status
    .mockReset()
    .mockResolvedValue({ state: "reachable", version: initial.version });
  mocks.media.mockReset().mockResolvedValue({
    kind: "radarr",
    nativeId: 8,
    fileState: "reported",
    title: "PRIVATE",
    observedAt: "2026-12-24T05:30:00Z",
  });
  mocks.queue
    .mockReset()
    .mockResolvedValue({ state: "observed", totalRecords: 2 });
  mocks.history
    .mockReset()
    .mockResolvedValue({ state: "observed", totalRecords: 30 });
  mocks.health.mockReset().mockResolvedValue({ state: "normal" });
  mocks.storage.mockReset().mockResolvedValue({ state: "normal" });
  return {
    record,
    opts,
    set: (value: typeof binding) => (binding = value),
    run: (category: "transfer" | "catalogue" | "health" = "transfer") =>
      reconcile(
        {
          sourceId,
          activationId,
          kind: "radarr",
          version: initial.version,
          category,
          ...(category === "health" ? {} : { nativeId: 8 }),
        },
        new AbortController().signal,
      ),
  };
}
test("a transfer hint reads exact approved source, target, queue and history; the result never attributes an import or exposes private fields", async () => {
  const f = fixture(),
    result = await f.run();
  expect(result).toMatchObject({
    sourceId,
    activationId,
    category: "transfer",
    api: "reachable",
    queue: "complete-first-page",
    history: "partial-first-page",
    targetFile: "reported",
    causal: "not-established",
  });
  expect(JSON.stringify(result)).not.toContain("PRIVATE");
  expect(mocks.media).toHaveBeenCalledTimes(2);
  expect(mocks.queue).toHaveBeenCalledWith(
    expect.objectContaining({
      instanceId: sourceId,
      storedBaseUrl: "https://fixture.invalid/",
    }),
    expect.anything(),
    1,
    8,
  );
  expect(mocks.history).toHaveBeenCalledWith(
    expect.objectContaining({ instanceId: sourceId }),
    expect.anything(),
    1,
    8,
  );
  expect(f.record).not.toHaveBeenCalled();
  mocks.media.mockResolvedValueOnce(null);
  expect(await f.run("catalogue")).toMatchObject({
    api: "reachable",
    targetFile: "unverified",
    queue: "not-checked",
  });
  mocks.status.mockResolvedValueOnce({ state: "reachable", version: "wrong" });
  expect(await f.run()).toMatchObject({
    api: "unverified",
    targetFile: "not-checked",
  });
});
test("health hint only records verified native status; revoked binding never publishes", async () => {
  const f = fixture();
  expect(await f.run("health")).toMatchObject({
    api: "reachable",
    queue: "not-checked",
    history: "not-checked",
    targetFile: "not-checked",
  });
  expect(f.record).toHaveBeenCalledTimes(1);
  expect(mocks.media).not.toHaveBeenCalled();
  mocks.queue.mockImplementationOnce(async () => {
    f.set(null);
    return { state: "observed", totalRecords: 1 };
  });
  expect(await f.run()).toBeNull();
  expect(mocks.history).not.toHaveBeenCalled();
  expect(await f.run("health")).toBeNull();
  expect(f.record).toHaveBeenCalledTimes(1);
});
