import { hashPassword } from "@arrpilot/security";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { verifyWebPasswordFactor } from "./verify-web-password-factor.js";

const password = "Fictitious password used only to test the dummy path";
const email = "  Fixture.Admin@Exämple.invalid ";
const userId = "fixture-user";
let passwordHash: string;
beforeAll(async () => {
  passwordHash = await hashPassword(password);
});

describe("the private web password factor", () => {
  it("uses the normalized email and returns only the account id and factor result", async () => {
    const read = vi.fn(async () => ({ userId, isActive: true, passwordHash }));
    expect(await verifyWebPasswordFactor({ email, password }, read)).toEqual({
      kind: "password_verified",
      userId,
    });
    expect(read).toHaveBeenCalledExactlyOnceWith(
      "fixture.admin@xn--exmple-cua.invalid",
    );
  });

  it("rejects incorrect passwords, missing or disabled accounts, and corrupt credentials neutrally", async () => {
    const read = vi.fn(async () => ({ userId, isActive: true, passwordHash }));
    expect(
      await verifyWebPasswordFactor({ email, password: password + "x" }, read),
    ).toBeNull();
    expect(
      await verifyWebPasswordFactor({ email, password }, async () => null),
    ).toBeNull();
    expect(
      await verifyWebPasswordFactor({ email, password }, async () => ({
        userId,
        isActive: false,
        passwordHash,
      })),
    ).toBeNull();
    expect(
      await verifyWebPasswordFactor({ email, password }, async () => ({
        userId,
        isActive: true,
        passwordHash: "malformed",
      })),
    ).toBeNull();
  });

  it("runs a neutral fallback on repository failure and does not read on invalid input", async () => {
    const read = vi.fn(async () => {
      throw new Error("Untrusted fixture detail");
    });
    expect(await verifyWebPasswordFactor({ email, password }, read)).toBeNull();
    read.mockClear();
    expect(
      await verifyWebPasswordFactor({ email: "malformed", password }, read),
    ).toBeNull();
    expect(
      await verifyWebPasswordFactor({ email, password: "short" }, read),
    ).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });
});
