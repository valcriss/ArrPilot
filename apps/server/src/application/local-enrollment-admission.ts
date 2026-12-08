import { Buffer } from "node:buffer";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { performance } from "node:perf_hooks";

export const localEnrollmentAdmissionLifetimeMs = 5 * 60_000;
const maxAttempts = 5;
const codeBytes = 32;
const codeLength = 43;
const domain = "arrpilot:local-enrollment-admission:v1:";

declare const admissionBrand: unique symbol;
type Admission = Readonly<{ [admissionBrand]: true }>;

function digest(bytes: Buffer): Buffer {
  return createHash("sha256").update(domain, "utf8").update(bytes).digest();
}

function decodeCode(value: unknown): Buffer | null {
  if (
    typeof value !== "string" ||
    value.length !== codeLength ||
    /[^A-Za-z0-9_-]/u.test(value)
  ) {
    return null;
  }
  const bytes = Buffer.from(value, "base64url");
  if (bytes.length !== codeBytes || bytes.toString("base64url") !== value) {
    bytes.fill(0);
    return null;
  }
  return bytes;
}

/**
 * Private host admission state. Only the local interactive terminal may
 * display the code. A future listener must first validate loopback, Host and
 * Origin, then read the supplied code from a bounded body, never from a URL.
 * The returned admission object belongs in server memory only. Close this
 * state when the listener closes; no HTTP access or account login is granted
 * by this module alone.
 */
export function createLocalEnrollmentAdmission(now = () => performance.now()) {
  const startedAt = now();
  let unshown: Buffer | null = randomBytes(codeBytes);
  let verifier: Buffer | null = digest(unshown);
  let admission: Admission | null = null;
  let attempts = 0;
  let closed = false;

  function clearVerifier() {
    verifier?.fill(0);
    verifier = null;
  }

  function close() {
    closed = true;
    admission = null;
    unshown?.fill(0);
    unshown = null;
    clearVerifier();
  }

  function active(): boolean {
    if (closed) return false;
    const age = now() - startedAt;
    if (
      Number.isFinite(startedAt) &&
      startedAt >= 0 &&
      Number.isFinite(age) &&
      age >= 0 &&
      age < localEnrollmentAdmissionLifetimeMs
    ) {
      return true;
    }
    close();
    return false;
  }

  function takeTerminalCode(): string | null {
    if (!active() || unshown === null) return null;
    const bytes = unshown;
    // The string belongs to the terminal caller; this object does not keep it.
    unshown = null;
    try {
      return bytes.toString("base64url");
    } finally {
      bytes.fill(0);
    }
  }

  function claim(value: unknown): Admission | null {
    if (!active() || unshown !== null || verifier === null) return null;
    attempts += 1;
    const bytes = decodeCode(value);
    if (bytes === null) {
      if (attempts >= maxAttempts) close();
      return null;
    }
    let expected: Buffer | undefined;
    try {
      expected = digest(bytes);
      if (!timingSafeEqual(expected, verifier)) {
        if (attempts >= maxAttempts) close();
        return null;
      }
    } finally {
      bytes.fill(0);
      expected?.fill(0);
    }
    clearVerifier();
    admission = Object.freeze(Object.create(null)) as Admission;
    return admission;
  }

  function authorizes(value: unknown): boolean {
    return active() && admission !== null && value === admission;
  }

  return Object.freeze({ takeTerminalCode, claim, authorizes, close });
}
