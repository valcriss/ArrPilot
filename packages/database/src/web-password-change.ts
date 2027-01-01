import type { Buffer } from "node:buffer";
import { performance } from "node:perf_hooks";
import type { DatabaseSync } from "node:sqlite";
import {
  hashPassword,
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
  replacePasswordWithinWriter,
} from "./offline-password-recovery.js";

type Open = (encoded: string, context: SecretEnvelopeContext) => Buffer | null;
const proofMs = 120000;
const validTime = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
function ownSnapshot(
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
/** Caller holds verified startup lease and provides the admitted session's
 * internal owner/digest, never browser identity. No proof survives this call. */
export async function changeOwnWebPasswordUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  current: unknown,
  next: unknown,
  code: unknown,
  open: Open,
  signal: AbortSignal,
  clock = Date.now,
  monotonic = () => performance.now(),
): Promise<boolean> {
  if (
    typeof actor !== "string" ||
    actor.length < 1 ||
    actor.length > 128 ||
    !(digest instanceof Uint8Array) ||
    digest.byteLength !== 32 ||
    !isSupportedPassword(current) ||
    !isSupportedPassword(next) ||
    current === next ||
    typeof code !== "string" ||
    code.length !== 6 ||
    !/^\d{6}$/u.test(code)
  )
    return false;
  const started = monotonic();
  if (!Number.isFinite(started) || started < 0) return false;
  const fresh = () => {
    const age = monotonic() - started;
    return !signal.aborted && Number.isFinite(age) && age >= 0 && age < proofMs;
  };
  if (!fresh()) return false;
  try {
    const initial = clock();
    if (!validTime(initial)) return false;
    const snapshot = withArrConnectionRead(file, (db) =>
      ownSnapshot(db, actor, digest, initial),
    );
    // Same bounded password verification even on an unavailable account.
    if (
      !(await verifyWebLoginPassword(current, snapshot?.account.hash)) ||
      !snapshot ||
      !fresh()
    )
      return false;
    const { account, session } = snapshot;
    const seed = open(account.envelope, {
      purpose: "totp",
      ownerId: account.id,
      recordId: account.factor,
    });
    if (!seed) return false;
    let step: bigint | null, observed: number;
    try {
      observed = clock();
      if (
        !validTime(observed) ||
        observed < account.confirmed ||
        observed < account.credentialAt ||
        observed < initial ||
        seed.length !== totpSecretBytes ||
        !fresh()
      )
        return false;
      step = matchTotpStep(seed, code, observed, BigInt(account.lastStep));
      if (step === null) return false;
    } finally {
      seed.fill(0);
    }
    const hash = await hashPassword(next);
    if (!fresh()) return false;
    return withArrConnectionWrite(file, (db) => {
      const now = clock();
      if (
        !validTime(now) ||
        now < observed ||
        now <= account.credentialAt ||
        !fresh()
      )
        return false;
      const exact = ownSnapshot(db, actor, digest, now);
      if (
        !exact ||
        exact.session !== session ||
        !matchesPasswordRecoverySnapshot(account, exact.account)
      )
        return false;
      // On false after any attempted write, THROW to roll back the entire
      // transaction, including TOTP watermark; the helper commits returns.
      if (
        !replacePasswordWithinWriter(
          db,
          account,
          step,
          hash,
          now,
          "password-changed-web",
        )
      )
        throw Error("PASSWORD_CHANGE_ROLLBACK");
      if (!fresh()) throw Error("PASSWORD_CHANGE_ROLLBACK");
      return true;
    });
  } catch {
    return false;
  }
}
