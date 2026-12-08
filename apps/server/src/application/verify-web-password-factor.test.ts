import { describe, expect, it, vi } from "vitest";
import { verifyWebPasswordFactor } from "./verify-web-password-factor.js";

const password = "Fictitious password used only to test the private factor";
const email = "  Fixture.Admin@Exämple.invalid ";
const userId = "fixture-user";

describe("the private web password factor", () => {
  it("uses the normalized email and returns only the account id and factor result", async () => {
    const check = vi.fn(async () => ({ userId }));
    expect(await verifyWebPasswordFactor({ email, password }, check)).toEqual({
      kind: "password_verified",
      userId,
    });
    expect(check).toHaveBeenCalledExactlyOnceWith(
      "fixture.admin@xn--exmple-cua.invalid",
      password,
    );
  });

  it("reports denial or repository failure neutrally", async () => {
    expect(
      await verifyWebPasswordFactor({ email, password }, async () => null),
    ).toBeNull();
    expect(
      await verifyWebPasswordFactor({ email, password }, async () => {
        throw new Error("Untrusted fixture detail");
      }),
    ).toBeNull();
  });

  it("passes no identity for invalid email and rejects inadmissible passwords", async () => {
    const check = vi.fn(async () => ({ userId }));
    expect(
      await verifyWebPasswordFactor({ email: "malformed", password }, check),
    ).toBeNull();
    expect(check).toHaveBeenCalledExactlyOnceWith(null, password);
    check.mockClear();
    expect(
      await verifyWebPasswordFactor({ email, password: "short" }, check),
    ).toBeNull();
    expect(check).not.toHaveBeenCalled();
  });
});
