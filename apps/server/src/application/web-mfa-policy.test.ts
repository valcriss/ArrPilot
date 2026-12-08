import { describe, expect, it } from "vitest";
import { decideWebMfa } from "./web-mfa-policy.js";

describe("private web MFA policy", () => {
  it.each([
    [undefined, "administrator", "enrollment_required"],
    [undefined, "user", "no_second_factor_required"],
    [undefined, "observer", "no_second_factor_required"],
    ["administrators", "administrator", "enrollment_required"],
    ["administrators", "user", "no_second_factor_required"],
    ["administrators", "observer", "no_second_factor_required"],
    ["everyone", "administrator", "enrollment_required"],
    ["everyone", "user", "enrollment_required"],
    ["everyone", "observer", "enrollment_required"],
    ["optional", "administrator", "no_second_factor_required"],
    ["optional", "user", "no_second_factor_required"],
    ["optional", "observer", "no_second_factor_required"],
  ])(
    "setting %s for %s without enrollment returns %s",
    (policy, role, expected) => {
      expect(decideWebMfa({ role, policy, confirmedFactors: [] })).toBe(
        expected,
      );
    },
  );

  it.each([
    ["administrators", "administrator", ["totp"]],
    ["everyone", "user", ["webauthn"]],
    ["optional", "observer", ["totp", "webauthn"]],
    [undefined, "user", ["totp"]],
  ])(
    "requires a fresh challenge for a confirmed factor (%s, %s)",
    (policy, role, confirmedFactors) => {
      expect(decideWebMfa({ role, policy, confirmedFactors })).toBe(
        "challenge_required",
      );
    },
  );

  it.each([
    [null, "administrator", []],
    ["typo", "administrator", ["totp"]],
    ["optional", null, []],
    ["optional", "custom-role", ["totp"]],
    ["everyone", "observer", undefined],
    ["everyone", "observer", true],
    ["everyone", "observer", ["totp", "totp"]],
    ["everyone", "observer", ["totp", "webauthn", "totp"]],
    ["everyone", "observer", ["recovery_code"]],
    ["everyone", "observer", [{ method: "totp", confirmed: false }]],
    ["everyone", "observer", Array(1)],
  ])(
    "blocks invalid or unavailable server state (%s, %s, %j)",
    (policy, role, confirmedFactors) => {
      expect(decideWebMfa({ role, policy, confirmedFactors })).toBe("blocked");
    },
  );
});
