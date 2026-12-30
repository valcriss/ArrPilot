import { Buffer } from "node:buffer";
import { randomBytes, randomUUID } from "node:crypto";
import {
  type SecretEnvelopeContext,
  totpSecretBytes,
} from "@arrpilot/security";
import { normalizeAccountEmail } from "./account-email.js";

const issuer = "ArrPilot";
const base32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

type Seal = (seed: Buffer, context: SecretEnvelopeContext) => string | null;

type EnrollmentMaterial = Readonly<{
  factorId: string;
  secretEnvelope: string;
  takeSetupUri: () => string | null;
  discard: () => void;
}>;

// Twenty bytes give exactly 32 symbols. No trailing partial symbol or padding.
function encodeSeed(seed: Buffer): string {
  let bits = 0;
  let carry = 0;
  let encoded = "";
  for (const byte of seed) {
    carry = (carry << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      encoded += base32[(carry >>> bits) & 31];
    }
    carry &= (1 << bits) - 1;
  }
  return encoded;
}

/**
 * Private material preparation, not authorization or persistence. Only call
 * with the resolved owner of an authorized local ceremony. The caller must
 * stage the encrypted factor in an authorized ceremony before disclosing the setup URI; initial enrollment persists it, offline replacement stages it only in memory to keep the confirmed factor intact. Disclose once via the
 * local channel, never serialize/log that URI, and always discard on abort.
 */
export function prepareTotpEnrollmentMaterial(
  ownerId: string,
  normalizedEmail: string,
  seal: Seal,
): EnrollmentMaterial | null {
  if (
    typeof ownerId !== "string" ||
    ownerId.length < 1 ||
    ownerId.length > 128 ||
    /[^A-Za-z0-9_-]/u.test(ownerId) ||
    typeof normalizedEmail !== "string" ||
    normalizeAccountEmail(normalizedEmail)?.key !== normalizedEmail
  ) {
    return null;
  }

  const factorId = randomUUID();
  const seed = randomBytes(totpSecretBytes);
  const context = { purpose: "totp", ownerId, recordId: factorId };
  let transferred = false;
  try {
    const secretEnvelope = seal(seed, context);
    if (secretEnvelope === null) return null;
    let available = true;
    const discard = () => {
      available = false;
      seed.fill(0);
    };
    const takeSetupUri = () => {
      if (!available) return null;
      try {
        // Key URI format: independent issuer and account label components,
        // separated by a literal colon, with the same issuer in the query.
        const label = issuer + ":" + encodeURIComponent(normalizedEmail);
        return (
          "otpauth://totp/" +
          label +
          "?secret=" +
          encodeSeed(seed) +
          "&issuer=" +
          issuer +
          "&algorithm=SHA1&digits=6&period=30"
        );
      } finally {
        discard();
      }
    };
    const material = Object.freeze({
      factorId,
      secretEnvelope,
      takeSetupUri,
      discard,
    });
    transferred = true;
    return material;
  } catch {
    // Do not surface exceptions containing material supplied to the vault.
    return null;
  } finally {
    if (!transferred) seed.fill(0);
  }
}
