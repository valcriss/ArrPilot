import { Buffer } from "node:buffer";
import { expect, test, vi } from "vitest";
import { createMfaPolicyManagement } from "./mfa-policy-management.js";
type Store = Parameters<typeof createMfaPolicyManagement>[0];
const peer = "192.0.2.10",
  actor = "fixture-owner",
  digest = Buffer.alloc(32, 14),
  password = "An explicitly fictitious passphrase",
  code = "123456",
  signal = new AbortController().signal;
test("policy management passes exact resolved owner and current revision and proof to the database", async () => {
  const result = {
    mode: "all" as const,
    revision: 2,
    updatedAtMs: 1,
    revokedSessions: 2,
    revokedGrants: 1,
  };
  const store = {
      changeAdminMfaPolicy: vi.fn<Store["changeAdminMfaPolicy"]>(
        async () => result,
      ),
    },
    open = () => null;
  const service = createMfaPolicyManagement(store, open, async (op) => op(), {
    now: () => 1,
  });
  expect(
    await service.change(
      peer,
      actor,
      digest,
      "all",
      1,
      password,
      code,
      true,
      signal,
    ),
  ).toEqual(result);
  expect(store.changeAdminMfaPolicy).toHaveBeenCalledExactlyOnceWith(
    actor,
    digest,
    "all",
    1,
    password,
    code,
    true,
    open,
    expect.any(AbortSignal),
  );
  service.close();
  expect(
    await service.change(
      peer,
      actor,
      digest,
      "all",
      1,
      password,
      code,
      true,
      signal,
    ),
  ).toBeNull();
});
test("policy management rejects malformed origin identity, mode, revision, password, code and confirmation before mutation", async () => {
  const store = {
    changeAdminMfaPolicy: vi.fn<Store["changeAdminMfaPolicy"]>(
      async () => null,
    ),
  };
  const service = createMfaPolicyManagement(
    store,
    () => null,
    async (op) => op(),
    { now: () => 1, maxFailures: 25 },
  );
  for (const a of [
    ["invalid", actor, digest, "all", 1, password, code, true, signal],
    [peer, "", digest, "all", 1, password, code, true, signal],
    [peer, actor, Buffer.alloc(31), "all", 1, password, code, true, signal],
    [peer, actor, digest, "typo", 1, password, code, true, signal],
    [peer, actor, digest, "all", 0, password, code, true, signal],
    [peer, actor, digest, "all", 1.5, password, code, true, signal],
    [peer, actor, digest, "all", "1", password, code, true, signal],
    [peer, actor, digest, "all", 1, "short", code, true, signal],
    [peer, actor, digest, "all", 1, password, "short", true, signal],
    [peer, actor, digest, "all", 1, password, code, false, signal],
    [peer, actor, digest, "all", 1, password, code, true, AbortSignal.abort()],
  ] as const)
    expect(
      await service.change(
        a[0],
        a[1],
        a[2],
        a[3],
        a[4],
        a[5],
        a[6],
        a[7],
        a[8],
      ),
    ).toBeNull();
  expect(store.changeAdminMfaPolicy).not.toHaveBeenCalled();
  expect(
    await service.change(
      peer,
      actor,
      digest,
      "administrator",
      1,
      password,
      code,
      true,
      signal,
    ),
  ).toBeNull();
  expect(
    await service.change(
      peer,
      actor,
      digest,
      "optional",
      1,
      password,
      code,
      true,
      signal,
    ),
  ).toBeNull();
  expect(store.changeAdminMfaPolicy).toHaveBeenCalledTimes(2);
  service.close();
});
