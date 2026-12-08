import { randomUUID } from "node:crypto";
import { matchesBootstrapToken } from "@arrpilot/security";
import type { Prisma } from "./generated/prisma/client.js";
import {
  runOfflineTransaction,
  runTransactionUnderVerifiedLease,
} from "./offline-transaction.js";
import type { FirstAdminInput } from "./startup-check.mjs";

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
    (tx) => commitFirstAdministratorInTransaction(tx, input, now),
  );
}

/** Internal adapter: callable only inside the actual startup-lease scope. */
export async function commitFirstAdministratorUnderStartupLease(
  canonical: string,
  input: FirstAdminInput,
): Promise<{ id: string } | null> {
  return runTransactionUnderVerifiedLease(
    canonical,
    "DATABASE_FIRST_ADMIN_TRANSACTION_FAILED",
    (tx) => commitFirstAdministratorInTransaction(tx, input, Date.now),
  );
}

/** Read-only admission check. The write must always validate again. */
export async function hasPendingBootstrapProofUnderStartupLease(
  canonical: string,
  token: unknown,
): Promise<boolean> {
  return runTransactionUnderVerifiedLease(
    canonical,
    "DATABASE_BOOTSTRAP_PROOF_CHECK_FAILED",
    async (tx) => (await readPendingProof(tx, token, Date.now)) !== null,
  );
}

/** For local startup only: the existing deadline, never a proof or account. */
export async function readPendingBootstrapDeadlineUnderStartupLease(
  canonical: string,
): Promise<number | null> {
  return runTransactionUnderVerifiedLease(
    canonical,
    "DATABASE_BOOTSTRAP_DEADLINE_CHECK_FAILED",
    async (tx) => {
      const state = await readPendingState(tx, Date.now, () => true);
      return state === null ? null : Number(state.expiresAtMs);
    },
  );
}

function readPendingProof(
  tx: Prisma.TransactionClient,
  token: unknown,
  now: () => number,
) {
  return readPendingState(tx, now, (digest) =>
    matchesBootstrapToken(token, digest),
  );
}

async function readPendingState(
  tx: Prisma.TransactionClient,
  now: () => number,
  acceptsDigest: (digest: string) => boolean,
) {
  const state = await tx.bootstrapState.findUnique({ where: { id: 1 } });
  if (
    state === null ||
    state.completedAtMs !== null ||
    state.tokenDigest === null ||
    state.expiresAtMs === null ||
    state.expiresAtMs > BigInt(Number.MAX_SAFE_INTEGER) ||
    !acceptsDigest(state.tokenDigest)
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

  return { tokenDigest: state.tokenDigest, expiresAtMs: state.expiresAtMs, at };
}

async function commitFirstAdministratorInTransaction(
  tx: Prisma.TransactionClient,
  input: FirstAdminInput,
  now: () => number,
): Promise<{ id: string } | null> {
  const proof = await readPendingProof(tx, input.token, now);
  if (proof === null) {
    return null;
  }
  const { tokenDigest, at } = proof;
  const claimed = await tx.bootstrapState.updateMany({
    where: {
      id: 1,
      completedAtMs: null,
      tokenDigest,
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
      createdAt: new Date(Number(at)),
    },
  });
  await tx.accountPasswordCredential.create({
    data: { userId: id, passwordHash: input.passwordHash, updatedAtMs: at },
  });
  return { id };
}
