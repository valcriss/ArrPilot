import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { createWebSessionToken } from "@arrpilot/security";
import {
  withArrConnectionRead,
  withArrConnectionWrite,
} from "./arr-active-connection.js";
import {
  readAccountMfaState,
  insertSessionAssuranceWithinWriter,
  readAccountSignInDisposition,
} from "./mfa-policy-store.mjs";
import type { PasswordBinding } from "./local-passkey-store.js";
type RunScope = <T>(operation: () => Promise<T>) => Promise<T>;
const day = 86400000;
function exactBinding(db: DatabaseSync, binding: PasswordBinding) {
  const account = readAccountMfaState(db, binding.userId);
  if (
    !account ||
    account.role !== binding.roleKey ||
    account.roleRevision !== (binding.roleRevision ?? null) ||
    ((account.roleRevision !== null ||
      binding.assignmentRevision !== undefined) &&
      account.assignmentRevision !== binding.assignmentRevision) ||
    BigInt(account.credentialAt) !== binding.updatedAtMs
  )
    return null;
  const row = db
    .prepare(
      "SELECT u.email_normalized,p.password_hash FROM user_accounts u JOIN account_password_credentials p ON p.user_id=u.id WHERE u.id=? AND u.is_active=1",
    )
    .get(binding.userId);
  if (
    row?.email_normalized !== binding.emailNormalized ||
    row.password_hash !== binding.passwordHash
  )
    return null;
  return account;
}
/** Only the existing one-time password-proof registry can call this status
 * helper. No unauthenticated email lookup or factor discovery is exposed. */
export async function passwordOnlyAllowedUnderLease(
  file: string,
  run: RunScope,
  binding: PasswordBinding,
  isLive: () => boolean,
) {
  if (!isLive()) return false;
  try {
    return await run(async () =>
      withArrConnectionRead(
        file,
        (db) =>
          !!exactBinding(db, binding) &&
          readAccountSignInDisposition(db, binding.userId) ===
            "password-only-permitted" &&
          isLive(),
      ),
    );
  } catch {
    return false;
  }
}
/** The password proof is already verified and single-use; do not allow
 * skipping any registered or pending factor. Recheck exact credential, live
 * account, policy and lack of factor within the same writer. */
export async function createPasswordOnlySessionUnderLease(
  file: string,
  run: RunScope,
  binding: PasswordBinding,
  prolonged: boolean,
  isLive: () => boolean,
  clock = Date.now,
): Promise<{ token: string } | null> {
  if (typeof prolonged !== "boolean" || !isLive()) return null;
  try {
    return await run(async () =>
      withArrConnectionWrite(file, (db) => {
        const account = exactBinding(db, binding);
        const now = clock(),
          lifetime = prolonged ? 30 * day : day;
        if (
          !account ||
          !Number.isSafeInteger(now) ||
          now < account.credentialAt ||
          now > Number.MAX_SAFE_INTEGER - lifetime ||
          !isLive() ||
          readAccountSignInDisposition(db, binding.userId) !==
            "password-only-permitted"
        )
          return null;
        const session = createWebSessionToken(),
          id = randomUUID();
        try {
          db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
            id,
            binding.userId,
            session.digest,
            now,
            now,
            now + lifetime,
          );
          if (
            !insertSessionAssuranceWithinWriter(
              db,
              id,
              binding.userId,
              "password-only",
              binding.roleRevision ?? null,
            ) ||
            !isLive()
          )
            throw Error("PASSWORD_ONLY_ROLLBACK");
          return { token: session.token };
        } finally {
          session.digest.fill(0);
        }
      }),
    );
  } catch {
    return null;
  }
}
