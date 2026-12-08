import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual } from "node:crypto";

// RFC 6238 / RFC 4226 interoperable profile. This is intentionally fixed;
// user input never selects an algorithm, digit count or tolerance.
export const totpSecretBytes = 20;
const stepMs = 30_000n;
const digits = 6;
const modulus = 1_000_000;
const maxStoredStep = 9_007_199_254_740_991n;

function codeForStep(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(step);
  const mac = createHmac("sha1", secret).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  const truncated = mac.readUInt32BE(offset) & 0x7fff_ffff;
  mac.fill(0);
  return Buffer.from(
    String(truncated % modulus).padStart(digits, "0"),
    "ascii",
  );
}

/**
 * Return a candidate step, not an authenticated user. Before relying on it,
 * the caller must advance the matching factor's previous step atomically,
 * after checking that the owner and factor are still active and unchanged.
 */
export function matchTotpStep(secret, code, nowMs, lastAcceptedStep) {
  if (
    !Buffer.isBuffer(secret) ||
    secret.length !== totpSecretBytes ||
    typeof code !== "string" ||
    code.length !== digits ||
    /[^0-9]/u.test(code) ||
    !Number.isSafeInteger(nowMs) ||
    nowMs < 0 ||
    (lastAcceptedStep !== null &&
      (typeof lastAcceptedStep !== "bigint" ||
        lastAcceptedStep < 0n ||
        lastAcceptedStep > maxStoredStep))
  ) {
    return null;
  }

  const current = BigInt(nowMs) / stepMs;
  const previous = current === 0n ? 0n : current - 1n;
  const input = Buffer.from(code, "ascii");
  const expectedCurrent = codeForStep(secret, current);
  const expectedPrevious = codeForStep(secret, previous);
  let currentMatches;
  let previousMatches;
  try {
    currentMatches = timingSafeEqual(input, expectedCurrent);
    previousMatches = timingSafeEqual(input, expectedPrevious);
  } finally {
    input.fill(0);
    expectedCurrent.fill(0);
    expectedPrevious.fill(0);
  }

  // At epoch zero both comparisons intentionally have the same work, but
  // there is no previous candidate. An ambiguous adjacent-step collision
  // elsewhere must not bypass an already consumed step.
  previousMatches = previousMatches && current !== 0n;
  if (currentMatches === previousMatches) return null;
  const candidate = currentMatches ? current : previous;
  return lastAcceptedStep === null || candidate > lastAcceptedStep
    ? candidate
    : null;
}
