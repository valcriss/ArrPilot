import { describe, expect, it } from "vitest";
import { hasActiveWebSession } from "./web-session-lifetime.js";

const origin = 2_000_000_000_000n;
const day = 86_400_000n;
const session = {
  accountActive: true,
  createdAtMs: origin,
  lastActivityAtMs: origin,
  absoluteExpiresAtMs: origin + 30n * day,
  revokedAtMs: null,
};

describe("the internal web session lifetime checks", () => {
  it("expires exactly at 24 hours of inactivity", () => {
    expect(hasActiveWebSession(session, origin)).toBe(true);
    expect(hasActiveWebSession(session, origin + day - 1n)).toBe(true);
    expect(hasActiveWebSession(session, origin + day)).toBe(false);
  });

  it("expires at the absolute deadline even with recent activity", () => {
    const active = {
      ...session,
      lastActivityAtMs: session.absoluteExpiresAtMs - 1n,
    };
    expect(hasActiveWebSession(active, active.absoluteExpiresAtMs - 1n)).toBe(
      true,
    );
    expect(hasActiveWebSession(active, active.absoluteExpiresAtMs)).toBe(false);
  });

  it("rejects missing, revoked or disabled sessions", () => {
    expect(hasActiveWebSession(null, origin)).toBe(false);
    expect(
      hasActiveWebSession({ ...session, revokedAtMs: origin }, origin),
    ).toBe(false);
    expect(
      hasActiveWebSession({ ...session, accountActive: false }, origin),
    ).toBe(false);
  });

  it.each([
    { createdAtMs: 0n },
    { lastActivityAtMs: origin - 1n },
    { lastActivityAtMs: origin + 1n },
    { absoluteExpiresAtMs: origin },
    { absoluteExpiresAtMs: session.absoluteExpiresAtMs + 1n },
    { absoluteExpiresAtMs: BigInt(Number.MAX_SAFE_INTEGER) + 1n },
  ])(
    "rejects invalid chronology without trying to extend the session",
    (state) => {
      expect(hasActiveWebSession({ ...session, ...state }, origin)).toBe(false);
    },
  );

  it("rejects nonrepresentable clocks and invalid runtime field types", () => {
    expect(hasActiveWebSession(session, 0n)).toBe(false);
    expect(
      hasActiveWebSession(session, BigInt(Number.MAX_SAFE_INTEGER) + 1n),
    ).toBe(false);
    expect(hasActiveWebSession(session, 1 as unknown as bigint)).toBe(false);
    for (const field of [
      "createdAtMs",
      "lastActivityAtMs",
      "absoluteExpiresAtMs",
    ] as const) {
      expect(
        hasActiveWebSession({ ...session, [field]: "invalid" }, origin),
      ).toBe(false);
    }
  });
});

it("recent native source approval requires a recent sign-in, not merely recent activity", async () => {
  const { hasRecentNativeApprovalSession } =
    await import("./web-session-lifetime.js");
  const now = 1000000n,
    session = {
      accountActive: true,
      createdAtMs: now - 299999n,
      lastActivityAtMs: now - 10n,
      absoluteExpiresAtMs: now + 60000n,
      revokedAtMs: null,
    };
  expect(hasRecentNativeApprovalSession(session, now)).toBe(true);
  expect(
    hasRecentNativeApprovalSession(
      { ...session, createdAtMs: now - 300000n },
      now,
    ),
  ).toBe(false);
  expect(
    hasRecentNativeApprovalSession({ ...session, createdAtMs: now + 1n }, now),
  ).toBe(false);
  expect(
    hasRecentNativeApprovalSession({ ...session, revokedAtMs: now - 1n }, now),
  ).toBe(false);
  expect(hasRecentNativeApprovalSession(null, now)).toBe(false);
});
