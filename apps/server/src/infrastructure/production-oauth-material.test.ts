import { expect, test, vi } from "vitest";
import type { DurableOAuthProviderState } from "@arrpilot/database";
import { createProductionOAuthMaterial } from "./production-oauth-material.js";
const issuer = "https://arrpilot.example.com";
function fixture() {
  let saved: Record<string, unknown> | undefined;
  const adapter = {
    find: vi.fn(async () => saved),
    upsert: vi.fn(
      async (
        _id: string,
        payload: Record<string, unknown>,
        _ttl: number,
        createOnly?: true,
      ) => {
        if (createOnly && saved) throw new Error("exists");
        saved = payload;
      },
    ),
    findByUid: vi.fn(),
    consume: vi.fn(),
    destroy: vi.fn(),
    revokeByGrantId: vi.fn(),
  };
  const store = {
    issuer,
    mode: "production" as const,
    admit: vi.fn(),
    adapter: vi.fn(() => adapter),
    revokeRefreshFamily: vi.fn(),
    renewProductionRegistration: vi.fn(async () => true),
    close: vi.fn(),
  } satisfies DurableOAuthProviderState;
  return {
    store,
    adapter,
    replace: (value: Record<string, unknown> | undefined) => {
      saved = value;
    },
  };
}
test("production keys use admitted exact domain, restart preserves and renews the same keyset", async () => {
  const f = fixture();
  await expect(
    createProductionOAuthMaterial({ ...f.store, mode: "fixture" }, issuer),
  ).rejects.toThrow("unavailable");
  await expect(
    createProductionOAuthMaterial(f.store, "https://wrong.example.com"),
  ).rejects.toThrow("unavailable");
  await expect(
    createProductionOAuthMaterial(
      { ...f.store, issuer: "https://fake.example.test" },
      "https://fake.example.test",
    ),
  ).rejects.toThrow("unavailable");
  const first = await createProductionOAuthMaterial(f.store, issuer);
  const second = await createProductionOAuthMaterial(f.store, issuer);
  expect(second.keys).toEqual(first.keys);
  expect(f.adapter.upsert).toHaveBeenCalledWith(
    "production-keyset-v1",
    expect.any(Object),
    90 * 86400,
    true,
  );
  expect(f.adapter.upsert).toHaveBeenCalledWith(
    "production-keyset-v1",
    expect.any(Object),
    90 * 86400,
  );
  expect(() => first.adapter("unknown")).toThrow("unavailable");
  expect(first.adapter("RefreshToken")).toBe(f.adapter);
  expect(await first.renewRegistration("aprod-fixture")).toBe(true);
  await first.revokeRefreshFamily("grant");
  expect(f.store.revokeRefreshFamily).toHaveBeenCalledWith("grant");
  f.replace({ keys: "wrong" });
  await expect(first.renewSameKeys()).rejects.toThrow("unavailable");
  first.close();
  expect(f.store.close).toHaveBeenCalledOnce();
});
