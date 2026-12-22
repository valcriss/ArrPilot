import { expect, test, vi } from "vitest";
import { createCommandLedgerCoordinator } from "./command-ledger-coordinator.js";
import type { CommandLedgerResult, CommandReceipt } from "@arrpilot/database";

const operationId = "f6f5f4f3-a2a1-4b04-8712-010203040506";
const q = {
  sourceId: "films",
  operationId,
  operation: "targeted-search",
  channel: "mcp",
  target: { kind: "film", movieId: 8, tmdbId: 401 },
} as const;
const receipt: CommandReceipt = {
  ...q,
  state: "reserved",
  reason: "confirmed-intent",
  createdAt: "2026-12-22T00:00:00Z",
  updatedAt: "2026-12-22T00:00:00Z",
  dispatchAdmittedAt: null,
  nativeCommandId: null,
  transfer: "not-checked",
  file: "not-checked",
  events: [],
};
const recorded: CommandLedgerResult = { state: "recorded", receipt };
const claimed: CommandLedgerResult = {
  state: "claimed",
  claimId: "fixture-claim",
  receipt: { ...receipt, state: "dispatching" },
};
const admitted: CommandLedgerResult = { state: "admitted" };
const accepted: CommandLedgerResult = {
  state: "recorded",
  receipt: { ...receipt, state: "accepted", nativeCommandId: 71 },
};
const unknown: CommandLedgerResult = {
  state: "recorded",
  receipt: { ...receipt, state: "outcome-unknown" },
};

test("uses a canonical reserved intent and never replays transport or claims an existing record", async () => {
  const journal = {
    runArrCommandLedger: vi
      .fn()
      .mockResolvedValueOnce(recorded)
      .mockResolvedValueOnce(claimed)
      .mockResolvedValueOnce(admitted)
      .mockResolvedValueOnce(accepted)
      .mockResolvedValue({ state: "replayed", receipt: accepted.receipt }),
  };
  const transport = vi.fn(
    async () => ({ status: "accepted", nativeCommandId: 71 }) as const,
  );
  const attempt = createCommandLedgerCoordinator(
    journal,
    async () => true,
    transport,
  );
  expect(await attempt("user", q)).toEqual({
    state: "journal-result",
    result: accepted,
  });
  expect(transport).toHaveBeenCalledExactlyOnceWith(q);
  expect(journal.runArrCommandLedger.mock.calls.map((c) => c[1])).toEqual([
    "reserve",
    "claim",
    "admit-dispatch",
    "settle",
  ]);
  expect(await attempt("user", q)).toMatchObject({
    state: "journal-result",
    result: { state: "replayed" },
  });
  expect(transport).toHaveBeenCalledTimes(1);
});

test("timeout and malformed acceptance become unknown, and a failed journal result is not repeated", async () => {
  for (const adapter of [
    vi.fn(async () => {
      throw Error("private response");
    }),
    vi.fn(async () => ({ status: "accepted" }) as const),
    vi.fn(async () => ({ status: "unknown" }) as const),
  ]) {
    const journal = {
      runArrCommandLedger: vi
        .fn()
        .mockResolvedValueOnce(recorded)
        .mockResolvedValueOnce(claimed)
        .mockResolvedValueOnce(admitted)
        .mockResolvedValueOnce(unknown),
    };
    expect(
      await createCommandLedgerCoordinator(
        journal,
        async () => true,
        adapter,
      )("user", q),
    ).toEqual({ state: "journal-result", result: unknown });
    expect(journal.runArrCommandLedger).toHaveBeenLastCalledWith(
      "user",
      "settle",
      {
        sourceId: "films",
        operationId,
        claimId: "fixture-claim",
        outcome: "outcome-unknown",
      },
    );
    expect(adapter).toHaveBeenCalledTimes(1);
  }
  const broken = {
    runArrCommandLedger: vi
      .fn()
      .mockResolvedValueOnce(recorded)
      .mockResolvedValueOnce(claimed)
      .mockResolvedValueOnce(admitted)
      .mockRejectedValueOnce(Error("private database")),
  };
  const transport = vi.fn(
    async () => ({ status: "accepted", nativeCommandId: 71 }) as const,
  );
  expect(
    await createCommandLedgerCoordinator(
      broken,
      async () => true,
      transport,
    )("user", q),
  ).toEqual({ state: "needs-reconciliation" });
  expect(transport).toHaveBeenCalledTimes(1);
});
test("permission loss, held journal and failed admission never reach adapter", async () => {
  const transport = vi.fn(async () => ({ status: "rejected" }) as const);
  const journal = {
    runArrCommandLedger: vi
      .fn()
      .mockResolvedValue({ state: "held", reason: "restored" }),
  };
  expect(
    await createCommandLedgerCoordinator(
      journal,
      async () => false,
      transport,
    )("user", q),
  ).toEqual({ state: "not-submitted" });
  expect(journal.runArrCommandLedger).not.toHaveBeenCalled();
  expect(
    await createCommandLedgerCoordinator(
      journal,
      async () => true,
      transport,
    )("user", q),
  ).toMatchObject({ state: "journal-result", result: { state: "held" } });
  const afterClaim = {
    runArrCommandLedger: vi
      .fn()
      .mockResolvedValueOnce(recorded)
      .mockResolvedValueOnce(claimed)
      .mockResolvedValueOnce(unknown),
  };
  const permission = vi
    .fn()
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(true)
    .mockResolvedValue(false);
  expect(
    await createCommandLedgerCoordinator(
      afterClaim,
      permission,
      transport,
    )("user", q),
  ).toEqual({ state: "journal-result", result: unknown });
  const beforeAdmission = {
    runArrCommandLedger: vi
      .fn()
      .mockResolvedValueOnce(recorded)
      .mockResolvedValueOnce(claimed)
      .mockResolvedValueOnce({ state: "not-claimable" })
      .mockResolvedValueOnce(unknown),
  };
  expect(
    await createCommandLedgerCoordinator(
      beforeAdmission,
      async () => true,
      transport,
    )("user", q),
  ).toEqual({ state: "journal-result", result: unknown });
  expect(transport).not.toHaveBeenCalled();
});

test("a mismatched persisted target or post-claim intent cannot reach the fixture adapter", async () => {
  const transport = vi.fn(async () => ({ status: "rejected" }) as const);
  const otherReceipt = { ...receipt, target: { ...q.target, movieId: 99 } };
  const badReserve = {
    runArrCommandLedger: vi
      .fn()
      .mockResolvedValue({ state: "recorded", receipt: otherReceipt }),
  };
  expect(
    await createCommandLedgerCoordinator(
      badReserve,
      async () => true,
      transport,
    )("user", q),
  ).toEqual({ state: "needs-reconciliation" });
  expect(badReserve.runArrCommandLedger).toHaveBeenCalledTimes(1);
  const badClaim = {
    runArrCommandLedger: vi
      .fn()
      .mockResolvedValueOnce(recorded)
      .mockResolvedValueOnce({
        ...claimed,
        receipt: { ...otherReceipt, state: "dispatching" },
      }),
  };
  expect(
    await createCommandLedgerCoordinator(
      badClaim,
      async () => true,
      transport,
    )("user", q),
  ).toEqual({ state: "needs-reconciliation" });
  expect(badClaim.runArrCommandLedger).toHaveBeenCalledTimes(2);
  expect(transport).not.toHaveBeenCalled();
});
