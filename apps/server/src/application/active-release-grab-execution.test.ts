import { expect, test, vi } from "vitest";
import { createHash } from "node:crypto";
import type { CommandReceipt } from "@arrpilot/database";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createActiveReleaseGrabExecution } from "./active-release-grab-execution.js";
import { withTransientNativeReleaseGrab } from "./private-release-grab-material.js";

const sourceId = "arr-11111111-2222-4333-8444-555555555555",
  baseUrl = "https://films.fixture.invalid:9443/arr/",
  address = "10.8.4.2";
const target = { kind: "film" as const, movieId: 8, tmdbId: 401 };
const id = {
  sourceId,
  operationId: "11111111-2222-4333-8444-555555555555",
  target,
};
const revision = "a".repeat(64),
  activationId = "22222222-3333-4444-8555-666666666666",
  writeEpoch = "33333333-4444-4555-8666-777777777777";
const native = { guid: "opaque-fixture-reference", indexerId: 7 };
const t = new Date().toISOString();
const receipt: CommandReceipt = {
  ...id,
  operation: "release-grab",
  channel: "web",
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
function fixture() {
  const pin = Buffer.from("fake-key"),
    keySha256 = createHash("sha256").update(pin).digest("hex");
  const approval = parsePrivateArrApproval({
    version: 1,
    sources: [{ draftId: sourceId, baseUrl, address, keySha256 }],
  });
  const cap = {
    actor: "owner",
    channel: "web" as const,
    sessionDigest: Buffer.alloc(32, 3),
    revision,
    activationId,
    writeEpoch,
    signal: new AbortController().signal,
    stillSignedIn: vi.fn(async () => true),
    stillChannelAuthorized: vi.fn(async () => true),
  };
  const grant = {
    id: sourceId,
    revision,
    activationId,
    writeEpoch,
    enabled: true,
    writeHeld: false,
  };
  const accepted = {
    ...receipt,
    state: "accepted" as const,
    reason: "adapter-accepted",
  };
  const unknown = {
    ...receipt,
    state: "outcome-unknown" as const,
    reason: "ambiguous-response",
  };
  const ledger = vi
    .fn()
    .mockResolvedValueOnce({ state: "recorded", receipt })
    .mockResolvedValueOnce({
      state: "claimed",
      claimId: "fixture-claim",
      receipt: { ...receipt, state: "dispatching" },
    })
    .mockResolvedValueOnce({ state: "admitted" })
    .mockResolvedValueOnce({ state: "recorded", receipt: accepted })
    .mockResolvedValue({ state: "replayed", receipt: accepted });
  const store = {
    readReleaseGrabAccess: vi.fn(async () => grant),
    readActiveReleaseGrabKey: vi.fn(async () => Buffer.from(pin)),
    runArrCommandLedger: ledger,
  };
  const dispatch = vi.fn(async () => ({
    status: 200,
    contentType: "application/json",
    body: Buffer.from(JSON.stringify(native)),
  }));
  const connect = vi.fn(async () => ({
    peer: () => ({
      address,
      port: 9443,
      tls: {
        authorized: true,
        identity: "films.fixture.invalid",
        protocol: "TLSv1.3",
      },
    }),
    dispatch,
    close: () => undefined,
  }));
  const options = { store, approval, openEnvelope: () => null, connect };
  const execute = createActiveReleaseGrabExecution({
    ...options,
    nativeQualified: () => true,
  });
  return { options, store, cap, grant, ledger, dispatch, execute, unknown };
}
test("native qualification is off by default; exact channel consent and dedicated epoch precede even a reservation", async () => {
  const f = fixture();
  await withTransientNativeReleaseGrab(id, native, async (selection) => {
    expect(
      await createActiveReleaseGrabExecution(f.options)(
        f.cap,
        selection,
        () => true,
      ),
    ).toEqual({ state: "not-submitted" });
    expect(
      await f.execute({ ...f.cap, writeEpoch: "bad" }, selection, () => true),
    ).toEqual({ state: "not-submitted" });
    f.cap.stillChannelAuthorized.mockResolvedValue(false);
    expect(await f.execute(f.cap, selection, () => true)).toEqual({
      state: "not-submitted",
    });
    f.cap.stillChannelAuthorized.mockResolvedValue(true);
    f.store.readReleaseGrabAccess.mockResolvedValue({
      ...f.grant,
      enabled: false,
    });
    expect(await f.execute(f.cap, selection, () => true)).toEqual({
      state: "not-submitted",
    });
    expect(f.ledger).not.toHaveBeenCalled();
    expect(f.dispatch).not.toHaveBeenCalled();
    return true;
  });
});
test("durable admission precedes one native release POST; repeated op id cannot send again", async () => {
  const f = fixture();
  await withTransientNativeReleaseGrab(id, native, async (selection) => {
    expect(await f.execute(f.cap, selection, () => true)).toMatchObject({
      state: "journal-result",
      result: {
        state: "recorded",
        receipt: {
          state: "accepted",
          transfer: "not-checked",
          file: "not-checked",
        },
      },
    });
    expect(f.ledger.mock.calls.map((c) => c[1])).toEqual([
      "reserve",
      "claim",
      "admit-dispatch",
      "settle",
    ]);
    expect(f.ledger.mock.calls[0]?.[2]).toMatchObject({
      ...id,
      operation: "release-grab",
      channel: "web",
    });
    expect(JSON.stringify(f.ledger.mock.calls)).not.toContain(
      "opaque-fixture-reference",
    );
    expect(f.store.readActiveReleaseGrabKey).toHaveBeenCalledTimes(1);
    expect(f.dispatch).toHaveBeenCalledTimes(1);
    expect(await f.execute(f.cap, selection, () => true)).toMatchObject({
      state: "journal-result",
      result: { state: "replayed" },
    });
    expect(f.dispatch).toHaveBeenCalledTimes(1);
    return true;
  });
});
test("revoked grant after admission produces uncertain receipt, never retry; credential material still transient", async () => {
  const f = fixture();
  f.ledger
    .mockReset()
    .mockResolvedValueOnce({ state: "recorded", receipt })
    .mockResolvedValueOnce({
      state: "claimed",
      claimId: "fixture-claim",
      receipt: { ...receipt, state: "dispatching" },
    })
    .mockResolvedValueOnce({ state: "admitted" })
    .mockResolvedValueOnce({ state: "recorded", receipt: f.unknown });
  f.dispatch.mockImplementationOnce(async () => {
    f.store.readReleaseGrabAccess.mockResolvedValue({
      ...f.grant,
      enabled: false,
    });
    return {
      status: 200,
      contentType: "application/json",
      body: Buffer.from(JSON.stringify(native)),
    };
  });
  await withTransientNativeReleaseGrab(id, native, async (selection) => {
    expect(await f.execute(f.cap, selection, () => true)).toMatchObject({
      state: "journal-result",
      result: { receipt: { state: "outcome-unknown" } },
    });
    expect(f.ledger.mock.calls.at(-1)?.[2]).toMatchObject({
      outcome: "outcome-unknown",
    });
    expect(f.dispatch).toHaveBeenCalledTimes(1);
    expect(await f.execute(f.cap, selection, () => true)).toEqual({
      state: "not-submitted",
    });
    expect(f.dispatch).toHaveBeenCalledTimes(1);
    return true;
  });
});
