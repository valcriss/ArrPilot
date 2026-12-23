import { expect, test, vi } from "vitest";
import { createActiveArrCalendarCollector } from "./active-arr-calendar-collector.js";
const mocks = vi.hoisted(() => ({ status: vi.fn(), read: vi.fn() }));
vi.mock("./verified-arr-status.js", () => ({
  createVerifiedArrVersionStatus: () => mocks.status,
  createVerifiedNativeCalendarObservationReader: () => mocks.read,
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
    activationId: "fixture-activation",
    actorId: "admin",
    kind: "radarr",
    version: "7.0.3.10918",
  };
  const claim = vi.fn(async () => true),
    record = vi.fn(async () => "observed");
  mocks.status
    .mockReset()
    .mockResolvedValue({ state: "reachable", version: "7.0.3.10918" });
  mocks.read.mockReset().mockResolvedValue([]);
  const run = createActiveArrCalendarCollector({
    store: {
      listHealthCollectorSources: async () => [source, "unapproved"],
      readHealthCollectorBinding: async () => binding,
      readActiveArrBinding: async () => ({
        id: source,
        kind: "radarr",
        revision: "fixture-revision",
        baseUrl: "https://fixture.invalid/",
      }),
      readActiveArrKey: vi.fn(),
      claimCalendarObservationWindow: claim,
      recordCalendarObservation: record,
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
  } as unknown as Parameters<typeof createActiveArrCalendarCollector>[0]);
  return {
    claim,
    record,
    run: () => run(new AbortController().signal),
    revoke: () => {
      binding = null;
    },
    changeVersion: () => {
      if (binding) binding = { ...binding, version: "7.0.3.1" };
    },
  };
}
test("calendar collector only checks exact pinned activation with two claimed windows; no replay already claimed", async () => {
  const f = fixture();
  await f.run();
  expect(f.claim).toHaveBeenCalledTimes(2);
  expect(mocks.status).toHaveBeenCalledTimes(1);
  expect(mocks.read).toHaveBeenCalledTimes(2);
  expect(f.record.mock.calls).toHaveLength(2);
  expect(f.record).toHaveBeenCalledWith(
    expect.objectContaining({ actorId: "admin" }),
    expect.objectContaining({ kind: "near" }),
    expect.any(Number),
    [],
  );
  f.claim.mockResolvedValue(false);
  await f.run();
  expect(mocks.status).toHaveBeenCalledTimes(1);
  expect(mocks.read).toHaveBeenCalledTimes(2);
});
test("calendar collector records unavailable not fabricated rows; refuses revoked or unsupported source", async () => {
  const f = fixture();
  mocks.status.mockResolvedValue({ state: "reachable", version: "7.0.3.99" });
  await f.run();
  expect(mocks.read).not.toHaveBeenCalled();
  expect(f.record).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    expect.any(Number),
    null,
  );
  const g = fixture();
  mocks.read.mockImplementationOnce(async () => {
    g.revoke();
    return [];
  });
  await g.run();
  expect(g.record).not.toHaveBeenCalled();
  const h = fixture();
  h.changeVersion();
  await h.run();
  expect(h.claim).not.toHaveBeenCalled();
});
