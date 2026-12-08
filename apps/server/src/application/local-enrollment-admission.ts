import { Buffer } from "node:buffer";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { performance } from "node:perf_hooks";

export const localEnrollmentAdmissionLifetimeMs = 5 * 60_000;
const maxAttempts = 5;
const codeBytes = 32;
const codeLength = 43;
const terminalDomain = "arrpilot:local-enrollment-admission:v1:";
const continuationDomain = "arrpilot:local-enrollment-continuation:v1:";

declare const admissionBrand: unique symbol;
type Admission = Readonly<{ [admissionBrand]: true }>;

function digest(bytes: Buffer, domain: string): Buffer {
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

function matchesCode(
  value: unknown,
  verifier: Buffer,
  domain: string,
): boolean {
  const bytes = decodeCode(value);
  if (bytes === null) return false;
  let received: Buffer | undefined;
  try {
    received = digest(bytes, domain);
    return timingSafeEqual(received, verifier);
  } finally {
    bytes.fill(0);
    received?.fill(0);
  }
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
  let verifier: Buffer | null = digest(unshown, terminalDomain);
  let continuationVerifier: Buffer | null = null;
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
    continuationVerifier?.fill(0);
    continuationVerifier = null;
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
    if (!matchesCode(value, verifier, terminalDomain)) {
      if (attempts >= maxAttempts) close();
      return null;
    }
    clearVerifier();
    admission = Object.freeze(Object.create(null)) as Admission;
    return admission;
  }

  function authorizes(value: unknown): boolean {
    return active() && admission !== null && value === admission;
  }

  // The terminal code is spent. The caller may hand a separate secret only
  // to the admitted page as a no-store response and never in a URL or cookie.
  function issueContinuation(value: unknown): string | null {
    if (!authorizes(value) || continuationVerifier !== null) return null;
    const bytes = randomBytes(codeBytes);
    try {
      continuationVerifier = digest(bytes, continuationDomain);
      return bytes.toString("base64url");
    } finally {
      bytes.fill(0);
    }
  }

  function resume(value: unknown): Admission | null {
    if (!active() || continuationVerifier === null) return null;
    return matchesCode(value, continuationVerifier, continuationDomain)
      ? admission
      : null;
  }

  // This is a trusted caller action after the protected operation succeeds,
  // not a public request. A foreign handle cannot invalidate a live one.
  function finish(value: unknown): boolean {
    if (!authorizes(value) || continuationVerifier === null) return false;
    close();
    return true;
  }

  return Object.freeze({
    takeTerminalCode,
    claim,
    authorizes,
    issueContinuation,
    resume,
    finish,
    close,
  });
}
