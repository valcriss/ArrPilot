import { expect, test, vi } from "vitest";
import type { SchedulerReceiptBinding } from "@arrpilot/database";
const status = vi.hoisted(() => vi.fn());
vi.mock("./verified-arr-status.js", () => ({
  createVerifiedPrivateCommandStatusReader: () => status,
}));
import { createSchedulerReconciliation } from "./scheduled-search-reconciliation.js";
const source = "arr-abcdefab-1234-1234-1234-123456789abc",
  operationId = "550e8400-e29b-41d4-a716-446655440001",
  runId = "550e8400-e29b-41d4-a716-446655440002",
  ruleId = "550e8400-e29b-41d4-a716-446655440003";
function fixture() {
  const time = new Date().toISOString();
  let current: SchedulerReceiptBinding | null = {
    ruleId,
    runId,
    creatorId: "owner",
    activationId: "activation",
    writeEpoch: "epoch",
    receipt: {
      operationId,
      sourceId: source,
      sourceBinding: "current-activation",
      channel: "scheduler",
      schedulerRunId: runId,
      operation: "targeted-search",
      state: "accepted",
      reason: "adapter-accepted",
      target: { kind: "film", movieId: 42, tmdbId: 123 },
      createdAt: time,
      updatedAt: time,
      dispatchAdmittedAt: time,
      nativeCommandId: 71,
      transfer: "not-checked",
      file: "not-checked",
      events: [
        {
          sequence: 1,
          state: "reserved",
          reason: "confirmed-intent",
          origin: "scheduler",
          observedAt: time,
        },
        {
          sequence: 2,
          state: "dispatching",
          reason: "dispatch-intent",
          origin: "scheduler",
          observedAt: time,
        },
        {
          sequence: 3,
          state: "accepted",
          reason: "adapter-accepted",
          origin: "adapter",
          observedAt: time,
        },
      ],
    },
  };
  const read = vi.fn(async () => current),
    list = vi.fn(async () => [operationId]),
    reconcile = vi.fn(async () => ({ state: "recorded" })),
    bind = vi.fn(async () => ({
      id: source,
      kind: "radarr",
      writeEpoch: "epoch",
      revision: "revision",
      baseUrl: "https://fixture.invalid/",
    }));
  status.mockReset();
  const evidence = {
    state: "observed",
    source,
    operationId,
    nativeCommandId: 71,
    status: "completed",
    queuedAt: time,
    observedAt: time,
    identity: "current-activation-command-target",
    transfer: "not-checked",
    file: "not-checked",
  };
  status.mockResolvedValue(evidence);
  const run = createSchedulerReconciliation({
    store: {
      readSchedulerReceipt: read,
      listSchedulerReceipts: list,
      reconcileSchedulerReceipt: reconcile,
      readActiveArrWriteBinding: bind,
      readActiveArrWriteKey: vi.fn(),
    },
    approval: {
      find: () => ({
        baseUrl: "https://fixture.invalid/",
        address: "192.168.10.2",
        keySha256: "b".repeat(64),
      }),
      admit: vi.fn(),
    },
    openEnvelope: vi.fn(),
  } as unknown as Parameters<typeof createSchedulerReconciliation>[0]);
  return {
    run: () => run(new AbortController().signal),
    read,
    list,
    reconcile,
    bind,
    status,
    evidence,
    revoke: () => {
      current = null;
    },
  };
}
test("independent terminal observation reconciles the exact accepted scheduler receipt without a session", async () => {
  const f = fixture();
  await f.run();
  expect(f.reconcile).toHaveBeenCalledWith(
    expect.objectContaining({
      ruleId,
      runId,
      operationId,
      nativeCommandId: 71,
      terminalStatus: "completed",
    }),
  );
});
test("wrong identity, non-terminal or revoked consent cannot reconcile", async () => {
  const f = fixture();
  f.status.mockResolvedValueOnce({ ...f.evidence, nativeCommandId: 72 });
  await f.run();
  f.status.mockResolvedValueOnce({ ...f.evidence, status: "started" });
  await f.run();
  f.status.mockImplementationOnce(async () => {
    f.revoke();
    return f.evidence;
  });
  await f.run();
  expect(f.reconcile).not.toHaveBeenCalled();
});
