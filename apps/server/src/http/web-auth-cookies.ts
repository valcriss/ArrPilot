import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual, type KeyObject } from "node:crypto";
import { readWebSessionDigest } from "@arrpilot/security";
import { isWebLoginChallengeToken } from "../application/web-login-challenge-token.js";
import { isWebInvitationChallengeToken } from "../application/web-invitation-challenge-token.js";

type Mode = "production" | "loopback-development";
type Kind = "challenge" | "session" | "invitation";
const maxAgeByKind = {
  challenge: 120,
  session: 86_400,
  invitation: 120,
} as const;

function validToken(kind: Kind, token: unknown): token is string {
  if (typeof token !== "string") return false;
  if (kind === "challenge") return isWebLoginChallengeToken(token);
  if (kind === "invitation") return isWebInvitationChallengeToken(token);
  const digest = readWebSessionDigest(token);
  if (digest === null) return false;
  digest.fill(0);
  return true;
}

/**
 * HTTP boundary only. The caller must enforce trusted transport and origin,
 * provide the remaining lifetime, and check/consume credentials server-side.
 * Clearing a browser cookie does not revoke a server-side session.
 */
export function createWebAuthCookies(
  mode: Mode = "production",
  bindingKey?: KeyObject,
  extendedSessions = false,
) {
  if (mode !== "production" && mode !== "loopback-development") {
    throw new Error("Invalid web authentication cookie mode");
  }
  const secure = mode === "production";
  if (
    bindingKey &&
    (!secure ||
      bindingKey.type !== "secret" ||
      bindingKey.symmetricKeySize !== 32)
  )
    throw new Error("Invalid web authentication cookie binding");
  if (
    typeof extendedSessions !== "boolean" ||
    (extendedSessions && (!secure || !bindingKey))
  )
    throw new Error("Invalid extended session cookie capability");
  function authenticate(kind: Kind, token: string) {
    return createHmac("sha256", bindingKey!)
      .update("arrpilot-web-cookie/v1\0")
      .update(kind)
      .update("\0")
      .update(token)
      .digest();
  }
  function encode(kind: Kind, token: string) {
    if (!bindingKey) return token;
    const tag = authenticate(kind, token);
    try {
      return token + "." + tag.toString("base64url");
    } finally {
      tag.fill(0);
    }
  }
  function decode(kind: Kind, value: string): string | null {
    if (!bindingKey) return validToken(kind, value) ? value : null;
    const match = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/u.exec(value);
    if (!match || !validToken(kind, match[1])) return null;
    const tag = Buffer.from(match[2]!, "base64url");
    const expected = authenticate(kind, match[1]!);
    try {
      return tag.length === 32 &&
        tag.toString("base64url") === match[2] &&
        timingSafeEqual(tag, expected)
        ? match[1]!
        : null;
    } finally {
      tag.fill(0);
      expected.fill(0);
    }
  }

  const prefix = secure ? "__Host-arrpilot-" : "arrpilot-dev-";
  const names = {
    challenge: prefix + "challenge",
    session: prefix + "session",
    invitation: prefix + "invitation",
  };
  const flags = (kind: Kind) =>
    "; Path=/; HttpOnly; SameSite=" +
    (kind === "invitation" ? "Strict" : "Lax") +
    (secure ? "; Secure" : "");

  function set(kind: Kind, token: string, remainingSeconds: number): string {
    if (
      !validToken(kind, token) ||
      !Number.isSafeInteger(remainingSeconds) ||
      remainingSeconds < 1 ||
      remainingSeconds >
        (kind === "session" && extendedSessions
          ? 30 * 86_400
          : maxAgeByKind[kind])
    ) {
      throw new Error("Invalid web authentication cookie");
    }
    return (
      names[kind] +
      "=" +
      encode(kind, token) +
      flags(kind) +
      "; Max-Age=" +
      remainingSeconds
    );
  }

  function expire(kind: Kind): string {
    return names[kind] + "=" + flags(kind) + "; Max-Age=0";
  }

  function read(kind: Kind, rawHeaders: readonly string[]): string | null {
    if (rawHeaders.length % 2 !== 0) return null;
    let header: string | undefined;
    for (let i = 0; i < rawHeaders.length; i += 2) {
      if (rawHeaders[i]!.toLowerCase() !== "cookie") continue;
      if (header !== undefined) return null;
      header = rawHeaders[i + 1]!;
    }
    if (header === undefined || header.length > 8_192) return null;
    // Do not interpret ambiguous combined cookie headers or control characters.
    if ([...header].some((char) => char === "," || char < " " || char > "~")) {
      return null;
    }
    let found: string | null = null;
    const name = names[kind];
    for (const pair of header.split(";")) {
      const field = pair.trimStart();
      const eq = field.indexOf("=");
      if ((eq < 0 ? field : field.slice(0, eq)).trimEnd() !== name) continue;
      if (found !== null || !field.startsWith(name + "=")) return null;
      const token = decode(kind, field.slice(eq + 1));
      if (token === null) return null;
      found = token;
    }
    return found;
  }

  return Object.freeze({
    read,
    set,
    expire,
    /** Use only after committing a new session and consuming the challenge. */
    promote(
      token: string,
      remainingSeconds: number,
    ): readonly [string, string] {
      return [expire("challenge"), set("session", token, remainingSeconds)];
    },
  });
}
