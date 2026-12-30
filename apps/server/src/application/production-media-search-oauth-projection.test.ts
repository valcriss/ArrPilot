import { expect, test, vi } from "vitest";
import type { AuthInfo } from "@modelcontextprotocol/server";
import type { ProductionReadGrant } from "@arrpilot/database";
import {
  asProductionMediaSearch,
  createProductionMediaSearchOAuthProjection,
} from "./production-media-search-oauth-projection.js";
const source = "arr-11111111-1111-4111-8111-111111111111";
const actor: AuthInfo = {
  token: "verified-token",
  clientId: "client",
  resource: new URL("https://arrpilot.example.com/mcp"),
  expiresAt: 600,
  scopes: ["library:read", "media:search", "preferences:read"],
  extra: { accountId: "owner", consentId: "grant" },
};
const grant: ProductionReadGrant = {
  id: "grant",
  accountId: "owner",
  clientId: "client",
  sources: [source],
  scope: "library:read",
  additionalScopes: ["media:search", "preferences:read"],
  expiresAtMs: 600000,
};
test("explicit scope, current pinned grant and no other read or write authority projected", async () => {
  const p = createProductionMediaSearchOAuthProjection({
    readToken: async () => actor,
    readConsent: async () => grant,
  });
  expect(await p.revalidate(asProductionMediaSearch(actor))).toEqual(
    asProductionMediaSearch(actor),
  );
  expect(await p.readConsent("grant", "client")).toEqual({
    id: "grant",
    accountId: "owner",
    clientId: "client",
    sources: [source],
    mediaSearch: true,
  });
});
test("library-only or stale token, changed account/client/consent/audience/deadline never authorize metadata", async () => {
  const readToken = vi.fn<() => Promise<AuthInfo | null>>(),
    p = createProductionMediaSearchOAuthProjection({
      readToken,
      readConsent: async () => grant,
    });
  for (const fresh of [
    null,
    { ...actor, scopes: ["library:read"] },
    { ...actor, token: "other" },
    { ...actor, clientId: "different" },
    { ...actor, resource: new URL("https://different.invalid/mcp") },
    { ...actor, expiresAt: 601 },
    { ...actor, extra: { accountId: "other", consentId: "grant" } },
    { ...actor, extra: { accountId: "owner", consentId: "other" } },
  ]) {
    readToken.mockResolvedValue(fresh);
    expect(await p.revalidate(asProductionMediaSearch(actor))).toBeNull();
  }
  readToken.mockResolvedValue(actor);
  expect(await p.revalidate({ ...actor, scopes: ["library:read"] })).toBeNull();
  expect(await p.revalidate(actor)).toBeNull();
});
test("missing explicit durable consent and invalid source or client do not authorize lookup", async () => {
  const readConsent = vi.fn<() => Promise<ProductionReadGrant | null>>(),
    p = createProductionMediaSearchOAuthProjection({
      readToken: async () => actor,
      readConsent,
    });
  for (const fresh of [
    null,
    { ...grant, additionalScopes: ["preferences:read"] as const },
    { ...grant, id: "different" },
    { ...grant, clientId: "other" },
    { ...grant, sources: [] },
    { ...grant, sources: [source, source] },
  ]) {
    readConsent.mockResolvedValue(fresh);
    expect(await p.readConsent("grant", "client")).toBeNull();
  }
  readConsent.mockResolvedValue(grant);
  expect(await p.readConsent("grant")).toBeNull();
});
