import type { Buffer } from "node:buffer";
import type { DatabaseSync } from "node:sqlite";
import { performance } from "node:perf_hooks";
import {
  isSupportedPassword,
  matchTotpStep,
  totpSecretBytes,
  verifyWebLoginPassword,
  type SecretEnvelopeContext,
} from "@arrpilot/security";
import {
  withArrConnectionRead,
  withArrConnectionWrite,
} from "./arr-active-connection.js";
import { authenticatingWebSessionId } from "./local-web-session-management.js";
import {
  readPasswordRecoverySnapshot,
  matchesPasswordRecoverySnapshot,
} from "./offline-password-recovery.js";
import { recordAccountSecurityNotification } from "./local-account-security-events.js";
import { generateRecoveryCodeSet } from "./account-recovery-code-token.js";
const proofMs = 120000;
const atTime = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;
type Open = (encoded: string, context: SecretEnvelopeContext) => Buffer | null;
function ownerSnapshot(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
) {
  const session = authenticatingWebSessionId(db, actor, digest, now);
  if (!session) return null;
  const row = db
    .prepare(
      "SELECT email_normalized AS email FROM user_accounts WHERE id=? AND is_active=1",
    )
    .get(actor);
  if (typeof row?.email !== "string") return null;
  const account = readPasswordRecoverySnapshot(db, row.email, true);
  return account?.id === actor ? { session, account } : null;
}
function validOwner(actor: unknown, digest: unknown): digest is Uint8Array {
  return (
    typeof actor === "string" &&
    actor.length > 0 &&
    actor.length <= 128 &&
    digest instanceof Uint8Array &&
    digest.byteLength === 32
  );
}
/** Read only an aggregate of still-usable code records for the exact owner.
 * The API will recheck session admission before returning this count. */
export function readOwnRecoveryCodeCountUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  now = Date.now(),
): { remaining: number } | null {
  if (!validOwner(actor, digest) || !atTime(now)) return null;
  try {
    return withArrConnectionRead(file, (db) => {
      const snapshot = ownerSnapshot(db, actor, digest, now);
      if (!snapshot) return null;
      const a = snapshot.account;
      const count = db
        .prepare(
          "SELECT count(*) AS n FROM account_recovery_codes WHERE user_id=? AND role_key=? AND factor_id=? AND credential_at_ms=? AND role_revision IS ? AND assignment_revision=?",
        )
        .get(
          actor,
          a.role,
          a.factor,
          a.credentialAt,
          a.roleRevision,
          a.assignmentRevision,
        )?.n;
      return typeof count === "number" &&
        Number.isInteger(count) &&
        count >= 0 &&
        count <= 10
        ? { remaining: count }
        : null;
    });
  } catch {
    return null;
  }
}
/** Web-only owner regeneration. No code escapes before DB commit. The user
 * has to explicitly confirm replacing the previous set; identity is never
 * accepted from the browser. The confirmed TOTP remains active. */
export async function generateOwnWebRecoveryCodesUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  password: unknown,
  code: unknown,
  confirmed: unknown,
  open: Open,
  signal: AbortSignal,
  clock = Date.now,
  monotonic = () => performance.now(),
): Promise<readonly string[] | null> {
  if (
    !validOwner(actor, digest) ||
    confirmed !== true ||
    !isSupportedPassword(password) ||
    typeof code !== "string" ||
    !/^\d{6}$/u.test(code)
  )
    return null;
  const started = monotonic();
  if (!Number.isFinite(started) || started < 0) return null;
  const fresh = () => {
    const age = monotonic() - started;
    return !signal.aborted && Number.isFinite(age) && age >= 0 && age < proofMs;
  };
  if (!fresh()) return null;
  try {
    const initial = clock();
    if (!atTime(initial)) return null;
    const snapshot = withArrConnectionRead(file, (db) =>
      ownerSnapshot(db, actor, digest, initial),
    );
    if (
      !(await verifyWebLoginPassword(password, snapshot?.account.hash)) ||
      !snapshot ||
      !fresh()
    )
      return null;
    const { session, account } = snapshot;
    const seed = open(account.envelope, {
      purpose: "totp",
      ownerId: account.id,
      recordId: account.factor,
    });
    if (!seed) return null;
    let observed: number, step: bigint | null;
    try {
      observed = clock();
      if (
        !atTime(observed) ||
        observed < initial ||
        observed < account.confirmed ||
        observed < account.credentialAt ||
        seed.length !== totpSecretBytes ||
        !fresh()
      )
        return null;
      step = matchTotpStep(seed, code, observed, BigInt(account.lastStep));
      if (step === null) return null;
    } finally {
      seed.fill(0);
    }
    const rows = generateRecoveryCodeSet();
    return withArrConnectionWrite(file, (db) => {
      const now = clock();
      if (!atTime(now) || now < observed || !fresh()) return null;
      const exact = ownerSnapshot(db, actor, digest, now);
      if (
        !exact ||
        exact.session !== session ||
        !matchesPasswordRecoverySnapshot(account, exact.account)
      )
        return null;
      if (
        db
          .prepare(
            "UPDATE totp_factors SET last_accepted_step=? WHERE user_id=? AND id=? AND last_accepted_step=?",
          )
          .run(step, actor, account.factor, account.lastStep).changes !== 1
      )
        throw Error("RECOVERY_CODE_ROLLBACK");
      db.prepare("DELETE FROM account_recovery_codes WHERE user_id=?").run(
        actor,
      );
      const insert = db.prepare(
        "INSERT INTO account_recovery_codes VALUES(?,?,?,?,?,?,?,?)",
      );
      for (const row of rows)
        insert.run(
          row.digest,
          actor,
          account.role,
          account.factor,
          account.credentialAt,
          now,
          account.roleRevision,
          account.assignmentRevision,
        );
      recordAccountSecurityNotification(
        db,
        actor,
        "recovery-codes-generated",
        now,
      );
      if (!fresh()) throw Error("RECOVERY_CODE_ROLLBACK");
      return rows.map((row) => row.code);
    });
  } catch {
    return null;
  }
}
