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
