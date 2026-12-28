import { expect, test, vi } from "vitest";
import { createActiveArrHealthCollector } from "./active-arr-health-collector.js";
const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  health: vi.fn(),
  storage: vi.fn(),
}));
vi.mock("./verified-arr-status.js", () => ({
  createVerifiedArrStatus: () => mocks.status,
  createVerifiedSupervisionHealth: () => mocks.health,
  createVerifiedSupervisionStorage: () => mocks.storage,
}));
function fixture() {
  const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
  let binding: {
    sourceId: string;
    activationId: string;
    actorId: string;
    kind: "radarr";
    version: string;
  } | null = {
    sourceId: source,
    activationId: "activation",
    actorId: "admin",
    kind: "radarr",
    version: "7.0.3.100",
  };
  const readBinding = vi.fn(async () => binding);
  const record = vi.fn(async () => "recorded");
  const collector = createActiveArrHealthCollector({
    store: {
      listHealthCollectorSources: async () => [source, "unapproved"],
      readHealthCollectorBinding: readBinding,
      recordHealthObservation: record,
      readActiveArrBinding: async () => ({
        id: source,
        kind: "radarr",
        revision: "revision",
        baseUrl: "https://fixture.invalid/",
      }),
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
  } as unknown as Parameters<typeof createActiveArrHealthCollector>[0]);
  mocks.status
    .mockReset()
    .mockResolvedValue({ state: "reachable", version: "7.0.3.100" });
  mocks.health.mockReset().mockResolvedValue({ state: "normal" });
  mocks.storage.mockReset().mockResolvedValue({ state: "normal" });
  return {
    record,
    readBinding,
    run: () => collector(new AbortController().signal),
    revoke: () => (binding = null),
  };
}
test("checks one pinned source once, distinguishes healthy API from vendor health warning or unknown storage", async () => {
  const f = fixture();
  await f.run();
  expect(f.record).toHaveBeenLastCalledWith(
    expect.objectContaining({ actorId: "admin" }),
    expect.objectContaining({ state: "operational" }),
  );
  expect(mocks.status).toHaveBeenCalledTimes(1);
  mocks.health.mockResolvedValue({ state: "warning" });
  await f.run();
  expect(f.record).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({
      state: "degraded",
      alertEvidence: expect.objectContaining({ nativeHealth: "warning" }),
    }),
  );
  mocks.health.mockResolvedValue({ state: "normal" });
  mocks.storage.mockResolvedValue({ state: "unavailable" });
  await f.run();
  expect(f.record).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ state: "unknown" }),
  );
  mocks.status.mockResolvedValue({ state: "auth-rejected" });
  await f.run();
  expect(f.record).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ state: "auth-rejected" }),
  );
});
test("no record after revocation while native observation is in flight", async () => {
  const f = fixture();
  mocks.status.mockImplementationOnce(async () => {
    f.revoke();
    return { state: "reachable", version: "7.0.3.100" };
  });
  await f.run();
  expect(f.record).not.toHaveBeenCalled();
  await f.run();
  expect(mocks.status).toHaveBeenCalledTimes(1);
});
