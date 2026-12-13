import { expect, test } from "vitest";
import type { LocalFixtureReadConsent } from "./local-mcp-oauth-account-library.js";
import { createLocalFixtureRenewalGuard } from "./local-mcp-oauth-renewal.js";

const approved = {
  id: "fixture-grant",
  accountId: "owner",
  clientId: "fixture-client",
  sources: ["sonarr-demo"],
};
const binding = {
  grantId: approved.id,
  accountId: approved.accountId,
  clientId: approved.clientId,
  requestedScopes: ["library:read"],
};

test("renewal requires an exact voluntarily approved fixture grant and still-permitted scope", async () => {
  let allowRefresh = false;
  let live = new Set(approved.sources);
  const guard = createLocalFixtureRenewalGuard({
    readConsent: () => approved,
    approvedRenewal: () => allowRefresh,
    readScope: async () => live,
  });
  expect(await guard(binding)).toBe(false);
  allowRefresh = true;
  expect(await guard(binding)).toBe(true);
  expect(await guard({ ...binding, clientId: "other-client" })).toBe(false);
  expect(await guard({ ...binding, accountId: "other-owner" })).toBe(false);
  expect(
    await guard({ ...binding, requestedScopes: ["library:read", "media:add"] }),
  ).toBe(false);
  live = new Set(["radarr-demo"]);
  expect(await guard(binding)).toBe(false);
});

test("consent revoked while checking account rights does not authorize renewal", async () => {
  let consent: LocalFixtureReadConsent | null = approved;
  const guard = createLocalFixtureRenewalGuard({
    readConsent: () => consent,
    approvedRenewal: () => true,
    readScope: async () => {
      consent = null;
      return new Set(approved.sources);
    },
  });
  expect(await guard(binding)).toBe(false);
});
