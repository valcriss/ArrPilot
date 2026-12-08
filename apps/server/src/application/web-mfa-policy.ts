type Decision =
  | "blocked"
  | "enrollment_required"
  | "challenge_required"
  | "no_second_factor_required";

/**
 * Internal policy after a verified password, not a proof of authentication.
 * The caller must load the active account's current role and confirmed factors
 * from trusted server state. Only undefined (no saved policy) selects the
 * default. An unknown role, including as-yet unsupported custom roles, blocks
 * rather than falling back to the least restrictive policy.
 */
export function decideWebMfa(
  input: Readonly<{
    role: unknown;
    policy?: unknown;
    confirmedFactors: unknown;
  }>,
): Decision {
  const { role, confirmedFactors } = input;
  const policy = input.policy === undefined ? "administrators" : input.policy;
  if (
    policy !== "administrators" &&
    policy !== "everyone" &&
    policy !== "optional"
  ) {
    return "blocked";
  }
  if (role !== "administrator" && role !== "user" && role !== "observer") {
    return "blocked";
  }
  if (!Array.isArray(confirmedFactors) || confirmedFactors.length > 2) {
    return "blocked";
  }

  // This is a set of confirmed method *kinds*, not credential records.
  // Recovery codes do not, on their own, establish enrollment.
  const kinds = new Set<unknown>();
  for (const kind of confirmedFactors) {
    if ((kind !== "totp" && kind !== "webauthn") || kinds.has(kind)) {
      return "blocked";
    }
    kinds.add(kind);
  }

  // Voluntary enrollment still protects subsequent logins.
  if (kinds.size > 0) return "challenge_required";
  return policy === "everyone" ||
    (policy === "administrators" && role === "administrator")
    ? "enrollment_required"
    : "no_second_factor_required";
}
