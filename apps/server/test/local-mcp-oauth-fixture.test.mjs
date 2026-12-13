import { openLocalOAuthGrantsFixture } from "./local-oauth-grants-storage.mjs";
import { createLocalFixtureConsentRequests } from "../dist/application/local-mcp-oauth-consent-requests.js";
import { createLocalFixtureRenewalGuard } from "../dist/application/local-mcp-oauth-renewal.js";
import { createLocalFixtureOAuthGrants } from "../dist/application/local-mcp-oauth-grants.js";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { URL, URLSearchParams } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { Provider, errors } from "oidc-provider";
import {
  demoCalendarPath,
  filterDemoCalendar,
  summarizeDemoCalendar,
} from "@arrpilot/core";
import { acquireStartupDatabase } from "@arrpilot/database";
import {
  localArrDiagnosticsPath,
  requireLocalArrProbe,
} from "../dist/application/local-arr-source-diagnostics.js";
import { createLocalDualArrLibrary } from "../dist/application/local-dual-arr-library.js";
import {
  createLocalMcpOAuthAccountView,
  createLocalMcpOAuthReadBinding,
} from "../dist/application/local-mcp-oauth-account-library.js";
import {
  createLocalMcpOAuthAdditionOptions,
  createLocalMcpOAuthAdditionPreview,
} from "../dist/application/local-mcp-oauth-addition-preview.js";
import { createFixtureAdditionBatchPreview } from "../dist/application/fixture-addition-batch.js";
import { createFixtureAdditionPreview } from "../dist/application/fixture-addition-preview.js";
import { localArrDraftApiPath } from "../dist/http/local-arr-draft-page.js";
import { fixture } from "./bootstrap-fixture.mjs";
import { readDemoSeries } from "../dist/application/demo-series.js";
import { createLocalWebLoginRoutes } from "../dist/http/local-web-login-routes.js";
import { createLocalMcpOAuthCatalogue } from "../dist/http/local-mcp-oauth-catalogue.js";

const { AbortSignal, Request, fetch } = globalThis;
const host = "127.0.0.1";
const redirectUri = `http://${host}:49153/callback`;
const clientId = "arrpilot-fixture-client";
const accountId = "fake-catalogue-reader";
const secondClientId = "arrpilot-fixture-second-client";
const secondAccountId = "fake-second-catalogue-reader";
const sonarrId = "sonarr-fixture";
const radarrId = "radarr-fixture";
const accounts = new Map([
  [clientId, { accountId, consentSources: [sonarrId, radarrId] }],
  [secondClientId, { accountId: secondAccountId, consentSources: [radarrId] }],
]);
const scope = "library:read";
const version = "2025-11-25";
const bodyLimit = 256 * 1024;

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
      AccessToken: 90,
      AuthorizationCode: 60,
      Grant: 120,
      Interaction: 120,
      Session: 120,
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
            accessTokenTTL: 90,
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
      if (![accountId, secondAccountId].includes(id)) return undefined;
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
    const client =
      clientId === secondClientId
        ? "Client local Boréal"
        : "Client local Atlas";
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
  const callback = await followConsent(next, issuer, state, onPending);
  return { code: callback.get("code"), error: callback.get("error"), verifier };
}

async function followConsent(next, issuer, state, onPending) {
  const jar = cookieJar();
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

test("local OAuth consent bounds two independent catalogue accounts and stays current", async (t) => {
  const clients = [];
  let release;
  t.after(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await release?.();
  });
  const { file, withDb } = await fixture(t);
  withDb((db) => {
    const user = db.prepare(
      "INSERT INTO user_accounts (id,email_normalized,is_active,role_key,created_at) VALUES (?,?,1,'observer',?)",
    );
    for (const id of [accountId, secondAccountId])
      user.run(id, id + "@example.invalid", "2026-12-10T00:00:00.000Z");
    const source = db.prepare(
      "INSERT INTO arr_instances (id,kind,name,is_enabled) VALUES (?,?,?,1)",
    );
    source.run(sonarrId, "sonarr", sonarrId);
    source.run(radarrId, "radarr", radarrId);
    const grant = db.prepare(
      "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES (?,?,'read')",
    );
    grant.run(accountId, sonarrId);
    grant.run(secondAccountId, radarrId);
  });
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  release = lease.release;
  let sonarrUnavailable = false;
  let radarrUnavailable = false;
  let radarrEmpty = false;
  let revokeOnRead = null;
  let sourceReads = [];
  const sonarrVersion = "4.0.20.3014";
  const radarrVersion = "6.0.4.10291";
  let sonarrStatus = { state: "reachable", version: sonarrVersion };
  let sonarrQueueAvailable = true;
  const diagnosticTime = "2026-12-10T12:00:00.000Z";

  const readLibrary = createLocalDualArrLibrary({
    sonarr: {
      id: sonarrId,
      async read(permit) {
        assert.ok(await permit.canContinue());
        sourceReads.push(sonarrId);
        if (revokeOnRead) await revokeOnRead();
        if (sonarrUnavailable) throw new Error("Fixture unavailable");
        const observedVersion = requireLocalArrProbe(
          sonarrStatus,
          sonarrVersion,
        );
        const catalogue = readDemoSeries();
        const seriesId = catalogue.series.find((series) => series.monitored).id;
        return {
          catalogue,
          observedVersion,
          queue: sonarrQueueAvailable ? "observed" : "unavailable",
          episodes: new Map([
            [
              seriesId,
              [
                {
                  season: 1,
                  episode: 1,
                  nativeId: 101,
                  announcedOn: "2026-12-01",
                  broadcastAt: "2026-12-02T00:30:00.000Z",
                  monitored: true,
                  hasFile: false,
                  airedOn: "2026-12-01",
                  inProgress: false,
                },
                {
                  season: 1,
                  episode: 2,
                  nativeId: 102,
                  monitored: true,
                  hasFile: false,
                  airedOn: "2026-12-02",
                  inProgress: true,
                },
                {
                  season: 1,
                  episode: 3,
                  nativeId: 103,
                  monitored: true,
                  hasFile: false,
                  inProgress: false,
                },
              ],
            ],
          ]),
        };
      },
    },
    radarr: {
      id: radarrId,
      async read(permit) {
        assert.ok(await permit.canContinue());
        sourceReads.push(radarrId);
        if (radarrUnavailable) throw new Error("Fixture unavailable");
        return {
          catalogue: {
            movies: radarrEmpty
              ? []
              : [
                  {
                    id: 2,
                    title: "L’atelier des nuages",
                    year: 2025,
                    monitored: true,
                    hasFile: true,
                  },
                  {
                    id: 3,
                    title: "L’autre horizon",
                    year: 2024,
                    monitored: true,
                    hasFile: false,
                  },
                  {
                    id: 4,
                    title: "La pierre muette",
                    year: 2024,
                    monitored: true,
                    hasFile: false,
                  },
                  {
                    id: 5,
                    title: "Le bord de la nuit",
                    year: 2025,
                    monitored: true,
                    hasFile: false,
                  },
                ],
          },
          observedVersion: radarrVersion,
          queue: "observed",
          films: new Map([
            [3, { minimum: "released", digitalOn: "2026-11-25" }],
            [4, { inProgress: true }],
          ]),
        };
      },
    },
    getScope: async (account) => {
      const current = await lease.readArrReadScope(account);
      return current === null ? null : new Set(current);
    },
    asOf: "2026-12-10",
    clock: () => diagnosticTime,
  });
  const webTokens = new Map(
    [accountId, secondAccountId].map((id) => [
      id,
      "ws1_" + randomBytes(32).toString("base64url"),
    ]),
  );
  const scoped = async (id) => {
    const current = await lease.readArrReadScope(id);
    return current === null ? null : new Set(current);
  };
  const references = new Map([
    [
      sonarrId,
      {
        source: sonarrId,
        kind: "sonarr",
        profiles: { state: "available", rows: [{ id: 11, name: "Séries HD" }] },
        folders: {
          state: "available",
          rows: [{ id: 21, path: "/demo/series" }],
        },
      },
    ],
    [
      radarrId,
      {
        source: radarrId,
        kind: "radarr",
        profiles: { state: "available", rows: [{ id: 12, name: "Films HD" }] },
        folders: {
          state: "available",
          rows: [{ id: 22, path: "/demo/films" }],
        },
      },
    ],
  ]);
  let additionReads = [];
  let duringAddition = null;
  let additionActionCount = 0;
  async function loadAdditionFacts(subject, source, permit) {
    if (!(await permit())) return null;
    const refs = references.get(source);
    if (!refs) return null;
    additionReads.push([subject, source]);
    if (duringAddition) await duringAddition(source);
    if (
      (source === sonarrId && sonarrUnavailable) ||
      (source === radarrId && radarrUnavailable)
    )
      return null;
    return {
      references: refs,
      registration: {
        source,
        kind: refs.kind,
        rows: [{ nativeId: 77, canonicalId: 401 }],
      },
    };
  }
  async function prepareAddition(subject, choice, permit) {
    const preview = createFixtureAdditionPreview((account, source) =>
      loadAdditionFacts(account, source, permit),
    );
    const value = await preview(subject, choice);
    return value === null ? null : () => value;
  }
  const webMayReadAddition = async (id, source) =>
    (await scoped(id))?.has(source) === true;
  const webPreviewBatch = createFixtureAdditionBatchPreview(
    (id, choice) =>
      prepareAddition(id, choice, () => webMayReadAddition(id, choice.source)),
    (id, choice) => webMayReadAddition(id, choice.source),
  );
  const durable = openLocalOAuthGrantsFixture((dispose) => t.after(dispose));
  const consents = createLocalFixtureOAuthGrants(scoped, durable.store);
  const pending = createLocalFixtureConsentRequests({ readScope: scoped });
  const handles = new Map();
  let web;
  const webOrigin = await listen(t, (req, res) => void web(req, res));
  const noLogin = async () => {
    throw new Error("Not a login fixture");
  };
  web = createLocalWebLoginRoutes({
    port: Number(new URL(webOrigin).port),
    login: {
      beginBrowser: noLogin,
      completeBrowser: noLogin,
      cancelBrowser: noLogin,
    },
    resolveSession: async (token) => {
      for (const [userId, testToken] of webTokens)
        if (testToken === token) return { userId };
      return null;
    },
    readLibrary: async (user) => (await readLibrary(user))?.library ?? null,
    readMissingFilms: async (user) =>
      (await readLibrary(user))?.missingFilms ?? null,
    readMissingEpisodes: async (user) =>
      (await readLibrary(user))?.missingEpisodes ?? null,
    readCalendar: async (user) => (await readLibrary(user))?.calendar ?? null,
    readSourceDiagnostics: async (user) =>
      (await readLibrary(user))?.diagnostics ?? null,
    previewFixtureAdditionBatch: webPreviewBatch,
    drafts: {
      list: async () => ({ items: [], truncated: false }),
      create: async () => {
        additionActionCount++;
        throw new Error("This preview fixture cannot create a draft");
      },
    },
    oauthGrants: consents,
    oauthConsent: pending,
  });
  async function webLibrary(user) {
    const response = await fetch(webOrigin + "/api/v1/demo/library", {
      headers: { cookie: "arrpilot-dev-session=" + webTokens.get(user) },
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200);
    return response.json();
  }
  async function webBrowse(user, query) {
    const url = new URL("/api/v1/demo/library/search", webOrigin);
    for (const [key, value] of Object.entries(query))
      url.searchParams.set(key, String(value));
    const reply = await fetch(url, {
      headers: { cookie: "arrpilot-dev-session=" + webTokens.get(user) },
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(reply.status, 200);
    return reply.json();
  }
  const manage = webOrigin + "/api/v1/demo/mcp/oauth-grants";
  async function webGrants(user) {
    const response = await fetch(manage, {
      headers: { cookie: "arrpilot-dev-session=" + webTokens.get(user) },
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response.json();
  }
  async function revoke(user, id, csrf, origin = webOrigin) {
    return fetch(manage, {
      method: "POST",
      headers: {
        cookie: "arrpilot-dev-session=" + webTokens.get(user),
        origin,
        "x-arrpilot-csrf": csrf,
        "content-type": "application/json",
      },
      body: JSON.stringify({ id }),
      signal: AbortSignal.timeout(5000),
    });
  }
  const consentPath = (handle) =>
    webOrigin + "/api/v1/demo/mcp/oauth-consent/" + handle;
  function decisionRequest({ handle, user, csrf, decision }) {
    return fetch(consentPath(handle), {
      method: "POST",
      headers: {
        cookie: "arrpilot-dev-session=" + webTokens.get(user),
        origin: webOrigin,
        "x-arrpilot-csrf": csrf,
        "content-type": "application/json",
      },
      body: JSON.stringify(decision),
      signal: AbortSignal.timeout(5000),
    });
  }
  async function webDecision(user, decision, handle) {
    const url = consentPath(handle);
    const getPreview = (id) =>
      fetch(url, {
        headers: { cookie: "arrpilot-dev-session=" + webTokens.get(id) },
        signal: AbortSignal.timeout(5000),
      });
    const other = user === accountId ? secondAccountId : accountId;
    assert.equal((await getPreview(other)).status, 404);
    const response = await getPreview(user);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.scope, scope);
    assert.equal(
      (
        await decisionRequest({
          handle,
          user: other,
          csrf: data.csrf,
          decision,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await decisionRequest({
          handle,
          user,
          csrf: data.csrf,
          decision: { kind: "approve", sources: ["sonarr-unknown"] },
        })
      ).status,
      404,
    );
    assert.equal(
      (await decisionRequest({ handle, user, csrf: data.csrf, decision }))
        .status,
      204,
    );
    assert.equal(
      (await decisionRequest({ handle, user, csrf: data.csrf, decision }))
        .status,
      404,
    );
  }
  const authorizeA = (handle) =>
    webDecision(accountId, { kind: "approve", sources: [sonarrId] }, handle);
  const authorizeB = (handle) =>
    webDecision(
      secondAccountId,
      { kind: "approve", sources: [radarrId] },
      handle,
    );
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
      extra: { accountId: grantToken.accountId, consentId: grantToken.grantId },
    };
  }
  const consentAccess = {
    readConsent: async (id) => consents.read(id),
    revalidate: async ({ token }) => resolve(token),
  };
  const fixtureAccess = {
    bind: createLocalMcpOAuthReadBinding(consentAccess),
    getScope: scoped,
  };
  catalogue = createLocalMcpOAuthCatalogue({
    resourceOrigin,
    issuer,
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
    readAccountView: createLocalMcpOAuthAccountView({
      readLibrary,
      ...consentAccess,
    }),
    readAdditionOptions: createLocalMcpOAuthAdditionOptions({
      ...fixtureAccess,
      readReferences: async (id, { source, kind }, permit) =>
        references.get(source)?.kind === kind
          ? (await loadAdditionFacts(id, source, permit))?.references
          : null,
    }),
    previewAdditionBatch: createLocalMcpOAuthAdditionPreview({
      ...fixtureAccess,
      prepare: prepareAddition,
    }),
  });
  t.after(() => catalogue.close());

  async function send(method, token, params) {
    return fetch(resource, {
      method: "POST",
      signal: AbortSignal.timeout(5000),
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        "mcp-protocol-version": version,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  }
  const proxied = await fetch(resource, {
    headers: { "x-forwarded-host": new URL(resourceOrigin).host },
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(proxied.status, 403);
  const unauthorized = await send("tools/list");
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.headers.get("cache-control"), "no-store");
  const metadataUrl = unauthorized.headers
    .get("www-authenticate")
    .match(/resource_metadata="([^"]+)"/u)?.[1];
  assert.equal(
    metadataUrl,
    resourceOrigin + "/.well-known/oauth-protected-resource/mcp",
  );
  const discovery = await fetch(metadataUrl, {
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(discovery.status, 200);
  assert.deepEqual((await discovery.json()).authorization_servers, [issuer]);
  const authServer = await fetch(
    issuer + "/.well-known/oauth-authorization-server",
    { signal: AbortSignal.timeout(5000) },
  );
  assert.equal(authServer.status, 200);
  const metadata = await authServer.json();
  assert.equal(metadata.issuer, issuer);
  assert.equal(new URL(metadata.authorization_endpoint).origin, issuer);
  assert.equal(new URL(metadata.token_endpoint).origin, issuer);
  assert.deepEqual(metadata.code_challenge_methods_supported, ["S256"]);

  const issue = (onPending = authorizeA) =>
    callIssuerForCode(
      metadata.authorization_endpoint,
      issuer,
      resource,
      clientId,
      onPending,
    );
  const denial = await issue((handle) =>
    webDecision(accountId, { kind: "deny" }, handle),
  );
  assert.equal(denial.code, null);
  assert.equal(denial.error, "access_denied");
  assert.deepEqual((await webGrants(accountId)).grants, []);
  function redeem({ code, verifier }, id = clientId) {
    return fetch(metadata.token_endpoint, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: id,
        redirect_uri: redirectUri,
        resource: resource.href,
        code,
        code_verifier: verifier,
      }),
    });
  }
  const first = await issue();
  assert.ok(first.code);
  assert.equal(
    (
      await redeem({
        ...first,
        verifier: randomBytes(32).toString("base64url"),
      })
    ).status,
    400,
  );
  // Consent precedes the failed exchange. Retire that unused consent before
  // creating the second, successful authorization for the same client.
  const unused = await webGrants(accountId);
  assert.equal(unused.grants.length, 1);
  assert.equal(
    (await revoke(accountId, unused.grants[0].id, unused.csrf)).status,
    204,
  );
  const state = randomBytes(24).toString("base64url");
  let authorization;
  let codeVerifier;
  let tokens;
  let discoveryState;
  const oauthProvider = {
    redirectUrl: redirectUri,
    clientMetadata: {
      redirect_uris: [redirectUri],
      client_name: clientId,
      token_endpoint_auth_method: "none",
      scope,
    },
    state: () => state,
    saveDiscoveryState: (value) => {
      discoveryState = value;
    },
    discoveryState: () => discoveryState,
    clientInformation: () => ({ client_id: clientId, issuer }),
    tokens: () => tokens,
    saveTokens: (next) => {
      tokens = next;
    },
    redirectToAuthorization: (url) => {
      authorization = url;
    },
    saveCodeVerifier: (verifier) => {
      codeVerifier = verifier;
    },
    codeVerifier: () => codeVerifier,
  };
  const makeTransport = () =>
    new StreamableHTTPClientTransport(resource, {
      authProvider: oauthProvider,
      fetch: async (target, options) => {
        const url = new URL(target instanceof Request ? target.url : target);
        assert.ok([resourceOrigin, issuer].includes(url.origin));
        return fetch(target, {
          ...options,
          redirect: "error",
          signal: AbortSignal.any(
            [options?.signal, AbortSignal.timeout(5000)].filter(Boolean),
          ),
        });
      },
    });
  const challengeClient = new Client({ name: clientId, version: "1.0.0" });
  clients.push(challengeClient);
  const challengeTransport = makeTransport();
  await assert.rejects(
    () => challengeClient.connect(challengeTransport),
    UnauthorizedError,
  );
  assert.equal(
    authorization.origin + authorization.pathname,
    metadata.authorization_endpoint,
  );
  assert.equal(authorization.searchParams.get("code_challenge_method"), "S256");
  assert.equal(authorization.searchParams.get("resource"), resource.href);
  withDb((db) =>
    db
      .prepare(
        "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES (?,?,'read')",
      )
      .run(accountId, radarrId),
  );
  const callback = await followConsent(
    authorization,
    issuer,
    state,
    authorizeA,
  );
  assert.equal(callback.get("iss"), issuer);
  await challengeTransport.finishAuth(callback);
  const code = callback.get("code");
  assert.equal(tokens.scope, scope);
  assert.equal(tokens.refresh_token, undefined);
  const token = tokens.access_token;
  assert.equal(typeof token, "string");
  assert.equal((await webLibrary(accountId)).sources.length, 2);
  assert.deepEqual((await webGrants(accountId)).grants[0].sources, [sonarrId]);
  withDb((db) =>
    db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id = ? AND instance_id = ?",
      )
      .run(accountId, radarrId),
  );
  const webWithOAuth = await fetch(webOrigin + "/api/v1/demo/library", {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(webWithOAuth.status, 401);
  assert.equal(
    (await send("tools/call", webTokens.get(accountId), {})).status,
    401,
  );

  const client = new Client({ name: clientId, version: "1.0.0" });
  clients.push(client);
  await client.connect(makeTransport());
  assert.equal(
    client.getServerVersion()?.name,
    "arrpilot-oauth-fixture-reader",
  );
  assert.deepEqual(
    (await client.listTools()).tools.map(({ name }) => name).sort(),
    [
      "get_demo_calendar",
      "get_demo_calendar_statistics",
      "get_demo_source_diagnostics",
      "list_demo_addition_options",
      "list_demo_library_sources",
      "list_demo_missing_episodes",
      "list_demo_missing_films",
      "preview_demo_source_addition_batch",
      "search_demo_library",
    ],
  );
  const args = { name: "list_demo_library_sources", arguments: {} };
  const expectedA = await webLibrary(accountId);
  const expectedB = await webLibrary(secondAccountId);
  const secondCode = await callIssuerForCode(
    metadata.authorization_endpoint,
    issuer,
    resource,
    secondClientId,
    authorizeB,
  );
  assert.ok(secondCode.code);
  const secondGrant = await redeem(secondCode, secondClientId);
  assert.equal(secondGrant.status, 200);
  const tokenB = (await secondGrant.json()).access_token;
  const clientB = new Client({ name: secondClientId, version: "1.0.0" });
  clients.push(clientB);
  await clientB.connect(
    new StreamableHTTPClientTransport(resource, {
      authProvider: { token: async () => tokenB },
    }),
  );

  async function read(client) {
    return (await client.callTool(args)).structuredContent;
  }
  sourceReads = [];
  assert.deepEqual(await Promise.all([read(client), read(clientB)]), [
    expectedA,
    expectedB,
  ]);
  assert.deepEqual(sourceReads.sort(), [radarrId, sonarrId]);
  assert.deepEqual(await read(clientB), expectedB);
  const missing = (agent, kind) =>
    agent.callTool({
      name: "list_demo_missing_" + kind,
      arguments: {},
    });
  async function webMissing(user, kind) {
    const response = await fetch(
      webOrigin + "/api/v1/demo/library/missing-" + kind,
      {
        headers: { cookie: "arrpilot-dev-session=" + webTokens.get(user) },
        signal: AbortSignal.timeout(5000),
      },
    );
    assert.equal(response.status, 200);
    return response.json();
  }
  const episodes = (await missing(client, "episodes")).structuredContent;
  const films = (await missing(clientB, "films")).structuredContent;
  assert.deepEqual(episodes, await webMissing(accountId, "episodes"));
  assert.deepEqual(films, await webMissing(secondAccountId, "films"));
  for (const summary of [episodes, films]) {
    assert.deepEqual(summary.rows.map(({ state }) => state).sort(), [
      "eligible",
      "in-progress",
      "unknown",
    ]);
    const eligible = summary.rows.find(({ state }) => state === "eligible");
    assert.ok(eligible.airedOn || eligible.eligibleOn);
  }
  assert.deepEqual(
    (await missing(client, "films")).structuredContent.sources,
    [],
  );
  assert.deepEqual(
    (await missing(clientB, "episodes")).structuredContent.sources,
    [],
  );
  radarrEmpty = true;
  const empty = (await missing(clientB, "films")).structuredContent;
  assert.equal(empty.sources[0].status, "available");
  assert.deepEqual(empty.rows, []);
  radarrUnavailable = true;
  const outage = (await missing(clientB, "films")).structuredContent;
  assert.deepEqual(outage.sources, [{ id: radarrId, status: "unavailable" }]);
  assert.deepEqual(outage.rows, []);
  radarrUnavailable = false;
  radarrEmpty = false;
  assert.deepEqual((await missing(clientB, "films")).structuredContent, films);
  const agenda = async (agent, selection = {}, statistics = false) => {
    const result = await agent.callTool({
      name: statistics ? "get_demo_calendar_statistics" : "get_demo_calendar",
      arguments: selection,
    });
    assert.notEqual(result.isError, true, JSON.stringify(result.content));
    assert.ok(result.structuredContent);
    return result.structuredContent;
  };
  async function webAgenda(user) {
    const response = await fetch(webOrigin + demoCalendarPath, {
      headers: { cookie: "arrpilot-dev-session=" + webTokens.get(user) },
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200);
    return response.json();
  }
  const west = await webAgenda(accountId);
  const east = await webAgenda(secondAccountId);
  const broadcast = {
    source: sonarrId,
    kind: "broadcast",
    from: "2026-12-01",
    to: "2026-12-01",
  };
  const digitalRelease = {
    source: radarrId,
    kind: "digital",
    from: "2026-11-25",
    to: "2026-11-25",
  };
  for (const [agent, web, filter] of [
    [client, west, broadcast],
    [clientB, east, digitalRelease],
  ]) {
    const filteredWeb = filterDemoCalendar(web, filter);
    assert.deepEqual(await agenda(agent), filterDemoCalendar(web));
    assert.deepEqual(await agenda(agent, filter), filteredWeb);
    assert.deepEqual(
      await agenda(agent, filter, true),
      summarizeDemoCalendar(filteredWeb),
    );
  }
  const shown = await agenda(client, broadcast);
  assert.equal(shown.events.length, 1);
  assert.equal(shown.events[0].date, "2026-12-01");
  assert.equal(shown.events[0].copies[0].nativeEpisodeId, 101);
  assert.equal(shown.events[0].copies[0].announcedOn, "2026-12-01");
  assert.equal(
    shown.events[0].copies[0].broadcastAt,
    "2026-12-02T00:30:00.000Z",
  );
  assert.equal((await agenda(clientB, digitalRelease)).events.length, 1);
  assert.ok((await agenda(client)).events.some(({ date }) => date === null));
  assert.deepEqual((await agenda(clientB, broadcast)).events, []);
  assert.deepEqual(
    await agenda(client, { source: sonarrId, period: "week", offset: -1 }),
    filterDemoCalendar(west, {
      source: sonarrId,
      from: "2026-11-30",
      to: "2026-12-06",
    }),
  );
  radarrEmpty = true;
  const emptyAgenda = await agenda(clientB);
  assert.deepEqual(emptyAgenda.events, []);
  const emptyStats = await agenda(clientB, {}, true);
  assert.equal(emptyStats.sources[0].status, "available");
  assert.equal(emptyStats.sources[0].counts.copies, 0);
  radarrEmpty = false;
  const diagnostics = async (agent, selection = {}) => {
    const result = await agent.callTool({
      name: "get_demo_source_diagnostics",
      arguments: selection,
    });
    assert.notEqual(result.isError, true, JSON.stringify(result.content));
    assert.ok(result.structuredContent);
    return result.structuredContent;
  };
  async function webDiagnostics(account) {
    const response = await fetch(webOrigin + localArrDiagnosticsPath, {
      headers: account
        ? { cookie: "arrpilot-dev-session=" + webTokens.get(account) }
        : {},
      signal: AbortSignal.timeout(5000),
    });
    if (!account) {
      assert.equal(response.status, 401);
      return;
    }
    assert.equal(response.status, 200);
    return response.json();
  }
  await webDiagnostics();
  const goodA = await diagnostics(client);
  const goodB = await diagnostics(clientB);
  assert.deepEqual(goodA, await webDiagnostics(accountId));
  assert.deepEqual(goodB, await webDiagnostics(secondAccountId));
  assert.equal(goodA.checkedAt, diagnosticTime);
  assert.equal(goodA.sources[0].observedVersion, sonarrVersion);
  assert.equal(goodB.sources[0].observedVersion, radarrVersion);

  for (const [status, reason, observedVersion] of [
    [{ state: "auth-rejected" }, "auth-rejected", null],
    [{ state: "unexpected-service" }, "unexpected-service", null],
    [{ state: "timeout" }, "probe-timeout", null],
    [
      { state: "reachable", version: "4.0.20.3015" },
      "version-unverified",
      "4.0.20.3015",
    ],
  ]) {
    sonarrStatus = status;
    const failure = await diagnostics(client, { source: sonarrId });
    assert.deepEqual(failure.sources, [
      {
        id: sonarrId,
        kind: "sonarr",
        state: "unavailable",
        reason,
        observedVersion,
      },
    ]);
    assert.deepEqual(failure, await webDiagnostics(accountId));
    assert.deepEqual(await diagnostics(clientB), goodB);
  }
  sonarrStatus = { state: "reachable", version: sonarrVersion };
  sonarrQueueAvailable = false;
  const queueGap = await diagnostics(client);
  assert.equal(queueGap.sources[0].state, "catalogue-observed");
  assert.equal(queueGap.sources[0].queue, "unavailable");
  assert.ok(queueGap.sources[0].itemCount > 0);
  sonarrQueueAvailable = true;
  radarrEmpty = true;
  const healthyEmpty = await diagnostics(clientB);
  assert.equal(healthyEmpty.sources[0].state, "catalogue-observed");
  assert.equal(healthyEmpty.sources[0].itemCount, 0);
  radarrEmpty = false;
  sourceReads = [];
  assert.deepEqual(await diagnostics(clientB, { source: sonarrId }), {
    checkedAt: diagnosticTime,
    sources: [],
  });
  assert.deepEqual(await diagnostics(clientB, { source: "unknown-source" }), {
    checkedAt: diagnosticTime,
    sources: [],
  });
  assert.deepEqual(sourceReads, []);
  const substitution = await client
    .callTool({ ...args, arguments: { accountId: secondAccountId } })
    .catch(() => undefined);
  assert.equal(substitution?.structuredContent, undefined);

  const browse = (agent, args) =>
    agent.callTool({ name: "search_demo_library", arguments: args });
  const seriesPage = { kind: "sonarr", source: sonarrId, limit: 1 };
  const pageA = (await browse(client, seriesPage)).structuredContent;
  const webPageA = await webBrowse(accountId, seriesPage);
  assert.match(pageA.nextCursor, /^[a-f0-9]{32}$/u);
  assert.notEqual(pageA.nextCursor, webPageA.nextCursor);
  assert.deepEqual(pageA.rows, webPageA.rows);
  assert.deepEqual(pageA.sources, webPageA.sources);
  const next = { ...seriesPage, after: pageA.nextCursor };
  const nextPage = (await browse(client, next)).structuredContent;
  const nextWeb = await webBrowse(accountId, {
    ...seriesPage,
    after: webPageA.nextCursor,
  });
  assert.deepEqual(nextPage.rows, nextWeb.rows);
  assert.deepEqual(nextPage.sources, nextWeb.sources);
  const moviePage = {
    kind: "radarr",
    source: radarrId,
    title: "atelier",
    year: 2025,
    limit: 3,
  };
  assert.deepEqual(
    (await browse(clientB, moviePage)).structuredContent,
    await webBrowse(secondAccountId, moviePage),
  );
  for (const [agent, selection] of [
    [clientB, next],
    [client, { ...next, title: "different" }],
    [client, moviePage],
  ]) {
    const result = await browse(agent, selection);
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent, undefined);
  }
  assert.equal(
    (
      await browse(client, { ...seriesPage, after: webPageA.nextCursor }).catch(
        () => undefined,
      )
    )?.structuredContent,
    undefined,
  );
  assert.equal(
    (
      await browse(client, { ...seriesPage, account: secondAccountId }).catch(
        () => undefined,
      )
    )?.structuredContent,
    undefined,
  );

  withDb((db) =>
    db
      .prepare(
        "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES (?,?,'read')",
      )
      .run(accountId, radarrId),
  );
  assert.equal((await webLibrary(accountId)).sources.length, 2);
  assert.equal((await webAgenda(accountId)).sources.length, 2);
  sourceReads = [];
  assert.deepEqual(await agenda(client), filterDemoCalendar(west));
  assert.deepEqual((await agenda(client, digitalRelease)).events, []);
  assert.deepEqual(sourceReads, [sonarrId, sonarrId]);
  assert.deepEqual(await read(client), expectedA);
  sonarrUnavailable = true;
  assert.deepEqual(await read(client), {
    sources: [{ id: sonarrId, kind: "sonarr", status: "unavailable" }],
  });
  assert.deepEqual((await browse(client, seriesPage)).structuredContent, {
    rows: [],
    sources: [{ id: sonarrId, status: "unavailable" }],
    nextCursor: null,
  });
  assert.equal((await browse(client, next)).isError, true);
  assert.equal((await browse(client, moviePage)).isError, true);
  assert.deepEqual(
    (await missing(client, "films")).structuredContent.sources,
    [],
  );
  assert.deepEqual(
    (await missing(client, "episodes")).structuredContent.sources,
    [{ id: sonarrId, status: "unavailable" }],
  );

  const unavailableAgenda = await agenda(client);
  assert.deepEqual(unavailableAgenda.sources, [
    { id: sonarrId, kind: "sonarr", status: "unavailable" },
  ]);
  assert.deepEqual(unavailableAgenda.events, []);
  const outageStats = await agenda(client, {}, true);
  assert.deepEqual(outageStats, summarizeDemoCalendar(unavailableAgenda));
  assert.equal(outageStats.sources[0].counts, null);
  assert.deepEqual(await agenda(clientB), filterDemoCalendar(east));
  assert.deepEqual(await read(clientB), expectedB);
  sonarrUnavailable = false;
  const withdrawSonarrDuringRead = () => {
    withDb((db) =>
      db
        .prepare(
          "DELETE FROM arr_instance_grants WHERE user_id = ? AND instance_id = ?",
        )
        .run(accountId, sonarrId),
    );
    revokeOnRead = null;
  };
  revokeOnRead = withdrawSonarrDuringRead;
  assert.deepEqual(await diagnostics(client, { source: sonarrId }), {
    checkedAt: diagnosticTime,
    sources: [],
  });
  assert.deepEqual(await diagnostics(clientB), goodB);
  withDb((db) =>
    db
      .prepare(
        "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES (?,?,'read')",
      )
      .run(accountId, sonarrId),
  );
  revokeOnRead = withdrawSonarrDuringRead;
  const withdrawn = await agenda(client, broadcast);
  assert.deepEqual(withdrawn.sources, []);
  assert.deepEqual(withdrawn.events, []);
  assert.deepEqual(await agenda(clientB), filterDemoCalendar(east));
  withDb((db) =>
    db
      .prepare(
        "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES (?,?,'read')",
      )
      .run(accountId, sonarrId),
  );
  revokeOnRead = withdrawSonarrDuringRead;
  assert.deepEqual(
    (await missing(client, "episodes")).structuredContent.sources,
    [],
  );
  assert.deepEqual(await read(client), { sources: [] });
  assert.deepEqual((await missing(clientB, "films")).structuredContent, films);
  assert.deepEqual(await read(clientB), expectedB);
  withDb((db) =>
    db
      .prepare(
        "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES (?,?,'read')",
      )
      .run(accountId, sonarrId),
  );
  assert.deepEqual(await read(client), expectedA);
  // An unadvertised action remains unusable even with a valid token.
  const unlisted = await client
    .callTool({ ...args, name: "add_series" })
    .catch(() => undefined);
  assert.equal(unlisted?.structuredContent, undefined);
  const storedGrantToken = await provider.AccessToken.find(token);
  assert.ok(storedGrantToken);
  assert.equal((await fetch(manage)).status, 401);
  const ownA = await webGrants(accountId);
  const ownB = await webGrants(secondAccountId);
  const publicId = ownA.grants[0].id;
  durable.close();
  const unavailable = await fetch(manage, {
    headers: { cookie: "arrpilot-dev-session=" + webTokens.get(accountId) },
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(unavailable.status, 503);
  assert.equal((await send("tools/call", token, args)).status, 500);
  durable.reopen();
  assert.deepEqual((await webGrants(accountId)).grants, ownA.grants);
  assert.deepEqual(await read(client), expectedA);
  assert.deepEqual(
    ownA.grants.map(({ client, scope, sources }) => ({
      client,
      scope,
      sources,
    })),
    [{ client: "Client local Atlas", scope, sources: [sonarrId] }],
  );
  assert.deepEqual(
    ownB.grants.map(({ client, scope, sources }) => ({
      client,
      scope,
      sources,
    })),
    [{ client: "Client local Boréal", scope, sources: [radarrId] }],
  );
  assert.equal(JSON.stringify(ownA).includes(storedGrantToken.grantId), false);
  assert.equal(JSON.stringify(ownA).includes(token), false);
  assert.equal(
    (await revoke(secondAccountId, publicId, ownA.csrf)).status,
    403,
  );
  assert.equal(
    (await revoke(secondAccountId, publicId, ownB.csrf)).status,
    404,
  );
  assert.equal(
    (await revoke(accountId, publicId, ownA.csrf, "http://127.0.0.1:49153"))
      .status,
    403,
  );
  assert.deepEqual(await read(client), expectedA);
  let removalStatus = 0;
  revokeOnRead = async () => {
    revokeOnRead = null;
    removalStatus = (await revoke(accountId, publicId, ownA.csrf)).status;
  };
  assert.equal(await read(client), undefined);
  assert.equal(removalStatus, 204);
  const stillIssued = await provider.AccessToken.find(token);
  assert.ok(stillIssued?.isValid);
  durable.reopen();
  assert.deepEqual((await webGrants(accountId)).grants, []);
  assert.deepEqual((await webGrants(secondAccountId)).grants, ownB.grants);
  assert.equal((await revoke(accountId, publicId, ownA.csrf)).status, 404);
  assert.equal((await send("tools/call", token, args)).status, 401);
  assert.equal(
    (
      await send("tools/call", token, {
        name: "search_demo_library",
        arguments: next,
      })
    ).status,
    401,
  );

  assert.deepEqual(await read(clientB), expectedB);
  async function renewableGrant() {
    const authorization = await issue((handle) =>
      webDecision(
        accountId,
        { kind: "approve", sources: [sonarrId], renew: true },
        handle,
      ),
    );
    const exchanged = await redeem(authorization);
    assert.equal(exchanged.status, 200);
    const issued = await exchanged.json();
    assert.equal(issued.scope, scope);
    assert.equal(typeof issued.refresh_token, "string");
    return issued;
  }
  async function refresh(refreshToken) {
    return fetch(metadata.token_endpoint, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: clientId,
        refresh_token: refreshToken,
        resource: resource.href,
      }),
    });
  }
  const changeSource = (operation, source) =>
    withDb((db) =>
      db
        .prepare(
          operation === "add"
            ? "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES (?,?,'read')"
            : "DELETE FROM arr_instance_grants WHERE user_id = ? AND instance_id = ?",
        )
        .run(accountId, source),
    );
  changeSource("remove", radarrId);
  assert.equal((await webLibrary(accountId)).sources.length, 1);
  const original = await renewableGrant();
  changeSource("remove", sonarrId);
  const noSources = await refresh(original.refresh_token);
  assert.equal(noSources.status, 400);
  assert.equal((await noSources.json()).error, "invalid_grant");
  changeSource("add", sonarrId);
  changeSource("add", radarrId);
  assert.equal((await webLibrary(accountId)).sources.length, 2);
  durable.reopen();
  const renewed = await refresh(original.refresh_token);
  assert.equal(renewed.status, 200);
  const updated = await renewed.json();
  assert.equal(updated.scope, scope);
  assert.notEqual(updated.refresh_token, original.refresh_token);
  assert.notEqual(updated.access_token, original.access_token);
  const renewedClient = new Client({ name: clientId, version: "1.0.0" });
  clients.push(renewedClient);
  await renewedClient.connect(
    new StreamableHTTPClientTransport(resource, {
      authProvider: { token: async () => updated.access_token },
    }),
  );
  assert.deepEqual(await read(renewedClient), expectedA);
  const retired = await refresh(original.refresh_token);
  assert.equal(retired.status, 400);
  assert.equal((await retired.json()).error, "invalid_grant");
  assert.equal((await refresh(updated.refresh_token)).status, 400);
  assert.equal(
    (await send("tools/call", updated.access_token, args)).status,
    401,
  );
  assert.deepEqual((await webGrants(accountId)).grants, []);
  assert.deepEqual(await read(clientB), expectedB);
  const removed = await renewableGrant();
  const renewable = await webGrants(accountId);
  assert.equal(renewable.grants.length, 1);
  assert.equal(
    (await revoke(accountId, renewable.grants[0].id, renewable.csrf)).status,
    204,
  );
  durable.reopen();
  const rejected = await refresh(removed.refresh_token);
  assert.equal(rejected.status, 400);
  assert.equal((await rejected.json()).error, "invalid_grant");
  assert.deepEqual((await webGrants(accountId)).grants, []);
  assert.deepEqual(await read(clientB), expectedB);
  // A new explicit consent permits the whole mixed preview. The earlier
  // one-source consent never inherited the new Web grant.
  const mixedAuthorization = await issue((handle) =>
    webDecision(
      accountId,
      { kind: "approve", sources: [sonarrId, radarrId] },
      handle,
    ),
  );
  const mixedExchange = await redeem(mixedAuthorization);
  assert.equal(mixedExchange.status, 200);
  const mixedToken = (await mixedExchange.json()).access_token;
  const mixedClient = new Client({ name: clientId, version: "1.0.0" });
  clients.push(mixedClient);
  await mixedClient.connect(
    new StreamableHTTPClientTransport(resource, {
      authProvider: { token: async () => mixedToken },
    }),
  );
  const optionCall = (agent, source, kind) =>
    agent.callTool({
      name: "list_demo_addition_options",
      arguments: { source, kind },
    });
  const previewCall = (agent, items) =>
    agent.callTool({
      name: "preview_demo_source_addition_batch",
      arguments: { items },
    });
  const seriesOptions = (await optionCall(mixedClient, sonarrId, "sonarr"))
    .structuredContent;
  const movieOptions = (await optionCall(mixedClient, radarrId, "radarr"))
    .structuredContent;
  for (const catalogue of [seriesOptions, movieOptions]) {
    assert.equal(catalogue.state, "observed");
    assert.equal(catalogue.candidates.length, 2);
    assert.equal(catalogue.candidates[0].title, catalogue.candidates[1].title);
    assert.notEqual(catalogue.candidates[0].year, catalogue.candidates[1].year);
  }
  const pick = (options, year, intent) => {
    const { id, service } = options.candidates.find((row) => row.year === year);
    return {
      source: options.source,
      kind: options.kind,
      profile: options.profiles.rows[0],
      folder: options.folders.rows[0],
      candidate: { id, service },
      intent,
    };
  };
  const seasonChoice = pick(seriesOptions, 2026, {
    kind: "sonarr",
    mode: "monitor-only",
    seasons: { mode: "latest", count: 2, includeSpecials: false },
    futureSeasons: false,
  });
  const existingMovie = pick(movieOptions, 2025, {
    kind: "radarr",
    mode: "monitor-and-search",
  });
  assert.equal(existingMovie.candidate.id, 401);
  assert.equal(seasonChoice.candidate.id, 402);
  assert.deepEqual(
    seriesOptions.candidates.find(({ id }) => id === 402).testSeasons,
    [0, 1, 3, 5],
  );

  const cookie = (user) => ({
    cookie: "arrpilot-dev-session=" + webTokens.get(user),
  });
  async function fetchWebPreview(user, items) {
    const setup = await fetch(webOrigin + localArrDraftApiPath, {
      headers: cookie(user),
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(setup.status, 200);
    const { csrf } = await setup.json();
    const response = await fetch(
      webOrigin + localArrDraftApiPath + "/addition-batch-preview",
      {
        method: "POST",
        headers: {
          ...cookie(user),
          Origin: webOrigin,
          "X-ArrPilot-Csrf": csrf,
          "content-type": "application/json",
        },
        body: JSON.stringify({ items }),
        signal: AbortSignal.timeout(5000),
      },
    );
    assert.equal(response.status, 200);
    return response.json();
  }
  const selection = [seasonChoice, existingMovie];
  const preview = (await previewCall(mixedClient, selection)).structuredContent;
  assert.equal(preview.mode, "preview-only");
  assert.deepEqual(preview, await fetchWebPreview(accountId, selection));
  assert.deepEqual(preview.items[0].report.intent.numbers, [3, 5]);
  assert.equal(preview.items[0].report.intent.futureSeasons, false);
  assert.deepEqual(preview.items[1].report.registration, {
    state: "existing",
    nativeId: 77,
  });
  assert.equal(preview.items[1].report.intent.state, "existing-unchanged");

  const stale = {
    ...seasonChoice,
    profile: { ...seasonChoice.profile, name: "Ancien" },
  };
  const stalePreview = (await previewCall(mixedClient, [stale]))
    .structuredContent;
  assert.equal(
    stalePreview.items[0].report.destination.profile.state,
    "changed",
  );
  assert.equal(
    stalePreview.items[0].report.intent.state,
    "destination-unconfirmed",
  );
  const duplicate = (
    await previewCall(mixedClient, [...selection, seasonChoice])
  ).structuredContent;
  assert.deepEqual(
    duplicate.items.map(({ state }) => state),
    ["duplicate", "preview", "duplicate"],
  );
  additionReads = [];
  assert.equal((await optionCall(clientB, sonarrId, "sonarr")).isError, true);
  const narrow = (await previewCall(clientB, selection)).structuredContent;
  assert.deepEqual(narrow.items[0], { ordinal: 1, state: "unavailable" });
  assert.deepEqual(narrow.items[1], preview.items[1]);
  assert.deepEqual(additionReads, [[secondAccountId, radarrId]]);
  assert.deepEqual(
    (await previewCall(clientB, [existingMovie])).structuredContent,
    await fetchWebPreview(secondAccountId, [existingMovie]),
  );

  radarrUnavailable = true;
  assert.deepEqual(
    (await optionCall(mixedClient, radarrId, "radarr")).structuredContent,
    { source: radarrId, kind: "radarr", state: "unavailable" },
  );
  const partial = (await previewCall(mixedClient, selection)).structuredContent;
  assert.equal(partial.items[0].state, "preview");
  assert.deepEqual(partial.items[1], { ordinal: 2, state: "unavailable" });
  assert.deepEqual(partial, await fetchWebPreview(accountId, selection));
  radarrUnavailable = false;

  duringAddition = (source) => {
    if (source !== radarrId) return;
    duringAddition = null;
    changeSource("remove", sonarrId);
  };
  const changed = (await previewCall(mixedClient, selection)).structuredContent;
  assert.deepEqual(changed.items[0], { ordinal: 1, state: "unavailable" });
  assert.equal(changed.items[1].state, "preview");
  assert.equal(
    (await optionCall(mixedClient, sonarrId, "sonarr")).isError,
    true,
  );
  assert.deepEqual(
    (await previewCall(clientB, selection)).structuredContent,
    narrow,
  );
  assert.equal(additionActionCount, 0);

  withDb((db) =>
    db
      .prepare("UPDATE user_accounts SET is_active = 0 WHERE id = ?")
      .run(secondAccountId),
  );
  assert.equal(await read(clientB), undefined);
  const inactiveWeb = await fetch(webOrigin + "/api/v1/demo/library", {
    headers: {
      cookie: "arrpilot-dev-session=" + webTokens.get(secondAccountId),
    },
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(inactiveWeb.status, 404);
  const grantB = await provider.AccessToken.find(tokenB);
  await grantB.destroy();
  assert.equal((await send("tools/call", tokenB, args)).status, 401);
  assert.equal((await redeem({ code, verifier: codeVerifier })).status, 400);
});
