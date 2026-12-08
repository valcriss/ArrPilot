import { Buffer } from "node:buffer";
import { createHash, randomBytes } from "node:crypto";

const context = "arrpilot:web-session:v1:";
const prefix = "ws1_";
const tokenBytes = 32;
const pattern = /^[A-Za-z0-9_-]{43}$/u;

function digest(bytes) {
  return createHash("sha256").update(context, "utf8").update(bytes).digest();
}

/** Private primitive. Callers must never persist or log the returned token. */
export function createWebSessionToken() {
  const bytes = randomBytes(tokenBytes);
  try {
    return Object.freeze({
      token: prefix + bytes.toString("base64url"),
      digest: digest(bytes),
    });
  } finally {
    bytes.fill(0);
  }
}

/** Accept only the versioned canonical spelling, for an indexed digest lookup. */
export function readWebSessionDigest(token) {
  if (
    typeof token !== "string" ||
    token.length !== prefix.length + 43 ||
    !token.startsWith(prefix)
  ) {
    return null;
  }
  const payload = token.slice(prefix.length);
  if (!pattern.test(payload)) return null;
  const bytes = Buffer.from(payload, "base64url");
  try {
    return bytes.toString("base64url") === payload ? digest(bytes) : null;
  } finally {
    bytes.fill(0);
  }
}
