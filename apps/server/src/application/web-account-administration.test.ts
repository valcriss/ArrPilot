import { Buffer } from "node:buffer";
import { expect, test, vi } from "vitest";
import { createWebAccountAdministration } from "./web-account-administration.js";
type Store = Parameters<typeof createWebAccountAdministration>[0];
const peer = "192.0.2.10",
  actor = "fixture-owner",
  digest = Buffer.alloc(32, 14),
  password = "An explicitly fictitious passphrase",
  code = "123456",
  signal = new AbortController().signal;
const command = {
  action: "invite",
  email: "New@Example.invalid",
  role: "user",
};
test("administrator proof is rate limited by actor and exact normalized recipient is passed to the writer", async () => {
  const result = { kind: "issued" as const, token: "fixture", expiresAtMs: 5 };
  const store = {
    administerWebAccount: vi.fn<Store["administerWebAccount"]>(
      async () => result,
    ),
  };
  const open = () => null;
  const service = createWebAccountAdministration(
    store,
    open,
    async (op) => op(),
    { now: () => 1 },
  );
  expect(
    await service.mutate(
      peer,
      actor,
      digest,
      command,
      password,
      code,
      true,
      signal,
    ),
  ).toEqual(result);
  expect(store.administerWebAccount).toHaveBeenCalledExactlyOnceWith(
    actor,
    digest,
    { ...command, email: "new@example.invalid" },
    password,
    code,
    true,
    open,
    expect.any(AbortSignal),
  );
  service.close();
  expect(
    await service.mutate(
      peer,
      actor,
      digest,
      command,
      password,
      code,
      true,
      signal,
    ),
  ).toBeNull();
});
test("malformed identity, command and proof never call the writer; shared execution rejection is closed", async () => {
  const store = {
    administerWebAccount: vi.fn<Store["administerWebAccount"]>(
      async () => null,
    ),
  };
  const service = createWebAccountAdministration(
    store,
    () => null,
    async (op) => op(),
    { now: () => 1, maxFailures: 25 },
  );
  for (const a of [
    ["invalid", actor, digest, command, password, code, true, signal],
    [peer, "", digest, command, password, code, true, signal],
    [peer, actor, Buffer.alloc(31), command, password, code, true, signal],
    [peer, actor, digest, null, password, code, true, signal],
    [peer, actor, digest, [], password, code, true, signal],
    [
      peer,
      actor,
      digest,
      { ...command, email: "bad" },
      password,
      code,
      true,
      signal,
    ],
    [peer, actor, digest, command, "short", code, true, signal],
    [peer, actor, digest, command, password, "bad", true, signal],
    [peer, actor, digest, command, password, code, false, signal],
    [peer, actor, digest, command, password, code, true, AbortSignal.abort()],
  ] as const)
    expect(
      await service.mutate(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7]),
    ).toBeNull();
  expect(store.administerWebAccount).not.toHaveBeenCalled();
  store.administerWebAccount.mockRejectedValueOnce(Error("fixture"));
  expect(
    await service.mutate(
      peer,
      actor,
      digest,
      command,
      password,
      code,
      true,
      signal,
    ),
  ).toBeNull();
  expect(store.administerWebAccount).toHaveBeenCalledOnce();
});
test("failed proof cannot be retried indefinitely across recipient changes", async () => {
  const store = {
    administerWebAccount: vi.fn<Store["administerWebAccount"]>(
      async () => null,
    ),
  };
  const service = createWebAccountAdministration(
    store,
    () => null,
    async (op) => op(),
    { now: () => 1 },
  );
  for (let i = 0; i < 6; i++)
    expect(
      await service.mutate(
        peer,
        actor,
        digest,
        { ...command, email: `recipient-${i}@fixture.invalid` },
        password,
        code,
        true,
        signal,
      ),
    ).toBeNull();
  expect(store.administerWebAccount).toHaveBeenCalledTimes(5);
});
