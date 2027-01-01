import type { Buffer } from "node:buffer";
import { performance } from "node:perf_hooks";
import {
  isSupportedPassword,
  matchTotpStep,
  totpSecretBytes,
  verifyWebLoginPassword,
  type SecretEnvelopeContext,
} from "@arrpilot/security";
import {
  makePasskeyRegistration,
  newWebAuthnChallenge,
  verifyPasskeyRegistration,
  type PasskeyRelyingParty,
} from "./webauthn-proof.js";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import {
  readOwnPasskeyEnrollmentSnapshot,
  commitOwnPasskeyEnrollment,
  readOwnPasskeyRevocationSnapshot,
  commitOwnPasskeyRevocation,
} from "./local-passkey-store.js";
import type { PasswordRecoverySnapshot } from "./offline-password-recovery.js";
type RunScope = <T>(operation: () => T | Promise<T>) => Promise<T>;
type Open = (encoded: string, context: SecretEnvelopeContext) => Buffer | null;
const proofMs = 120000;
const time = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
function valid(
  actor: unknown,
  digest: unknown,
  password: unknown,
  code: unknown,
): boolean {
  return (
    typeof actor === "string" &&
    actor.length > 0 &&
    actor.length <= 128 &&
    digest instanceof Uint8Array &&
    digest.byteLength === 32 &&
    isSupportedPassword(password) &&
    typeof code === "string" &&
    code.length === 6 &&
    /^\d{6}$/u.test(code)
  );
}
async function verifyRecent(
  account: PasswordRecoverySnapshot | null,
  password: unknown,
  code: unknown,
  open: Open,
  clock: () => number,
  fresh: () => boolean,
) {
  if (
    !(await verifyWebLoginPassword(password, account?.hash)) ||
    !account ||
    !fresh()
  )
    return null;
  const seed = open(account.envelope, {
    purpose: "totp",
    ownerId: account.id,
    recordId: account.factor,
  });
  if (!seed) return null;
  try {
    const now = clock();
    if (
      !time(now) ||
      now < account.confirmed ||
      now < account.credentialAt ||
      seed.length !== totpSecretBytes ||
      !fresh()
    )
      return null;
    const step = matchTotpStep(seed, code, now, BigInt(account.lastStep));
    return step === null ? null : { step, observed: now };
  } finally {
    seed.fill(0);
  }
}
/** An internal single-use ceremony bound to the exact cookie and account
 * proof. Public output is only standard options, not credentials/snapshot.
 * No write at begin; any cancelled ceremony leaves the TOTP step unchanged. */
export async function prepareOwnPasskeyEnrollmentUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  password: unknown,
  code: unknown,
  open: Open,
  rp: PasskeyRelyingParty,
  run: RunScope,
  signal: AbortSignal,
  clock = Date.now,
  monotonic = () => performance.now(),
) {
  if (!valid(actor, digest, password, code) || signal.aborted) return null;
  const key = new Uint8Array(digest),
    start = monotonic();
  let closed = false,
    spent = false,
    handed = false;
  const fresh = () => {
    const age = monotonic() - start;
    return (
      !closed &&
      !signal.aborted &&
      Number.isFinite(age) &&
      age >= 0 &&
      age < proofMs
    );
  };
  const close = () => {
    closed = true;
    key.fill(0);
  };
  try {
    if (!Number.isFinite(start) || start < 0 || !fresh()) return null;
    const prepared = await run(async () => {
      const now = clock();
      if (!time(now) || !fresh()) return null;
      const snapshot = readOwnPasskeyEnrollmentSnapshot(file, actor, key, now);
      const proof = await verifyRecent(
        snapshot?.account ?? null,
        password,
        code,
        open,
        clock,
        fresh,
      );
      if (!snapshot || !proof || !fresh()) return null;
      const challenge = newWebAuthnChallenge();
      const options = await makePasskeyRegistration(
        rp,
        snapshot.handle,
        snapshot.account.email,
        challenge,
        snapshot.items,
      );
      return fresh() ? { snapshot, proof, challenge, options } : null;
    });
    if (!prepared || !fresh()) return null;
    handed = true;
    return Object.freeze({
      options: prepared.options,
      close,
      async complete(response: RegistrationResponseJSON) {
        if (spent || !fresh()) return false;
        spent = true;
        try {
          return await run(async () => {
            if (!fresh()) return false;
            const verified = await verifyPasskeyRegistration(
              rp,
              prepared.challenge,
              response,
            );
            if (!verified || !fresh()) return false;
            const now = clock();
            if (!time(now) || now < prepared.proof.observed) return false;
            return commitOwnPasskeyEnrollment(
              file,
              actor,
              key,
              prepared.snapshot,
              prepared.proof.step,
              verified,
              now,
              fresh,
            );
          });
        } catch {
          return false;
        } finally {
          close();
        }
      },
    });
  } catch {
    return null;
  } finally {
    if (!handed) close();
  }
}
/** Owner removes an enrolled credential with current password and fresh TOTP.
 * The still-confirmed TOTP remains; this operation never disables MFA. */
export async function revokeOwnPasskeyUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  recordId: string,
  password: unknown,
  code: unknown,
  open: Open,
  signal: AbortSignal,
  clock = Date.now,
  monotonic = () => performance.now(),
): Promise<boolean> {
  if (!valid(actor, digest, password, code) || signal.aborted) return false;
  const start = monotonic();
  const fresh = () => {
    const age = monotonic() - start;
    return !signal.aborted && Number.isFinite(age) && age >= 0 && age < proofMs;
  };
  try {
    if (!Number.isFinite(start) || start < 0 || !fresh()) return false;
    const startTime = clock();
    if (!time(startTime)) return false;
    const snapshot = readOwnPasskeyRevocationSnapshot(
      file,
      actor,
      digest,
      recordId,
      startTime,
    );
    const proof = await verifyRecent(
      snapshot?.account ?? null,
      password,
      code,
      open,
      clock,
      fresh,
    );
    if (!snapshot || !proof || !fresh()) return false;
    const now = clock();
    if (!time(now) || now < proof.observed) return false;
    return commitOwnPasskeyRevocation(
      file,
      actor,
      digest,
      snapshot,
      proof.step,
      now,
      fresh,
    );
  } catch {
    return false;
  }
}
