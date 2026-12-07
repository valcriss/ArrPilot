import { Buffer } from "node:buffer";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const context = "arrpilot:bootstrap-token:v1:";
const tokenBytes = 32;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/u;
const digestPattern = /^[0-9a-f]{64}$/u;

function digest(bytes) {
  return createHash("sha256").update(context, "utf8").update(bytes).digest();
}

export function createBootstrapToken() {
  const bytes = randomBytes(tokenBytes);
  return Object.freeze({
    token: bytes.toString("base64url"),
    digest: digest(bytes).toString("hex"),
  });
}

export function matchesBootstrapToken(token, persistedDigest) {
  if (
    typeof token !== "string" ||
    token.length !== 43 ||
    !tokenPattern.test(token) ||
    typeof persistedDigest !== "string" ||
    persistedDigest.length !== 64 ||
    !digestPattern.test(persistedDigest)
  ) {
    return false;
  }

  const bytes = Buffer.from(token, "base64url");
  if (bytes.length !== tokenBytes || bytes.toString("base64url") !== token) {
    return false;
  }

  return timingSafeEqual(digest(bytes), Buffer.from(persistedDigest, "hex"));
}
