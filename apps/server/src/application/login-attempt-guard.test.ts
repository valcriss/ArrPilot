import { describe, expect, it, vi } from "vitest";
import { createLoginAttemptGuard } from "./login-attempt-guard.js";

const first = { peerIp: "192.0.2.10", email: "Alice@example.test" };
const passed = { userId: "test-user" };
const miss = async () => null;
const match = async () => passed;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

describe("private login attempt guard", () => {
  it("admits five failures, then blocks either the source or the normalized identity for 15 minutes", async () => {
    let now = 0;
    const run = createLoginAttemptGuard({ now: () => now });
    const check = vi.fn(miss);
    for (let i = 0; i < 5; i++) expect(await run(first, check)).toBeNull();
    now = 899_999;
    expect(await run(first, check)).toBeNull();
    expect(
      await run({ ...first, email: "other@example.test" }, check),
    ).toBeNull();
    expect(
      await run({ peerIp: "192.0.2.11", email: " ALICE@EXAMPLE.TEST " }, check),
    ).toBeNull();
    expect(check).toHaveBeenCalledTimes(5);
    expect(
      await run({ peerIp: "192.0.2.11", email: "other@example.test" }, match),
    ).toEqual(passed);
    now = 900_000;
    expect(await run(first, match)).toEqual(passed);
  });

  it("does not grant a second slot through an alternate spelling of a peer address", async () => {
    const run = createLoginAttemptGuard({ maxFailures: 1 });
    await run(first, miss);
    const check = vi.fn(match);
    expect(
      await run(
        { peerIp: "::ffff:192.0.2.10", email: "unknown@example.test" },
        check,
      ),
    ).toBeNull();
    await run(
      { peerIp: "2001:0db8:0:0:0:0:0:1", email: "a@example.test" },
      miss,
    );
    expect(
      await run({ peerIp: "2001:db8::1", email: "b@example.test" }, check),
    ).toBeNull();
    expect(
      await run({ peerIp: "192.0.2.10, 192.0.2.11", email: null }, check),
    ).toBeNull();
    expect(check).not.toHaveBeenCalled();
  });

  it("reserves in-flight attempts and releases global capacity even on verifier errors", async () => {
    const run = createLoginAttemptGuard({ maxFailures: 1, maxParallel: 2 });
    const second = { peerIp: "192.0.2.11", email: "two@example.test" };
    const third = { peerIp: "192.0.2.12", email: "three@example.test" };
    const one = deferred<null>();
    const two = deferred<typeof passed>();
    const checks = vi.fn(match);
    const pending = run(first, () => one.promise);
    expect(await run(first, checks)).toBeNull();
    const otherPending = run(second, () => two.promise);
    expect(await run(third, checks)).toBeNull();
    expect(checks).not.toHaveBeenCalled();
    one.reject(new Error("synthetic verifier error"));
    expect(await pending).toBeNull();
    expect(await run(first, checks)).toBeNull();
    expect(await run(third, checks)).toEqual(passed);
    two.resolve(passed);
    expect(await otherPending).toEqual(passed);
    expect(await run(second, checks)).toEqual(passed);
  });

  it("keeps memory bounded without evicting an active penalty", async () => {
    let now = 50;
    const run = createLoginAttemptGuard({
      maxBuckets: 2,
      maxFailures: 1,
      windowMs: 100,
      now: () => now,
    });
    const second = { peerIp: "192.0.2.11", email: "two@example.test" };
    const check = vi.fn(match);
    await run(first, miss);
    expect(await run(second, check)).toBeNull();
    now = 0;
    expect(await run(first, check)).toBeNull();
    expect(check).not.toHaveBeenCalled();
    now = 150;
    expect(await run(second, check)).toEqual(passed);
    expect(await run(first, check)).toEqual(passed);
  });

  it("still limits the source when the identity is invalid", async () => {
    const run = createLoginAttemptGuard({ maxFailures: 1 });
    await run({ ...first, email: "invalid" }, miss);
    expect(await run(first, match)).toBeNull();
  });

  it("counts a verifier rejection from completion, not admission", async () => {
    let now = 0;
    const run = createLoginAttemptGuard({
      maxFailures: 1,
      windowMs: 100,
      now: () => now,
    });
    const slow = deferred<null>();
    const pending = run(first, () => slow.promise);
    now = 150;
    slow.reject(new Error("synthetic verifier error"));
    expect(await pending).toBeNull();
    now = 249;
    expect(await run(first, match)).toBeNull();
    now = 250;
    expect(await run(first, match)).toEqual(passed);
  });

  it("reports only a reached verification-failure threshold without passing identity or counting pending admissions", async () => {
    let now = 0;
    const onLimit = vi.fn(async () => {});
    const run = createLoginAttemptGuard({
      maxFailures: 2,
      maxParallel: 2,
      windowMs: 100,
      now: () => now,
      onLimit,
    });
    const one = deferred<null>(),
      two = deferred<null>();
    const p = run(first, () => one.promise),
      q = run(first, () => two.promise);
    expect(await run(first, miss)).toBeNull();
    expect(onLimit).not.toHaveBeenCalled();
    one.resolve(null);
    await p;
    expect(onLimit).not.toHaveBeenCalled();
    two.resolve(null);
    await q;
    expect(onLimit).toHaveBeenCalledExactlyOnceWith();
    expect(await run(first, miss)).toBeNull();
    expect(onLimit).toHaveBeenCalledTimes(1);
    now = 100;
    expect(await run(first, miss)).toBeNull();
    expect(onLimit).toHaveBeenCalledTimes(1);
    onLimit.mockRejectedValueOnce(Error("fixture unavailable"));
    expect(await run(first, miss)).toBeNull();
    expect(onLimit).toHaveBeenCalledTimes(2);
  });

  it("rejects unsafe configuration", () => {
    expect(() => createLoginAttemptGuard({ maxParallel: 5 })).toThrow(
      RangeError,
    );
    expect(() => createLoginAttemptGuard({ maxFailures: 0 })).toThrow(
      RangeError,
    );
    expect(() => createLoginAttemptGuard({ windowMs: Number.NaN })).toThrow(
      RangeError,
    );
    expect(() => createLoginAttemptGuard({ maxBuckets: 1 })).toThrow(
      RangeError,
    );
  });
});
