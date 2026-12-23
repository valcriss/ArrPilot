import { test, expect, vi } from "vitest";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createPrivateCommandReconciliation } from "./private-command-reconciliation.js";
import type { CommandReceipt } from "@arrpilot/database";
import type { CommandStatusOutput } from "./private-command-status.js";

const id = "arr-00000000-0000-0000-0000-000000000001",
  operationId = "f6f5f4f3-a2a1-4b04-8712-010203040506";
const baseUrl = "https://arr.fixture.invalid/",
  address = "192.168.10.2";
const approval = parsePrivateArrApproval({
  version: 1,
  sources: [{ draftId: id, baseUrl, address, keySha256: "ab".repeat(32) }],
});
const writeEpoch = "a28aa3bb-85ac-4a2e-901e-aa1a7f6dbe80",
  revision = "a".repeat(64);
const binding = { id, kind: "radarr" as const, baseUrl, revision, writeEpoch };
const at = new Date().toISOString();
const receipt: CommandReceipt = {
  sourceId: id,
  operationId,
  sourceBinding: "current-activation",
  channel: "web",
  operation: "targeted-search",
  target: { kind: "film", movieId: 8, tmdbId: 401 },
  state: "accepted",
  reason: "adapter-accepted",
  createdAt: at,
  updatedAt: at,
  dispatchAdmittedAt: at,
  nativeCommandId: 71,
  file: "not-checked",
  transfer: "not-checked",
  events: [
    {
      sequence: 1,
      state: "reserved",
      origin: "actor",
      reason: "confirmed-intent",
      observedAt: at,
    },
  ],
};
const terminal: CommandStatusOutput = {
  source: id,
  operationId,
  state: "observed",
  status: "completed",
  identity: "current-activation-command-target",
  queuedAt: at,
  observedAt: at,
  nativeCommandId: 71,
  transfer: "not-checked",
  file: "not-checked",
};
const reconciled: CommandReceipt = {
  ...receipt,
  reconciliation: {
    status: "completed",
    queuedAt: at,
    observedAt: at,
    recordedAt: at,
    evidence: "current-activation-terminal-native-command",
  },
};
const query = { source: id, operationId };
function fixture() {
  const stamp = vi.fn(async () => binding as typeof binding | null);
  const observe = vi.fn(async () => terminal as CommandStatusOutput | null);
  const journal = vi.fn(async (_actor: unknown, action: string) =>
    action === "read"
      ? { state: "visible" as const, receipt }
      : { state: "recorded" as const, receipt: reconciled },
  );
  const signedIn = vi.fn(async () => true);
  const permission = {
    signal: new AbortController().signal,
    stillSignedIn: signedIn,
  };
  const run = createPrivateCommandReconciliation({
    approval,
    openEnvelope: () => null,
    store: {
      readActiveArrWriteBinding: stamp,
      readActiveArrWriteKey: vi.fn(async () => null),
      runArrCommandLedger: journal,
    },
    observe,
  });
  return { run, stamp, observe, journal, permission, signedIn };
}
test("explicit terminal proof records only the exact existing receipt; replay returns independent evidence", async () => {
  const f = fixture();
  expect(await f.run("admin", query, f.permission)).toEqual({
    state: "reconciled",
    receipt: reconciled,
  });
  expect(f.observe).toHaveBeenCalledOnce();
  expect(f.journal).toHaveBeenLastCalledWith("admin", "reconcile-targeted", {
    sourceId: id,
    operationId,
    writeEpoch,
    receiptUpdatedAtMs: Date.parse(at),
    nativeCommandId: 71,
    queuedAtMs: Date.parse(at),
    observedAtMs: Date.parse(at),
    terminalStatus: "completed",
  });
  f.journal.mockResolvedValue({ state: "visible", receipt: reconciled });
  expect(await f.run("admin", query, f.permission)).toEqual({
    state: "reconciled",
    receipt: reconciled,
  });
  expect(f.observe).toHaveBeenCalledOnce();
});
test("no write approval, changed epoch or wrong receipt cannot record terminal evidence", async () => {
  const f = fixture(),
    denied = { state: "not-reconciled", reason: "not-verified" };
  expect(
    await f.run("admin", { ...query, nativeCommandId: 71 }, f.permission),
  ).toEqual(denied);
  f.stamp.mockResolvedValueOnce(null);
  expect(await f.run("admin", query, f.permission)).toEqual(denied);
  expect(f.observe).not.toHaveBeenCalled();
  f.stamp.mockResolvedValueOnce(binding).mockResolvedValueOnce({
    ...binding,
    writeEpoch: "b28aa3bb-85ac-4a2e-901e-aa1a7f6dbe80",
  });
  expect(await f.run("admin", query, f.permission)).toEqual(denied);
  expect(f.journal.mock.calls.every(([, a]) => a === "read")).toBe(true);
  f.journal.mockResolvedValueOnce({
    state: "visible",
    receipt: { ...receipt, sourceBinding: "changed" },
  });
  expect(await f.run("admin", query, f.permission)).toEqual(denied);
  f.observe.mockResolvedValueOnce({ ...terminal, nativeCommandId: 99 });
  expect(await f.run("admin", query, f.permission)).toEqual(denied);
  f.journal.mockResolvedValueOnce({
    state: "visible",
    receipt: { ...receipt, state: "outcome-unknown" },
  });
  expect(await f.run("admin", query, f.permission)).toEqual(denied);
  expect(f.journal.mock.calls.every(([, a]) => a === "read")).toBe(true);
});
test("queued, started and orphaned are not terminal proof; authorization loss stops before mutation", async () => {
  const f = fixture();
  for (const status of ["queued", "started", "orphaned"] as const) {
    f.observe.mockResolvedValueOnce({ ...terminal, status });
    expect(await f.run("admin", query, f.permission)).toEqual({
      state: "not-reconciled",
      reason: "not-terminal",
    });
  }
  expect(f.journal.mock.calls.every(([, a]) => a === "read")).toBe(true);
  f.observe.mockImplementationOnce(async () => {
    f.signedIn.mockResolvedValue(false);
    return terminal;
  });
  expect(await f.run("admin", query, f.permission)).toMatchObject({
    state: "not-reconciled",
  });
  expect(f.journal.mock.calls.every(([, a]) => a === "read")).toBe(true);
});
