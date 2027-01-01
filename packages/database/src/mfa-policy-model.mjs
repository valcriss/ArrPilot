// Internal pure policy contract. No caller-supplied identity or assurance is trusted.
// The SQLite admission and writer paths construct the evidence.
const policies = new Set(["all", "administrator", "optional"]);
const roles = new Set(["administrator", "user", "observer"]);
const states = new Set(["missing", "pending", "confirmed"]);
const levels = new Set(["password-only", "mfa"]);
// This is an internal identity shape, not an assertion that the role exists.
// The database must independently validate the exact stored definition.
export function validMfaRoleBinding(role, roleRevision) {
  if (roles.has(role))
    return roleRevision === null || roleRevision === undefined;
  return (
    typeof role === "string" &&
    /^custom:[a-z0-9][a-z0-9-]{0,47}$/u.test(role) &&
    Number.isInteger(roleRevision) &&
    roleRevision >= 1 &&
    roleRevision <= 2147483647
  );
}
export function signInDisposition({
  policy,
  role,
  roleRevision,
  factor,
  active,
}) {
  if (
    active !== true ||
    !policies.has(policy) ||
    !validMfaRoleBinding(role, roleRevision) ||
    !states.has(factor)
  )
    return "blocked";
  // Never downgrade an already configured factor or bypass an incomplete enrollment.
  if (factor === "confirmed") return "mfa-required";
  if (factor === "pending") return "enrollment-required";
  if (
    policy === "all" ||
    (policy === "administrator" && role === "administrator")
  )
    return "enrollment-required";
  return "password-only-permitted";
}
export function admitSession(evidence) {
  if (!levels.has(evidence.assurance)) return false;
  const disposition = signInDisposition(evidence);
  return (
    (disposition === "mfa-required" && evidence.assurance === "mfa") ||
    (disposition === "password-only-permitted" &&
      evidence.assurance === "password-only")
  );
}
export function protectSensitiveAction(evidence, action, proof) {
  if (!admitSession(evidence) || proof?.recentPassword !== true) return false;
  const strong =
    proof.recentMfa === true &&
    evidence.factor === "confirmed" &&
    evidence.assurance === "mfa";
  switch (action) {
    case "installation-administration":
    case "policy-change":
    case "own-mfa-removal":
    case "own-recovery-code-generation":
      // Installation administration and policy changes remain step-up only.
      return (
        strong &&
        ((action !== "policy-change" &&
          action !== "installation-administration") ||
          evidence.role === "administrator") &&
        (action !== "own-mfa-removal" ||
          proof.removalWouldRespectPolicy === true)
      );
    case "own-password-change":
      return (
        strong ||
        (evidence.assurance === "password-only" &&
          evidence.factor === "missing")
      );
    case "first-factor-enrollment":
      return (
        evidence.assurance === "password-only" &&
        evidence.factor === "missing" &&
        proof.newFactorConfirmed === true
      );
    case "additional-factor-enrollment":
      return strong && proof.newFactorConfirmed === true;
    default:
      return false;
  }
}
