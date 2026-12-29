import { expect, test } from "vitest";
import {
  createDurableOAuthFixtureRegistrationPolicy,
  isFixtureRegistrationClientId,
} from "./durable-oauth-fixture-registration.js";
const issuer = "https://arrpilot.example.test:8443";
const callback = "https://client.example.test/callback";
const allowed = {
  redirect_uris: [callback],
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "none",
  application_type: "web",
  scope: "library:read",
  client_name: "Synthetic SDK",
};
test("synthetic DCR admits only exact configured public-client metadata without remote discovery fields", () => {
  const policy = createDurableOAuthFixtureRegistrationPolicy({
    issuer,
    callback,
  });
  expect(policy.accepts(allowed)).toBe(true);
  for (const metadata of [
    { ...allowed, jwks_uri: "https://other.invalid/jwks" },
    { ...allowed, sector_identifier_uri: "https://other.invalid/sector" },
    { ...allowed, logo_uri: "https://other.invalid/logo" },
    { ...allowed, client_id: "fixture-client" },
    { ...allowed, client_secret: "bad" },
    { ...allowed, redirect_uris: [callback, "https://other.invalid/callback"] },
    { ...allowed, redirect_uris: [callback + "?bad"] },
    { ...allowed, grant_types: ["authorization_code", "authorization_code"] },
    { ...allowed, grant_types: ["client_credentials", "refresh_token"] },
    { ...allowed, response_types: ["token"] },
    { ...allowed, token_endpoint_auth_method: "client_secret_basic" },
    { ...allowed, scope: "library:read media:add" },
    { ...allowed, client_name: "Fake\nChatGPT" },
    { ...allowed, application_type: "native" },
    null,
    [],
    "bad",
  ])
    expect(policy.accepts(metadata)).toBe(false);
  const a = policy.createId(),
    b = policy.createId();
  expect(a).not.toBe(b);
  expect(isFixtureRegistrationClientId(a)).toBe(true);
  expect(isFixtureRegistrationClientId("fixture-client")).toBe(false);
  const stored = { ...allowed, client_id: a };
  expect(policy.acceptsStored(a, stored)).toBe(true);
  expect(policy.acceptsStored(b, stored)).toBe(false);
  expect(
    policy.acceptsStored(a, {
      ...stored,
      sector_identifier_uri: "https://other.invalid/sector",
    }),
  ).toBe(false);
  expect(
    policy.acceptsStored(a, {
      ...stored,
      redirect_uris: [callback, "https://other.invalid/callback"],
    }),
  ).toBe(false);
  expect(
    policy.acceptsStored(a, {
      ...stored,
      token_endpoint_auth_method: "client_secret_basic",
    }),
  ).toBe(false);
});
test("registration admission refuses non-fictional and variant callbacks, and bounds attempts without clock rollback", () => {
  for (const value of [
    "https://client.example.com/callback",
    issuer + "/callback",
    callback + "#x",
    callback + "?x",
    "https://client.example.test//callback",
    "http://client.example.test/callback",
  ])
    expect(() =>
      createDurableOAuthFixtureRegistrationPolicy({ issuer, callback: value }),
    ).toThrow();
  let time = 10_000;
  const policy = createDurableOAuthFixtureRegistrationPolicy({
    issuer,
    callback,
    now: () => time,
  });
  for (let i = 0; i < 8; i++) expect(policy.reserveAttempt()).toBe(true);
  expect(policy.reserveAttempt()).toBe(false);
  time -= 1;
  expect(policy.reserveAttempt()).toBe(false);
  time += 60_001;
  expect(policy.reserveAttempt()).toBe(true);
});
