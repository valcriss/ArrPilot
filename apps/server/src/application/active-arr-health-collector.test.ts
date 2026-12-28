import { expect, test, vi } from "vitest";
import { createActiveArrHealthCollector } from "./active-arr-health-collector.js";
const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  health: vi.fn(),
  storage: vi.fn(),
  updates: vi.fn(),
}));
vi.mock("./verified-arr-status.js", () => ({
  createVerifiedArrVersionStatus: () => mocks.status,
  createVerifiedArrUpdates: () => mocks.updates,
  createVerifiedSupervisionHealth: () => mocks.health,
  createVerifiedSupervisionStorage: () => mocks.storage,
}));
function fixture(checkUpdates = false) {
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
    version: "7.0.3.10918",
  };
  const readBinding = vi.fn(async () => binding);
  const record = vi.fn(async () => "recorded");
  const due = vi.fn(async () => true);
  const schedule = vi.fn(async () => 2);
  const collector = createActiveArrHealthCollector({
    store: {
      listHealthCollectorSources: async () => [source, "unapproved"],
      readHealthCollectorBinding: readBinding,
      recordHealthObservation: record,
      recordScheduledDiagnostic: schedule,
      readServiceUpdateDue: due,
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
    checkUpdates,
  } as unknown as Parameters<typeof createActiveArrHealthCollector>[0]);
  mocks.status.mockReset().mockResolvedValue({
    state: "reachable",
    version: "7.0.3.10918",
    branch: "master",
  });
  mocks.health.mockReset().mockResolvedValue({ state: "normal" });
  mocks.storage.mockReset().mockResolvedValue({ state: "normal" });
  mocks.updates
    .mockReset()
    .mockResolvedValue({ state: "available", candidateVersion: "7.0.4.1" });
  return {
    record,
    schedule,
    hint: () =>
      collector.observePinnedSource(
        source,
        "activation",
        new AbortController().signal,
      ),
    readBinding,
    due,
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

test("observes actual version and checks updates only once due on opted-in tested activation and exact branch", async () => {
  const disabled = fixture();
  await disabled.run();
  expect(disabled.record).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({
      versionEvidence: {
        status: {
          version: "7.0.3.10918",
          branch: "master",
          observedAtMs: expect.any(Number),
        },
      },
    }),
  );
  expect(disabled.due).not.toHaveBeenCalled();
  expect(mocks.updates).not.toHaveBeenCalled();
  const enabled = fixture(true);
  await enabled.run();
  expect(mocks.updates).toHaveBeenCalledTimes(1);
  expect(enabled.record).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({
      versionEvidence: expect.objectContaining({
        update: {
          state: "available",
          candidateVersion: "7.0.4.1",
          checkedAtMs: expect.any(Number),
        },
      }),
    }),
  );
  enabled.due.mockResolvedValue(false);
  await enabled.run();
  expect(mocks.updates).toHaveBeenCalledTimes(1);
  enabled.due.mockResolvedValue(true);
  mocks.status.mockResolvedValue({
    state: "reachable",
    version: "7.0.4.1",
    branch: "master",
  });
  await enabled.run();
  expect(enabled.record).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({
      state: "incompatible",
      versionEvidence: {
        status: {
          version: "7.0.4.1",
          branch: "master",
          observedAtMs: expect.any(Number),
        },
      },
    }),
  );
  expect(mocks.updates).toHaveBeenCalledTimes(1);
});

test("scheduled summaries use only successfully persisted periodic observations, not webhook hints or duplicate rows", async () => {
  const f = fixture();
  await f.run();
  expect(f.schedule).toHaveBeenCalledTimes(1);
  expect(f.schedule).toHaveBeenCalledWith(
    expect.objectContaining({ actorId: "admin", activationId: "activation" }),
    expect.any(Number),
  );
  await f.hint();
  expect(f.schedule).toHaveBeenCalledTimes(1);
  f.record.mockResolvedValueOnce("duplicate");
  await f.run();
  expect(f.schedule).toHaveBeenCalledTimes(1);
  f.revoke();
  await f.run();
  expect(f.schedule).toHaveBeenCalledTimes(1);
});
