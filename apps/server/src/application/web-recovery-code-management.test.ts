import { Buffer } from "node:buffer";
import { expect, test, vi } from "vitest";
import { createWebRecoveryCodeManagement } from "./web-recovery-code-management.js";
type Store = Parameters<typeof createWebRecoveryCodeManagement>[0];
const peer = "192.0.2.10",
  owner = "fixture-owner",
  cookie = Buffer.alloc(32, 14),
  password = "An explicitly fictitious passphrase",
  code = "123456",
  signal = new AbortController().signal;
test("Web regeneration forwards only resolved owner and exact cookie with a fresh bounded proof", async () => {
  const codes = ["fixture-result"];
  const store = {
    generateOwnWebRecoveryCodes: vi.fn<Store["generateOwnWebRecoveryCodes"]>(
      async () => codes,
    ),
  };
  const open = () => null,
    service = createWebRecoveryCodeManagement(store, open, async (op) => op(), {
      now: () => 1,
    });
  expect(
    await service.generate(peer, owner, cookie, password, code, true, signal),
  ).toEqual(codes);
  expect(store.generateOwnWebRecoveryCodes).toHaveBeenCalledExactlyOnceWith(
    owner,
    cookie,
    password,
    code,
    true,
    open,
    expect.any(AbortSignal),
  );
  service.close();
  expect(
    await service.generate(peer, owner, cookie, password, code, true, signal),
  ).toBeNull();
});
test("missing confirmation, malformed credentials and per-account/IP failures never create codes", async () => {
  const store = {
    generateOwnWebRecoveryCodes: vi.fn<Store["generateOwnWebRecoveryCodes"]>(
      async () => null,
    ),
  };
  const service = createWebRecoveryCodeManagement(
    store,
    () => null,
    async (op) => op(),
    { now: () => 1, maxFailures: 1 },
  );
  expect(
    await service.generate(peer, owner, cookie, password, code, false, signal),
  ).toBeNull();
  expect(
    await service.generate(
      "192.0.2.11",
      owner,
      cookie,
      password,
      code,
      true,
      signal,
    ),
  ).toBeNull();
  expect(
    await service.generate(
      peer,
      "another",
      cookie,
      password,
      code,
      true,
      signal,
    ),
  ).toBeNull();
  expect(
    await service.generate(
      "invalid",
      "third",
      cookie,
      password,
      code,
      true,
      signal,
    ),
  ).toBeNull();
  expect(
    await service.generate(
      "192.0.2.12",
      "",
      cookie,
      password,
      code,
      true,
      signal,
    ),
  ).toBeNull();
  expect(
    await service.generate(
      "192.0.2.12",
      "third",
      Buffer.alloc(31),
      password,
      code,
      true,
      signal,
    ),
  ).toBeNull();
  expect(
    await service.generate(
      "192.0.2.12",
      "third",
      cookie,
      "short",
      code,
      true,
      signal,
    ),
  ).toBeNull();
  expect(
    await service.generate(
      "192.0.2.13",
      "fourth",
      cookie,
      password,
      "bad",
      true,
      signal,
    ),
  ).toBeNull();
  expect(store.generateOwnWebRecoveryCodes).not.toHaveBeenCalled();
  expect(
    await service.generate(
      "192.0.2.14",
      "fifth",
      cookie,
      password,
      code,
      true,
      signal,
    ),
  ).toBeNull();
  expect(store.generateOwnWebRecoveryCodes).toHaveBeenCalledOnce();
  service.close();
});
test("queue refuses or errors safely; aborted signal is not admitted", async () => {
  const store = {
    generateOwnWebRecoveryCodes: vi.fn<Store["generateOwnWebRecoveryCodes"]>(
      async () => ["fixture-result"],
    ),
  };
  const declined = createWebRecoveryCodeManagement(
      store,
      () => null,
      async () => null,
    ),
    failed = createWebRecoveryCodeManagement(
      store,
      () => null,
      async () => {
        throw Error("fixture queue");
      },
    );
  expect(
    await declined.generate(peer, owner, cookie, password, code, true, signal),
  ).toBeNull();
  expect(
    await failed.generate(peer, owner, cookie, password, code, true, signal),
  ).toBeNull();
  const c = new AbortController();
  c.abort();
  expect(
    await declined.generate(
      peer,
      owner,
      cookie,
      password,
      code,
      true,
      c.signal,
    ),
  ).toBeNull();
  expect(store.generateOwnWebRecoveryCodes).not.toHaveBeenCalled();
  declined.close();
  failed.close();
});
