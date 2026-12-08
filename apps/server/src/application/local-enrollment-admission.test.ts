import { Buffer } from "node:buffer";
import {
  createBootstrapToken,
  createWebSessionToken,
} from "@arrpilot/security";
import { describe, expect, it } from "vitest";
import { createLocalEnrollmentAdmission } from "./local-enrollment-admission.js";

const differentCode = (code: string) =>
  (code.startsWith("A") ? "B" : "A") + code.slice(1);

function codeFor(manager: ReturnType<typeof createLocalEnrollmentAdmission>) {
  const code = manager.takeTerminalCode();
  if (code === null) throw new Error("Missing fixture code");
  return code;
}

describe("private host admission for local enrollment", () => {
  it("shows a code once and only the single claim is authorized", () => {
    const manager = createLocalEnrollmentAdmission(() => 10);
    expect(manager.claim("A".repeat(43))).toBeNull();
    expect(manager.authorizes(null)).toBe(false);
    const code = codeFor(manager);
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(Buffer.from(code, "base64url")).toHaveLength(32);
    expect(manager.takeTerminalCode()).toBeNull();
    expect(JSON.stringify(manager)).toBe("{}");

    const admission = manager.claim(code);
    expect(admission).not.toBeNull();
    expect(manager.authorizes(admission)).toBe(true);
    expect(manager.authorizes(JSON.parse(JSON.stringify(admission)))).toBe(
      false,
    );
    expect(manager.claim(code)).toBeNull();

    const other = createLocalEnrollmentAdmission();
    expect(other.authorizes(admission)).toBe(false);
    expect(other.claim(code)).toBeNull();
    const otherCode = codeFor(other);
    expect(otherCode).not.toBe(code);
    expect(other.claim(code)).toBeNull();
    expect(other.claim(otherCode)).not.toBeNull();

    manager.close();
    manager.close();
    expect(manager.authorizes(admission)).toBe(false);
    expect(manager.takeTerminalCode()).toBeNull();
    expect(manager.claim(code)).toBeNull();
  });

  it("does not accept input from other credential flows or noncanonical encodings", () => {
    const manager = createLocalEnrollmentAdmission();
    const code = codeFor(manager);
    const alphabet =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const last = alphabet.indexOf(code.at(-1) ?? "");
    const alias = code.slice(0, -1) + alphabet[last + 1];
    expect(Buffer.from(alias, "base64url")).toEqual(
      Buffer.from(code, "base64url"),
    );
    expect(manager.claim(alias)).toBeNull();
    expect(manager.claim(code + "=")).toBeNull();
    expect(manager.claim(createBootstrapToken().token)).toBeNull();
    expect(manager.claim(createWebSessionToken().token)).toBeNull();
    expect(manager.claim(code)).not.toBeNull();
  });

  it("counts failed and malformed claims in the same fixed budget", () => {
    const manager = createLocalEnrollmentAdmission();
    const code = codeFor(manager);
    for (const bad of [
      false,
      undefined,
      "!" + code.slice(1),
      differentCode(code),
      differentCode(code),
    ]) {
      expect(manager.claim(bad)).toBeNull();
    }
    expect(manager.claim(code)).toBeNull();
    expect(manager.authorizes(null)).toBe(false);

    const other = createLocalEnrollmentAdmission();
    const otherCode = codeFor(other);
    for (let i = 0; i < 5; i += 1) expect(other.claim("bad")).toBeNull();
    expect(other.claim(otherCode)).toBeNull();
  });

  it("expires exactly at five minutes both before and after the claim", () => {
    let time = 10;
    const unclaimed = createLocalEnrollmentAdmission(() => time);
    const claimed = createLocalEnrollmentAdmission(() => time);
    const unread = createLocalEnrollmentAdmission(() => time);
    const code = codeFor(unclaimed);
    const claimCode = codeFor(claimed);
    time = 300_009;
    const admission = claimed.claim(claimCode);
    expect(admission).not.toBeNull();
    expect(claimed.authorizes(admission)).toBe(true);

    time = 300_010;
    expect(unclaimed.claim(code)).toBeNull();
    expect(claimed.authorizes(admission)).toBe(false);
    expect(unread.takeTerminalCode()).toBeNull();
    time = 10;
    expect(claimed.authorizes(admission)).toBe(false);
  });

  it("fails closed on impossible or invalid clock values", () => {
    let time = 10;
    const manager = createLocalEnrollmentAdmission(() => time);
    const code = codeFor(manager);
    time = 9;
    expect(manager.claim(code)).toBeNull();
    expect(
      createLocalEnrollmentAdmission(() => Number.NaN).takeTerminalCode(),
    ).toBeNull();
    expect(
      createLocalEnrollmentAdmission(() => -1).takeTerminalCode(),
    ).toBeNull();
    time = 10;
    const other = createLocalEnrollmentAdmission(() => time);
    const otherCode = codeFor(other);
    time = Number.POSITIVE_INFINITY;
    expect(other.claim(otherCode)).toBeNull();
  });
});

describe("continuation of an admitted local page", () => {
  it("issues a different credential once for the exact reservation and retires it at completion", () => {
    const manager = createLocalEnrollmentAdmission();
    const terminal = codeFor(manager);
    expect(manager.issueContinuation({})).toBeNull();
    expect(manager.resume(terminal)).toBeNull();

    const reservation = manager.claim(terminal);
    expect(reservation).not.toBeNull();
    expect(manager.finish(reservation)).toBe(false);
    expect(manager.issueContinuation({})).toBeNull();
    const issued = manager.issueContinuation(reservation);
    expect(issued).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(issued).not.toBe(terminal);
    expect(manager.issueContinuation(reservation)).toBeNull();
    expect(manager.resume(terminal)).toBeNull();
    expect(manager.resume("not a continuation")).toBeNull();
    expect(manager.resume(issued)).toBe(reservation);

    const other = createLocalEnrollmentAdmission();
    const otherReservation = other.claim(codeFor(other));
    expect(other.issueContinuation(otherReservation)).not.toBeNull();
    expect(other.resume(issued)).toBeNull();
    expect(manager.finish(otherReservation)).toBe(false);
    expect(manager.finish(reservation)).toBe(true);
    expect(manager.resume(issued)).toBeNull();
    expect(manager.authorizes(reservation)).toBe(false);
  });

  it("cannot extend the listener deadline or outlive explicit closure", () => {
    let now = 0;
    const manager = createLocalEnrollmentAdmission(() => now);
    const terminal = codeFor(manager);
    now = 299_998;
    const reservation = manager.claim(terminal);
    const issued = manager.issueContinuation(reservation);
    expect(issued).not.toBeNull();
    now = 299_999;
    expect(manager.resume(issued)).toBe(reservation);
    now = 300_000;
    expect(manager.resume(issued)).toBeNull();
    expect(manager.issueContinuation(reservation)).toBeNull();

    const other = createLocalEnrollmentAdmission();
    const otherReservation = other.claim(codeFor(other));
    const otherIssued = other.issueContinuation(otherReservation);
    other.close();
    expect(other.resume(otherIssued)).toBeNull();
  });
});
