import { expect, test, vi } from "vitest";
import type { DurableOAuthProviderState } from "@arrpilot/database";
import { createDurableOAuthFixtureMaterial } from "./durable-oauth-fixture-material.js";
import { createLocalPrivateOAuthProviderConfig } from "../application/local-private-oauth-provider.js";

const issuer = "https://arrpilot.example.test:8443";
function fixture() {
  let saved: Record<string, unknown> | undefined;
  const adapter = {
    upsert: vi.fn(
      async (
        _id: string,
        value: Record<string, unknown>,
        _ttl: number,
        createOnly?: true,
      ) => {
        if (createOnly && saved) throw new Error("record already exists");
        saved = structuredClone(value);
      },
    ),
    find: vi.fn(async () => (saved ? structuredClone(saved) : undefined)),
    findByUid: vi.fn(async () => undefined),
    consume: vi.fn(async () => {}),
    destroy: vi.fn(async () => {}),
    revokeByGrantId: vi.fn(async () => {}),
  };
  const store: DurableOAuthProviderState = {
    issuer,
    admit: vi.fn(async () => true as const),
    revokeRefreshFamily: vi.fn(async () => {}),
    adapter: vi.fn(() => adapter),
    close: vi.fn(),
  };
  return {
    store,
    adapter,
    corrupt(value: Record<string, unknown>) {
      saved = value;
    },
  };
}

test("durable signing material is created once, revalidated and scoped to the exact fictional issuer", async () => {
  const { store, adapter } = fixture();
  const first = await createDurableOAuthFixtureMaterial(store, issuer);
  const reopened = await createDurableOAuthFixtureMaterial(store, issuer);
  expect(first.issuer).toBe(issuer);
  expect(first.keys).toEqual(reopened.keys);
  expect(adapter.upsert).toHaveBeenCalledOnce();
  expect(adapter.upsert.mock.calls[0]?.[3]).toBe(true);
  expect(first.adapter("AccessToken")).toBe(adapter);
  expect(() => first.adapter("ProviderKeySet")).toThrow("Unsupported");
  expect(() => first.adapter("Unknown")).toThrow("Unsupported");
  first.close();
  expect(store.close).toHaveBeenCalledOnce();
});

test("wrong issuer and corrupt saved key material fail closed without replacement", async () => {
  const { store, adapter, corrupt } = fixture();
  await expect(
    createDurableOAuthFixtureMaterial(store, "https://other.example.test:8443"),
  ).rejects.toThrow("Invalid durable OAuth fixture");
  await expect(
    createDurableOAuthFixtureMaterial(store, "https://actual.example.com"),
  ).rejects.toThrow("Invalid durable OAuth fixture");
  expect(adapter.find).not.toHaveBeenCalled();
  corrupt({ cookies: { keys: ["private"] }, jwks: { keys: [] } });
  await expect(
    createDurableOAuthFixtureMaterial(store, issuer),
  ).rejects.toThrow("signing material unavailable");
  expect(adapter.upsert).not.toHaveBeenCalled();
});

test("provider config refuses a durable fixture capability from another origin", async () => {
  const { store } = fixture();
  const material = await createDurableOAuthFixtureMaterial(store, issuer);
  const foreign = "https://another.example.test:8443";
  expect(() =>
    createLocalPrivateOAuthProviderConfig(
      {
        issuer: foreign,
        resource: new URL("/mcp", foreign),
        clientId: "fixture-client",
        redirectUri: "https://client.example.test/callback",
        isKnownAccount: async () => true,
        invalidResource: () => new Error("invalid target"),
      },
      "https:",
      "trusted-https-edge",
      material,
    ),
  ).toThrow("limited to the explicit fixture");
});

test("refresh adapter normalizes fenced credential conflicts, invalidates the exact consent, and preserves infrastructure errors", async () => {
  const { store, adapter, corrupt } = fixture();
  const material = await createDurableOAuthFixtureMaterial(store, issuer);
  const revokeConsent = vi.fn(async () => true);
  const state = createLocalPrivateOAuthProviderConfig(
    {
      issuer,
      resource: new URL("/mcp", issuer),
      clientId: "fixture-client",
      redirectUri: "https://client.example.test/callback",
      isKnownAccount: async () => true,
      invalidResource: () => new Error("invalid target"),
    },
    "https:",
    "trusted-https-edge",
    material,
    { readConsent: async () => null, revokeConsent },
  );
  const model = state.configuration.adapter("RefreshToken");
  const conflict = Object.assign(new Error("state unavailable"), {
    code: "ARRPILOT_OAUTH_GRANT_UNAVAILABLE",
  });
  corrupt({
    kind: "RefreshToken",
    clientId: "fixture-client",
    accountId: "owner",
    grantId: "family",
  });
  adapter.consume.mockRejectedValueOnce(conflict);
  await expect(model.consume("old")).rejects.toMatchObject({
    error: "invalid_grant",
    status: 400,
  });
  expect(revokeConsent).toHaveBeenCalledExactlyOnceWith(
    "owner",
    "family",
    "fixture-client",
  );
  adapter.upsert.mockRejectedValueOnce(conflict);
  await expect(
    model.upsert("late", { grantId: "family" }, 60),
  ).rejects.toMatchObject({ error: "invalid_grant", status: 400 });
  const unrelated = new Error("storage unavailable");
  adapter.consume.mockRejectedValueOnce(unrelated);
  await expect(model.consume("other")).rejects.toBe(unrelated);
  expect(revokeConsent).toHaveBeenCalledTimes(1);
  adapter.upsert.mockRejectedValueOnce(unrelated);
  await expect(model.upsert("other", { grantId: "family" }, 60)).rejects.toBe(
    unrelated,
  );
});
