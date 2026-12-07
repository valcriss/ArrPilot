import { randomUUID } from "node:crypto";
import { matchesBootstrapToken } from "@arrpilot/security";
import { runOfflineTransaction } from "./offline-transaction.js";

type FirstAdminInput = Readonly<{
  token: string;
  emailNormalized: string;
  passwordHash: string;
}>;

/**
 * Internal persistence only. The caller must pass normalized email and a hash
 * produced by the password module, never raw request fields for either value.
 * The clock is trusted application state, injectable for fixture tests.
 */
export async function commitFirstAdministrator(
  databaseFile: string,
  input: FirstAdminInput,
  now: () => number = Date.now,
): Promise<{ id: string } | null> {
  return runOfflineTransaction(
    databaseFile,
    "DATABASE_FIRST_ADMIN_TRANSACTION_FAILED",
    async (tx) => {
      const state = await tx.bootstrapState.findUnique({ where: { id: 1 } });
      if (
        state === null ||
        state.completedAtMs !== null ||
        state.expiresAtMs === null ||
        !matchesBootstrapToken(input.token, state.tokenDigest)
      ) {
        return null;
      }

      if ((await tx.userAccount.findFirst({ select: { id: true } })) !== null) {
        return null;
      }
      const nowMs = now();
      if (!Number.isSafeInteger(nowMs) || nowMs <= 0) {
        throw new Error("INVALID_CLOCK");
      }
      const at = BigInt(nowMs);
      if (at >= state.expiresAtMs) {
        return null;
      }

      const claimed = await tx.bootstrapState.updateMany({
        where: {
          id: 1,
          completedAtMs: null,
          tokenDigest: state.tokenDigest,
          expiresAtMs: { gt: at },
        },
        data: { tokenDigest: null, expiresAtMs: null, completedAtMs: at },
      });
      if (claimed.count !== 1) {
        return null;
      }
      const id = randomUUID();
      await tx.userAccount.create({
        data: {
          id,
          emailNormalized: input.emailNormalized,
          roleKey: "administrator",
          isActive: true,
          createdAt: new Date(nowMs),
        },
      });
      await tx.accountPasswordCredential.create({
        data: { userId: id, passwordHash: input.passwordHash, updatedAtMs: at },
      });
      return { id };
    },
  );
}
