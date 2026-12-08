import { expect, it, vi } from "vitest";
import { createGuardedWebPasswordCheck } from "./guarded-web-password.js";

const attempt = {
  peerIp: "192.0.2.10",
  email: " Test@EXAMPLE.INVALID ",
  password: "A fixture passphrase only",
};

it("uses the same captured identity for the quota and credential lookup", async () => {
  const check = vi.fn(async () => ({ userId: "fixture-id" }));
  const verify = createGuardedWebPasswordCheck(check);
  const readEmail = vi.fn().mockReturnValueOnce(attempt.email);
  const result = await verify({
    ...attempt,
    get email() {
      return readEmail();
    },
  });
  expect(readEmail).toHaveBeenCalledTimes(1);
  expect(check).toHaveBeenCalledExactlyOnceWith(
    "test@example.invalid",
    attempt.password,
  );
  expect(result).toEqual({ kind: "password_verified", userId: "fixture-id" });
});

it("returns the same neutral result for an unavailable credential and a blocked attempt", async () => {
  const check = vi.fn(async () => {
    throw new Error("synthetic repository error");
  });
  const verify = createGuardedWebPasswordCheck(check, { maxFailures: 1 });
  expect(await verify(attempt)).toBeNull();
  const readPassword = vi.fn();
  expect(
    await verify({
      ...attempt,
      get password() {
        return readPassword();
      },
    }),
  ).toBeNull();
  expect(check).toHaveBeenCalledTimes(1);
  expect(readPassword).not.toHaveBeenCalled();
});
