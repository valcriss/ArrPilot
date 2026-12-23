import { expect, test, vi } from "vitest";
import type { SchedulerHealthBinding } from "@arrpilot/database";
const { status, nativeHealth, storage } = vi.hoisted(() => ({
  status: vi.fn(),
  nativeHealth: vi.fn(),
  storage: vi.fn(),
}));
vi.mock("./verified-arr-status.js", () => ({
  createVerifiedArrStatus: () => status,
  createVerifiedSchedulerHealth: () => nativeHealth,
  createVerifiedSchedulerStorage: () => storage,
}));
import { createSchedulerHealthObserver } from "./scheduled-search-health.js";

function fixture() {
  const rule = {
    ruleId: "rule",
    sourceId: "source",
    activationId: "activation",
  };
  let current: SchedulerHealthBinding | null = {
    ...rule,
    creatorId: "owner",
    writeEpoch: "epoch",
    nativeVersion: "7.0.3.100",
    maintenance: false,
  };
  const read = vi.fn(async () => current);
  const binding = vi.fn(async () => ({
    id: rule.sourceId,
    kind: "radarr",
    writeEpoch: "epoch",
    revision: "revision",
    baseUrl: "https://fixture.invalid/",
  }));
  const readKey = vi.fn(async () => Buffer.from("fake"));
  const approval = {
    find: () => ({
      baseUrl: "https://fixture.invalid/",
      address: "192.168.10.2",
      keySha256: "b".repeat(64),
    }),
    admit: vi.fn(),
  };
  const observer = createSchedulerHealthObserver({
    store: {
      readSchedulerHealthBinding: read,
      readActiveArrWriteBinding: binding,
      readActiveArrWriteKey: readKey,
    },
    approval,
    openEnvelope: vi.fn(),
  } as unknown as Parameters<typeof createSchedulerHealthObserver>[0]);
  status.mockReset();
  nativeHealth.mockReset();
  nativeHealth.mockResolvedValue({ state: "observed" });
  storage.mockReset();
  storage.mockResolvedValue({ state: "observed" });
  status.mockResolvedValue({ state: "reachable", version: "7.0.3.100" });
  return {
    rule,
    observer,
    status,
    read,
    binding,
    readKey,
    run: () => observer(rule, new AbortController().signal),
    change: (change: Partial<SchedulerHealthBinding>) => {
      if (current) current = { ...current, ...change };
    },
    revoke: () => {
      current = null;
    },
  };
}
test("checks exact activated source and version with fresh persistent maintenance snapshot", async () => {
  const f = fixture();
  expect(await f.run()).toMatchObject({
    state: "ready",
    ...{ sourceId: f.rule.sourceId, activationId: f.rule.activationId },
  });
  f.status.mockResolvedValue({ state: "reachable", version: "7.0.3.101" });
  expect(await f.run()).toMatchObject({ state: "unavailable" });
  f.status.mockResolvedValue({ state: "reachable", version: "7.0.3.100" });
  f.change({ maintenance: true });
  expect(await f.run()).toMatchObject({ state: "maintenance" });
  expect(f.status).toHaveBeenCalledTimes(3);
  f.change({ maintenance: false });
  f.status.mockImplementationOnce(async () => {
    f.change({ maintenance: true });
    return { state: "reachable", version: "7.0.3.100" };
  });
  expect(await f.run()).toMatchObject({ state: "maintenance" });
});
test("no ready observation after revoked consent, changed activation or unavailable source", async () => {
  const f = fixture();
  f.status.mockImplementationOnce(async () => {
    f.revoke();
    return { state: "reachable", version: "7.0.3.100" };
  });
  expect(await f.run()).toMatchObject({ state: "unavailable" });
  expect(await f.run()).toMatchObject({ state: "unavailable" });
  expect(f.status).toHaveBeenCalledTimes(1);
  const g = fixture();
  g.change({ activationId: "different" });
  expect(await g.run()).toMatchObject({ state: "unavailable" });
  expect(g.status).not.toHaveBeenCalled();
  const h = fixture();
  h.status.mockResolvedValue({ state: "auth-rejected" });
  expect(await h.run()).toMatchObject({ state: "unavailable" });
});

test("reachable source with unknown storage or critical native health is not ready", async () => {
  const f = fixture();
  nativeHealth.mockResolvedValue({ state: "blocked" });
  expect(await f.run()).toMatchObject({ state: "unavailable" });
  nativeHealth.mockResolvedValue({ state: "observed" });
  storage.mockResolvedValue({ state: "unavailable" });
  expect(await f.run()).toMatchObject({ state: "unavailable" });
});
