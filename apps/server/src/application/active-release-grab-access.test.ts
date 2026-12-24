import { expect, test, vi } from "vitest";
import { createWebSessionToken } from "@arrpilot/security";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createActiveReleaseGrabAccess } from "./active-release-grab-access.js";

const draftId = "arr-11111111-2222-4333-8444-555555555555",
  baseUrl = "https://films.fixture.invalid:9443/arr/",
  address = "10.8.4.2",
  revision = "a".repeat(64),
  activationId = "22222222-3333-4444-8555-666666666666",
  epoch = "33333333-4444-4555-8666-777777777777";

function fixture() {
  const approval = parsePrivateArrApproval({
    version: 1,
    sources: [{ draftId, baseUrl, address, keySha256: "ab".repeat(32) }],
  });
  const session = createWebSessionToken(),
    other = createWebSessionToken();
  const access = {
    id: draftId,
    revision,
    activationId,
    enabled: false,
    writeEpoch: null as string | null,
    writeHeld: false,
  };
  const binding = { id: draftId, kind: "radarr" as const, baseUrl, revision };
  const returned: Uint8Array[] = [];
  const store = {
    readActiveArrBinding: vi.fn(async () => binding),
    readReleaseGrabAccess: vi.fn(
      async (_actor: string, _id: string, digest: Uint8Array) => {
        returned.push(digest);
        return { ...access };
      },
    ),
    changeReleaseGrabAccess: vi.fn(
      async (_actor: string, input: unknown, digest: Uint8Array) => {
        returned.push(digest);
        const change = input as { enable: boolean };
        access.enabled = change.enable;
        access.writeEpoch = change.enable ? epoch : null;
        return true;
      },
    ),
  };
  let now = 100,
    qualified = true;
  const opts = { store, approval, openEnvelope: () => null };
  const run = createActiveReleaseGrabAccess(
    { ...opts, nativeQualified: () => qualified },
    () => now,
  );
  const permission = {
    signal: new AbortController().signal,
    stillSignedIn: vi.fn(async () => true),
  };
  const invoke = (
    request: unknown,
    token = session.token,
    scope = "browser",
    actor = "admin",
  ) => run(actor, token, scope, request, permission);
  return {
    invoke,
    opts,
    session,
    other,
    access,
    binding,
    returned,
    store,
    permission,
    tick: (ms: number) => {
      now += ms;
    },
    disqualify: () => {
      qualified = false;
    },
  };
}

test("dedicated grant review is exact to source, actor, browser and session; one-use and redacted", async () => {
  const f = fixture();
  const prepare = {
    action: "release-grab-access-prepare",
    draftId,
    enable: true,
  };
  const status = { action: "release-grab-access-status", draftId };
  expect(await f.invoke(status)).toEqual({
    state: "release-grab-access-status",
    enabled: false,
    qualified: true,
    writeHeld: false,
  });
  expect(await f.invoke({ ...prepare, guid: "private" })).toEqual({
    state: "denied",
  });
  const review = await f.invoke(prepare);
  expect(review).toMatchObject({
    state: "release-grab-access-preview",
    enable: true,
    effect: "allow-explicit-release-grab-only",
  });
  if (review.state !== "release-grab-access-preview") throw Error("review");
  const confirm = {
    action: "release-grab-access-confirm",
    draftId,
    enable: true,
    proof: review.proof,
  };
  expect(await f.invoke(confirm, f.other.token)).toEqual({ state: "stale" });
  expect(await f.invoke(confirm, f.session.token, "different")).toEqual({
    state: "stale",
  });
  expect(await f.invoke(confirm, f.session.token, "browser", "other")).toEqual({
    state: "stale",
  });
  expect(f.store.changeReleaseGrabAccess).not.toHaveBeenCalled();
  expect(await f.invoke(confirm)).toEqual({
    state: "release-grab-access-changed",
    enabled: true,
  });
  expect(f.store.changeReleaseGrabAccess).toHaveBeenCalledExactlyOnceWith(
    "admin",
    {
      id: draftId,
      revision,
      expectedEpoch: null,
      enable: true,
    },
    expect.any(Uint8Array),
  );
  expect(await f.invoke(confirm)).toEqual({ state: "stale" });
  expect(f.returned.every((b) => b.every((v) => v === 0))).toBe(true);
  expect(JSON.stringify(review)).not.toMatch(
    /activationId|writeEpoch|revision|sessionStamp|films\.fixture/iu,
  );
});

test("no enabling when unqualified, write-held, expired or changed, but revocation remains available", async () => {
  const f = fixture();
  const prepare = {
    action: "release-grab-access-prepare",
    draftId,
    enable: true,
  };
  const review = await f.invoke(prepare);
  if (review.state !== "release-grab-access-preview") throw Error("review");
  const confirm = {
    action: "release-grab-access-confirm",
    draftId,
    enable: true,
    proof: review.proof,
  };
  f.tick(120001);
  expect(await f.invoke(confirm)).toEqual({ state: "stale" });
  const second = await f.invoke(prepare);
  if (second.state !== "release-grab-access-preview") throw Error("review");
  f.access.activationId = "44444444-5555-4666-8777-888888888888";
  expect(await f.invoke({ ...confirm, proof: second.proof })).toEqual({
    state: "stale",
  });
  f.access.writeHeld = true;
  expect(await f.invoke(prepare)).toEqual({ state: "stale" });
  f.access.writeHeld = false;
  f.disqualify();
  expect(await f.invoke(prepare)).toEqual({ state: "stale" });
  expect(f.store.changeReleaseGrabAccess).not.toHaveBeenCalled();
  f.access.enabled = true;
  f.access.writeEpoch = epoch;
  f.access.writeHeld = true;
  const revoke = await f.invoke({ ...prepare, enable: false });
  if (revoke.state !== "release-grab-access-preview") throw Error("revoke");
  expect(
    await f.invoke({ ...confirm, enable: false, proof: revoke.proof }),
  ).toEqual({ state: "release-grab-access-changed", enabled: false });
  expect(f.store.changeReleaseGrabAccess).toHaveBeenCalledExactlyOnceWith(
    "admin",
    { id: draftId, revision, expectedEpoch: epoch, enable: false },
    expect.any(Uint8Array),
  );
});

test("default access qualification cannot enable; invalid and expired login are denied", async () => {
  const f = fixture();
  const run = createActiveReleaseGrabAccess(f.opts);
  expect(
    await run(
      "admin",
      f.session.token,
      "browser",
      { action: "release-grab-access-prepare", draftId, enable: true },
      f.permission,
    ),
  ).toEqual({ state: "stale" });
  expect(
    await f.invoke(
      { action: "release-grab-access-status", draftId },
      "not-session",
    ),
  ).toEqual({ state: "denied" });
  f.permission.stillSignedIn.mockResolvedValue(false);
  expect(
    await f.invoke({ action: "release-grab-access-status", draftId }),
  ).toEqual({ state: "denied" });
  expect(f.store.changeReleaseGrabAccess).not.toHaveBeenCalled();
});
