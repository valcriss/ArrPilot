import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import { normalizeAccountEmail } from "./account-email.js";
import { prepareTotpEnrollmentMaterial } from "./totp-enrollment-material.js";

type VerifiedLease = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;
type Store = Pick<
  VerifiedLease,
  | "issueAdminEnrollmentPasswordProof"
  | "recheckAdminEnrollmentPasswordProof"
  | "discardAdminEnrollmentPasswordProof"
  | "stageAdminTotpFactor"
  | "confirmPendingAdminTotpFactor"
>;
type Proof = NonNullable<
  Awaited<ReturnType<Store["issueAdminEnrollmentPasswordProof"]>>
>;

/**
 * Single server-held local enrollment. The future host-only transport must
 * enforce admission and its own lifecycle, then call close on disconnect.
 * The URI is only for local display, never logs, argv, or a request URL.
 * Cancellation revokes the proof: a pending row already committed may expire
 * normally, but can no longer be confirmed through this ceremony.
 */
export function createLocalTotpEnrollment(
  db: Store,
  vault: ReturnType<typeof createSecretEnvelope>,
) {
  const identity = Object.freeze({});
  let proof: Proof | null = null;
  let begun = false;
  let closed = false;
  let ready = false;
  let confirming = false;

  async function discard(value: Proof): Promise<void> {
    try {
      await db.discardAdminEnrollmentPasswordProof(identity, value);
    } catch {
      // The proof is no longer reachable through this ceremony.
    }
  }

  async function close(): Promise<void> {
    closed = true;
    ready = false;
    const value = proof;
    proof = null;
    if (value !== null) await discard(value);
  }

  async function begin(
    email: unknown,
    password: unknown,
  ): Promise<string | null> {
    if (closed || begun) return null;
    begun = true;
    let material: ReturnType<typeof prepareTotpEnrollmentMaterial> = null;
    try {
      const key = normalizeAccountEmail(email)?.key ?? null;
      const verified = await db.issueAdminEnrollmentPasswordProof(
        identity,
        key,
        password,
      );
      if (verified === null) return null;
      if (closed || key === null) {
        await discard(verified);
        return null;
      }
      proof = verified;
      const account = await db.recheckAdminEnrollmentPasswordProof(
        identity,
        verified,
      );
      if (closed || account === null) return null;
      material = prepareTotpEnrollmentMaterial(account.userId, key, vault.seal);
      if (material === null) return null;

      const persisted = await db.stageAdminTotpFactor(
        identity,
        verified,
        {
          ownerId: account.userId,
          factorId: material.factorId,
          secretEnvelope: material.secretEnvelope,
        },
        vault.open,
      );
      if (closed || !persisted) return null;

      const setupUri = material.takeSetupUri();
      ready = setupUri !== null;
      return setupUri;
    } catch {
      // No exceptions that might include a password, envelope or setup URI.
      return null;
    } finally {
      material?.discard();
      if (!ready) await close();
    }
  }

  async function confirm(code: unknown): Promise<boolean> {
    if (closed || !ready || proof === null || confirming) return false;
    confirming = true;
    try {
      const confirmed = await db.confirmPendingAdminTotpFactor(
        identity,
        proof,
        code,
        vault.open,
      );
      if (confirmed) await close();
      return confirmed;
    } catch {
      await close();
      return false;
    } finally {
      confirming = false;
    }
  }

  return Object.freeze({ begin, confirm, close });
}
