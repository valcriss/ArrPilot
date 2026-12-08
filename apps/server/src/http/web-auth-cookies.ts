import { readWebSessionDigest } from "@arrpilot/security";
import { isWebLoginChallengeToken } from "../application/web-login-challenge-token.js";

type Mode = "production" | "loopback-development";
type Kind = "challenge" | "session";
const maxAgeByKind = { challenge: 120, session: 86_400 } as const;

function validToken(kind: Kind, token: unknown): token is string {
  if (typeof token !== "string") return false;
  if (kind === "challenge") return isWebLoginChallengeToken(token);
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
export function createWebAuthCookies(mode: Mode = "production") {
  if (mode !== "production" && mode !== "loopback-development") {
    throw new Error("Invalid web authentication cookie mode");
  }
  const secure = mode === "production";
  const prefix = secure ? "__Host-arrpilot-" : "arrpilot-dev-";
  const names = {
    challenge: prefix + "challenge",
    session: prefix + "session",
  };
  const flags = "; Path=/; HttpOnly; SameSite=Lax" + (secure ? "; Secure" : "");

  function set(kind: Kind, token: string, remainingSeconds: number): string {
    if (
      !validToken(kind, token) ||
      !Number.isSafeInteger(remainingSeconds) ||
      remainingSeconds < 1 ||
      remainingSeconds > maxAgeByKind[kind]
    ) {
      throw new Error("Invalid web authentication cookie");
    }
    return names[kind] + "=" + token + flags + "; Max-Age=" + remainingSeconds;
  }

  function expire(kind: Kind): string {
    return names[kind] + "=" + flags + "; Max-Age=0";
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
      const token = field.slice(eq + 1);
      if (!validToken(kind, token)) return null;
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
