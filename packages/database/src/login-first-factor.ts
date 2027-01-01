import type { Buffer } from "node:buffer";
import type { DatabaseSync } from "node:sqlite";
import {
  matchTotpStep,
  totpSecretBytes,
  type SecretEnvelopeContext,
} from "@arrpilot/security";
import {
  withArrConnectionRead,
  withArrConnectionWrite,
} from "./arr-active-connection.js";
import {
  readAccountMfaState,
  readAccountSignInDisposition,
} from "./mfa-policy-store.mjs";
import type { PasswordBinding } from "./local-passkey-store.js";
import { recordAccountSecurityNotification } from "./local-account-security-events.js";
import type { FirstFactorEnrollment } from "./own-mfa-contract.mjs";
type RunScope = <T>(fn: () => Promise<T>) => Promise<T>;
type Open = (encoded: string, context: SecretEnvelopeContext) => Buffer | null;
type Material = Readonly<{
  ownerId: string;
  factorId: string;
  secretEnvelope: string;
}>;
const time = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
function snapshot(db: DatabaseSync, b: PasswordBinding) {
  const account = readAccountMfaState(db, b.userId);
  if (
    !account ||
    account.factor !== "missing" ||
    account.role !== b.roleKey ||
    account.roleRevision !== (b.roleRevision ?? null) ||
    ((account.roleRevision !== null || b.assignmentRevision !== undefined) &&
      account.assignmentRevision !== b.assignmentRevision) ||
    BigInt(account.credentialAt) !== b.updatedAtMs
  )
    return null;
  const row = db
    .prepare(
      "SELECT u.email_normalized,p.password_hash FROM user_accounts u JOIN account_password_credentials p ON p.user_id=u.id WHERE u.id=? AND u.is_active=1",
    )
    .get(b.userId);
  if (
    row?.email_normalized !== b.emailNormalized ||
    row.password_hash !== b.passwordHash
  )
    return null;
  const disposition = readAccountSignInDisposition(db, b.userId);
  if (
    disposition !== "enrollment-required" &&
    disposition !== "password-only-permitted"
  )
    return null;
  return { account, disposition };
}
export async function loginFirstFactorDisposition(
  file: string,
  run: RunScope,
  b: PasswordBinding,
  live: () => boolean,
) {
  try {
    return live()
      ? await run(async () =>
          withArrConnectionRead(file, (db) =>
            live() ? (snapshot(db, b)?.disposition ?? null) : null,
          ),
        )
      : null;
  } catch {
    return null;
  }
}
/** An already-verified one-shot password proof authorizes only this restricted
 * enrollment. No session or grant is issued by this ceremony, even when the
 * policy would otherwise allow a password-only session. */
export async function beginLoginFirstFactor(
  file: string,
  run: RunScope,
  b: PasswordBinding,
  live: () => boolean,
  clock = Date.now,
): Promise<FirstFactorEnrollment | null> {
  const initial = clock();
  if (!live() || !time(initial)) return null;
  let phase: "prepared" | "staging" | "staged" | "spent" = "prepared",
    material: (Material & { at: number }) | null = null;
  let cancelled = false;
  const admitted = () => !cancelled && live();
  const close = () => {
    cancelled = true;
    phase = "spent";
    material = null;
  };
  try {
    const before = await run(async () =>
      withArrConnectionRead(file, (db) => snapshot(db, b)),
    );
    if (!before || !admitted() || initial < before.account.credentialAt)
      return null;
    const same = (db: DatabaseSync) => {
      const s = snapshot(db, b);
      return (
        !!s &&
        s.account.policyRevision === before.account.policyRevision &&
        s.account.policy === before.account.policy &&
        s.disposition === before.disposition
      );
    };
    return Object.freeze({
      ownerId: b.userId,
      email: b.emailNormalized,
      close,
      async stage(m: Material, open: Open) {
        if (
          phase !== "prepared" ||
          !admitted() ||
          m.ownerId !== b.userId ||
          !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(m.factorId) ||
          typeof m.secretEnvelope !== "string" ||
          m.secretEnvelope.length < 67 ||
          m.secretEnvelope.length > 256
        )
          return false;
        phase = "staging";
        try {
          const at = clock();
          if (
            !time(at) ||
            at < initial ||
            !admitted() ||
            !(await run(async () => withArrConnectionRead(file, same)))
          )
            return false;
          const seed = open(m.secretEnvelope, {
            purpose: "totp",
            ownerId: b.userId,
            recordId: m.factorId,
          });
          if (!seed) return false;
          try {
            if (
              seed.length !== totpSecretBytes ||
              !admitted() ||
              phase !== "staging"
            )
              return false;
            material = { ...m, at };
            phase = "staged";
            return true;
          } finally {
            seed.fill(0);
          }
        } catch {
          return false;
        } finally {
          if (phase !== "staged") close();
        }
      },
      async confirm(code: unknown, open: Open) {
        if (phase !== "staged" || !material || !admitted()) return false;
        const m = material;
        phase = "spent";
        material = null;
        try {
          if (typeof code !== "string" || !/^\d{6}$/u.test(code)) return false;
          const at = clock();
          if (!time(at) || at < m.at || at - m.at >= 120000 || !admitted())
            return false;
          const seed = open(m.secretEnvelope, {
            purpose: "totp",
            ownerId: b.userId,
            recordId: m.factorId,
          });
          if (!seed) return false;
          let step: bigint | null;
          try {
            if (seed.length !== totpSecretBytes || !admitted()) return false;
            step = matchTotpStep(seed, code, at, null);
            if (step === null || step < BigInt(m.at) / 30000n) return false;
          } finally {
            seed.fill(0);
          }
          return await run(async () =>
            withArrConnectionWrite(file, (db) => {
              const now = clock();
              if (
                !time(now) ||
                now < at ||
                !admitted() ||
                !same(db) ||
                db
                  .prepare("SELECT 1 FROM totp_factors WHERE user_id=? OR id=?")
                  .get(b.userId, m.factorId)
              )
                return false;
              db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,?)").run(
                m.factorId,
                b.userId,
                m.secretEnvelope,
                m.at,
                now,
                step,
              );
              db.prepare(
                "UPDATE web_sessions SET revoked_at_ms=MAX(?,last_activity_at_ms) WHERE user_id=? AND revoked_at_ms IS NULL",
              ).run(now, b.userId);
              db.prepare(
                "UPDATE oauth_production_read_grants SET revoked=1 WHERE user_id=?",
              ).run(b.userId);
              db.prepare(
                "DELETE FROM oauth_production_read_sources WHERE user_id=?",
              ).run(b.userId);
              db.prepare(
                "UPDATE oauth_read_consents SET revoked=1 WHERE user_id=?",
              ).run(b.userId);
              db.prepare(
                "DELETE FROM oauth_read_consent_sources WHERE user_id=?",
              ).run(b.userId);
              db.prepare(
                "DELETE FROM password_reset_links WHERE target_id=? OR issuer_id=?",
              ).run(b.userId, b.userId);
              db.prepare(
                "DELETE FROM account_recovery_codes WHERE user_id=?",
              ).run(b.userId);
              recordAccountSecurityNotification(
                db,
                b.userId,
                "mfa-enrolled",
                now,
              );
              if (!admitted()) throw Error("LOGIN_FIRST_FACTOR_ROLLBACK");
              return true;
            }),
          );
        } catch {
          return false;
        } finally {
          close();
        }
      },
    });
  } catch {
    return null;
  }
}
