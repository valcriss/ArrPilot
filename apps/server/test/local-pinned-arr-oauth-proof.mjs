import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { URL, URLSearchParams } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { createLocalOAuthFixtureProtocol } from "./local-mcp-oauth-fixture-protocol.mjs";
import { createLocalFixtureConsentRequests } from "../dist/application/local-mcp-oauth-consent-requests.js";
import { createLocalFixtureOAuthGrants } from "../dist/application/local-mcp-oauth-grants.js";
import {
  createLocalMcpOAuthAccountView,
  createLocalMcpOAuthReadBinding,
} from "../dist/application/local-mcp-oauth-account-library.js";
import { createLocalMcpOAuthCatalogue } from "../dist/http/local-mcp-oauth-catalogue.js";

const { AbortSignal, fetch } = globalThis;
const scope = "library:read";
const clientId = "arrpilot-pinned-read-client";
const redirectUri = "http://127.0.0.1:49153/pinned-arr-callback";

/** The caller owns a real fixture Web session and the disposable source
 * readers. This client can obtain access only through code/PKCE and the
 * caller's Web consent callback. No service is contacted outside loopback. */
export function createPinnedArrOAuthProof({
  accountId,
  sources,
  scoped,
  readLibrary,
  readReleasePage,
  readNativeHistory,
  readReceiptHistory,
}) {
  const protocol = createLocalOAuthFixtureProtocol({
    accounts: new Map([
      [
        clientId,
        {
          accountId,
          consentSources: sources,
          label: "Client local recette",
        },
      ],
    ]),
    redirectUri,
    scope,
  });
  const pending = createLocalFixtureConsentRequests({ readScope: scoped });
  const consents = createLocalFixtureOAuthGrants(scoped);
  return {
    webOptions: { oauthConsent: pending, oauthGrants: consents },
    async connect(t, decide) {
      const { issuer, resource } = await protocol.start(t, {
        consents,
        pending,
        scoped,
        createCatalogue({ resourceOrigin, issuer, resolve }) {
          const bindingOptions = {
            readConsent: async (id) => consents.read(id),
            revalidate: async ({ token }) => resolve(token),
          };
          const bind = createLocalMcpOAuthReadBinding(bindingOptions);
          return createLocalMcpOAuthCatalogue({
            ...(readNativeHistory
              ? {
                  async readIsolatedNativeHistory(auth, input, signal) {
                    const grant = bind(auth);
                    if (!grant) return { status: "unavailable" };
                    return readNativeHistory(grant.accountId, input, {
                      signal,
                      stillSignedIn: async () =>
                        (await grant.readRestriction())?.has(input.source) ===
                        true,
                    });
                  },
                }
              : {}),
            ...(readReceiptHistory
              ? {
                  async readIsolatedReceiptHistory(auth, input, signal) {
                    const grant = bind(auth);
                    if (!grant) return { status: "unavailable" };
                    return readReceiptHistory(grant.accountId, input, {
                      signal,
                      stillSignedIn: async () =>
                        (await grant.readRestriction())?.has(input.source) ===
                        true,
                    });
                  },
                }
              : {}),
            ...(readReleasePage
              ? {
                  async readIsolatedReleasePage(auth, input, signal) {
                    const grant = bind(auth);
                    if (!grant) return { status: "unavailable" };
                    return readReleasePage(grant.accountId, input, {
                      signal,
                      credential:
                        "mcp:" +
                        createHash("sha256").update(auth.token).digest("hex"),
                      stillSignedIn: async () =>
                        (await grant.readRestriction())?.has(input.source) ===
                        true,
                    });
                  },
                }
              : {}),
            resourceOrigin,
            issuer,
            readAccountView: createLocalMcpOAuthAccountView({
              readLibrary,
              ...bindingOptions,
            }),
            verifier: {
              async verifyAccessToken(token) {
                const accepted = await resolve(token);
                if (!accepted)
                  throw new OAuthError(
                    OAuthErrorCode.InvalidToken,
                    "Invalid access token",
                  );
                return accepted;
              },
            },
          });
        },
      });
      const metadataResponse = await fetch(
        issuer + "/.well-known/openid-configuration",
        {
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        },
      );
      assert.equal(metadataResponse.status, 200);
      const metadata = await metadataResponse.json();
      assert.equal(metadata.issuer, issuer);
      const authorization = new URL(metadata.authorization_endpoint);
      const tokenEndpoint = new URL(metadata.token_endpoint);
      assert.equal(authorization.origin, issuer);
      assert.equal(tokenEndpoint.origin, issuer);
      const { code, verifier } = await protocol.callIssuerForCode(
        authorization,
        issuer,
        resource,
        clientId,
        decide,
      );
      assert.ok(code);
      const issued = await fetch(tokenEndpoint, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: clientId,
          code,
          code_verifier: verifier,
          redirect_uri: redirectUri,
          resource: resource.href,
        }),
      });
      assert.equal(issued.status, 200);
      const tokens = await issued.json();
      assert.equal(tokens.scope, scope);
      assert.equal(typeof tokens.access_token, "string");
      assert.equal(tokens.refresh_token, undefined);
      const client = new Client({ name: clientId, version: "1.0.0" });
      t.after(() => client.close());
      await client.connect(
        new StreamableHTTPClientTransport(resource, {
          authProvider: { token: async () => tokens.access_token },
        }),
      );
      return client;
    },
  };
}
