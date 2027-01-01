import { Buffer } from "node:buffer";
import { createHash, randomBytes } from "node:crypto";
const prefix = "ari1_";
export const invitationLifetimeMs = 48 * 60 * 60 * 1000;
/** The short-lived bearer is random and domain separated from bootstrap or OAuth.
 * The digest, not the bearer, is stored even in a local installation. */
export function invitationDigest(value: unknown): string | null {
  if (typeof value !== "string" || !/^ari1_[A-Za-z0-9_-]{43}$/u.test(value))
    return null;
  const decoded = Buffer.from(value.slice(prefix.length), "base64url");
  try {
    if (
      decoded.length !== 32 ||
      prefix + decoded.toString("base64url") !== value
    )
      return null;
    return createHash("sha256")
      .update("arrpilot-offline-invitation-v1\0")
      .update(decoded)
      .digest("hex");
  } finally {
    decoded.fill(0);
  }
}
export function newInvitationToken() {
  const bytes = randomBytes(32);
  try {
    const token = prefix + bytes.toString("base64url"),
      digest = invitationDigest(token);
    if (!digest) throw Error("INVITATION_TOKEN");
    return { token, digest };
  } finally {
    bytes.fill(0);
  }
}
