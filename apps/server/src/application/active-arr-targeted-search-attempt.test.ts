import { expect, test, vi } from "vitest";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createActiveArrTargetedSearchAttempt } from "./active-arr-targeted-search-attempt.js";
import type { CommandReceipt } from "@arrpilot/database";
const id = "arr-00000000-0000-0000-0000-000000000001",
  baseUrl = "https://arr.fixture.invalid/",
  address = "192.168.10.2",
  revision = "a".repeat(64),
  operationId = "f6f5f4f3-a2a1-4b04-8712-010203040506";
const target = { kind: "film" as const, movieId: 8, tmdbId: 401 };
const q = {
  sourceId: id,
  revision,
  writeEpoch: "a28aa3bb-85ac-4a2e-901e-aa1a7f6dbe80",
  operationId,
  channel: "web" as const,
  target,
};
const pin = parsePrivateArrApproval({
  version: 1,
  sources: [{ draftId: id, baseUrl, address, keySha256: "ab".repeat(32) }],
});
const binding = {
  id,
  kind: "radarr" as const,
  baseUrl,
  revision,
  writeEpoch: q.writeEpoch,
};
function fixture() {
  const stamp = vi.fn<
    Parameters<
      typeof createActiveArrTargetedSearchAttempt
    >[0]["store"]["readActiveArrWriteBinding"]
  >(async () => null);
  const key = Buffer.from("fake-key"),
    readKey = vi.fn(async () => key),
    journal = vi.fn();
  const valid = vi.fn(async () => true),
    permission = {
      signal: new AbortController().signal,
      stillAuthorized: valid,
      beforeDispatch: async () => true,
    };
  const dispatch = vi.fn(async () => ({
    status: 201,
    contentType: "application/json",
    body: Buffer.from(
      JSON.stringify({
        id: 71,
        name: "MoviesSearch",
        body: { movieIds: [8] },
        queued: new Date().toISOString(),
        status: "queued",
      }),
    ),
  }));
  const connect = vi.fn(async () => ({
    peer: () => ({
      address,
      port: 443,
      tls: {
        authorized: true,
        identity: "arr.fixture.invalid",
        protocol: "TLSv1.3",
      },
    }),
    close: () => undefined,
    dispatch,
  }));
  const run = createActiveArrTargetedSearchAttempt({
    approval: pin,
    store: {
      readActiveArrWriteBinding: stamp,
      readActiveArrWriteKey: readKey,
      runArrCommandLedger: journal,
    },
    openEnvelope: () => null,
    connect,
  });
  return {
    run,
    stamp,
    key,
    readKey,
    journal,
    valid,
    permission,
    dispatch,
    connect,
  };
}
test("read-only activation, unconfirmed intent and wrong revision never reserve or contact Arr", async () => {
  const f = fixture();
  expect(await f.run("admin", q, f.permission)).toEqual({
    state: "not-submitted",
  });
  expect(f.journal).not.toHaveBeenCalled();
  expect(f.connect).not.toHaveBeenCalled();
  expect(f.readKey).not.toHaveBeenCalled();
  f.stamp.mockResolvedValue(binding);
  f.valid.mockResolvedValueOnce(false);
  expect(await f.run("admin", q, f.permission)).toEqual({
    state: "not-submitted",
  });
  expect(
    await f.run("admin", { ...q, revision: "b".repeat(64) }, f.permission),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.run("admin", { ...q, rawCommand: "RefreshMovie" }, f.permission),
  ).toEqual({ state: "not-submitted" });
  expect(f.journal).not.toHaveBeenCalled();
  expect(f.connect).not.toHaveBeenCalled();
});
test("trusted confirmed exact write binding passes durable reserve, claim and admission; lost grant stops before key", async () => {
  const f = fixture(),
    t = new Date().toISOString();
  f.stamp.mockResolvedValue(binding);
  const receipt: CommandReceipt = {
    sourceId: id,
    operationId,
    channel: "web",
    target,
    operation: "targeted-search",
    state: "reserved",
    reason: "confirmed-intent",
    createdAt: t,
    updatedAt: t,
    dispatchAdmittedAt: null,
    nativeCommandId: null,
    transfer: "not-checked",
    file: "not-checked",
    events: [],
  };
  const accepted = {
    ...receipt,
    state: "accepted" as const,
    nativeCommandId: 71,
  };
  f.journal
    .mockResolvedValueOnce({ state: "recorded", receipt })
    .mockResolvedValueOnce({
      state: "claimed",
      claimId: "fixture-claim",
      receipt: { ...receipt, state: "dispatching" },
    })
    .mockResolvedValueOnce({ state: "admitted" })
    .mockResolvedValueOnce({ state: "recorded", receipt: accepted });
  expect(await f.run("admin", q, f.permission)).toMatchObject({
    state: "journal-result",
    result: {
      state: "recorded",
      receipt: { state: "accepted", nativeCommandId: 71 },
    },
  });
  expect(f.dispatch).toHaveBeenCalledTimes(1);
  expect(f.readKey).toHaveBeenCalledExactlyOnceWith(
    "admin",
    id,
    baseUrl,
    address,
    expect.any(Buffer),
    expect.any(Function),
    revision,
    q.writeEpoch,
  );
  expect(f.key.every((b) => b === 0)).toBe(true);
  expect(f.journal.mock.calls.map((c) => c[1])).toEqual([
    "reserve",
    "claim",
    "admit-dispatch",
    "settle",
  ]);
  const revoked = fixture();
  revoked.stamp.mockResolvedValue(binding);
  revoked.journal
    .mockResolvedValueOnce({ state: "recorded", receipt })
    .mockResolvedValueOnce({
      state: "claimed",
      claimId: "fixture-claim",
      receipt: { ...receipt, state: "dispatching" },
    })
    .mockImplementationOnce(async () => {
      revoked.stamp.mockResolvedValue(null);
      return { state: "admitted" };
    })
    .mockResolvedValueOnce({
      state: "recorded",
      receipt: { ...receipt, state: "outcome-unknown" },
    });
  expect(await revoked.run("admin", q, revoked.permission)).toMatchObject({
    state: "journal-result",
    result: { receipt: { state: "outcome-unknown" } },
  });
  expect(revoked.connect).not.toHaveBeenCalled();
  expect(revoked.readKey).not.toHaveBeenCalled();
});

test("custom Web intent carries the same dedicated source and epoch proof to every journal and key admission; never MCP", async () => {
  const f = fixture(),
    t = new Date().toISOString();
  f.stamp.mockResolvedValue(binding);
  const delegated = {
    channel: "web" as const,
    operation: "targeted-search" as const,
    roleKey: "custom:family",
    roleRevision: 1,
    assignmentRevision: 2,
    sessionDigest: Buffer.alloc(32, 7),
  };
  const permission = { ...f.permission, customCommand: delegated };
  expect(await f.run("family", { ...q, channel: "mcp" }, permission)).toEqual({
    state: "not-submitted",
  });
  expect(
    await f.run("family", q, {
      ...permission,
      customCommand: {
        ...delegated,
        expectedEpoch: "11111111-2222-4333-8444-555555555555",
      },
    }),
  ).toEqual({ state: "not-submitted" });
  expect(f.journal).not.toHaveBeenCalled();
  const r: CommandReceipt = {
    sourceId: id,
    operationId,
    channel: "web",
    target,
    operation: "targeted-search",
    state: "reserved",
    reason: "confirmed-intent",
    createdAt: t,
    updatedAt: t,
    dispatchAdmittedAt: null,
    nativeCommandId: null,
    transfer: "not-checked",
    file: "not-checked",
    events: [],
  };
  f.journal
    .mockResolvedValueOnce({ state: "recorded", receipt: r })
    .mockResolvedValueOnce({
      state: "claimed",
      claimId: "fixture-claim",
      receipt: { ...r, state: "dispatching" },
    })
    .mockResolvedValueOnce({ state: "admitted" })
    .mockResolvedValueOnce({
      state: "recorded",
      receipt: { ...r, state: "accepted", nativeCommandId: 71 },
    });
  expect(await f.run("family", q, permission)).toMatchObject({
    state: "journal-result",
    result: { receipt: { state: "accepted" } },
  });
  const expected = { ...delegated, sourceId: id, expectedEpoch: q.writeEpoch };
  expect(f.journal.mock.calls.map((c) => c[3])).toEqual([
    expected,
    expected,
    expected,
    expected,
  ]);
  expect(
    f.stamp.mock.calls.every(
      (c) => JSON.stringify(c[6]) === JSON.stringify(expected),
    ),
  ).toBe(true);
  expect(f.readKey).toHaveBeenCalledWith(
    "family",
    id,
    baseUrl,
    address,
    expect.any(Buffer),
    expect.any(Function),
    revision,
    q.writeEpoch,
    expected,
  );
  expect(f.dispatch).toHaveBeenCalledTimes(1);
});
