import type { WebSessionSnapshot } from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
import { hasActiveWebSession } from "./web-session-lifetime.js";

type ReadSession = (digest: Uint8Array) => Promise<WebSessionSnapshot | null>;

/** Internal only: a point-in-time identity, not an authorization or renewal. */
export async function resolveWebSession(
  token: unknown,
  read: ReadSession,
  clock: () => number = Date.now,
): Promise<Readonly<{ userId: string }> | null> {
  const digest = readWebSessionDigest(token);
  if (digest === null) return null;
  try {
    const state = await read(digest);
    // Evaluate expiry after the database query, not when it started.
    const now = clock();
    return state !== null &&
      Number.isSafeInteger(now) &&
      hasActiveWebSession(state, BigInt(now))
      ? Object.freeze({ userId: state.userId })
      : null;
  } catch {
    return null;
  } finally {
    digest.fill(0);
  }
}
