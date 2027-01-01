import { expect, test, vi } from "vitest";
import { createHash } from "node:crypto";
import type { CommandReceipt } from "@arrpilot/database";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createActiveReleaseGrabExecution } from "./active-release-grab-execution.js";
import { withTransientNativeReleaseGrab } from "./private-release-grab-material.js";
import { createReleaseEvidenceFingerprints } from "./private-release-evidence-fingerprint.js";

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

test("durable fingerprint is reserved before transport; missing confirmation of its storage or material blocks dispatch", async () => {
  const fingerprints = createReleaseEvidenceFingerprints(Buffer.alloc(32, 7));
  const material = {
    guid: native.guid,
    indexer: "Fixture",
    protocol: "usenet",
  };
  const first = fixture();
  const execute = createActiveReleaseGrabExecution({
    ...first.options,
    nativeQualified: () => true,
    fingerprints,
  });
  await withTransientNativeReleaseGrab(id, native, async (selection) => {
    expect(await execute(first.cap, selection, () => true)).toEqual({
      state: "not-submitted",
    });
    return true;
  });
  expect(first.ledger).not.toHaveBeenCalled();
  await withTransientNativeReleaseGrab(
    id,
    native,
    async (selection) => {
      expect(await execute(first.cap, selection, () => true)).toEqual({
        state: "needs-reconciliation",
      });
      return true;
    },
    material,
  );
  expect(first.ledger.mock.calls.map((c) => c[1])).toEqual(["reserve"]);
  expect(first.dispatch).not.toHaveBeenCalled();
  const f = fixture();
  f.ledger.mockReset();
  f.ledger
    .mockResolvedValueOnce({
      state: "recorded",
      receipt,
      releaseEvidenceRecorded: true,
    })
    .mockResolvedValueOnce({
      state: "claimed",
      claimId: "fixture-claim",
      receipt: { ...receipt, state: "dispatching" },
    })
    .mockResolvedValueOnce({ state: "admitted" })
    .mockResolvedValueOnce({
      state: "recorded",
      receipt: { ...receipt, state: "accepted", reason: "adapter-accepted" },
    });
  const signed = createActiveReleaseGrabExecution({
    ...f.options,
    nativeQualified: () => true,
    fingerprints,
  });
  await withTransientNativeReleaseGrab(
    id,
    native,
    async (selection) => {
      expect(await signed(f.cap, selection, () => true)).toMatchObject({
        state: "journal-result",
      });
      return true;
    },
    material,
  );
  const evidence = f.ledger.mock.calls[0]?.[2].releaseEvidence;
  expect(evidence.activationId).toBe(activationId);
  expect(
    fingerprints.compare(
      evidence.fingerprint,
      {
        actor: f.cap.actor,
        source: sourceId,
        activationId,
        operationId: id.operationId,
        target,
      },
      material,
    ),
  ).toEqual({ state: "match", basis: "reported-reference" });
  expect(JSON.stringify(f.ledger.mock.calls)).not.toContain(native.guid);
  expect(f.ledger.mock.calls.map((c) => c[1])).toEqual([
    "reserve",
    "claim",
    "admit-dispatch",
    "settle",
  ]);
  expect(f.dispatch).toHaveBeenCalledTimes(1);
});

test("delegated release execution passes exact Web proof and epoch separately from the native candidate", async () => {
  const f = fixture();
  const customRead = {
    sessionDigest: f.cap.sessionDigest,
    roleKey: "custom:family",
    roleRevision: 1,
    assignmentRevision: 2,
    permissions: ["library:read", "releases:search", "release:grab"] as const,
  };
  await withTransientNativeReleaseGrab(id, native, async (selection) => {
    expect(
      await f.execute(
        { ...f.cap, channel: "mcp", customRead },
        selection,
        () => true,
      ),
    ).toEqual({ state: "not-submitted" });
    expect(f.ledger).not.toHaveBeenCalled();
    expect(
      await f.execute({ ...f.cap, customRead }, selection, () => true),
    ).toMatchObject({
      state: "journal-result",
      result: { receipt: { state: "accepted" } },
    });
    const expected = {
      channel: "web",
      operation: "release-grab",
      roleKey: customRead.roleKey,
      roleRevision: 1,
      assignmentRevision: 2,
      sessionDigest: customRead.sessionDigest,
      sourceId,
      expectedEpoch: writeEpoch,
    };
    expect(f.ledger.mock.calls.map((c) => c[3])).toEqual([
      expected,
      expected,
      expected,
      expected,
    ]);
    expect(
      f.ledger.mock.calls.every((c) => !Object.hasOwn(c[2], "sessionDigest")),
    ).toBe(true);
    expect(f.store.readActiveReleaseGrabKey).toHaveBeenCalledWith(
      "owner",
      sourceId,
      baseUrl,
      address,
      expect.any(Buffer),
      expect.any(Function),
      revision,
      activationId,
      writeEpoch,
      expect.any(Uint8Array),
      expected,
    );
    expect(f.dispatch).toHaveBeenCalledTimes(1);
    return true;
  });
});
