import { createHash, randomBytes } from "node:crypto";

export function isWebLoginChallengeToken(token: unknown): token is string {
  return (
    typeof token === "string" &&
    token.length === 47 &&
    /^wc1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(token)
  );
}

export function createWebLoginChallengeToken(): string {
  const entropy = randomBytes(32);
  try {
    return "wc1_" + entropy.toString("base64url");
  } finally {
    entropy.fill(0);
  }
}

export function webLoginChallengeKey(token: unknown): string | null {
  if (!isWebLoginChallengeToken(token)) return null;
  return createHash("sha256")
    .update("arrpilot:web-login-challenge:v1:")
    .update(token)
    .digest("hex");
}
