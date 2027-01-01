const idleMs = 24n * 60n * 60n * 1_000n;
const absoluteLimitMs = 30n * idleMs;
const maxEpochMs = BigInt(Number.MAX_SAFE_INTEGER);

type SessionState = Readonly<{
  accountActive: boolean;
  createdAtMs: bigint;
  lastActivityAtMs: bigint;
  absoluteExpiresAtMs: bigint;
  revokedAtMs: bigint | null;
}>;

/**
 * Internal lifetime check after lookup by digest. This is not authorization,
 * nor does it replace atomic checks when touching or revoking a session.
 */
export function hasActiveWebSession(
  session: SessionState | null,
  nowMs: bigint,
): boolean {
  if (
    session === null ||
    session.accountActive !== true ||
    session.revokedAtMs !== null ||
    typeof nowMs !== "bigint" ||
    nowMs <= 0n ||
    nowMs > maxEpochMs
  ) {
    return false;
  }
  const { createdAtMs, lastActivityAtMs, absoluteExpiresAtMs } = session;
  return (
    typeof createdAtMs === "bigint" &&
    createdAtMs > 0n &&
    typeof lastActivityAtMs === "bigint" &&
    lastActivityAtMs >= createdAtMs &&
    lastActivityAtMs <= nowMs &&
    typeof absoluteExpiresAtMs === "bigint" &&
    absoluteExpiresAtMs <= maxEpochMs &&
    absoluteExpiresAtMs - createdAtMs <= absoluteLimitMs &&
    nowMs < absoluteExpiresAtMs &&
    nowMs - lastActivityAtMs < idleMs
  );
}

/** A source write approval is a sensitive administration operation. A recent
 * sign-in is separate from ongoing session activity; touching the session
 * never extends this window. The actual operation ledger also checks MFA. */
export function hasRecentNativeApprovalSession(
  session: SessionState | null,
  nowMs: bigint,
) {
  return (
    hasActiveWebSession(session, nowMs) &&
    session !== null &&
    nowMs - session.createdAtMs >= 0n &&
    nowMs - session.createdAtMs < 300000n
  );
}
