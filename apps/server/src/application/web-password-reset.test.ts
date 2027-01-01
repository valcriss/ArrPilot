import { Buffer } from "node:buffer";
import { expect, test, vi } from "vitest";
import { createWebPasswordReset } from "./web-password-reset.js";
const token = "apr1_" + Buffer.alloc(32, 7).toString("base64url");
const other = "apr1_" + Buffer.alloc(32, 8).toString("base64url");
const pass = "A fictitious reset passphrase";
const code = "123456";
const signal = new AbortController().signal;
test("a private reset accepts only a link, a supported password and the existing TOTP", async () => {
  const store = { redeemWebPasswordReset: vi.fn(async () => true) };
  const open = vi.fn();
  const service = createWebPasswordReset(store, open, async (op) => op());
  try {
    expect(
      await service.reset("192.0.2.1", "invalid", pass, code, signal),
    ).toBe(false);
    expect(await service.reset("192.0.2.1", token, "short", code, signal)).toBe(
      false,
    );
    expect(
      await service.reset("192.0.2.1", token, pass, "123456\n", signal),
    ).toBe(false);
    expect(store.redeemWebPasswordReset).not.toHaveBeenCalled();
    expect(await service.reset("192.0.2.2", other, pass, code, signal)).toBe(
      true,
    );
    expect(store.redeemWebPasswordReset).toHaveBeenCalledExactlyOnceWith(
      other,
      pass,
      code,
      open,
      expect.any(AbortSignal),
    );
  } finally {
    service.close();
  }
});
test("reset failures are limited per trusted IP and the same bearer across addresses", async () => {
  let now = 100;
  const store = { redeemWebPasswordReset: vi.fn(async () => false) };
  const service = createWebPasswordReset(store, vi.fn(), async (op) => op(), {
    now: () => now,
  });
  try {
    for (const peer of ["192.0.2.1", "192.0.2.2", "192.0.2.3"])
      expect(await service.reset(peer, token, pass, code, signal)).toBe(false);
    expect(await service.reset("192.0.2.4", token, pass, code, signal)).toBe(
      false,
    );
    expect(store.redeemWebPasswordReset).toHaveBeenCalledTimes(3);
    for (let i = 0; i < 2; i++)
      expect(await service.reset("192.0.2.1", other, pass, code, signal)).toBe(
        false,
      );
    expect(
      await service.reset(
        "192.0.2.1",
        "apr1_" + "A".repeat(43),
        pass,
        code,
        signal,
      ),
    ).toBe(false);
    expect(store.redeemWebPasswordReset).toHaveBeenCalledTimes(5);
    now += 3600001;
    store.redeemWebPasswordReset.mockResolvedValue(true);
    expect(await service.reset("192.0.2.1", token, pass, code, signal)).toBe(
      true,
    );
  } finally {
    service.close();
  }
});
test("abort or shutdown cannot start a reset and errors are neutral", async () => {
  const store = {
    redeemWebPasswordReset: vi.fn(async () => {
      throw Error("fixture secret");
    }),
  };
  const svc = createWebPasswordReset(store, vi.fn(), async (op) => op());
  const controller = new AbortController();
  controller.abort();
  expect(
    await svc.reset("192.0.2.1", token, pass, code, controller.signal),
  ).toBe(false);
  expect(store.redeemWebPasswordReset).not.toHaveBeenCalled();
  expect(await svc.reset("192.0.2.1", token, pass, code, signal)).toBe(false);
  svc.close();
  expect(await svc.reset("192.0.2.1", token, pass, code, signal)).toBe(false);
  expect(store.redeemWebPasswordReset).toHaveBeenCalledOnce();
});
