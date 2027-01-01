import { Buffer } from "node:buffer";
import { expect, test, vi } from "vitest";
import { createWebPasskeyManagement } from "./web-passkey-management.js";
type Store = Parameters<typeof createWebPasskeyManagement>[0];
type Ceremony = NonNullable<
  Awaited<ReturnType<Store["prepareOwnWebPasskeyEnrollment"]>>
>;
type AuthResponse = Parameters<
  ReturnType<typeof createWebPasskeyManagement>["complete"]
>[4];
const owner = "fixture-owner",
  peer = "192.0.2.10",
  digest = Buffer.alloc(32, 71),
  password = "An explicitly fictitious passphrase",
  code = "123456";
const rp = {
  origin: "https://arrpilot.example.com",
  rpID: "arrpilot.example.com",
};
const response: AuthResponse = {
  id: "AA",
  rawId: "AA",
  type: "public-key",
  response: { clientDataJSON: "AA", attestationObject: "AA" },
  clientExtensionResults: {},
};
function fixture(maxFailures = 5) {
  let clock = 1;
  const ceremony: Ceremony = {
    options: {
      challenge: "AA",
      rp: { name: "ArrPilot", id: rp.rpID },
      user: { id: "AA", name: "owner@fixture.invalid", displayName: "Fixture" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
    },
    complete: vi.fn(async () => true),
    close: vi.fn(),
  };
  const store = {
    prepareOwnWebPasskeyEnrollment: vi.fn<
      Store["prepareOwnWebPasskeyEnrollment"]
    >(async () => ceremony),
    revokeOwnWebPasskey: vi.fn<Store["revokeOwnWebPasskey"]>(async () => true),
  };
  const open = () => null;
  const service = createWebPasskeyManagement(
    store,
    open,
    rp,
    async (op) => op(),
    { now: () => clock, maxFailures },
  );
  const signal = new AbortController().signal;
  const begin = (
    actor = owner,
    key: Uint8Array = digest,
    secret: unknown = password,
    otp: unknown = code,
    ip = peer,
    s = signal,
  ) => service.begin(ip, actor, key, secret, otp, s);
  const complete = (
    token: unknown,
    actor = owner,
    key: Uint8Array = digest,
    s = signal,
  ) => service.complete(peer, actor, key, token, response, s);
  return {
    store,
    open,
    service,
    ceremony,
    signal,
    begin,
    complete,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}
test("a ceremony is single use and bound to the exact owner and session digest", async () => {
  const f = fixture();
  const prepared = await f.begin();
  expect(prepared?.token).toMatch(/^pk1_[A-Za-z0-9_-]+$/u);
  expect(prepared?.options).toEqual(f.ceremony.options);
  const token = prepared?.token;
  expect(f.store.prepareOwnWebPasskeyEnrollment).toHaveBeenCalledOnce();
  expect(await f.complete(token, "other")).toBe(false);
  expect(await f.complete(token, owner, Buffer.alloc(32, 72))).toBe(false);
  f.service.cancel("other", digest, token);
  expect(await f.complete(token)).toBe(true);
  expect(await f.complete(token)).toBe(false);
  expect(f.ceremony.complete).toHaveBeenCalledExactlyOnceWith(response);
  expect(f.ceremony.close).toHaveBeenCalledOnce();
  f.service.close();
});
test("cancellation, closure, deadline and disconnected requests leave no live ceremony", async () => {
  for (const reason of ["cancel", "close", "deadline", "abort"]) {
    const f = fixture();
    const prepared = await f.begin();
    if (!prepared) throw Error("fixture unavailable");
    const controller = new AbortController();
    if (reason === "cancel") f.service.cancel(owner, digest, prepared.token);
    if (reason === "close") f.service.close();
    if (reason === "deadline") f.advance(120000);
    if (reason === "abort") controller.abort();
    expect(
      await f.complete(prepared.token, owner, digest, controller.signal),
    ).toBe(false);
    expect(f.ceremony.complete).not.toHaveBeenCalled();
    f.service.close();
    expect(f.ceremony.close).toHaveBeenCalledOnce();
    expect(await f.begin()).toBeNull();
  }
});
test("malformed proofs and identity/rate limits never reach the store", async () => {
  const f = fixture(1);
  expect(await f.begin(owner, digest, "short")).toBeNull();
  expect(await f.begin(owner, digest, password, code, "192.0.2.11")).toBeNull();
  expect(await f.begin("other", digest, password, code, peer)).toBeNull();
  expect(await f.begin("", digest, password, code, "192.0.2.15")).toBeNull();
  expect(
    await f.begin(owner, Buffer.alloc(31), password, code, "192.0.2.15"),
  ).toBeNull();
  expect(await f.begin("third", digest, password, code, "invalid")).toBeNull();
  expect(
    await f.begin("fourth", digest, password, "12345", "192.0.2.16"),
  ).toBeNull();
  expect(f.store.prepareOwnWebPasskeyEnrollment).not.toHaveBeenCalled();
  f.service.close();
});
test("revoke uses the owner's digest and a fresh bounded proof, no implicit authorization", async () => {
  const f = fixture(),
    id = "a0000000-0000-4000-8000-000000000001";
  expect(
    await f.service.revoke(peer, owner, digest, id, password, code, f.signal),
  ).toBe(true);
  expect(f.store.revokeOwnWebPasskey).toHaveBeenCalledExactlyOnceWith(
    owner,
    digest,
    id,
    password,
    code,
    f.open,
    expect.any(AbortSignal),
  );
  expect(
    await f.service.revoke(peer, owner, digest, id, password, "bad", f.signal),
  ).toBe(false);
  f.service.close();
  expect(
    await f.service.revoke(peer, owner, digest, id, password, code, f.signal),
  ).toBe(false);
  expect(f.store.revokeOwnWebPasskey).toHaveBeenCalledOnce();
});
test("queue refusal, aborted preparation, and verifier errors do not commit", async () => {
  const f = fixture();
  f.store.prepareOwnWebPasskeyEnrollment.mockResolvedValueOnce(null);
  expect(await f.begin()).toBeNull();
  f.store.prepareOwnWebPasskeyEnrollment.mockRejectedValueOnce(
    Error("fixture unavailable"),
  );
  expect(await f.begin()).toBeNull();
  const controller = new AbortController();
  f.store.prepareOwnWebPasskeyEnrollment.mockImplementationOnce(async () => {
    controller.abort();
    return f.ceremony;
  });
  expect(
    await f.begin(owner, digest, password, code, peer, controller.signal),
  ).toBeNull();
  expect(f.ceremony.close).toHaveBeenCalledOnce();
  const prepared = await f.begin();
  if (!prepared) throw Error("fixture unavailable");
  vi.mocked(f.ceremony.complete).mockRejectedValueOnce(
    Error("fixture signature unavailable"),
  );
  expect(await f.complete(prepared.token)).toBe(false);
  expect(f.ceremony.close).toHaveBeenCalledTimes(2);
  f.service.close();
});
