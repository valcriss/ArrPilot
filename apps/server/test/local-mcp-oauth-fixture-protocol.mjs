import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { URL, URLSearchParams } from "node:url";
import { Provider, errors } from "oidc-provider";
import { createLocalFixtureRenewalGuard } from "../dist/application/local-mcp-oauth-renewal.js";

const { AbortSignal, Request, fetch } = globalThis;
const host = "127.0.0.1";
const bodyLimit = 256 * 1024;

/** The test authority owns preconfigured synthetic accounts. Its listeners,
 * redirect and permitted resource stay on loopback; no production login. */
export function createLocalOAuthFixtureProtocol({
  accounts,
  redirectUri,
  scope,
  tokenLifetimeSeconds = 90,
}) {
  assert.ok(
    Number.isSafeInteger(tokenLifetimeSeconds) &&
      tokenLifetimeSeconds >= 90 &&
      tokenLifetimeSeconds <= 240,
  );
  function requireLoopback(value) {
    const url = new URL(value);
    assert.equal(url.protocol, "http:");
    assert.equal(url.hostname, host);
    assert.ok(url.port);
    assert.equal(url.username, "");
    assert.equal(url.password, "");
    assert.equal(url.hash, "");
  }
  requireLoopback(redirectUri);

  async function listen(t, handler) {
    const server = createServer(handler);
    server.listen(0, host);
    t.after(
      () =>
        new Promise((resolve) => {
          server.close(resolve);
          server.closeAllConnections();
        }),
    );
    await once(server, "listening");
    return `http://${host}:${server.address().port}`;
  }

  function refuseForwarded(request, expectedOrigin) {
    return (
      request.headers.host !== new URL(expectedOrigin).host ||
      request.socket.remoteAddress !== host ||
      Object.keys(request.headers).some((key) =>
        /^(?:forwarded|x-forwarded-)/u.test(key),
      )
    );
  }

  function createFixtureIssuer(issuerOrigin, resource, { consents, scoped }) {
    requireLoopback(issuerOrigin);
    requireLoopback(resource);

    const canRenew = createLocalFixtureRenewalGuard({
      readConsent: consents.read,
      approvedRenewal: (id) => consents.read(id)?.renew === true,
      readScope: scoped,
    });
    const check = (ctx, source) =>
      canRenew({
        grantId: source.grantId,
        clientId: ctx.oidc.client.clientId,
        accountId: source.accountId,
        // Resource scopes are resolved by the provider for the single fixed audience.
        requestedScopes: ctx.oidc.params.scope
          ? [...ctx.oidc.requestParamScopes]
          : [scope],
      });
    return new Provider(issuerOrigin, {
      clients: [...accounts.keys()].map((id) => ({
        client_id: id,
        application_type: "native",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        redirect_uris: [redirectUri],
      })),
      responseTypes: ["code"],
      pkce: { required: () => true },
      issueRefreshToken: (ctx, _client, source) => check(ctx, source),
      async rotateRefreshToken(ctx) {
        if (!(await check(ctx, ctx.oidc.entities.RefreshToken)))
          throw new errors.InvalidGrant("Fixture renewal no longer authorized");
        return true;
      },
      ttl: {
        AccessToken: tokenLifetimeSeconds,
        AuthorizationCode: 60,
        Grant: Math.max(120, tokenLifetimeSeconds + 30),
        Interaction: 120,
        // Bound access tokens expire with their OIDC session. The long TLS
        // recipe configures a 240s token but previously retained only a 120s
        // session, producing timing-dependent 401s despite an unexpired token.
        // Keep the short/default fixture unchanged, and preserve the binding.
        Session: Math.max(120, tokenLifetimeSeconds + 30),
        RefreshToken: 120,
      },
      cookies: { keys: [randomBytes(32).toString("base64url")] },
      features: {
        devInteractions: { enabled: false },
        resourceIndicators: {
          enabled: true,
          async getResourceServerInfo(_ctx, requested) {
            if (requested !== resource.href)
              throw new errors.InvalidTarget("Unknown fixture resource");
            return {
              scope,
              audience: resource.href,
              accessTokenFormat: "opaque",
              accessTokenTTL: tokenLifetimeSeconds,
            };
          },
        },
      },
      interactions: {
        url(_ctx, interaction) {
          return `/fixture-consent/${interaction.uid}`;
        },
      },
      async findAccount(_ctx, id) {
        if (![...accounts.values()].some(({ accountId }) => accountId === id))
          return undefined;
        return {
          accountId: id,
          async claims() {
            return { sub: id };
          },
        };
      },
    });
  }

  async function consentForFixture(
    provider,
    consents,
    pending,
    handles,
    req,
    res,
  ) {
    // Not an app sign-in or a shortcut in a production login. Only this test
    // process can grant each preconfigured account its fixed read capability.
    const { uid, prompt, params, session } = await provider.interactionDetails(
      req,
      res,
    );
    const bound = accounts.get(params.client_id);
    assert.ok(bound);
    const { accountId, consentSources } = bound;
    const clientId = params.client_id;
    assert.equal(params.redirect_uri, redirectUri);
    if (prompt.name === "login") {
      await provider.interactionFinished(req, res, { login: { accountId } });
    } else if (prompt.name === "consent") {
      assert.equal(session?.accountId, accountId);
      const client = bound.label;
      const decision = await pending.take(uid);
      if (!decision) {
        let handle = handles.get(uid);
        if (!handle) {
          handle = pending.open({
            providerRequest: uid,
            accountId,
            client,
            sources: consentSources,
            renewalAvailable: true,
          });
          assert.ok(handle);
          handles.set(uid, handle);
        }
        res.writeHead(202, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify({ handle }));
        return;
      }
      handles.delete(uid);
      if (decision.kind === "deny") {
        await provider.interactionFinished(req, res, {
          error: "access_denied",
          error_description: "Fixture consent denied",
        });
        return;
      }
      const grant = new provider.Grant({ accountId, clientId });
      const requestedResources = prompt.details.missingResourceScopes ?? {};
      for (const [resource, value] of Object.entries(requestedResources)) {
        assert.deepEqual(value, [scope]);
        grant.addResourceScope(resource, scope);
      }
      const grantId = await grant.save();
      consents.add(
        {
          id: grantId,
          accountId,
          clientId,
          sources: decision.sources,
          ...(decision.renew === true ? { renew: true } : {}),
        },
        client,
      );
      await provider.interactionFinished(req, res, { consent: { grantId } });
    } else {
      throw new Error("Unexpected fixture interaction");
    }
  }

  function cookieJar() {
    const jar = new Map();
    return {
      add(response) {
        for (const entry of response.headers.getSetCookie()) {
          const [pair, ...attributes] = entry.split(";");
          const delimiter = pair.indexOf("=");
          const name = pair.slice(0, delimiter);
          const value = pair.slice(delimiter + 1);
          const pathname =
            attributes
              .find((s) => /^\s*Path=/iu.test(s))
              ?.trim()
              .slice(5) ?? "/";
          const key = `${name}\n${pathname}`;
          if (value) jar.set(key, { name, value, pathname });
          else jar.delete(key);
        }
      },
      get(url) {
        return Array.from(jar.values())
          .filter(
            ({ pathname }) =>
              url.pathname === pathname ||
              url.pathname.startsWith(
                pathname.endsWith("/") ? pathname : pathname + "/",
              ),
          )
          .sort((a, b) => b.pathname.length - a.pathname.length)
          .map(({ name, value }) => `${name}=${value}`)
          .join("; ");
      },
    };
  }

  async function callIssuerForCode(
    authorization,
    issuer,
    resource,
    clientId,
    onPending,
    jar = cookieJar(),
  ) {
    const state = randomBytes(24).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const next = new URL(authorization);
    next.search = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      scope,
      resource: resource.href,
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    const callback = await followConsent(next, issuer, state, onPending, jar);
    return {
      code: callback.get("code"),
      error: callback.get("error"),
      verifier,
    };
  }

  async function followConsent(
    next,
    issuer,
    state,
    onPending,
    jar = cookieJar(),
  ) {
    for (let hop = 0; hop < 10; hop++) {
      assert.equal(next.origin, issuer);
      const response = await fetch(next, {
        redirect: "manual",
        signal: AbortSignal.timeout(5000),
        headers: { cookie: jar.get(next) },
      });
      jar.add(response);
      if (response.status === 202) {
        const { handle } = await response.json();
        const awaiting = await fetch(next, {
          redirect: "manual",
          signal: AbortSignal.timeout(5000),
          headers: { cookie: jar.get(next) },
        });
        assert.equal(awaiting.status, 202);
        assert.equal(awaiting.headers.get("location"), null);
        assert.deepEqual(await awaiting.json(), { handle });
        await onPending(handle);
        continue;
      }
      assert.ok(
        [302, 303].includes(response.status),
        `Unexpected issuer status ${response.status} at ${next.pathname}`,
      );
      const location = response.headers.get("location");
      assert.ok(location);
      next = new URL(location, issuer);
      await response.body?.cancel();
      if (next.origin !== issuer) {
        assert.equal(next.origin + next.pathname, redirectUri);
        assert.equal(next.searchParams.get("state"), state);
        return next.searchParams;
      }
    }
    throw new Error(
      "Fixture authorization did not return to the registered callback",
    );
  }

  async function start(t, { consents, pending, scoped, createCatalogue }) {
    const handles = new Map();
    let catalogue;
    const resourceOrigin = await listen(t, (req, res) => {
      void (async () => {
        if (
          refuseForwarded(req, resourceOrigin) ||
          !req.url?.startsWith("/") ||
          req.url.startsWith("//")
        ) {
          res.writeHead(403).end();
          return;
        }
        const chunks = [];
        let bytes = 0;
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes > bodyLimit) {
            res.writeHead(413).end();
            return;
          }
          chunks.push(chunk);
        }
        const response = await catalogue.fetch(
          new Request(resourceOrigin + req.url, {
            method: req.method,
            headers: Object.entries(req.headers).flatMap(([key, value]) =>
              value === undefined
                ? []
                : Array.isArray(value)
                  ? value.map((v) => [key, v])
                  : [[key, value]],
            ),
            body: bytes > 0 ? Buffer.concat(chunks) : undefined,
          }),
        );
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(Buffer.from(await response.arrayBuffer()));
      })().catch(() => res.writeHead(500).end());
    });
    const resource = new URL("/mcp", resourceOrigin);
    let provider;
    const issuer = await listen(t, (req, res) => {
      if (refuseForwarded(req, issuer)) {
        res.writeHead(403).end();
        return;
      }
      if (
        req.method === "GET" &&
        /^\/fixture-consent\/[A-Za-z0-9_-]+$/u.test(req.url ?? "")
      ) {
        void consentForFixture(
          provider,
          consents,
          pending,
          handles,
          req,
          res,
        ).catch(() => res.writeHead(500).end());
      } else {
        provider.callback()(req, res);
      }
    });
    provider = createFixtureIssuer(issuer, resource, { consents, scoped });
    provider.on("grant.revoked", (_ctx, grantId) => {
      consents.revokeProviderGrant(grantId);
    });
    async function resolve(token) {
      const grantToken = await provider.AccessToken.find(token);
      const intent = accounts.get(grantToken?.clientId);
      if (
        !grantToken ||
        !grantToken.isValid ||
        grantToken.aud !== resource.href ||
        !intent ||
        grantToken.accountId !== intent.accountId ||
        !consents.read(grantToken.grantId)
      )
        return null;
      return {
        token,
        clientId: grantToken.clientId,
        resource,
        expiresAt: grantToken.exp,
        scopes: grantToken.scope.split(" "),
        extra: {
          accountId: grantToken.accountId,
          consentId: grantToken.grantId,
        },
      };
    }

    catalogue = createCatalogue({ issuer, resourceOrigin, resource, resolve });
    t.after(() => catalogue.close());
    return { issuer, resourceOrigin, resource, provider };
  }

  return {
    listen,
    start,
    callIssuerForCode,
    cookieJar,
    followConsent,
  };
}
