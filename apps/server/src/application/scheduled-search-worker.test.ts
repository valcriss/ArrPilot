import { expect, test, vi, beforeEach } from "vitest";
import type {
  SchedulerRunBinding,
  CommandReceipt,
  CommandLedgerResult,
  WorkerAction,
  WorkerRequest,
} from "@arrpilot/database";
const dispatch = vi.hoisted(() => vi.fn());
vi.mock("./verified-targeted-search-command.js", () => ({
  createVerifiedTargetedSearchTransport: () => () => dispatch,
}));
import { createScheduledSearchWorker } from "./scheduled-search-worker.js";
const source = "arr-abcdefab-1234-1234-1234-123456789abc",
  activation = "550e8400-e29b-41d4-a716-446655440000",
  epoch = "550e8400-e29b-41d4-a716-446655440001",
  ruleId = "550e8400-e29b-41d4-a716-446655440002",
  runId = "550e8400-e29b-41d4-a716-446655440003",
  claimId = "550e8400-e29b-41d4-a716-446655440004";
const targets = [1, 2].map((n) => ({
  key: String(n).repeat(64),
  target: { kind: "film" as const, movieId: n, tmdbId: n + 100 },
  profileRevision: "a".repeat(64),
  priority: 51 - n,
}));
const rule = { ruleId, sourceId: source, activationId: activation };
const ctx: SchedulerRunBinding = {
  ruleId,
  runId,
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
    perRun: 2,
    perDay: 50,
    cooldownMs: 86400000,
    mode: "missing",
    targets,
    execution: "not-attempted",
  },
};
function fixture() {
  const due = vi.fn(async () => [rule]),
    current = vi.fn(async () => ctx as SchedulerRunBinding | null);
  const claim = vi.fn(async () => ({
    state: "claimed" as const,
    ruleId,
    runId,
    claimId,
    dueAtMs: Date.now(),
    draft: ctx.draft,
  }));
  const finish = vi.fn(async () => true);
  const bind = {
    id: source,
    baseUrl: "https://fixture.invalid/",
    revision: "b".repeat(64),
    kind: "radarr" as const,
    writeEpoch: epoch,
  };
  const binding = vi.fn(async () => bind);
  const cmd = vi.fn(
    async (
      _id: string,
      _claim: string,
      action: WorkerAction,
      request: WorkerRequest,
    ): Promise<CommandLedgerResult> => {
      const t = targets.find((x) => x.key === request.targetKey)!;
      const receipt: CommandReceipt = {
        operationId:
          t.target.movieId === 1
            ? "550e8400-e29b-41d4-a716-446655440005"
            : "550e8400-e29b-41d4-a716-446655440006",
        sourceId: source,
        operation: "targeted-search",
        sourceBinding: "current-activation",
        channel: "scheduler",
        schedulerRunId: runId,
        target: t.target,
        state:
          action === "reserve"
            ? "reserved"
            : action === "settle"
              ? (request.outcome ?? "outcome-unknown")
              : "dispatching",
        reason: "fixture",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        dispatchAdmittedAt: null,
        nativeCommandId: request.nativeCommandId ?? null,
        transfer: "not-checked",
        file: "not-checked",
        events: [],
      };
      if (action === "claim")
        return {
          state: "claimed",
          receipt,
          claimId: "550e8400-e29b-41d4-a716-446655440007",
        };
      if (action === "admit-dispatch") return { state: "admitted" };
      return { state: "recorded", receipt };
    },
  );
  const health = vi.fn(async () => ({
    sourceId: source,
    activationId: activation,
    observedAtMs: Date.now(),
    state: "ready" as const,
  }));
  const observe = vi.fn(
    async (
      _r: SchedulerRunBinding,
      _c: string,
      t: (typeof targets)[number],
    ) => ({
      state: "eligible" as const,
      targetKey: t.key,
      observedAtMs: Date.now(),
    }),
  );
  const options = {
    store: {
      listDueSchedulerRules: due,
      claimSchedulerRun: claim,
      readSchedulerRun: current,
      finishSchedulerRun: finish,
      runSchedulerCommand: cmd,
      readActiveArrWriteBinding: binding,
      readActiveArrWriteKey: vi.fn(async () => Buffer.from("fake")),
      runPersonalMediaPreference: vi.fn(),
    },
    approval: {
      find: () => ({
        baseUrl: bind.baseUrl,
        address: "192.168.10.2",
        keySha256: "c".repeat(64),
      }),
      admit: vi.fn(),
    },
    openEnvelope: vi.fn(),
    observeHealth: health,
    observe,
  } as unknown as Parameters<typeof createScheduledSearchWorker>[0];
  return {
    run: createScheduledSearchWorker(options),
    due,
    current,
    claim,
    finish,
    cmd,
    binding,
    health,
    observe,
  };
}
beforeEach(() => {
  dispatch.mockReset();
  dispatch.mockResolvedValue({ status: "accepted", nativeCommandId: 71 });
});
test("worker's current durable claim reserves, admits, reobserves and settles exact singleton scheduler commands", async () => {
  const f = fixture();
  expect(await f.run(new AbortController().signal)).toEqual({
    state: "cycle-reviewed",
  });
  expect(f.cmd.mock.calls.map((x) => x[2])).toEqual([
    "reserve",
    "claim",
    "admit-dispatch",
    "settle",
    "reserve",
    "claim",
    "admit-dispatch",
    "settle",
  ]);
  expect(f.observe).toHaveBeenCalledTimes(4);
  expect(dispatch).toHaveBeenCalledTimes(2);
  expect(dispatch.mock.calls[0]?.[0]).toMatchObject({
    channel: "scheduler",
    schedulerRunId: runId,
    sourceId: source,
    target: targets[0]!.target,
  });
  expect(f.finish).toHaveBeenCalledWith(runId, claimId, "cycle-finished");
});
test("unknown native response stops the remainder and cannot resume it", async () => {
  const f = fixture();
  dispatch.mockResolvedValueOnce({ status: "unknown" });
  expect(await f.run(new AbortController().signal)).toEqual({
    state: "cycle-reviewed",
  });
  expect(dispatch).toHaveBeenCalledOnce();
  expect(f.cmd.mock.calls.map((x) => x[2])).toEqual([
    "reserve",
    "claim",
    "admit-dispatch",
    "settle",
  ]);
  expect(f.finish).toHaveBeenCalledWith(runId, claimId, "uncertain");
});
test("changed second observation after admission blocks the POST and records uncertainty", async () => {
  const f = fixture();
  f.observe
    .mockImplementationOnce(async (_r, _c, t) => ({
      state: "eligible",
      targetKey: t.key,
      observedAtMs: Date.now(),
    }))
    .mockImplementationOnce(async (_r, _c, t) => ({
      state: "profile-changed" as unknown as "eligible",
      targetKey: t.key,
      observedAtMs: Date.now(),
    }));
  await f.run(new AbortController().signal);
  expect(dispatch).not.toHaveBeenCalled();
  expect(f.cmd.mock.calls.at(-1)?.[3]).toMatchObject({
    outcome: "outcome-unknown",
  });
  expect(f.finish).toHaveBeenCalledWith(runId, claimId, "uncertain");
});
test.each([
  "achieved",
  "skip",
  "profile-changed",
  "unavailable",
  "invalid-evidence",
] as const)("never dispatches on %s evidence", async (state) => {
  const f = fixture();
  f.observe.mockImplementation(async (_r, _c, t) => ({
    state: state as unknown as "eligible",
    targetKey: t.key,
    observedAtMs: Date.now(),
  }));
  await f.run(new AbortController().signal);
  expect(dispatch).not.toHaveBeenCalled();
  expect(f.cmd).not.toHaveBeenCalled();
  expect(f.finish).toHaveBeenCalledWith(
    runId,
    claimId,
    state === "achieved"
      ? "target-achieved"
      : state === "skip"
        ? "cycle-finished"
        : state === "unavailable"
          ? "source-unavailable"
          : state,
  );
});
test("idle, invalid grant and health changes never authorize transport", async () => {
  const idle = fixture();
  idle.due.mockResolvedValueOnce([]);
  expect(await idle.run(new AbortController().signal)).toEqual({
    state: "idle",
  });
  const stale = fixture();
  stale.current.mockResolvedValueOnce(null);
  await stale.run(new AbortController().signal);
  expect(stale.finish).toHaveBeenCalledWith(runId, claimId, "invalid-evidence");
  const unavailable = fixture();
  unavailable.health.mockResolvedValueOnce({
    ...rule,
    state: "ready",
    observedAtMs: Date.now(),
    sourceId: "different",
  });
  expect(await unavailable.run(new AbortController().signal)).toEqual({
    state: "idle",
  });
  const maintenance = fixture();
  maintenance.health
    .mockResolvedValueOnce({
      ...rule,
      state: "ready",
      observedAtMs: Date.now(),
    })
    .mockResolvedValue({
      ...rule,
      state: "maintenance" as "ready",
      observedAtMs: Date.now(),
    });
  await maintenance.run(new AbortController().signal);
  expect(maintenance.finish).toHaveBeenCalledWith(
    runId,
    claimId,
    "maintenance",
  );
  expect(dispatch).not.toHaveBeenCalled();
});
