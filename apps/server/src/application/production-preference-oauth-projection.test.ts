import { expect, test, vi } from "vitest";
import {
  asProductionPreferenceRead,
  createProductionPreferenceOAuthProjection,
} from "./production-preference-oauth-projection.js";
import type { AuthInfo } from "@modelcontextprotocol/server";
import type { ProductionReadGrant } from "@arrpilot/database";
const source = "arr-00000000-0000-0000-0000-000000000001";
const actor: AuthInfo = {
  token: "fixture-token",
  clientId: "client",
  resource: new URL("https://arrpilot.example.com/mcp"),
  expiresAt: 123456,
  scopes: ["library:read", "preferences:read", "diagnostics:read"],
  extra: { accountId: "owner", consentId: "grant" },
};
const grant: ProductionReadGrant = {
  id: "grant",
  accountId: "owner",
  clientId: "client",
  sources: [source],
  scope: "library:read",
  additionalScopes: ["preferences:read", "diagnostics:read"],
  expiresAtMs: 123456000,
};
test("project exact read scope and current pinned consent only", async () => {
  const readToken = vi.fn(async () => actor),
    readConsent = vi.fn(async () => grant);
  const p = createProductionPreferenceOAuthProjection({
    readToken,
    readConsent,
  });
  expect(await p.revalidate(asProductionPreferenceRead(actor))).toEqual(
    asProductionPreferenceRead(actor),
  );
  expect(await p.readConsent("grant", "client")).toEqual({
    id: "grant",
    accountId: "owner",
    clientId: "client",
    sources: [source],
    preferencesRead: true,
  });
  expect(readConsent).toHaveBeenCalledWith("grant", "client");
});
test("no preference authorization from a stale or library-only token", async () => {
  const readToken = vi.fn<() => Promise<AuthInfo | null>>();
  const p = createProductionPreferenceOAuthProjection({
    readToken,
    readConsent: async () => grant,
  });
  for (const changed of [
    null,
    { ...actor, scopes: ["library:read"] },
    { ...actor, clientId: "other" },
    { ...actor, expiresAt: 1 },
    { ...actor, resource: new URL("https://other.invalid/mcp") },
    { ...actor, extra: { accountId: "other", consentId: "grant" } },
    { ...actor, extra: { accountId: "owner", consentId: "other" } },
    { ...actor, token: "other" },
  ]) {
    readToken.mockResolvedValue(changed);
    expect(await p.revalidate(asProductionPreferenceRead(actor))).toBeNull();
  }
  readToken.mockResolvedValue(actor);
  expect(await p.revalidate({ ...actor, scopes: ["library:read"] })).toBeNull();
});
test("no projection with missing, foreign, or unapproved durable preference grant", async () => {
  const readConsent = vi.fn<() => Promise<ProductionReadGrant | null>>();
  const p = createProductionPreferenceOAuthProjection({
    readToken: async () => actor,
    readConsent,
  });
  for (const changed of [
    null,
    { ...grant, additionalScopes: ["diagnostics:read"] as const },
    { ...grant, id: "other" },
    { ...grant, clientId: "other" },
    { ...grant, sources: [] },
    { ...grant, sources: [source, source] },
  ]) {
    readConsent.mockResolvedValue(changed);
    expect(await p.readConsent("grant", "client")).toBeNull();
  }
  readConsent.mockResolvedValue(grant);
  expect(await p.readConsent("grant")).toBeNull();
});
