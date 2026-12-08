import { describe, expect, it } from "vitest";
import { createLocalBootstrapThrottle } from "./local-bootstrap-throttle.js";

describe("first-run admission budget", () => {
  it("counts five starts in a rolling window and does not extend it on refusal", () => {
    let now = 100;
    const take = createLocalBootstrapThrottle(() => now);
    for (let i = 0; i < 5; i++) {
      expect(take()).toEqual({ kind: "allowed" });
      now += 1_000;
    }

    expect(take()).toEqual({ kind: "limited", retryAfterSeconds: 25 });
    now = 30_099;
    for (let i = 0; i < 20; i++) {
      expect(take()).toEqual({ kind: "limited", retryAfterSeconds: 1 });
    }
    now += 1;
    expect(take()).toEqual({ kind: "allowed" });
    expect(take()).toEqual({ kind: "limited", retryAfterSeconds: 1 });
    now = 61_000;
    expect(take()).toEqual({ kind: "allowed" });
  });

  it("keeps listener budgets separate and fails closed if time is unavailable", () => {
    let now = Number.NaN;
    const take = createLocalBootstrapThrottle(() => now);
    expect(take()).toEqual({ kind: "limited", retryAfterSeconds: 30 });
    now = -1;
    expect(take()).toEqual({ kind: "limited", retryAfterSeconds: 30 });
    now = 5_000;
    for (let i = 0; i < 5; i++) take();
    now = 1_000;
    expect(take()).toEqual({ kind: "limited", retryAfterSeconds: 30 });
    const another = createLocalBootstrapThrottle(() => now);
    expect(another()).toEqual({ kind: "allowed" });
  });
});
