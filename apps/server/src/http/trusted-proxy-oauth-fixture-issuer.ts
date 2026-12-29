import type { createFixtureClientMetadataReader } from "../application/durable-oauth-fixture-client-metadata.js";
import { createDurableOAuthFixtureRegistrationPolicy } from "../application/durable-oauth-fixture-registration.js";
import type { createDurableOAuthFixtureMaterial } from "../infrastructure/durable-oauth-fixture-material.js";
import type { FastifyInstance } from "fastify";
import { Provider, errors } from "oidc-provider";
import {
  createLocalPrivateOAuthProviderConfig,
  createLocalPrivateOAuthTokenReader,
  localPrivateAuthorizationPath,
  localPrivateInteractionPath,
} from "../application/local-private-oauth-provider.js";
import { readProductionOrigin } from "../network/production-origin.js";
import { createLocalPrivateOAuthInteraction } from "./local-private-oauth-interaction.js";
import { createTrustedProxyTransportPolicy } from "./web-auth-origin.js";

type SyntheticConsent = Pick<
  Parameters<typeof createLocalPrivateOAuthInteraction>[0],
  "accountId" | "sourceIds" | "pending" | "approvals" | "onPending"
>;

/** Production-shaped issuer rehearsal, not production authentication. Keys and
 * provider state are ephemeral unless the caller supplies the bounded
 * durable fixture capability. Without explicit synthetic consent no
 * interaction can finish. Never expose this on a live endpoint. */
export function registerTrustedProxyOAuthFixtureIssuer(
  app: FastifyInstance,
  config: Readonly<{
    origin: string;
    proxyAddresses: readonly string[];
    clientId: string;
    redirectUri: string;
    enableRefreshFixture?: true;
    enableRegistrationFixture?: true;
    metadataFixture?: ReturnType<typeof createFixtureClientMetadataReader>;
  }>,
  syntheticConsent?: SyntheticConsent,
  material?: Awaited<ReturnType<typeof createDurableOAuthFixtureMaterial>>,
) {
  const origin = readProductionOrigin(config.origin);
  if (!origin) throw new Error("Invalid HTTPS OAuth fixture origin");
  const admitsTransport = createTrustedProxyTransportPolicy({
    origin: origin.origin,
    proxyAddresses: [...config.proxyAddresses],
  });
  if (
    config.enableRefreshFixture &&
    (!material || !syntheticConsent?.approvals.revokeGrant)
  )
    throw new Error("Refresh rotation requires durable consent");
  const registration = config.enableRegistrationFixture
    ? createDurableOAuthFixtureRegistrationPolicy({
        issuer: origin.origin,
        callback: config.redirectUri,
      })
    : undefined;
  if (registration && (!config.enableRefreshFixture || !material))
    throw new Error(
      "Dynamic registration requires the explicit refresh fixture",
    );
  const state = createLocalPrivateOAuthProviderConfig(
    {
      issuer: origin.origin,
      resource: new URL("/mcp", origin),
      clientId: config.clientId,
      redirectUri: config.redirectUri,
      // A single explicitly configured synthetic principal, never discovered
      // from an untrusted request. No production Web/MFA account admission.
      isKnownAccount: async (account) =>
        syntheticConsent?.accountId === account,
      invalidResource: () => new errors.InvalidTarget("Unknown resource"),
    },
    "https:",
    "trusted-https-edge",
    material,
    config.enableRefreshFixture && syntheticConsent?.approvals.revokeGrant
      ? {
          readConsent: syntheticConsent.approvals.read,
          revokeConsent: syntheticConsent.approvals.revokeGrant,
        }
      : undefined,
    registration,
    config.metadataFixture,
  );
  try {
    const provider = new Provider(origin.origin, state.configuration);
    // Koa may trust forwarded protocol only inside the exact peer+envelope
    // gate below. No blanket Fastify trustProxy setting or public listener.
    provider.proxy = true;
    const dispatch = provider.callback();
    const resource = new URL("/mcp", origin);
    const interaction =
      syntheticConsent &&
      createLocalPrivateOAuthInteraction({
        ...syntheticConsent,
        provider,
        clientId: config.clientId,
        ...(registration ? { admitsClient: state.admitsClient } : {}),
        redirectUri: config.redirectUri,
        resource,
      });
    const readToken =
      syntheticConsent &&
      createLocalPrivateOAuthTokenReader({
        resource,
        clientId: config.clientId,
        ...(registration ? { admitsClient: state.admitsClient } : {}),
        findToken: (token) => provider.AccessToken.find(token),
        readConsent: syntheticConsent.approvals.read,
      });
    let closed = false;
    app.addHook("onClose", () => {
      closed = true;
      syntheticConsent?.approvals.close();
      state.close();
    });
    const handle = /^[A-Za-z0-9_-]{1,128}$/u;
    for (const [method, url] of [
      ["GET", "/.well-known/oauth-authorization-server"],
      ["GET", "/.well-known/openid-configuration"],
      ["GET", "/jwks"],
      ["GET", localPrivateAuthorizationPath],
      ["GET", localPrivateAuthorizationPath + "/:uid"],
      ["GET", localPrivateInteractionPath + ":uid"],
      ["POST", "/token"],
      ["POST", "/reg"],
    ] as const) {
      app.route({
        method,
        url,
        exposeHeadRoute: false,
        async onRequest(request, reply) {
          if (!admitsTransport(request.raw))
            return reply.code(403).header("cache-control", "no-store").send();
          const target = request.raw.url ?? "";
          const resume = localPrivateAuthorizationPath + "/";
          const isInteraction =
            method === "GET" &&
            target.startsWith(localPrivateInteractionPath) &&
            handle.test(target.slice(localPrivateInteractionPath.length));
          const allowed =
            (isInteraction && interaction !== undefined) ||
            (method === "GET" &&
              (target === "/.well-known/oauth-authorization-server" ||
                target === "/.well-known/openid-configuration" ||
                target === "/jwks" ||
                target.startsWith(localPrivateAuthorizationPath + "?") ||
                (target.startsWith(resume) &&
                  handle.test(target.slice(resume.length))))) ||
            (method === "POST" &&
              (target === "/token" || (registration && target === "/reg")));
          if (!allowed) {
            // No interaction finishing without the explicit synthetic consent
            // harness, no password, MFA, registration management or other provider routes.
            return reply
              .code(target.startsWith(localPrivateInteractionPath) ? 403 : 404)
              .header("cache-control", "no-store")
              .send();
          }
          // Reject cross-origin browser mutation; non-browser token clients have
          // no Origin header. The provider performs exact client/PKCE checks.
          const origins = [];
          for (let i = 0; i < request.raw.rawHeaders.length; i += 2)
            if (request.raw.rawHeaders[i]!.toLowerCase() === "origin")
              origins.push(request.raw.rawHeaders[i + 1]);
          if (
            origins.length > 1 ||
            (origins.length === 1 && origins[0] !== origin.origin)
          )
            return reply.code(403).header("cache-control", "no-store").send();
          if (target === "/reg") {
            if (!registration || !registration.reserveAttempt())
              return reply.code(429).header("cache-control", "no-store").send();
            const length = request.raw.headers["content-length"];
            const type = request.raw.headers["content-type"];
            if (
              request.raw.headers["transfer-encoding"] !== undefined ||
              typeof length !== "string" ||
              !/^[1-9][0-9]{0,3}$/u.test(length) ||
              Number(length) > 4096 ||
              typeof type !== "string" ||
              !/^application\/json(?:;\s*charset=utf-8)?$/iu.test(type)
            )
              return reply.code(400).header("cache-control", "no-store").send();
          }
          reply.hijack();
          reply.raw.setHeader("Cache-Control", "no-store");
          reply.raw.setHeader("Referrer-Policy", "no-referrer");
          try {
            if (isInteraction && interaction)
              await interaction(request.raw, reply.raw);
            else await dispatch(request.raw, reply.raw);
          } catch {
            if (!reply.raw.destroyed && !reply.raw.headersSent)
              reply.raw
                .writeHead(isInteraction ? 403 : 503, {
                  "Cache-Control": "no-store",
                })
                .end();
          }
        },
        handler(_request, reply) {
          return reply.code(404).send();
        },
      });
    }
    return Object.freeze({
      revalidate: (token: string) =>
        closed || !readToken ? Promise.resolve(null) : readToken(token),
    });
  } catch (error) {
    state.close();
    throw error;
  }
}
