import { Buffer } from "node:buffer";
import { expect, test, vi } from "vitest";
import { createWebPasswordChange } from "./web-password-change.js";
type Store = Parameters<typeof createWebPasswordChange>[0];
const current = "An explicitly fictitious current password",
  next = "An explicitly fictitious new password";
const key = Buffer.alloc(32, 71),
  peer = "192.0.2.10",
  owner = "fixture-owner",
  code = "123456";
function fixture() {
  const store = {
    changeOwnWebPassword: vi.fn<Store["changeOwnWebPassword"]>(
      async () => true,
    ),
  };
  const open = () => null;
  const service = createWebPasswordChange(store, open, async (op) => op(), {
    now: () => 1,
  });
  const signal = new AbortController().signal;
  const call = (
    overrides: Partial<{
      peer: string;
      actor: string;
      digest: Uint8Array;
      current: unknown;
      next: unknown;
      repeat: unknown;
      code: unknown;
      signal: AbortSignal;
    }> = {},
  ) =>
    service.change(
      overrides.peer ?? peer,
      overrides.actor ?? owner,
      overrides.digest ?? key,
      overrides.current ?? current,
      overrides.next ?? next,
      overrides.repeat ?? next,
      overrides.code ?? code,
      overrides.signal ?? signal,
    );
  return { store, open, service, call, signal };
}
test("owner, cookie digest and bounded signal are forwarded; no public lookup", async () => {
  const f = fixture();
  expect(await f.call()).toBe(true);
  expect(f.store.changeOwnWebPassword).toHaveBeenCalledExactlyOnceWith(
    owner,
    key,
    current,
    next,
    code,
    f.open,
    expect.any(AbortSignal),
  );
  f.service.close();
  expect(await f.call()).toBe(false);
  expect(f.store.changeOwnWebPassword).toHaveBeenCalledOnce();
});
test("reject malformed inputs, cancellation, invalid peer and missing cookie before mutation", async () => {
  const f = fixture();
  const controller = new AbortController();
  controller.abort();
  for (const [i, overrides] of [
    { signal: controller.signal },
    { actor: "" },
    { actor: "x".repeat(129) },
    { digest: Buffer.alloc(31) },
    { peer: "invalid" },
    { current: "short" },
    { next: "short" },
    { repeat: "wrong" },
    { next: current, repeat: current },
    { code: "12345" },
    { code: "12345x" },
  ].entries())
    expect(
      await f.call({
        peer: "192.0.2." + (20 + i),
        actor: "fixture-" + i,
        ...overrides,
      }),
    ).toBe(false);
  expect(f.store.changeOwnWebPassword).not.toHaveBeenCalled();
});
test("failures are bounded by both identity and trusted address, even with a different cookie", async () => {
  const store = {
    changeOwnWebPassword: vi.fn<Store["changeOwnWebPassword"]>(
      async () => false,
    ),
  };
  const service = createWebPasswordChange(
    store,
    () => null,
    async (op) => op(),
    { now: () => 1, maxFailures: 1 },
  );
  const signal = new AbortController().signal;
  const call = (ip: string, actor: string, digest: Uint8Array = key) =>
    service.change(ip, actor, digest, current, next, next, code, signal);
  expect(await call(peer, owner)).toBe(false);
  expect(await call("192.0.2.11", owner, Buffer.alloc(32, 12))).toBe(false);
  expect(await call(peer, "other")).toBe(false);
  expect(store.changeOwnWebPassword).toHaveBeenCalledOnce();
  store.changeOwnWebPassword.mockRejectedValueOnce(
    Error("fixture unavailable"),
  );
  expect(await call("192.0.2.12", "third")).toBe(false);
  expect(store.changeOwnWebPassword).toHaveBeenCalledTimes(2);
  service.close();
});
test("queue refuses or throws without creating a change", async () => {
  const store = {
    changeOwnWebPassword: vi.fn<Store["changeOwnWebPassword"]>(
      async () => true,
    ),
  };
  const signal = new AbortController().signal;
  const reject = createWebPasswordChange(
    store,
    () => null,
    async () => null,
    { now: () => 1 },
  );
  expect(
    await reject.change(peer, owner, key, current, next, next, code, signal),
  ).toBe(false);
  const closed = createWebPasswordChange(
    store,
    () => null,
    async () => {
      throw Error("fixture queue");
    },
    { now: () => 1 },
  );
  expect(
    await closed.change(peer, owner, key, current, next, next, code, signal),
  ).toBe(false);
  expect(store.changeOwnWebPassword).not.toHaveBeenCalled();
});
