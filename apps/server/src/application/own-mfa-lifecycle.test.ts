import { Buffer } from "node:buffer";
import { expect, test, vi } from "vitest";
import { createSecretEnvelope } from "@arrpilot/security";
import { createFirstFactorManagement } from "./first-factor-management.js";
import { createOwnMfaLifecycle } from "./own-mfa-lifecycle.js";
const owner = "fixture-owner",
  peer = "192.0.2.10",
  digest = Buffer.alloc(32, 14),
  other = Buffer.alloc(32, 15),
  password = "An explicitly fictitious passphrase",
  signal = new AbortController().signal;
const vault = createSecretEnvelope(
  "fixture",
  new Map([["fixture", Buffer.alloc(32, 21)]]),
);
type Store = Parameters<typeof createFirstFactorManagement>[0];
function fixture() {
  const ceremony = {
    ownerId: owner,
    email: "owner@fixture.invalid",
    stage: vi.fn(async () => true),
    confirm: vi.fn(async () => true),
    close: vi.fn(),
  };
  const store = {
    beginOwnFirstFactorEnrollment: vi.fn<
      Store["beginOwnFirstFactorEnrollment"]
    >(async () => ceremony),
  };
  return { store, ceremony };
}
test("first factor owner management is digest-bound, consumes exactly one ceremony and validates generated sealed material", async () => {
  const { store, ceremony } = fixture(),
    service = createFirstFactorManagement(store, vault, async (op) => op(), {
      now: () => 1,
    });
  expect(await service.begin(peer, owner, digest, "short", signal)).toBeNull();
  const created = await service.begin(peer, owner, digest, password, signal);
  if (!created) throw Error("fixture ceremony");
  expect(created.setupUri).toMatch(/^otpauth:\/\/totp\//u);
  expect(ceremony.stage).toHaveBeenCalledOnce();
  expect(
    await service.confirm(
      peer,
      "other",
      digest,
      created.token,
      "123456",
      signal,
    ),
  ).toBe(false);
  expect(
    await service.confirm(peer, owner, other, created.token, "123456", signal),
  ).toBe(false);
  expect(
    await service.confirm(peer, owner, digest, created.token, "123456", signal),
  ).toBe(true);
  expect(
    await service.confirm(peer, owner, digest, created.token, "123456", signal),
  ).toBe(false);
  expect(ceremony.confirm).toHaveBeenCalledOnce();
  expect(ceremony.close).toHaveBeenCalledOnce();
  service.close();
});
test("first factor owner management cancels, expires and closes pending proof without confirmation", async () => {
  const { store, ceremony } = fixture();
  let now = 1;
  const service = createFirstFactorManagement(
    store,
    vault,
    async (op) => op(),
    { now: () => now },
  );
  const a = await service.begin(peer, owner, digest, password, signal);
  if (!a) throw Error("fixture ceremony");
  service.cancel(owner, other, a.token);
  expect(ceremony.close).not.toHaveBeenCalled();
  service.cancel(owner, digest, a.token);
  expect(
    await service.confirm(peer, owner, digest, a.token, "123456", signal),
  ).toBe(false);
  const b = await service.begin(peer, owner, digest, password, signal);
  if (!b) throw Error("fixture ceremony");
  now = 120001;
  expect(
    await service.confirm(peer, owner, digest, b.token, "123456", signal),
  ).toBe(false);
  expect(ceremony.close).toHaveBeenCalledTimes(2);
  expect(ceremony.confirm).not.toHaveBeenCalled();
  service.close();
  expect(await service.begin(peer, owner, digest, password, signal)).toBeNull();
});
test("owner lifecycle removal and password change require explicit valid current proofs and preserve exact owner/digest", async () => {
  const store = {
    removeOwnMfa: vi.fn(async () => true),
    changeOwnPasswordOnly: vi.fn(async () => true),
  };
  const service = createOwnMfaLifecycle(store, vault.open, async (op) => op(), {
    now: () => 1,
  });
  expect(
    await service.remove(
      peer,
      owner,
      digest,
      password,
      "123456",
      false,
      signal,
    ),
  ).toBe(false);
  expect(
    await service.remove(peer, owner, digest, password, "123456", true, signal),
  ).toBe(true);
  expect(store.removeOwnMfa).toHaveBeenCalledExactlyOnceWith(
    owner,
    digest,
    password,
    "123456",
    true,
    vault.open,
    expect.any(AbortSignal),
  );
  expect(
    await service.changePassword(
      peer,
      owner,
      digest,
      password,
      password,
      password,
      signal,
    ),
  ).toBe(false);
  const next = "A second explicitly fictitious passphrase";
  expect(
    await service.changePassword(
      peer,
      owner,
      digest,
      password,
      next,
      next,
      signal,
    ),
  ).toBe(true);
  expect(store.changeOwnPasswordOnly).toHaveBeenCalledExactlyOnceWith(
    owner,
    digest,
    password,
    next,
    next,
    expect.any(AbortSignal),
  );
  service.close();
  expect(
    await service.remove(peer, owner, digest, password, "123456", true, signal),
  ).toBe(false);
});
