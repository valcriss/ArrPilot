import { Buffer } from "node:buffer";
import { performance } from "node:perf_hooks";
import {
  isSupportedPassword,
  matchTotpStep,
  totpSecretBytes,
  verifyWebLoginPassword,
  type SecretEnvelopeContext,
} from "@arrpilot/security";
import { acquireDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";
import { openOfflineWalDatabase } from "./offline-admin-totp-rotation.js";
import {
  readPasswordRecoverySnapshot,
  matchesPasswordRecoverySnapshot,
} from "./offline-password-recovery.js";
import { recordAccountSecurityNotification } from "./local-account-security-events.js";
import { generateRecoveryCodeSet } from "./account-recovery-code-token.js";
export { recoveryCodeDigest } from "./account-recovery-code-token.js";

const proofMs = 120000;
const time = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
type Open = (envelope: string, context: SecretEnvelopeContext) => Buffer | null;
/** Host-only, existing account authenticates itself with current password and
 * confirmed TOTP. Explicit caller confirmation precedes this operation.
 * Regeneration consumes the fresh step and replaces the full set atomically. */
export async function generateRecoveryCodesOffline(
  file: string,
  email: string | null,
  password: unknown,
  code: unknown,
  open: Open,
  signal: AbortSignal,
  clock = Date.now,
  monotonic = () => performance.now(),
): Promise<readonly string[] | null> {
  const start = monotonic();
  if (!Number.isFinite(start) || start < 0) return null;
  const fresh = () => {
    const age = monotonic() - start;
    return !signal.aborted && Number.isFinite(age) && age >= 0 && age < proofMs;
  };
  if (
    !fresh() ||
    !isSupportedPassword(password) ||
    typeof code !== "string" ||
    code.length !== 6 ||
    !/^\d{6}$/u.test(code)
  )
    return null;
  const lease = await acquireDatabaseMaintenance(file);
  try {
    assertDatabaseSchema(lease.database);
    const db = openOfflineWalDatabase(lease.database, true);
    let account;
    try {
      account =
        typeof email === "string" &&
        email.length <= 254 &&
        email === email.toLowerCase() &&
        !/\p{C}/u.test(email)
          ? readPasswordRecoverySnapshot(db, email, true)
          : null;
    } finally {
      db.close();
    }
    const valid = await verifyWebLoginPassword(password, account?.hash);
    if (!valid || !account || !fresh()) return null;
    const seed = open(account.envelope, {
      purpose: "totp",
      ownerId: account.id,
      recordId: account.factor,
    });
    if (!seed) return null;
    let step: bigint | null, now: number;
    try {
      now = clock();
      if (
        !time(now) ||
        now < account.confirmed ||
        now < account.credentialAt ||
        seed.length !== totpSecretBytes ||
        !fresh()
      )
        return null;
      step = matchTotpStep(seed, code, now, BigInt(account.lastStep));
      if (step === null) return null;
    } finally {
      seed.fill(0);
    }
    const rows = generateRecoveryCodeSet(),
      writer = openOfflineWalDatabase(lease.database, false);
    try {
      writer.exec("BEGIN IMMEDIATE");
      if (
        !fresh() ||
        !matchesPasswordRecoverySnapshot(
          account,
          readPasswordRecoverySnapshot(writer, account.email, true),
        )
      )
        return null;
      if (
        writer
          .prepare(
            "UPDATE totp_factors SET last_accepted_step=? WHERE user_id=? AND id=? AND last_accepted_step=?",
          )
          .run(step, account.id, account.factor, account.lastStep).changes !== 1
      )
        return null;
      writer
        .prepare("DELETE FROM account_recovery_codes WHERE user_id=?")
        .run(account.id);
      const insert = writer.prepare(
        "INSERT INTO account_recovery_codes VALUES(?,?,?,?,?,?,?,?)",
      );
      for (const row of rows)
        insert.run(
          row.digest,
          account.id,
          account.role,
          account.factor,
          account.credentialAt,
          now,
          account.roleRevision,
          account.assignmentRevision,
        );
      recordAccountSecurityNotification(
        writer,
        account.id,
        "recovery-codes-generated",
        now,
      );
      if (!fresh()) return null;
      writer.exec("COMMIT");
      return rows.map((row) => row.code);
    } finally {
      try {
        if (writer.isTransaction) writer.exec("ROLLBACK");
      } finally {
        writer.close();
      }
    }
  } catch {
    return null;
  } finally {
    await lease.release();
  }
}
