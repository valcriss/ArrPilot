import { expect, test, vi } from "vitest";
import { createProductionOAuthTokenReader } from "./production-oauth-token-reader.js";
import type { ProductionReadGrant } from "@arrpilot/database";

test("production bearer scope must remain within the exact live immutable grant", async () => {
  const resource = new URL("https://arrpilot.example.com/mcp");
  const consent = {
    id: "grant",
    accountId: "owner",
    clientId: "client",
    scope: "library:read",
    sources: ["source"],
    expiresAtMs: 200000,
  } satisfies ProductionReadGrant;
  const record = {
    isValid: true,
    clientId: "client",
    accountId: "owner",
    aud: resource.href,
    exp: 100,
    scope: "library:read",
    grantId: "grant",
  };
  const findToken = vi.fn(async () => record);
  const readConsent = vi.fn<() => Promise<ProductionReadGrant | null>>(
    async () => consent,
  );
  const admitsClient = vi.fn(async () => true);
  const read = createProductionOAuthTokenReader({
    resource,
    findToken,
    readConsent,
    admitsClient,
    now: () => 1000,
  });
  const token = "a".repeat(32);
  expect((await read(token))?.scopes).toEqual(["library:read"]);
  findToken.mockResolvedValueOnce({
    ...record,
    scope: "library:read calendar:read",
  });
  expect(await read(token)).toBeNull();
  const extended = {
    ...consent,
    additionalScopes: ["calendar:read", "history:read"],
  } satisfies ProductionReadGrant;
  readConsent.mockResolvedValue(extended);
  findToken.mockResolvedValueOnce({
    ...record,
    scope: "library:read calendar:read",
  });
  expect((await read(token))?.scopes).toEqual([
    "library:read",
    "calendar:read",
  ]);
  for (const scope of [
    "library:read downloads:read",
    "library:read library:write",
    "library:read library:read",
    "calendar:read",
    "library:read health:read",
  ]) {
    findToken.mockResolvedValueOnce({ ...record, scope });
    expect(await read(token)).toBeNull();
  }
  for (const invalid of [
    { ...record, aud: "https://other.invalid/mcp" },
    { ...record, exp: 1 },
    { ...record, accountId: "other" },
    { ...record, clientId: "other" },
    { ...record, grantId: "other" },
  ]) {
    findToken.mockResolvedValueOnce(invalid);
    expect(await read(token)).toBeNull();
  }
  readConsent.mockResolvedValueOnce(null);
  expect(await read(token)).toBeNull();
  admitsClient.mockResolvedValueOnce(false);
  expect(await read(token)).toBeNull();
  expect(await read("short")).toBeNull();
});

test("explicit production write token cannot exceed immutable consent or survive feature disable", async () => {
  const resource = new URL("https://arrpilot.example.com/mcp");
  const base = {
    id: "grant",
    accountId: "owner",
    clientId: "client",
    scope: "library:read",
    sources: ["source"],
    expiresAtMs: 200000,
  } satisfies ProductionReadGrant;
  const readConsent = vi.fn<() => Promise<ProductionReadGrant | null>>(
    async () => ({ ...base, additionalScopes: ["preferences:read"] }),
  );
  const record = {
    isValid: true,
    clientId: "client",
    accountId: "owner",
    aud: resource.href,
    exp: 100,
    scope: "library:read preferences:read preferences:write",
    grantId: "grant",
  };
  const args = {
    resource,
    findToken: vi.fn(async () => record),
    readConsent,
    admitsClient: vi.fn(async () => true),
    now: () => 1000,
  };
  const read = createProductionOAuthTokenReader({
    ...args,
    enablePreferenceWrite: true,
  });
  const token = "a".repeat(32);
  expect(await read(token)).toBeNull();
  readConsent.mockResolvedValue({
    ...base,
    additionalScopes: ["preferences:read", "preferences:write"],
  });
  expect((await read(token))?.scopes).toEqual(record.scope.split(" "));
  expect(await createProductionOAuthTokenReader(args)(token)).toBeNull();
  args.findToken.mockResolvedValueOnce({
    ...record,
    scope: "library:read preferences:write",
  });
  expect(await read(token)).toBeNull();
  args.findToken.mockResolvedValueOnce({
    ...record,
    scope: "library:read preferences:read",
  });
  expect((await read(token))?.scopes).toEqual([
    "library:read",
    "preferences:read",
  ]);
  readConsent.mockResolvedValue(null);
  expect(await read(token)).toBeNull();
});

test("native monitoring token requires its own live explicit grant, never preference consent", async () => {
  const resource = new URL("https://arrpilot.example.com/mcp");
  const base = {
    id: "grant",
    accountId: "owner",
    clientId: "client",
    scope: "library:read",
    sources: ["source"],
    expiresAtMs: 200000,
  } satisfies ProductionReadGrant;
  const readConsent = vi.fn<() => Promise<ProductionReadGrant | null>>(
    async () => ({
      ...base,
      additionalScopes: ["preferences:read", "preferences:write"],
    }),
  );
  const record = {
    isValid: true,
    clientId: "client",
    accountId: "owner",
    aud: resource.href,
    exp: 100,
    scope: "library:read monitoring:write",
    grantId: "grant",
  };
  const args = {
    resource,
    findToken: vi.fn(async () => record),
    readConsent,
    admitsClient: vi.fn(async () => true),
    now: () => 1000,
  };
  const read = createProductionOAuthTokenReader({
    ...args,
    enablePreferenceWrite: true,
    enableMonitoringWrite: true,
  });
  expect(await read("a".repeat(32))).toBeNull();
  readConsent.mockResolvedValue({
    ...base,
    additionalScopes: ["monitoring:write"],
  });
  expect((await read("a".repeat(32)))?.scopes).toEqual(record.scope.split(" "));
  expect(
    await createProductionOAuthTokenReader({
      ...args,
      enablePreferenceWrite: true,
    })("a".repeat(32)),
  ).toBeNull();
  args.findToken.mockResolvedValueOnce({
    ...record,
    scope: "library:read monitoring:write preferences:write",
  });
  expect(await read("a".repeat(32))).toBeNull();
});

test("addition scopes are independently enabled and cannot be inferred from read, monitoring or the opposite source family", async () => {
  const resource = new URL("https://arrpilot.example.com/mcp");
  const base = {
    id: "grant",
    accountId: "owner",
    clientId: "client",
    scope: "library:read",
    sources: ["source"],
    expiresAtMs: 200000,
  } satisfies ProductionReadGrant;
  const record = {
    isValid: true,
    clientId: "client",
    accountId: "owner",
    aud: resource.href,
    exp: 100,
    scope: "library:read media:search media:add",
    grantId: "grant",
  };
  const readConsent = vi.fn<() => Promise<ProductionReadGrant | null>>(
    async () => ({
      ...base,
      additionalScopes: ["media:search", "monitoring:write"],
    }),
  );
  const args = {
    resource,
    findToken: vi.fn(async () => record),
    readConsent,
    admitsClient: vi.fn(async () => true),
    now: () => 1000,
  };
  const read = createProductionOAuthTokenReader({
    ...args,
    enableAdditionWrite: true,
    enableMonitoringWrite: true,
  });
  const token = "a".repeat(32);
  expect(await read(token)).toBeNull();
  readConsent.mockResolvedValue({
    ...base,
    additionalScopes: ["media:search", "media:add"],
  });
  expect((await read(token))?.scopes).toEqual(record.scope.split(" "));
  expect(
    await createProductionOAuthTokenReader({
      ...args,
      enableMonitoringWrite: true,
    })(token),
  ).toBeNull();
  args.findToken.mockResolvedValueOnce({
    ...record,
    scope: "library:read media:search series:add",
  });
  expect(await read(token)).toBeNull();
  args.findToken.mockResolvedValueOnce({
    ...record,
    scope: "library:read media:add",
  });
  expect(await read(token)).toBeNull();
  readConsent.mockResolvedValue({
    ...base,
    additionalScopes: ["media:search", "series:add"],
  });
  args.findToken.mockResolvedValueOnce({
    ...record,
    scope: "library:read media:search series:add",
  });
  expect((await read(token))?.scopes).toEqual([
    "library:read",
    "media:search",
    "series:add",
  ]);
  expect(await read(token)).toBeNull();
  readConsent.mockResolvedValue(null);
  expect(await read(token)).toBeNull();
});

test("global production token cannot upgrade an ordinary supervision grant or combine unrelated scopes", async () => {
  const resource = new URL("https://arrpilot.example.com/mcp");
  const global = "library:read supervision:read supervision:global";
  const record = {
    isValid: true,
    clientId: "client",
    accountId: "owner",
    aud: resource.href,
    exp: 100,
    scope: global,
    grantId: "grant",
  };
  const existing = {
    id: "grant",
    clientId: "client",
    accountId: "owner",
    scope: "library:read",
    additionalScopes: ["supervision:read"],
    sources: ["source"],
    expiresAtMs: 200000,
  } satisfies ProductionReadGrant;
  const findToken = vi.fn(async () => record);
  const readConsent = vi.fn<() => Promise<ProductionReadGrant | null>>(
    async () => existing,
  );
  const options = {
    resource,
    findToken,
    readConsent,
    admitsClient: async () => true,
    now: () => 1000,
  };
  const token = "g".repeat(32);
  const read = createProductionOAuthTokenReader({
    ...options,
    enableGlobalSupervision: true,
  });
  expect(await read(token)).toBeNull();
  readConsent.mockResolvedValue({
    ...existing,
    additionalScopes: ["supervision:read", "supervision:global"],
  });
  expect(await createProductionOAuthTokenReader(options)(token)).toBeNull();
  expect((await read(token))?.scopes).toEqual(global.split(" "));
  findToken.mockResolvedValueOnce({
    ...record,
    scope: global + " calendar:read",
  });
  expect(await read(token)).toBeNull();
  findToken.mockResolvedValueOnce({
    ...record,
    scope: "library:read supervision:read",
  });
  expect((await read(token))?.scopes).toEqual([
    "library:read",
    "supervision:read",
  ]);
  readConsent.mockResolvedValueOnce(null);
  expect(await read(token)).toBeNull();
});

test("production MCP statistics token cannot gain authority from global health or source supervision", async () => {
  const resource = new URL("https://arrpilot.example.com/mcp");
  const statistics = "library:read supervision:read supervision:statistics";
  const record = {
    isValid: true,
    clientId: "client",
    accountId: "owner",
    aud: resource.href,
    exp: 100,
    scope: statistics,
    grantId: "grant",
  };
  const existing = {
    id: "grant",
    clientId: "client",
    accountId: "owner",
    scope: "library:read",
    additionalScopes: ["supervision:read", "supervision:global"],
    sources: ["source"],
    expiresAtMs: 200000,
  } satisfies ProductionReadGrant;
  const readConsent = vi.fn<() => Promise<ProductionReadGrant | null>>(
    async () => existing,
  );
  const findToken = vi.fn(async () => record);
  const opts = {
    resource,
    findToken,
    readConsent,
    admitsClient: async () => true,
    now: () => 1000,
    enableGlobalSupervision: true,
  };
  const token = "s".repeat(32);
  const read = createProductionOAuthTokenReader({
    ...opts,
    enableMcpStatistics: true,
  });
  expect(await read(token)).toBeNull();
  readConsent.mockResolvedValue({
    ...existing,
    additionalScopes: ["supervision:read", "supervision:statistics"],
  });
  expect(await createProductionOAuthTokenReader(opts)(token)).toBeNull();
  expect((await read(token))?.scopes).toEqual(statistics.split(" "));
  findToken.mockResolvedValueOnce({
    ...record,
    scope: "library:read supervision:read supervision:global",
  });
  expect(await read(token)).toBeNull();
  findToken.mockResolvedValueOnce({
    ...record,
    scope: statistics + " calendar:read",
  });
  expect(await read(token)).toBeNull();
  findToken.mockResolvedValueOnce({
    ...record,
    scope: "library:read supervision:read",
  });
  expect((await read(token))?.scopes).toEqual([
    "library:read",
    "supervision:read",
  ]);
});
