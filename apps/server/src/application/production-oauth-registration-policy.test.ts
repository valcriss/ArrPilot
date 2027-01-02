import { expect, test } from "vitest";
import {
  createProductionOAuthRegistrationPolicy,
  isProductionRegistrationClientId,
  productionRegistrationLifetimeSeconds,
} from "./production-oauth-registration-policy.js";
import {
  chatgptRedirect,
  claudeManualRedirect,
} from "./production-oauth-client-policy.js";
const metadata = {
  redirect_uris: [claudeManualRedirect],
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "none",
  application_type: "web",
};
test("production registration is an immutable public client with exact known callback, no identity attribution", () => {
  const p = createProductionOAuthRegistrationPolicy();
  expect(p.accepts(metadata)).toBe(true);
  expect(
    p.accepts({
      ...metadata,
      redirect_uris: [chatgptRedirect],
      client_name: "Arbitrary name",
    }),
  ).toBe(true);
  expect(p.clientLifetimeSeconds).toBe(productionRegistrationLifetimeSeconds);
  for (const bad of [
    null,
    [],
    "client",
    { ...metadata, redirect_uris: ["https://other.invalid"] },
    { ...metadata, redirect_uris: [claudeManualRedirect, chatgptRedirect] },
    { ...metadata, client_secret: "fake" },
    { ...metadata, jwks_uri: "https://other.invalid" },
    { ...metadata, token_endpoint_auth_method: "private_key_jwt" },
    { ...metadata, grant_types: ["authorization_code"] },
    { ...metadata, response_types: ["token"] },
    { ...metadata, application_type: "native" },
    { ...metadata, client_name: " " },
    { ...metadata, client_name: "a\n\0" },
    { ...metadata, client_name: "a".repeat(101) },
    { ...metadata, client_name: 1 },
  ])
    expect(p.accepts(bad)).toBe(false);
  const ids = Array.from({ length: 8 }, () => p.createId());
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.every(isProductionRegistrationClientId)).toBe(true);
  expect(isProductionRegistrationClientId("aprod-short")).toBe(false);
});

test("registration recognizes the exact opt-in personal preference scope without granting authority", () => {
  const write = {
    ...metadata,
    scope: "library:read preferences:read preferences:write",
  };
  expect(createProductionOAuthRegistrationPolicy().accepts(write)).toBe(false);
  const enabled = createProductionOAuthRegistrationPolicy(Date.now, true);
  expect(enabled.accepts(write)).toBe(true);
  expect(
    enabled.accepts({ ...write, scope: "library:read preferences:write" }),
  ).toBe(false);
  expect(
    enabled.accepts({ ...write, scope: write.scope + " downloads:write" }),
  ).toBe(false);
  const client_id = enabled.createId();
  expect(enabled.acceptsStored(client_id, { ...write, client_id })).toBe(true);
  expect(
    createProductionOAuthRegistrationPolicy().acceptsStored(client_id, {
      ...write,
      client_id,
    }),
  ).toBe(false);
});
