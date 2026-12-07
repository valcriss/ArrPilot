import { createBootstrapToken } from "@arrpilot/security";
import { runOfflineTransaction } from "./offline-transaction.js";

const tokenLifetimeMs = 15 * 60 * 1000;

type IssuedBootstrapToken = Readonly<{
  token: string;
  expiresAtMs: number;
}>;

/**
 * For an authorized local caller while the server is stopped. Issuance replaces
 * any pending proof; only the digest is stored. Return the clear token once
 * after commit, never log it, and do not expose this through HTTP or MCP.
 */
export async function issueOfflineBootstrapToken(
  databaseFile: string,
  now: () => number = Date.now,
): Promise<IssuedBootstrapToken | null> {
  return runOfflineTransaction(
    databaseFile,
    "DATABASE_BOOTSTRAP_ISSUE_FAILED",
    async (tx) => {
      const state = await tx.bootstrapState.findUnique({
        where: { id: 1 },
        select: { completedAtMs: true },
      });
      if (
        state === null ||
        state.completedAtMs !== null ||
        (await tx.userAccount.findFirst({ select: { id: true } })) !== null
      ) {
        return null;
      }

      const issuedAtMs = now();
      const expiresAtMs = issuedAtMs + tokenLifetimeMs;
      if (
        issuedAtMs <= 0 ||
        !Number.isSafeInteger(issuedAtMs) ||
        !Number.isSafeInteger(expiresAtMs)
      ) {
        throw new Error("INVALID_CLOCK");
      }

      const { token, digest } = createBootstrapToken();
      const updated = await tx.bootstrapState.updateMany({
        where: { id: 1, completedAtMs: null },
        data: { tokenDigest: digest, expiresAtMs: BigInt(expiresAtMs) },
      });
      return updated.count === 1 ? { token, expiresAtMs } : null;
    },
  );
}
