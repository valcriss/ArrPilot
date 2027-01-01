import { createHash, randomBytes } from "node:crypto";

export function isWebInvitationChallengeToken(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length === 47 &&
    /^wi1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u.test(value)
  );
}

export function createWebInvitationChallengeToken(): string {
  const entropy = randomBytes(32);
  try {
    return "wi1_" + entropy.toString("base64url");
  } finally {
    entropy.fill(0);
  }
}

export function webInvitationChallengeKey(value: unknown): string | null {
  return isWebInvitationChallengeToken(value)
    ? createHash("sha256")
        .update("arrpilot:web-invitation-challenge:v1:")
        .update(value)
        .digest("hex")
    : null;
}
