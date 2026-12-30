import { expect, test, vi } from "vitest";
import { createProductionOAuthProviderConfig } from "./production-oauth-provider.js";
import { generateLocalPrivateOAuthKeys } from "../infrastructure/local-private-oauth-state.js";
import {
  chatgptMetadataDocument,
  chatgptRedirect,
  claudeManualRedirect,
} from "./production-oauth-client-policy.js";
const issuer = "https://arrpilot.example.com",
  manual = "arrpilot-manual-fixture123",
  dynamic = "aprod-" + "a".repeat(32),
  grantId = "grant-fixture",
  actor = "owner";
function fixture() {
  const models = new Map<string, ReturnType<typeof adapter>>();
  function adapter() {
    const rows = new Map<string, Record<string, unknown>>();
    return {
      rows,
      upsert: vi.fn(async (id: string, payload: Record<string, unknown>) => {
        rows.set(id, payload);
      }),
      find: vi.fn(async (id: string) => rows.get(id)),
      consume: vi.fn(async () => {}),
      findByUid: vi.fn(),
      destroy: vi.fn(),
      revokeByGrantId: vi.fn(),
    };
  }
  const material = {
    issuer,
    keys: generateLocalPrivateOAuthKeys(),
    adapter: vi.fn((model: string) => {
      if (!models.has(model)) models.set(model, adapter());
      return models.get(model)!;
    }),
    renewRegistration: vi.fn(async () => true),
    renewSameKeys: vi.fn(async () => {}),
    revokeRefreshFamily: vi.fn(async () => {}),
    close: vi.fn(),
  };
  const grants = {
    read: vi.fn(async (clientId: string, id: string) => ({
      id,
      accountId: actor,
      clientId,
      scope: "library:read" as const,
      sources: ["arr-fixture"],
      expiresAtMs: Date.now() + 1000,
    })),
    renewVerifiedRefresh: vi.fn(async () => true),
    revokeGrant: vi.fn(async () => true),
    revokeReplay: vi.fn(async () => true),
  };
  const metadata = { fetch: vi.fn(async () => new Response("{}")) };
  const known = vi.fn(async () => true);
  const options = {
    issuer,
    material,
    grants,
    isKnownAccount: known,
    metadata,
    manualClient: { id: manual, redirectUri: claudeManualRedirect },
    now: () => 1700000000000,
  };
  return { material, grants, metadata, known, options, models };
}
const stored = (id: string) => ({
  client_id: id,
  redirect_uris: [claudeManualRedirect],
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "none",
  application_type: "web",
});
test("production provider admits only exact configured or validated public clients and resource", async () => {
  const f = fixture();
  expect(() =>
    createProductionOAuthProviderConfig({
      ...f.options,
      issuer: "https://fake.example.test",
    }),
  ).toThrow("blocked");
  expect(() =>
    createProductionOAuthProviderConfig({
      ...f.options,
      manualClient: { id: manual, redirectUri: "https://other.invalid" },
    }),
  ).toThrow("blocked");
  const service = createProductionOAuthProviderConfig(f.options),
    c = service.configuration;
  expect(c.ttl).toMatchObject({
    AccessToken: 900,
    RefreshToken: 7776000,
    Grant: 7776000,
  });
  expect(c.pkce.required()).toBe(true);
  expect(c.rotateRefreshToken).toBe(true);
  expect(await service.callbackFor(manual)).toBe(claudeManualRedirect);
  expect(await service.callbackFor(chatgptMetadataDocument)).toBe(
    chatgptRedirect,
  );
  expect(
    await service.callbackFor("https://other.invalid/client.json"),
  ).toBeNull();
  f.metadata.fetch.mockRejectedValueOnce(Error("unavailable"));
  expect(await service.admitsClient(chatgptMetadataDocument)).toBe(false);
  expect(await service.callbackFor(dynamic)).toBeNull();
  await f.material.adapter("Client").upsert(dynamic, stored(dynamic));
  expect(await service.callbackFor(dynamic)).toBe(claudeManualRedirect);
  expect(
    await c.features.clientIdMetadataDocument.allowFetch(
      {},
      chatgptMetadataDocument,
    ),
  ).toBe(true);
  expect(
    await c.features.clientIdMetadataDocument.allowFetch(
      {},
      "https://other.invalid",
    ),
  ).toBe(false);
  const metadata = {
    clientId: chatgptMetadataDocument,
    redirectUris: [chatgptRedirect],
    grantTypes: ["authorization_code", "refresh_token"],
    responseTypes: ["code"],
    clientAuthMethod: "none",
  };
  expect(
    await c.features.clientIdMetadataDocument.allowClient({}, metadata),
  ).toBe(true);
  expect(
    await c.features.clientIdMetadataDocument.allowClient(
      {},
      { ...metadata, redirectUris: [claudeManualRedirect] },
    ),
  ).toBe(false);
  expect(
    await c.features.resourceIndicators.getResourceServerInfo(
      {},
      issuer + "/mcp",
    ),
  ).toMatchObject({
    accessTokenTTL: 900,
    scope:
      "library:read calendar:read statistics:read downloads:read history:read health:read diagnostics:read preferences:read media:search supervision:read quality:read releases:search",
  });
  await expect(
    c.features.resourceIndicators.getResourceServerInfo({}, issuer + "/wrong"),
  ).rejects.toThrow();
  expect(() =>
    c.features.registration.idFactory({ oidc: { body: stored(dynamic) } }),
  ).toThrow();
  const { client_id: _ignored, ...input } = stored(dynamic);
  void _ignored;
  const id = c.features.registration.idFactory({ oidc: { body: input } });
  expect(id).toMatch(/^aprod-[A-Za-z0-9_-]{32}$/u);
});
test("provider refresh renews only valid rotated credentials; replay fences family and records one grant event", async () => {
  const f = fixture(),
    service = createProductionOAuthProviderConfig(f.options),
    c = service.configuration;
  const code = {
    kind: "AuthorizationCode",
    grantId,
    accountId: actor,
    clientId: manual,
  };
  expect(await c.issueRefreshToken({}, {}, code)).toBe(true);
  expect(
    await c.issueRefreshToken({}, {}, { ...code, clientId: "unknown" }),
  ).toBe(false);
  expect(await c.findAccount({}, "other", code)).toBeUndefined();
  await f.material.adapter("Grant").upsert(grantId, {
    kind: "Grant",
    accountId: actor,
    clientId: manual,
    exp: 100,
  });
  const refresh = c.adapter("RefreshToken");
  await refresh.upsert(
    "initial",
    { ...code, kind: "RefreshToken", rotations: 0 },
    7776000,
  );
  expect(f.grants.renewVerifiedRefresh).not.toHaveBeenCalled();
  const payload = {
    ...code,
    kind: "RefreshToken",
    rotations: 1,
    gty: "authorization_code refresh_token",
  };
  await refresh.upsert("rotated", payload, 7776000);
  expect(f.grants.renewVerifiedRefresh).toHaveBeenCalledExactlyOnceWith(
    manual,
    grantId,
    actor,
  );
  expect((await f.material.adapter("Grant").find(grantId))?.exp).toBe(
    1700000000 + 7776000,
  );
  f.material.adapter("RefreshToken").consume.mockRejectedValueOnce(
    Object.assign(Error("conflict"), {
      code: "ARRPILOT_OAUTH_GRANT_UNAVAILABLE",
    }),
  );
  await expect(refresh.consume("rotated")).rejects.toThrow("invalid_grant");
  expect(f.material.revokeRefreshFamily).toHaveBeenCalledWith(grantId);
  expect(f.grants.revokeReplay).toHaveBeenCalledWith(manual, grantId, actor);
  f.grants.renewVerifiedRefresh.mockResolvedValueOnce(false);
  await expect(
    refresh.upsert("invalid-rotation", payload, 7776000),
  ).rejects.toThrow("invalid_grant");
  expect(f.grants.revokeGrant).toHaveBeenCalledWith(manual, grantId, actor);
});
