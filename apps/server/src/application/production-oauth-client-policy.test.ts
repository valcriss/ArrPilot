import { expect, test } from "vitest";
import {
  chatgptMetadataDocument,
  chatgptRedirect,
  projectChatgptPublicClientMetadata,
} from "./production-oauth-client-policy.js";

// Structural fixture based on the publicly documented ChatGPT metadata
// shape. No remote request, identity verification or capability activation.
const metadata = {
  client_id: chatgptMetadataDocument,
  client_name: "ChatGPT",
  redirect_uris: [chatgptRedirect],
  grant_types: [
    "authorization_code",
    "refresh_token",
    "urn:ietf:params:oauth:grant-type:jwt-bearer",
  ],
  response_types: ["code"],
  token_endpoint_auth_method: "private_key_jwt",
  token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
  client_uri: "https://chatgpt.com/",
  logo_uri: "https://logos.example.test/icon.png",
  client_ip_ranges_uri: "https://ranges.example.test/ranges.json",
  jwks_uri: "https://chatgpt.com/oauth/jwks.json",
  token_endpoint_auth_signing_alg: "RS256",
};
test("project exact published client intersection without following metadata URLs or enabling extra grants", () => {
  const projected = projectChatgptPublicClientMetadata(
    chatgptMetadataDocument,
    metadata,
  );
  expect(projected).toEqual({
    client_id: chatgptMetadataDocument,
    client_name: "ChatGPT",
    redirect_uris: [chatgptRedirect],
    response_types: ["code"],
    grant_types: ["authorization_code", "refresh_token"],
    token_endpoint_auth_method: "none",
    application_type: "web",
  });
  expect(
    projectChatgptPublicClientMetadata(chatgptMetadataDocument, {
      ...metadata,
      token_endpoint_auth_method: undefined,
      application_type: "web",
    }),
  ).not.toBeNull();
  expect(projected).not.toHaveProperty("jwks_uri");
  expect(projected).not.toHaveProperty("logo_uri");
  expect(
    projectChatgptPublicClientMetadata(chatgptMetadataDocument, {
      ...metadata,
      token_endpoint_auth_method: "none",
      token_endpoint_auth_methods_supported: undefined,
    }),
  ).not.toBeNull();
});
test("deny impersonated or incompatible metadata without downgrading undeclared auth methods", () => {
  for (const body of [
    null,
    [],
    "not an object",
    { ...metadata, redirect_uris: undefined },
    { ...metadata, response_types: "code" },
    { ...metadata, grant_types: false },
    { ...metadata, grant_types: ["authorization_code", "refresh_token", 1] },
    {
      ...metadata,
      grant_types: ["authorization_code", "refresh_token", "refresh_token"],
    },
    { ...metadata, grant_types: ["refresh_token"] },
    {
      ...metadata,
      grant_types: Array.from({ length: 9 }, (_, i) => `grant-${i}`),
    },
    { ...metadata, token_endpoint_auth_methods_supported: null },
    { ...metadata, token_endpoint_auth_methods_supported: ["none", 5] },
    {
      ...metadata,
      token_endpoint_auth_methods_supported: Array.from(
        { length: 9 },
        (_, i) => `method-${i}`,
      ),
    },
    { ...metadata, token_endpoint_auth_method: null },
    { ...metadata, client_secret_expires_at: 1 },
    { ...metadata, client_id: "https://other.invalid/client.json" },
    { ...metadata, client_secret: "fake" },
    {
      ...metadata,
      redirect_uris: [chatgptRedirect, "https://other.invalid/callback"],
    },
    { ...metadata, redirect_uris: [chatgptRedirect + "?x=1"] },
    { ...metadata, grant_types: ["authorization_code"] },
    { ...metadata, response_types: ["code", "token"] },
    { ...metadata, token_endpoint_auth_methods_supported: ["private_key_jwt"] },
    { ...metadata, token_endpoint_auth_methods_supported: undefined },
    {
      ...metadata,
      token_endpoint_auth_methods_supported: ["none"],
      token_endpoint_auth_method: "private_key_jwt",
    },
    { ...metadata, token_endpoint_auth_methods_supported: ["none", "none"] },
    { ...metadata, sector_identifier_uri: "https://other.invalid/sector" },
    { ...metadata, request_uris: ["https://other.invalid/request"] },
    { ...metadata, application_type: "native" },
  ])
    expect(
      projectChatgptPublicClientMetadata(chatgptMetadataDocument, body),
    ).toBeNull();
  expect(
    projectChatgptPublicClientMetadata(
      chatgptMetadataDocument + "?x=1",
      metadata,
    ),
  ).toBeNull();
});
