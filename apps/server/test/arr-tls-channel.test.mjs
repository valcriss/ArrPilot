import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { URL, URLSearchParams } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createSqliteFixtureRehearsalCatalogue } from "../dist/infrastructure/fixture-rehearsal-catalogue-sqlite.js";
import { createServer as createHttpServer } from "node:http";
import { acquireStartupDatabase } from "@arrpilot/database";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import {
  createPrivateMcpMonitoringList,
  createPrivateMcpMonitoringReview,
} from "../dist/application/private-monitoring-review.js";
import { createLocalMcpOAuthReadBinding } from "../dist/application/local-mcp-oauth-account-library.js";
import { createLocalMcpOAuthCatalogue } from "../dist/http/local-mcp-oauth-catalogue.js";
import {
  createLocalMcpPrivateArrAddition,
  createLocalMcpPrivateArrFixtureScope,
  createLocalMcpPrivateArrRead,
  createLocalMcpPrivateCataloguePage,
} from "../dist/application/local-mcp-private-arr.js";
import { createLocalFixtureConsentRequests } from "../dist/application/local-mcp-oauth-consent-requests.js";
import { createLocalFixtureOAuthGrants } from "../dist/application/local-mcp-oauth-grants.js";
import { createLocalOAuthFixtureProtocol } from "./local-mcp-oauth-fixture-protocol.mjs";
import { createDisposableArrLookupContract } from "../dist/application/disposable-arr-lookup-contract.js";
import { createPrivateArrDraftAddition } from "../dist/application/private-arr-draft-addition.js";
import { createPrivateArrDraftInspection } from "../dist/application/private-arr-draft-inspection.js";
import { resolveWebSession } from "../dist/application/resolve-web-session.js";
import { createLocalWebLoginRoutes } from "../dist/http/local-web-login-routes.js";
import { loadExternalSecretEnvelope } from "../dist/infrastructure/external-encryption-key.js";
import { localPreviewFixture } from "./local-preview-fixture.mjs";
import { createServer } from "node:https";
import { connect } from "node:net";
import { test } from "node:test";
import {
  createVerifiedArrFixtureCatalogue,
  createVerifiedArrStatus,
} from "../dist/application/verified-arr-status.js";
import { startArrHttpsDraftFixture } from "./arr-https-draft-fixture.mjs";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import { verifyArrTlsSocket } from "../dist/network/verify-arr-tls-socket.js";

import { makeFixtureCertificate, sendOnFixture } from "./arr-tls-fixture.mjs";

const address = "127.0.0.1";
const identity = "sonarr.fixture.invalid";

test("actual TLS validates the fixture CA and identity before releasing any HTTP", async (t) => {
  const { key, cert, ca } = await makeFixtureCertificate(identity);
  const observed = [];
  const server = createServer(
    { key, cert, minVersion: "TLSv1.2" },
    (req, res) => {
      observed.push([
        req.method,
        req.url,
        req.headers.host,
        req.headers["x-api-key"],
      ]);
      res.writeHead(200, { "content-type": "application/json" }).end(
        JSON.stringify(
          req.url === "/fixture/api/v3/series"
            ? [
                {
                  id: 42,
                  title: "Série TLS fictive",
                  year: 2025,
                  monitored: false,
                },
              ]
            : { appName: "Sonarr", version: "4.0.20.3014" },
        ),
      );
    },
  );
  t.after(
    () =>
      new Promise((done, fail) =>
        server.close((error) => (error ? fail(error) : done())),
      ),
  );
  const listening = once(server, "listening");
  server.listen(0, address);
  await listening;
  const { port } = server.address();
  let keyReads = 0;
  let transportCalls = 0;
  async function check(
    expectedIdentity,
    authority,
    expectedPort = port,
    reader = createVerifiedArrStatus,
  ) {
    // Loopback is intentionally admitted by this test fixture only, never by
    // the configured private destination policy used outside this test.
    const read = reader({
      admit: () => ({
        hostname: expectedIdentity,
        authority: expectedIdentity + ":" + port,
        port,
        secure: true,
        basePath: "/fixture",
        addresses: [address],
        allowsPeer: (peer) =>
          peer.address === address &&
          peer.port === port &&
          peer.tls.authorized &&
          peer.tls.identity === expectedIdentity &&
          ["TLSv1.2", "TLSv1.3"].includes(peer.tls.protocol),
      }),
      connect: async (target, signal) => {
        const raw = connect({ host: address, port });
        try {
          await once(raw, "connect", { signal });
          const channel = await verifyArrTlsSocket(
            raw,
            {
              address: target.address,
              port: expectedPort,
              identity: target.identity,
              ...(authority === undefined ? {} : { ca: authority }),
            },
            signal,
          );
          return {
            peer: channel.observe,
            exchange: (...args) => {
              transportCalls += 1;
              return sendOnFixture(channel.socket, ...args);
            },
            close: () => channel.socket.destroy(),
          };
        } catch (error) {
          raw.destroy();
          throw error;
        }
      },
      readKey: async () => {
        keyReads += 1;
        return Buffer.from("fixture-only-key");
      },
    });
    return read(
      {
        kind: "Sonarr",
        instanceId: "arr-fixture",
        storedBaseUrl: "https://sonarr.fixture.invalid/",
        addresses: [address],
      },
      {
        signal: globalThis.AbortSignal.timeout(2000),
        canContinue: async () => true,
      },
    );
  }

  assert.deepEqual(await check(identity, undefined), { state: "unavailable" });
  assert.deepEqual(await check("other.fixture.invalid", ca), {
    state: "unavailable",
  });
  assert.deepEqual(
    await check(identity, ca, port === 65535 ? port - 1 : port + 1),
    { state: "unavailable" },
  );
  assert.equal(transportCalls, 0);
  assert.equal(keyReads, 0);
  assert.deepEqual(observed, []);

  assert.deepEqual(await check(identity, ca), {
    state: "reachable",
    version: "4.0.20.3014",
  });
  assert.equal(transportCalls, 1);
  assert.equal(keyReads, 1);
  assert.deepEqual(observed, [
    [
      "GET",
      "/fixture/api/v3/system/status",
      identity + ":" + port,
      "fixture-only-key",
    ],
  ]);
  async function catalogue(name, trustedCa) {
    return check(name, trustedCa, port, createVerifiedArrFixtureCatalogue);
  }
  assert.equal(await catalogue(identity, undefined), null);
  assert.equal(await catalogue("other.fixture.invalid", ca), null);
  assert.equal(transportCalls, 1);
  assert.equal(keyReads, 1);
  assert.equal(observed.length, 1);
  assert.deepEqual(await catalogue(identity, ca), {
    kind: "sonarr",
    library: {
      series: [
        { id: 42, title: "Série TLS fictive", year: 2025, monitored: false },
      ],
    },
  });
  assert.equal(transportCalls, 2);
  assert.equal(keyReads, 2);
  assert.deepEqual(observed[1], [
    "GET",
    "/fixture/api/v3/series",
    identity + ":" + port,
    "fixture-only-key",
  ]);
});

test("two verified HTTPS fixtures expose disjoint catalogues and credentials", async (t) => {
  const sonarr = await startArrHttpsDraftFixture("sonarr");
  t.after(sonarr.close);
  const radarr = await startArrHttpsDraftFixture("radarr");
  t.after(radarr.close);
  assert.notEqual(sonarr.baseUrl, radarr.baseUrl);
  assert.notEqual(sonarr.apiKey, radarr.apiKey);
  const s = sonarr.bind("fixture-sonarr");
  const r = radarr.bind("fixture-radarr");
  const permit = () => ({
    signal: globalThis.AbortSignal.timeout(2000),
    canContinue: async () => true,
  });
  assert.equal((await s.readStatus(permit())).version, s.pinnedVersion);
  assert.equal((await r.readStatus(permit())).version, r.pinnedVersion);
  assert.deepEqual(await s.readCatalogue(permit()), {
    kind: "sonarr",
    library: {
      series: [{ id: 21, title: "Série fictive", year: 2024, monitored: true }],
    },
  });
  const expected = {
    kind: "radarr",
    library: {
      movies: [
        {
          id: 21,
          title: "Film fictif",
          year: 2025,
          monitored: true,
          hasFile: false,
        },
      ],
    },
  };
  assert.deepEqual(await r.readCatalogue(permit()), expected);
  const initial = sonarr.countReads();
  sonarr.setTrust(false);
  assert.equal(sonarr.revision(), 1);
  assert.equal(await s.readCatalogue(permit()), null);
  assert.deepEqual(sonarr.countReads(), initial);
  assert.deepEqual(await r.readCatalogue(permit()), expected);
  assert.equal(radarr.revision(), 0);
  sonarr.setTrust(true);
  assert.equal((await s.readCatalogue(permit())).kind, "sonarr");
  assert.equal(sonarr.revision(), 2);
});

test("the packaged TLS channel makes one bounded GET and never follows a redirect", async (t) => {
  const { key, cert, ca } = await makeFixtureCertificate(identity);
  const hits = [];
  const server = createServer(
    { key, cert, minVersion: "TLSv1.2" },
    (req, res) => {
      hits.push({
        path: req.url,
        key: req.headers["x-api-key"],
        host: req.headers.host,
        method: req.method,
      });
      const json = { "content-type": "application/json" };
      switch (req.url) {
        case "/good":
          res.writeHead(200, json).end('{"ok":true}');
          break;
        case "/redirect":
          res.writeHead(302, { location: "/forbidden" }).end();
          break;
        case "/declared":
          res
            .writeHead(200, { ...json, "content-length": "60" })
            .end("x".repeat(60));
          break;
        case "/stream":
          res.writeHead(200, json).write("x".repeat(30));
          res.end("x".repeat(30));
          break;
        default:
          res.writeHead(404).end();
      }
    },
  );
  const ready = once(server, "listening");
  server.listen(0, address);
  await ready;
  t.after(
    () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  );
  const { port } = server.address();
  const target = { address, port, identity, secure: true };
  const read = (path) => ({
    method: "GET",
    authority: identity + ":" + port,
    path,
    headers: {
      Accept: "application/json",
      "X-Api-Key": "fixture-only-channel-key",
    },
  });
  const signal = () => globalThis.AbortSignal.timeout(3000);
  const open = createLocalVerifiedArrChannel(ca);
  for (const denial of [
    () => createLocalVerifiedArrChannel()(target, signal()),
    () => open({ ...target, identity: "other.fixture.invalid" }, signal()),
    () => open({ ...target, address: identity }, signal()),
    () => open({ ...target, secure: false }, signal()),
  ])
    await assert.rejects(denial);
  assert.deepEqual(hits, []);

  const first = await open(target, signal());
  assert.equal(first.peer().tls.authorized, true);
  try {
    const reply = await first.exchange(read("/good"), 32, signal());
    assert.equal(reply.status, 200);
    assert.equal(reply.contentType, "application/json");
    assert.deepEqual(JSON.parse(Buffer.from(reply.body).toString()), {
      ok: true,
    });
    await assert.rejects(first.exchange(read("/forbidden"), 32, signal()));
  } finally {
    first.close();
  }
  for (const [path, status] of [
    ["/redirect", 302],
    ["/declared", 0],
    ["/stream", 0],
  ]) {
    const channel = await open(target, signal());
    try {
      if (status === 0)
        await assert.rejects(channel.exchange(read(path), 32, signal()));
      else {
        const response = await channel.exchange(read(path), 32, signal());
        assert.equal(response.status, status);
        assert.equal(response.body.byteLength, 0);
      }
    } finally {
      channel.close();
    }
  }
  assert.deepEqual(
    hits,
    ["/good", "/redirect", "/declared", "/stream"].map((path) => ({
      path,
      key: "fixture-only-channel-key",
      host: identity + ":" + port,
      method: "GET",
    })),
  );
});

test("the Web and MCP read an encrypted disabled draft through separate live permissions", async (t) => {
  const { key, cert, ca } = await makeFixtureCertificate(identity);
  const hits = [];
  const hitMethods = [];
  const onlyKey = "fictitious-e2e-approved-key";
  const otherKey = "fictitious-radarr-approved-key";
  const film = {
    id: 83,
    title: "Autre catalogue privé",
    year: 2026,
    monitored: true,
    hasFile: true,
  };
  const media = [
    { id: 83, title: "Catalogue privé fictif", year: 2026, monitored: true },
  ];
  let rows = media;
  let movies = [film];
  let sonarrProfile = "Profil de série";
  let radarrProfile = "Profil de film";
  let onRadarrReferences;
  let vendorUnavailable = false;
  let onCatalogue;
  let thirdReply = [];
  let onThirdCatalogue;
  let thirdProfile = "Profil tiers";
  const vendor = createServer(
    { key, cert, minVersion: "TLSv1.2" },
    (req, res) => {
      const radarr = req.url?.startsWith("/other/");
      const third = req.url?.startsWith("/third/");
      hits.push(req.url);
      hitMethods.push(req.method);
      if (
        req.method !== "GET" ||
        req.headers["x-api-key"] !== (radarr ? otherKey : onlyKey)
      ) {
        res.writeHead(403).end();
        return;
      }
      if (
        req.url.endsWith("/qualityprofile") ||
        req.url.endsWith("/rootfolder")
      ) {
        const profile = req.url.endsWith("/qualityprofile");
        if (radarr && profile) onRadarrReferences?.();
        const selected = profile
          ? {
              id: 5,
              name: radarr
                ? radarrProfile
                : third
                  ? thirdProfile
                  : sonarrProfile,
            }
          : {
              id: 9,
              path: radarr
                ? "/test-films"
                : third
                  ? "/test-third-series"
                  : "/test-series",
            };
        res
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify([selected]));
        return;
      }
      if (radarr) {
        res
          .writeHead(200, { "content-type": "application/json" })
          .end(
            JSON.stringify(
              req.url.endsWith("/system/status")
                ? { appName: "Radarr", version: "7.0.3.10918" }
                : movies,
            ),
          );
        return;
      }
      if (req.url === "/third/api/v3/series") {
        onThirdCatalogue?.();
        res
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify(thirdReply));
        return;
      }
      if (vendorUnavailable) {
        res.writeHead(503).end();
        return;
      }
      if (req.url === "/fixture/api/v3/series") onCatalogue?.();
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(
          JSON.stringify(
            req.url === "/fixture/api/v3/system/status"
              ? { appName: "Sonarr", version: "4.0.20.3014" }
              : rows,
          ),
        );
    },
  );
  const ready = once(vendor, "listening");
  vendor.listen(0, address);
  await ready;
  t.after(
    () =>
      new Promise((resolve, reject) => {
        vendor.close((error) => (error ? reject(error) : resolve()));
        vendor.closeAllConnections();
      }),
  );
  const { port } = vendor.address();
  const baseUrl = "https://" + identity + ":" + port + "/fixture/";
  const cleanup = [];
  let lease;
  t.after(async () => {
    try {
      if (lease?.status === "verified") await lease.release();
    } finally {
      for (const work of cleanup.reverse()) await work();
    }
  });
  // This long fixture-only scenario exercises many sequential Web/MCP calls.
  // Use a realistic five-minute pre-existing Web session instead of a one-minute
  // fixture session; production session TTLs and expiry tests remain unchanged.
  const f = await localPreviewFixture(
    { after: (work) => cleanup.push(work) },
    { previousSessionLifetimeMs: 300_000 },
  );
  const vault = await loadExternalSecretEnvelope(f.env, "installation-v1", {
    privateFile: true,
  });
  lease = await acquireStartupDatabase(f.file);
  assert.equal(lease.status, "verified");
  const draft = await lease.createArrDraft(
    f.adminId,
    { kind: "sonarr", name: "Source TLS de recette", baseUrl, apiKey: onlyKey },
    vault,
  );
  assert.ok(draft);
  const otherUrl = "https://" + identity + ":" + port + "/other/";
  const second = await lease.createArrDraft(
    f.adminId,
    {
      kind: "radarr",
      name: "Seconde source TLS",
      baseUrl: otherUrl,
      apiKey: otherKey,
    },
    vault,
  );
  assert.ok(second);
  const thirdUrl = "https://" + identity + ":" + port + "/third/";
  const third = await lease.createArrDraft(
    f.adminId,
    {
      kind: "sonarr",
      name: "Troisième source TLS",
      baseUrl: thirdUrl,
      apiKey: onlyKey,
    },
    vault,
  );
  assert.ok(third);
  const grant = (id) =>
    f.withDb((db) => {
      db.prepare(
        "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES (?,?,'read')",
      ).run(f.adminId, id);
    });
  const ungrant = (id) =>
    f.withDb((db) => {
      db.prepare(
        "DELETE FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
      ).run(f.adminId, id);
    });
  // Only this test admits an ephemeral loopback vendor. The file loader
  // intentionally rejects loopback, and normal runtime does not use this rule.
  const approval = {
    find: (id) =>
      id === draft.id || id === second.id || id === third.id
        ? {
            draftId: id,
            baseUrl:
              id === draft.id
                ? baseUrl
                : id === second.id
                  ? otherUrl
                  : thirdUrl,
            address,
            keySha256: createHash("sha256")
              .update(id === second.id ? otherKey : onlyKey)
              .digest("hex"),
          }
        : null,
    admit: (id, url, pins) =>
      ((id === draft.id && url === baseUrl) ||
        (id === second.id && url === otherUrl) ||
        (id === third.id && url === thirdUrl)) &&
      pins.length === 1 &&
      pins[0] === address
        ? {
            hostname: identity,
            authority: identity + ":" + port,
            port,
            secure: true,
            basePath:
              id === draft.id
                ? "/fixture"
                : id === second.id
                  ? "/other"
                  : "/third",
            addresses: [address],
            allowsPeer: ({ address: actual, port: peerPort, tls }) =>
              actual === address &&
              peerPort === port &&
              tls?.authorized &&
              tls.identity === identity,
          }
        : null,
  };
  const makeInspector = (trust) =>
    createPrivateArrDraftInspection({
      approval,
      store: lease,
      openEnvelope: vault.open,
      connect: createLocalVerifiedArrChannel(trust ? ca : undefined),
    });
  const rehearsalDirectory = mkdtempSync(
    join(tmpdir(), "arrpilot-rehearsal-catalogue-"),
  );
  const rehearsalFile = join(rehearsalDirectory, "fixture.sqlite");
  let rehearsalDb = new DatabaseSync(rehearsalFile);
  let catalogue = createSqliteFixtureRehearsalCatalogue(rehearsalDb);
  cleanup.push(() => {
    rehearsalDb.close();
    rmSync(rehearsalDirectory, { recursive: true, force: true });
  });
  const rehearsalCatalogue = {
    read: (scope) => catalogue.read(scope),
    record: (...args) => catalogue.record(...args),
    recordCollection: (...args) => catalogue.recordCollection(...args),
    replayCollection: (...args) => catalogue.replayCollection(...args),
    series: {
      read: (...args) => catalogue.series.read(...args),
      record: (...args) => catalogue.series.record(...args),
      replay: (...args) => catalogue.series.replay(...args),
      recordOnce: (...args) => catalogue.series.recordOnce(...args),
    },
  };
  const scopedOptions = { approval, store: lease, openEnvelope: vault.open };
  const scoped = createLocalMcpPrivateArrFixtureScope(scopedOptions, [
    draft.id,
    second.id,
    third.id,
  ]);
  assert.deepEqual(await scoped(f.adminId), new Set());
  grant(draft.id);
  grant(second.id);
  assert.deepEqual(await lease.readArrReadScope(f.adminId), []);
  const clientId = "arrpilot-private-recipe";
  const redirectUri = "http://127.0.0.1:49153/private-arr-callback";
  const protocol = createLocalOAuthFixtureProtocol({
    accounts: new Map([
      [
        clientId,
        {
          accountId: f.adminId,
          consentSources: [draft.id, second.id, third.id],
          label: "Client local privé",
        },
      ],
    ]),
    redirectUri,
    scope: "library:read",
    // Synthetic OAuth authority only: the long TLS test keeps its initial
    // tokens to verify permission separation over many sequential scenarios.
    tokenLifetimeSeconds: 240,
  });
  const pending = createLocalFixtureConsentRequests({ readScope: scoped });
  const consents = createLocalFixtureOAuthGrants(scoped);
  const clientVerbose = { after: (work) => cleanup.push(work) };
  let fixtureMetadata = [
    {
      title: "Les Balises",
      tvdbId: 911,
      year: 2020,
      seasons: [{ seasonNumber: 1 }],
    },
    {
      title: "Les Balises",
      tvdbId: 912,
      year: 2026,
      originalTitle: "The Beacons",
      overview: "Synopsis de test.",
      status: "continuing",
      genres: ["Drama"],
      runtime: 42,
      images: [{ remoteUrl: "https://example.invalid/do-not-load" }],
      seasons: [{ seasonNumber: 0 }, { seasonNumber: 3 }],
    },
  ];
  let lookupCount = 0;
  let onFixtureLookup;
  let seriesLookupStatus = 200;
  const fixtureLookup = createDisposableArrLookupContract(
    async (request, signal) => {
      const { source, method, path, query } = request;
      const kind = path === "/api/v3/series/lookup" ? "sonarr" : "radarr";
      assert.equal(method, "GET");
      assert.equal(
        path,
        kind === "sonarr" ? "/api/v3/series/lookup" : "/api/v3/movie/lookup",
      );
      assert.equal(
        kind === "radarr"
          ? source === second.id
          : [draft.id, third.id].includes(source),
        true,
      );
      const entries = [...new URLSearchParams(query)];
      assert.equal(entries.length, 1);
      assert.equal(entries[0][0], "term");
      assert.ok(entries[0][1].length > 1);
      assert.equal(signal.aborted, false);
      lookupCount++;
      onFixtureLookup?.(kind);
      const payload =
        kind === "sonarr"
          ? fixtureMetadata
          : [
              {
                title: "Les Balises",
                tmdbId: 913,
                year: 2026,
                collection: {
                  title: "Les Balises, la collection",
                  tmdbId: 925,
                  memberCount: 4,
                  members: [
                    {
                      title: "Les Balises",
                      tmdbId: 913,
                      year: 2026,
                      status: "released",
                    },
                    {
                      title: "D’autres balises",
                      tmdbId: 916,
                      status: "released",
                    },
                    {
                      title: "Balises à venir",
                      tmdbId: 917,
                      status: "upcoming",
                    },
                  ],
                },
              },
            ];
      return {
        status: kind === "sonarr" ? seriesLookupStatus : 200,
        contentType: "application/json",
        body: Buffer.from(JSON.stringify(payload)),
      };
    },
  );
  let trust = true;
  const { issuer, resource, provider } = await protocol.start(clientVerbose, {
    pending,
    consents,
    scoped,
    createCatalogue({ resourceOrigin, issuer, resolve }) {
      const readers = {
        ...scopedOptions,
        connect: (target, signal) =>
          createLocalVerifiedArrChannel(trust ? ca : undefined)(target, signal),
        oauth: {
          readConsent: async (id) => consents.read(id),
          revalidate: async ({ token }) => resolve(token),
        },
      };
      return createLocalMcpOAuthCatalogue({
        resourceOrigin,
        issuer,
        listPrivateMonitoringRules: createPrivateMcpMonitoringList(
          createLocalMcpOAuthReadBinding(readers.oauth),
          lease.listPrivateMonitoringRules,
        ),
        readPrivateMonitoringRule: createPrivateMcpMonitoringReview(
          createLocalMcpOAuthReadBinding(readers.oauth),
          lease.readPrivateMonitoringRule,
        ),
        readPrivateSource: createLocalMcpPrivateArrRead(readers),
        readPrivateCataloguePage: createLocalMcpPrivateCataloguePage(readers),
        privateAddition: createLocalMcpPrivateArrAddition(
          readers,
          fixtureLookup,
          rehearsalCatalogue,
        ),
        verifier: {
          async verifyAccessToken(token) {
            const auth = await resolve(token);
            if (!auth)
              throw new OAuthError(
                OAuthErrorCode.InvalidToken,
                "Invalid access token",
              );
            return auth;
          },
        },
      });
    },
  });
  let inspect = makeInspector(true);
  let routes;
  const web = createHttpServer((req, res) => void routes(req, res));
  const listening = once(web, "listening");
  web.listen(0, address);
  await listening;
  t.after(
    () =>
      new Promise((resolve, reject) => {
        web.close((error) => (error ? reject(error) : resolve()));
        web.closeAllConnections();
      }),
  );
  const webPort = web.address().port;
  const origin = "http://" + address + ":" + webPort;
  const resolveSession = (token) =>
    resolveWebSession(token, lease.readWebSession);
  routes = createLocalWebLoginRoutes({
    port: webPort,
    resolveSession,
    login: {
      beginBrowser: async () => null,
      completeBrowser: async () => null,
      cancelBrowser: async () => undefined,
    },
    privateSourceSetup: true,
    readPrivateMonitoringRule: lease.readPrivateMonitoringRule,
    listPrivateMonitoringRules: lease.listPrivateMonitoringRules,
    oauthConsent: pending,
    oauthGrants: consents,
    drafts: {
      list: lease.listArrDrafts,
      create: (actor, input) => lease.createArrDraft(actor, input, vault),
    },
    privateDraftAddition: createPrivateArrDraftAddition(
      {
        ...scopedOptions,
        connect: createLocalVerifiedArrChannel(ca),
      },
      fixtureLookup,
      rehearsalCatalogue,
    ),
    inspectPrivateDraft: (...args) => inspect(...args),
  });
  const cookie = "arrpilot-dev-session=" + f.previous;
  const api = "/api/v1/demo/instance-drafts";
  const browser = await globalThis.fetch(origin + api, {
    headers: { Cookie: cookie },
  });
  const details = await browser.json();
  assert.equal(details.privateReadAvailable, true);
  assert.equal(details.disposableTitleDiscoveryAvailable, true);
  const readWeb = async () => {
    const r = await globalThis.fetch(origin + api + "/private-read", {
      method: "POST",
      headers: {
        Cookie: cookie,
        Origin: origin,
        "Content-Type": "application/json",
        "X-ArrPilot-Csrf": details.csrf,
      },
      body: JSON.stringify({ draftId: draft.id }),
    });
    assert.equal(r.status, 200);
    return r.json();
  };
  const anonymous = await globalThis.fetch(resource, {
    method: "POST",
    headers: { Cookie: cookie },
  });
  assert.equal(anonymous.status, 401, "a Web cookie is not an MCP credential");
  const browserJson = (path, body, csrf) =>
    globalThis.fetch(origin + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Cookie: cookie,
        Origin: origin,
        ...(csrf === undefined
          ? {}
          : {
              "Content-Type": "application/json",
              "X-ArrPilot-Csrf": csrf,
            }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const metadataResponse = await globalThis.fetch(
    issuer + "/.well-known/openid-configuration",
  );
  assert.equal(metadataResponse.status, 200);
  const metadata = await metadataResponse.json();
  assert.equal(metadata.issuer, issuer);
  const authorization = new URL(metadata.authorization_endpoint);
  const tokenEndpoint = new URL(metadata.token_endpoint);
  assert.equal(authorization.origin, issuer);
  assert.equal(tokenEndpoint.origin, issuer);
  let includeThird = false;
  const authorize = (decision) =>
    protocol.callIssuerForCode(
      authorization,
      issuer,
      resource,
      clientId,
      async (handle) => {
        const path = "/api/v1/demo/mcp/oauth-consent/" + handle;
        const response = await browserJson(path);
        assert.equal(response.status, 200);
        const consent = await response.json();
        assert.equal(consent.scope, "library:read");
        assert.deepEqual(
          [...consent.sources].sort(),
          [draft.id, second.id, ...(includeThird ? [third.id] : [])].sort(),
        );
        const posted = await browserJson(path, decision, consent.csrf);
        assert.equal(posted.status, 204);
      },
    );
  const rejected = await authorize({ kind: "deny" });
  assert.equal(rejected.code, null);
  assert.equal(rejected.error, "access_denied");
  assert.deepEqual(hits, []);
  const connectClient = async (sources) => {
    const allowed = await authorize({ kind: "approve", sources });
    assert.ok(allowed.code);
    const issued = await globalThis.fetch(tokenEndpoint, {
      method: "POST",
      redirect: "error",
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        code: allowed.code,
        code_verifier: allowed.verifier,
        redirect_uri: redirectUri,
        resource: resource.href,
      }),
    });
    assert.equal(issued.status, 200);
    const tokens = await issued.json();
    assert.equal(typeof tokens.access_token, "string");
    // The test intentionally uses session-bound credentials until its explicit
    // grant revocation checks. The configured fixture session must cover the
    // token lifetime, without bypassing the provider's session binding.
    const issuedToken = await provider.AccessToken.find(tokens.access_token);
    assert.ok(issuedToken?.expiresWithSession);
    const issuedSession = await provider.Session.findByUid(
      issuedToken.sessionUid,
    );
    assert.ok(issuedSession);
    assert.ok(
      issuedSession.exp >= issuedToken.exp,
      "fixture OIDC session must not expire before its bound token",
    );
    const mcp = new Client({ name: clientId, version: "1.0.0" });
    cleanup.push(() => mcp.close());
    await mcp.connect(
      new StreamableHTTPClientTransport(resource, {
        authProvider: { token: async () => tokens.access_token },
      }),
    );
    return mcp;
  };
  const mcp = await connectClient([draft.id]);
  const name = "read_private_arr_fixture_catalogue";
  const cataloguePageTool = "read_local_arr_catalogue_page";
  const ruleTool = "review_local_suspended_monitoring_rule";
  const ruleListTool = "list_local_suspended_monitoring_rules";
  const optionsTool = "list_private_arr_fixture_addition_options";
  const previewTool = "preview_private_arr_fixture_addition";
  const lookupTool = "search_private_arr_fixture_catalogue";
  const selectionTool = "preview_private_arr_fixture_catalogue_selection";
  const simulateTool = "simulate_private_arr_fixture_addition";
  const discoveryTool = "search_disposable_arr_titles";
  const pageTool = "page_disposable_arr_title_search";
  const detailTool = "read_disposable_arr_title_detail";
  const presenceTool = "compare_disposable_arr_title_presence";
  const seriesRehearsalTool = "read_disposable_arr_series_rehearsal";
  const collectionTool = "preview_disposable_arr_movie_collection";
  const destinationTool = "prepare_disposable_arr_title_on_destination";
  const titleBatchTool = "preview_disposable_arr_title_batch";
  const rehearseTitleBatchTool = "rehearse_disposable_arr_title_batch";
  const discoveryPreviewTool = "preview_disposable_arr_title_selection";
  const tools = await mcp.listTools();
  assert.deepEqual(
    tools.tools.map((tool) => tool.name),
    [
      ruleTool,
      ruleListTool,
      cataloguePageTool,
      name,
      rehearseTitleBatchTool,
      titleBatchTool,
      discoveryTool,
      pageTool,
      detailTool,
      presenceTool,
      seriesRehearsalTool,
      collectionTool,
      destinationTool,
      discoveryPreviewTool,
      optionsTool,
      previewTool,
      simulateTool,
      lookupTool,
      selectionTool,
    ],
  );
  assert.ok(
    tools.tools.every(
      ({ name, annotations }) =>
        (name === simulateTool || name === rehearseTitleBatchTool
          ? annotations.idempotentHint
          : annotations.readOnlyHint) && !annotations.destructiveHint,
    ),
  );
  const readMcp = (source = draft.id) =>
    mcp.callTool({ name, arguments: { source } });

  const ruleReviewPath = "/api/v1/demo/library/monitoring-rule-review";
  const ruleId = "fixture-restored-rule";
  const otherRuleId = "fixture-other-owner-rule";
  f.withDb((db) => {
    db.prepare(
      "INSERT INTO user_accounts VALUES ('private-second-rule-owner', 'second-rule@example.invalid', 1, 'user', CURRENT_TIMESTAMP)",
    ).run();
    const add = db.prepare(
      "INSERT INTO monitoring_rule_intents VALUES (?, ?, ?, 123, 0, 1, 2000, 'suspended', 'restored')",
    );
    add.run(ruleId, f.adminId, draft.id);
    add.run(otherRuleId, "private-second-rule-owner", draft.id);
    for (let i = 1; i <= 20; i++) {
      add.run(
        `fixture-tail-${String(i).padStart(2, "0")}`,
        f.adminId,
        draft.id,
      );
    }
  });
  const readStoredRules = () =>
    f.withDb((db) =>
      db.prepare("SELECT * FROM monitoring_rule_intents ORDER BY id").all(),
    );
  const storedRulesBefore = readStoredRules();
  const reviewWeb = async (id, authenticated = true) => {
    const response = await globalThis.fetch(origin + ruleReviewPath, {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...(authenticated ? { Cookie: cookie } : {}),
      },
      body: JSON.stringify({ ruleId: id }),
    });
    if (!authenticated) return response.status;
    assert.equal(response.status, 200);
    return response.json();
  };
  const reviewMcp = async (id, source = draft.id) =>
    (await mcp.callTool({ name: ruleTool, arguments: { ruleId: id, source } }))
      .structuredContent;
  const listWeb = async (after, session = true) => {
    const response = await globalThis.fetch(
      origin + "/api/v1/demo/library/rule-suspensions",
      {
        method: "POST",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          ...(session ? { Cookie: cookie } : {}),
        },
        body: JSON.stringify({ source: draft.id, after }),
      },
    );
    if (!session) return response.status;
    assert.equal(response.status, 200);
    return response.json();
  };
  const listMcp = async (after, source = draft.id) =>
    (
      await mcp.callTool({
        name: ruleListTool,
        arguments: { source, ...(after ? { after } : {}) },
      })
    ).structuredContent;
  const hidden = { state: "not-visible" };
  assert.equal(await listWeb(undefined, false), 401);
  assert.equal(await reviewWeb(ruleId, false), 401);
  const localRule = await reviewWeb(ruleId);
  assert.deepEqual(localRule, {
    state: "suspended",
    reason: "restored",
    dueAt: "1970-01-01T00:00:02.000Z",
    suspensionObservedAt: null,
    initialMonitored: false,
    desiredMonitored: true,
    source: "disabled",
    access: "read-only-recorded",
    externalState: "not-checked",
  });
  assert.deepEqual(await reviewMcp(ruleId), localRule);
  f.withDb((db) =>
    db
      .prepare(
        "INSERT INTO monitoring_rule_suspension_events (rule_id, observed_at_ms, reason) VALUES (?, 10000, 'restored')",
      )
      .run(ruleId),
  );
  const datedLocalRule = {
    ...localRule,
    suspensionObservedAt: "1970-01-01T00:00:10.000Z",
  };
  assert.deepEqual(await reviewWeb(ruleId), datedLocalRule);
  assert.deepEqual(await reviewMcp(ruleId), datedLocalRule);
  const initialPage = await listWeb();
  assert.equal(initialPage.state, "listed");
  assert.equal(initialPage.rules.length, 20);
  assert.deepEqual(initialPage.rules[0], { ruleId, ...datedLocalRule });
  f.withDb((db) => {
    db.prepare(
      "INSERT INTO monitoring_rule_episode_conditions VALUES (?, 'files-present')",
    ).run(ruleId);
    db.prepare(
      "INSERT INTO monitoring_rule_episode_positions VALUES (?, 1, 0, 2), (?, 2, 1, 7)",
    ).run(ruleId, ruleId);
  });
  const expectedConditionReview = {
    ...datedLocalRule,
    condition: {
      state: "recorded",
      mode: "files-present",
      positions: [
        { season: 0, episode: 2 },
        { season: 1, episode: 7 },
      ],
    },
  };
  assert.deepEqual(await reviewWeb(ruleId), expectedConditionReview);
  assert.deepEqual(await reviewMcp(ruleId), expectedConditionReview);
  assert.deepEqual(await listWeb(), initialPage);

  assert.equal(
    initialPage.rules.some((row) => row.ruleId === otherRuleId),
    false,
  );
  assert.deepEqual(await listMcp(), initialPage);
  const finalPage = await listWeb(initialPage.next);
  assert.deepEqual(
    finalPage.rules.map((row) => row.ruleId),
    ["fixture-tail-20"],
  );
  assert.equal(finalPage.next, null);
  assert.deepEqual(await listMcp(initialPage.next), finalPage);
  assert.deepEqual(await listMcp(initialPage.next, second.id), hidden);
  assert.deepEqual(await reviewMcp(ruleId, second.id), hidden);
  for (const id of [otherRuleId, "fixture-absent-rule"]) {
    assert.deepEqual(await reviewWeb(id), hidden);
    assert.deepEqual(await reviewMcp(id), hidden);
  }
  ungrant(draft.id);
  assert.deepEqual(await reviewWeb(ruleId), hidden);
  assert.deepEqual(await reviewMcp(ruleId), hidden);
  assert.deepEqual(await listWeb(initialPage.next), {
    state: "listed",
    next: null,
    rules: [],
  });
  assert.deepEqual(await listMcp(initialPage.next), {
    state: "listed",
    next: null,
    rules: [],
  });
  grant(draft.id);
  assert.deepEqual(readStoredRules(), storedRulesBefore);
  assert.deepEqual(hits, [], "the rule review does not contact the vendor");

  assert.equal((await readMcp(second.id)).isError, true);
  assert.deepEqual(hits, []);
  inspect = makeInspector(false);
  assert.deepEqual(await readWeb(), { state: "unavailable" });
  trust = false;
  assert.deepEqual((await readMcp()).structuredContent, {
    state: "unavailable",
  });
  assert.deepEqual(hits, []);
  inspect = makeInspector(true);
  trust = true;
  const read = await readWeb();
  assert.deepEqual(read, {
    state: "available",
    version: "4.0.20.3014",
    kind: "sonarr",
    library: { series: media },
  });
  assert.deepEqual((await readMcp()).structuredContent, read);
  assert.equal(hits.length, 4);
  rows = [];
  assert.deepEqual((await readMcp()).structuredContent, {
    ...read,
    library: { series: [] },
  });
  assert.equal(hits.length, 6);
  rows = media;
  vendorUnavailable = true;
  assert.deepEqual((await readMcp()).structuredContent, {
    state: "unavailable",
  });
  vendorUnavailable = false;
  assert.equal(hits.length, 7);
  const readPage = (args = {}, client = mcp) =>
    client.callTool({
      name: cataloguePageTool,
      arguments: { source: draft.id, ...args },
    });
  // Sparse host data is never emitted; vendor fields and keys stay private.
  rows = Array.from({ length: 512 }, (_, index) => ({
    ...media[0],
    id: index + 1,
    title: "Série fictive " + String(index + 1).padStart(3, "0"),
    path: "/not-for-display",
    statistics: { episodeFileCount: index },
  }));
  const pageHits = hits.length;
  assert.equal((await readPage({ source: second.id })).isError, true);
  assert.equal(hits.length, pageHits);
  const pageOne = (await readPage()).structuredContent;
  assert.deepEqual(
    [
      pageOne.state,
      pageOne.kind,
      pageOne.totalMatches,
      pageOne.rows.length,
      pageOne.nextPage,
    ],
    ["observed", "sonarr", 512, 20, 2],
  );
  assert.equal(pageOne.rows[0].files, "none");
  const last = (await readPage({ page: 26 })).structuredContent;
  assert.equal(last.rows.length, 12);
  assert.equal(last.nextPage, null);
  const foundPage = (await readPage({ title: "SERIE FICTIVE 512" }))
    .structuredContent;
  assert.deepEqual(foundPage.rows, [
    {
      title: "Série fictive 512",
      year: media[0].year,
      monitored: media[0].monitored,
      files: "reported",
    },
  ]);
  assert.equal(foundPage.totalMatches, 1);
  assert.equal(hits.length, pageHits + 6);
  onCatalogue = () => ungrant(draft.id);
  assert.equal((await readPage()).isError, true);
  assert.equal(hits.length, pageHits + 8);
  onCatalogue = undefined;
  grant(draft.id);
  rows = media;
  // The number assertions below belong to the unchanged legacy recipe.
  hits.length = pageHits;

  onCatalogue = () => ungrant(draft.id);
  assert.equal(
    (await readMcp()).isError,
    true,
    "mid-read privilege withdrawal discards rows",
  );
  onCatalogue = undefined;
  assert.equal(hits.length, 9);
  assert.equal((await readMcp()).isError, true);
  assert.equal(
    hits.length,
    9,
    "no network after the SQLite right was withdrawn",
  );
  grant(draft.id);

  const secondMcp = await connectClient([second.id]);
  const readSecond = (source = second.id) =>
    secondMcp.callTool({ name, arguments: { source } });
  assert.equal((await readSecond(draft.id)).isError, true);
  assert.equal(hits.length, 9);
  const radarrRead = {
    state: "available",
    version: "7.0.3.10918",
    kind: "radarr",
    library: { movies: [film] },
  };
  assert.deepEqual((await readSecond()).structuredContent, radarrRead);
  assert.deepEqual(hits.slice(9), [
    "/other/api/v3/system/status",
    "/other/api/v3/movie",
  ]);

  const grantsPath = "/api/v1/demo/mcp/oauth-grants";
  const listed = await browserJson(grantsPath);
  assert.equal(listed.status, 200);
  const { csrf, grants } = await listed.json();
  assert.equal(grants.length, 2);
  const selected = grants.find(
    ({ sources }) => sources.length === 1 && sources[0] === draft.id,
  );
  assert.ok(selected);
  const revoked = await browserJson(grantsPath, { id: selected.id }, csrf);
  assert.equal(revoked.status, 204);
  await assert.rejects(readMcp(), /401|unauthorized|invalid token/iu);
  assert.equal(hits.length, 11);
  assert.deepEqual((await readSecond()).structuredContent, radarrRead);
  assert.equal(hits.length, 13);
  const review = await connectClient([draft.id]);
  const call = (client, name, input) =>
    client.callTool({ name, arguments: input });
  const reviewPath = api + "/private-addition";
  const readReview = async (operation, input, expected = 200) => {
    const response = await browserJson(
      reviewPath,
      { kind: operation, input },
      details.csrf,
    );
    assert.equal(response.status, expected);
    if (expected !== 200) return null;
    return response.json();
  };
  const privateSource = { source: draft.id, kind: "sonarr" };
  const privateFilm = { source: second.id, kind: "radarr" };
  const seriesOptions = await call(review, optionsTool, privateSource);
  const filmOptions = await call(secondMcp, optionsTool, privateFilm);
  const webSeriesOptions = await readReview("references", privateSource);
  const webFilmOptions = await readReview("references", privateFilm);
  assert.deepEqual(
    seriesOptions.structuredContent.profiles,
    webSeriesOptions.profiles,
  );
  assert.deepEqual(
    filmOptions.structuredContent.folders,
    webFilmOptions.folders,
  );
  assert.equal(
    seriesOptions.structuredContent.candidates[0].title,
    seriesOptions.structuredContent.candidates[1].title,
  );
  assert.notEqual(
    seriesOptions.structuredContent.candidates[0].year,
    seriesOptions.structuredContent.candidates[1].year,
  );
  assert.equal((await call(review, optionsTool, privateFilm)).isError, true);
  assert.deepEqual(webSeriesOptions.profiles.rows, [
    { id: 5, name: sonarrProfile },
  ]);
  assert.deepEqual(webFilmOptions.profiles.rows, [
    { id: 5, name: radarrProfile },
  ]);

  const seriesChoice = {
    ...privateSource,
    profile: webSeriesOptions.profiles.rows[0],
    folder: webSeriesOptions.folders.rows[0],
    candidate: { service: "tvdb", id: 402 },
    intent: {
      kind: "sonarr",
      mode: "monitor-only",
      seasons: { mode: "exact", numbers: [1, 5] },
      futureSeasons: false,
    },
  };
  const filmChoice = {
    ...privateFilm,
    profile: webFilmOptions.profiles.rows[0],
    folder: webFilmOptions.folders.rows[0],
    candidate: { service: "tmdb", id: 401 },
    intent: { kind: "radarr", mode: "monitor-only" },
  };
  const registration = async (choice, client) => {
    const webResult = await readReview("addition", choice);
    assert.deepEqual(
      (await call(client, previewTool, choice)).structuredContent,
      webResult,
    );
    assert.equal(webResult.mode, "preview-only");
    return webResult;
  };
  const filmPreview = await registration(filmChoice, secondMcp);
  // Missing TMDb identity cannot prove this film is not already present.
  assert.equal(filmPreview.registration.state, "indeterminate");
  rows = [{ ...media[0], tvdbId: 401 }];
  const seasonPreview = await registration(seriesChoice, review);
  assert.equal(seasonPreview.registration.state, "not-observed");
  assert.equal(seasonPreview.candidate.year, 2026);
  assert.deepEqual(seasonPreview.intent.numbers, [1, 5]);
  const confirmed = {
    requestId: randomUUID(),
    confirmed: true,
    choice: seriesChoice,
    observed: seasonPreview,
  };
  const rehearseWeb = (input = confirmed, code = 200) =>
    readReview("simulate", input, code);
  const rehearseMcp = (input = confirmed) => call(review, simulateTool, input);
  const beforeRehearsal = hits.length;
  await rehearseWeb({ ...confirmed, confirmed: false }, 400);
  assert.equal(
    (await rehearseMcp({ ...confirmed, confirmed: false })).isError,
    true,
  );
  assert.equal(hits.length, beforeRehearsal);
  const [webRehearsal, mcpRehearsalResult] = [
    await rehearseWeb(),
    await rehearseMcp(),
  ];
  const mcpRehearsal = mcpRehearsalResult.structuredContent;
  for (const result of [webRehearsal, mcpRehearsal]) {
    assert.equal(result.mode, "simulation-only");
    assert.equal(result.state, "simulated");
    assert.equal(result.repeated, false);
    assert.ok(result.receipt);
  }
  assert.notEqual(webRehearsal.receipt, mcpRehearsal.receipt);
  assert.deepEqual(await rehearseWeb(), { ...webRehearsal, repeated: true });
  assert.deepEqual((await rehearseMcp()).structuredContent, {
    ...mcpRehearsal,
    repeated: true,
  });

  const existing = await registration(
    { ...seriesChoice, candidate: { service: "tvdb", id: 401 } },
    review,
  );
  assert.deepEqual(existing.registration, { state: "existing", nativeId: 83 });
  assert.equal(existing.intent.state, "existing-unchanged");
  rows.push({ ...media[0], id: 85, tvdbId: 401 });
  const conflict = await registration(
    { ...seriesChoice, candidate: { service: "tvdb", id: 401 } },
    review,
  );
  assert.equal(conflict.registration.state, "conflicting");
  sonarrProfile = "Profil modifié";
  const stale = await registration(seriesChoice, review);
  assert.equal(stale.destination.profile.state, "changed");
  assert.equal(stale.intent.state, "destination-unconfirmed");
  assert.deepEqual(await rehearseWeb(), {
    state: "changed",
    mode: "simulation-only",
  });
  assert.deepEqual((await rehearseMcp()).structuredContent, {
    state: "changed",
    mode: "simulation-only",
  });
  assert.equal(
    (
      await readReview("destination", {
        ...privateSource,
        profile: seriesChoice.profile,
        folder: seriesChoice.folder,
      })
    ).profile.state,
    "changed",
  );
  const atRead = hits.length;
  onCatalogue = () => ungrant(draft.id);
  const lost = await call(review, previewTool, seriesChoice);
  assert.equal(lost.isError, true);
  assert.ok(!JSON.stringify(lost).includes("Profil modifié"));
  onCatalogue = undefined;
  assert.equal(hits.length, atRead + 3);
  assert.equal((await call(review, previewTool, seriesChoice)).isError, true);
  assert.equal((await rehearseMcp()).isError, true);
  assert.equal(hits.length, atRead + 3);
  grant(draft.id);
  rows = [
    {
      ...media[0],
      title: "Épreuve de recette",
      tvdbId: 401,
      year: 2024,
      seasons: [{ seasonNumber: 2 }],
    },
    {
      ...media[0],
      title: "Épreuve de recette",
      id: 84,
      tvdbId: 402,
      year: 2026,
      seasons: [{ seasonNumber: 3 }, { seasonNumber: 0 }],
    },
  ];
  movies = [{ ...film, tmdbId: 71, title: "L’Épreuve du film" }];
  const filmQuery = { ...privateFilm, title: "epreuve", year: 2026 };
  const filmWebResult = await readReview("catalogueSearch", filmQuery);
  assert.deepEqual(
    (await call(secondMcp, lookupTool, filmQuery)).structuredContent,
    filmWebResult,
  );
  assert.deepEqual(
    filmWebResult.rows.map(({ provider, canonicalId, seasons }) => ({
      provider,
      canonicalId,
      seasons,
    })),
    [{ provider: "tmdb", canonicalId: 71, seasons: null }],
  );
  assert.equal((await call(review, lookupTool, filmQuery)).isError, true);
  const titleQuery = { ...privateSource, title: "epreuve" };
  const lookupWeb = await readReview("catalogueSearch", titleQuery);
  assert.deepEqual(
    (await call(review, lookupTool, titleQuery)).structuredContent,
    lookupWeb,
  );
  assert.deepEqual(
    lookupWeb.rows.map((row) => [row.nativeId, row.canonicalId, row.year]),
    [
      [84, 402, 2026],
      [83, 401, 2024],
    ],
  );
  for (const [client, input, expected] of [
    [review, { ...titleQuery, title: "tvdb:401" }, lookupWeb.rows[1]],
    [secondMcp, { ...filmQuery, title: "tmdb:71" }, filmWebResult.rows[0]],
  ]) {
    const exactWeb = await readReview("catalogueSearch", input);
    assert.deepEqual(exactWeb.rows, [expected]);
    assert.deepEqual(
      (await call(client, lookupTool, input)).structuredContent,
      exactWeb,
    );
  }
  const exactFilm = { ...filmQuery, title: "tmdb:71" };
  const beforeDeniedIdentity = hits.length;
  assert.equal((await call(review, lookupTool, exactFilm)).isError, true);
  assert.equal(
    (await call(review, lookupTool, { ...titleQuery, title: "tmdb:401" }))
      .isError,
    true,
  );
  assert.equal(hits.length, beforeDeniedIdentity);
  const empty = await readReview("catalogueSearch", {
    ...titleQuery,
    title: "absent",
  });
  assert.equal(empty.state, "observed");
  assert.deepEqual(empty.rows, []);
  vendorUnavailable = true;
  assert.deepEqual(
    (await call(review, lookupTool, titleQuery)).structuredContent,
    { state: "unavailable", ...privateSource },
  );
  vendorUnavailable = false;
  const target = {
    ...privateSource,
    profile: { id: 5, name: sonarrProfile },
    folder: seriesChoice.folder,
    selected: lookupWeb.rows[0],
  };
  const existingCopy = await readReview("cataloguePreview", target);
  assert.deepEqual(
    (await call(review, selectionTool, target)).structuredContent,
    existingCopy,
  );
  assert.equal(existingCopy.mode, "read-only");
  assert.deepEqual(existingCopy.copy.seasons, [0, 3]);
  rows[1] = { ...rows[1], year: 2027 };
  assert.deepEqual(
    (await call(review, selectionTool, target)).structuredContent,
    { state: "changed", ...privateSource },
  );
  const beforeRevocation = hits.length;
  onCatalogue = () => ungrant(draft.id);
  assert.equal((await call(review, lookupTool, titleQuery)).isError, true);
  onCatalogue = undefined;
  assert.equal((await call(review, selectionTool, target)).isError, true);
  assert.equal(hits.length, beforeRevocation + 1);
  grant(draft.id);
  const discoveryInput = { ...privateSource, title: "balises" };
  const noArrLookup = hits.length;
  const discovered = await readReview("titleSearch", discoveryInput);
  const mcpSearch = async (client, input) =>
    (await call(client, discoveryTool, input)).structuredContent;
  seriesLookupStatus = 503;
  const unavailableSearch = { ...privateSource, state: "unavailable" };
  assert.deepEqual(
    await readReview("titleSearch", discoveryInput),
    unavailableSearch,
  );
  assert.deepEqual(await mcpSearch(review, discoveryInput), unavailableSearch);
  assert.equal(
    (await mcpSearch(secondMcp, { ...privateFilm, title: "balises" })).state,
    "observed",
  );
  seriesLookupStatus = 200;
  const previousMetadata = fixtureMetadata;
  fixtureMetadata = [];
  const emptyTestSearch = await readReview("titleSearch", discoveryInput);
  const emptyMcp = await mcpSearch(review, discoveryInput);
  assert.equal(emptyTestSearch.state, "observed");
  assert.deepEqual(emptyTestSearch.candidates, []);
  assert.deepEqual(
    { ...emptyMcp, searchId: emptyTestSearch.searchId },
    emptyTestSearch,
  );
  fixtureMetadata = previousMetadata;
  const discoveredMcp = await mcpSearch(review, discoveryInput);
  assert.deepEqual(
    { ...discoveredMcp, searchId: discovered.searchId },
    discovered,
  );
  assert.notEqual(discoveredMcp.searchId, discovered.searchId);
  const firstPage = await readReview("titleSearch", {
    ...discoveryInput,
    pageSize: 1,
  });
  assert.equal(firstPage.pages, 2);
  assert.deepEqual(
    firstPage.candidates.map((c) => c.id),
    [912],
  );
  const firstDetails = {
    ...privateSource,
    query: { title: "balises" },
    searchId: firstPage.searchId,
    selected: discovered.candidates[0],
  };
  assert.deepEqual(
    await readReview("titleDetail", {
      ...firstDetails,
      selected: discovered.candidates[1],
    }),
    { ...privateSource, state: "expired" },
  );
  const seriesDetail = await readReview("titleDetail", firstDetails);
  assert.deepEqual(seriesDetail, {
    ...privateSource,
    state: "selected",
    mode: "fixture-only",
    candidate: firstDetails.selected,
    details: {
      synopsis: "Synopsis de test.",
      genres: ["Drama"],
      status: "continuing",
      runtimeMinutes: 42,
    },
  });
  assert.deepEqual(
    (await call(review, detailTool, firstDetails)).structuredContent,
    { ...privateSource, state: "expired" },
  );
  assert.deepEqual(
    (
      await call(review, detailTool, {
        ...firstDetails,
        searchId: discoveredMcp.searchId,
      })
    ).structuredContent,
    seriesDetail,
  );
  assert.equal((await call(secondMcp, detailTool, firstDetails)).isError, true);
  onFixtureLookup = () => ungrant(draft.id);
  assert.equal(
    (
      await call(review, detailTool, {
        ...firstDetails,
        searchId: discoveredMcp.searchId,
      })
    ).isError,
    true,
  );
  onFixtureLookup = undefined;
  grant(draft.id);
  assert.equal(hits.length, noArrLookup);
  const secondPage = await readReview("titlePage", {
    ...privateSource,
    searchId: firstPage.searchId,
    page: 2,
  });
  assert.deepEqual(
    secondPage.candidates.map((c) => c.id),
    [911],
  );
  assert.deepEqual(
    (
      await call(review, pageTool, {
        ...privateSource,
        searchId: firstPage.searchId,
        page: 1,
      })
    ).structuredContent,
    { ...privateSource, state: "expired" },
  );
  const firstMcpPage = await mcpSearch(review, {
    ...discoveryInput,
    pageSize: 1,
  });
  const beforeNextPage = lookupCount;
  const secondMcpPage = (
    await call(review, pageTool, {
      ...privateSource,
      searchId: firstMcpPage.searchId,
      page: 2,
    })
  ).structuredContent;
  assert.deepEqual(
    { ...secondMcpPage, searchId: secondPage.searchId },
    secondPage,
  );
  assert.equal(lookupCount, beforeNextPage);
  const exact = await mcpSearch(review, {
    ...privateSource,
    title: "tvdb:911",
  });
  assert.deepEqual(
    exact.candidates.map((c) => c.id),
    [911],
  );
  assert.equal(hits.length, noArrLookup);
  assert.deepEqual(
    discovered.candidates.map((candidate) => [candidate.id, candidate.year]),
    [
      [912, 2026],
      [911, 2020],
    ],
  );
  const foundFilm = await readReview("titleSearch", {
    ...privateFilm,
    title: "balises",
  });
  assert.equal(foundFilm.candidates[0].service, "tmdb");
  const foundFilmMcp = await mcpSearch(secondMcp, {
    ...privateFilm,
    title: "balises",
  });
  const movieDetails = {
    ...privateFilm,
    query: { title: "balises" },
    selected: foundFilm.candidates[0],
  };
  const renderedMovie = await readReview("titleDetail", {
    ...movieDetails,
    searchId: foundFilm.searchId,
  });
  assert.deepEqual(renderedMovie.details, {
    synopsis: null,
    genres: null,
    status: null,
    runtimeMinutes: null,
  });
  assert.deepEqual(
    (
      await call(secondMcp, detailTool, {
        ...movieDetails,
        searchId: foundFilmMcp.searchId,
      })
    ).structuredContent,
    renderedMovie,
  );
  assert.equal(hits.length, noArrLookup);
  const count = lookupCount;
  assert.equal(
    (await call(review, discoveryTool, { ...privateFilm, title: "balises" }))
      .isError,
    true,
  );
  assert.equal(lookupCount, count);
  const titleSelection = {
    ...target,
    query: { title: "balises" },
    searchId: discovered.searchId,
    selected: discovered.candidates[0],
    intent: {
      kind: "sonarr",
      mode: "manual-later",
      seasons: { mode: "all", includeSpecials: false },
      futureSeasons: false,
    },
  };
  const prepared = await readReview("titlePreview", titleSelection);
  assert.deepEqual(
    (
      await call(review, discoveryPreviewTool, {
        ...titleSelection,
        searchId: discoveredMcp.searchId,
      })
    ).structuredContent,
    prepared,
  );
  assert.equal(prepared.mode, "preview-only");
  assert.equal(prepared.registration.state, "not-observed");
  assert.deepEqual(prepared.intent.numbers, [3]);
  const mixedClient = await connectClient([draft.id, second.id]);
  const beforePagedMovies = movies;
  const beforePagedHits = hits.length;
  movies = Array.from({ length: 25 }, (_, index) => ({
    ...film,
    id: index + 1,
    title: "Film fictif " + String(index + 1).padStart(2, "0"),
    hasFile: index === 24,
  }));
  const radarrPage = (
    await readPage({ source: second.id, page: 2 }, mixedClient)
  ).structuredContent;
  assert.equal(radarrPage.kind, "radarr");
  assert.equal(radarrPage.totalMatches, 25);
  assert.equal(radarrPage.rows.length, 5);
  assert.deepEqual(radarrPage.rows.at(-1), {
    title: "Film fictif 25",
    year: film.year,
    monitored: film.monitored,
    files: "reported",
  });
  assert.equal(radarrPage.nextPage, null);
  assert.equal(hits.length, beforePagedHits + 2);
  movies = beforePagedMovies;
  hits.length = beforePagedHits;

  const discoveredMovie = {
    ...privateFilm,
    searchId: foundFilm.searchId,
    profile: filmChoice.profile,
    folder: filmChoice.folder,
    intent: filmChoice.intent,
    query: { title: "balises" },
    selected: foundFilm.candidates[0],
  };
  const duplicateSeries = {
    ...titleSelection,
    selected: discovered.candidates[1],
  };
  const batchInput = {
    items: [titleSelection, discoveredMovie, duplicateSeries, duplicateSeries],
  };
  const mixedSeries = await mcpSearch(mixedClient, discoveryInput);
  const mixedMovie = await mcpSearch(mixedClient, {
    ...privateFilm,
    title: "balises",
  });
  const boundBatch = {
    items: batchInput.items.map((row) => ({
      ...row,
      searchId:
        row.kind === "sonarr" ? mixedSeries.searchId : mixedMovie.searchId,
    })),
  };
  const grouped = await readReview("titleBatch", batchInput);
  assert.deepEqual(
    grouped.items.map((row) => row.state),
    ["preview", "preview", "duplicate", "duplicate"],
  );
  assert.deepEqual(
    (await call(mixedClient, titleBatchTool, boundBatch)).structuredContent,
    grouped,
  );
  assert.equal(grouped.items[0].report.candidate.id, 912);
  assert.equal(grouped.items[1].report.candidate.id, 913);
  assert.equal(
    grouped.items[1].report.destination.folder.value.path,
    filmChoice.folder.path,
  );
  assert.deepEqual(
    (await call(review, titleBatchTool, batchInput)).structuredContent.items[1],
    { ordinal: 2, state: "not-visible" },
  );
  const rehearsal = {
    requestId: "15109fc1-0dd8-4451-b5af-6a83633d520e",
    confirmed: true,
    choice: batchInput,
    observed: grouped,
  };
  const rehearsalWeb = await readReview("rehearseTitleBatch", rehearsal);
  assert.equal(rehearsalWeb.mode, "simulation-only");
  assert.deepEqual(
    rehearsalWeb.items.map(({ state }) => state),
    ["simulated", "simulated", "duplicate", "duplicate"],
  );
  assert.deepEqual(await readReview("rehearseTitleBatch", rehearsal), {
    ...rehearsalWeb,
    repeated: true,
  });
  const boundRehearsal = { ...rehearsal, choice: boundBatch };
  const rehearsalMcp = (
    await call(mixedClient, rehearseTitleBatchTool, boundRehearsal)
  ).structuredContent;
  assert.equal(rehearsalMcp.state, "simulated");
  assert.notEqual(rehearsalMcp.receipt, rehearsalWeb.receipt);
  assert.deepEqual(
    (await call(mixedClient, rehearseTitleBatchTool, boundRehearsal))
      .structuredContent,
    { ...rehearsalMcp, repeated: true },
  );
  onFixtureLookup = (kind) => {
    if (kind === "radarr") ungrant(draft.id);
  };
  const afterRevocation = await call(mixedClient, titleBatchTool, boundBatch);
  assert.deepEqual(afterRevocation.structuredContent.items[0], {
    ordinal: 1,
    state: "not-visible",
  });
  assert.equal(afterRevocation.structuredContent.items[1].state, "preview");
  assert.ok(!JSON.stringify(afterRevocation).includes("TVDB"));
  const afterRehearsalRevocation = (
    await call(mixedClient, rehearseTitleBatchTool, boundRehearsal)
  ).structuredContent;
  assert.equal(afterRehearsalRevocation.state, "changed");
  assert.deepEqual(afterRehearsalRevocation.items[0], {
    ordinal: 1,
    state: "not-visible",
  });
  assert.equal("receipt" in afterRehearsalRevocation, false);
  onFixtureLookup = undefined;
  grant(draft.id);
  fixtureMetadata[1] = { ...fixtureMetadata[1], seasons: [] };
  assert.deepEqual(await readReview("titlePreview", titleSelection), {
    ...privateSource,
    state: "changed",
  });
  assert.deepEqual(
    (
      await readReview("titleBatch", {
        items: [titleSelection, discoveredMovie],
      })
    ).items.map((row) => row.state),
    ["changed", "preview"],
  );
  fixtureMetadata = null;
  assert.deepEqual(await readReview("titleSearch", discoveryInput), {
    ...privateSource,
    state: "unavailable",
  });
  assert.deepEqual(
    (
      await call(mixedClient, titleBatchTool, {
        items: boundBatch.items.slice(0, 2),
      })
    ).structuredContent.items.map((row) => row.state),
    ["unavailable", "preview"],
  );
  fixtureMetadata = [];
  assert.deepEqual(
    (await readReview("titleSearch", discoveryInput)).candidates,
    [],
  );
  const lookupBeforeRevocation = lookupCount;
  ungrant(draft.id);
  assert.equal(
    (await call(review, discoveryTool, discoveryInput)).isError,
    true,
  );
  assert.equal(lookupCount, lookupBeforeRevocation);
  grant(draft.id);
  fixtureMetadata = [
    {
      title: "Les Balises",
      tvdbId: 912,
      year: 2026,
      seasons: [{ seasonNumber: 0 }, { seasonNumber: 3 }],
    },
  ];
  rows = [{ ...media[0], tvdbId: 912, statistics: { episodeFileCount: 2 } }];
  thirdReply = [];
  movies = [{ ...film, tmdbId: 913, hasFile: false }];
  includeThird = true;
  grant(third.id);
  const comparisonClient = await connectClient([draft.id, third.id]);
  const webTitle = await readReview("titleSearch", discoveryInput);
  const mcpTitle = await mcpSearch(comparisonClient, discoveryInput);
  const reducedClientTitle = await mcpSearch(review, discoveryInput);
  const presence = {
    ...privateSource,
    query: { title: "balises" },
    searchId: webTitle.searchId,
    selected: webTitle.candidates[0],
    targets: [third.id, draft.id],
  };
  const expected = {
    ...privateSource,
    state: "compared",
    mode: "fixture-only",
    items: [
      { source: third.id, presence: { state: "not-observed" } },
      {
        source: draft.id,
        presence: { state: "existing", nativeId: 83, fileObserved: true },
      },
    ],
  };
  const knownHits = hits.length;
  assert.deepEqual(await readReview("titlePresence", presence), expected);
  assert.deepEqual(hits.slice(knownHits), [
    "/third/api/v3/series",
    "/fixture/api/v3/series",
  ]);
  const mcpPresence = { ...presence, searchId: mcpTitle.searchId };
  assert.deepEqual(
    (await call(comparisonClient, presenceTool, mcpPresence)).structuredContent,
    expected,
  );
  const beforeReduced = hits.length;
  assert.deepEqual(
    (
      await call(review, presenceTool, {
        ...presence,
        searchId: reducedClientTitle.searchId,
      })
    ).structuredContent,
    { ...expected, items: [expected.items[1]] },
  );
  assert.deepEqual(hits.slice(beforeReduced), ["/fixture/api/v3/series"]);
  onCatalogue = () => ungrant(third.id);
  assert.deepEqual(
    (await call(comparisonClient, presenceTool, mcpPresence)).structuredContent,
    { ...expected, items: [expected.items[1]] },
  );
  onCatalogue = undefined;
  grant(third.id);
  thirdReply = [{ id: 76 }];
  assert.deepEqual((await readReview("titlePresence", presence)).items[0], {
    source: third.id,
    presence: { state: "indeterminate" },
  });
  vendorUnavailable = true;
  assert.deepEqual((await readReview("titlePresence", presence)).items[1], {
    source: draft.id,
    presence: { state: "unavailable" },
  });
  vendorUnavailable = false;
  const beforeInvalid = hits.length;
  assert.deepEqual(
    await readReview("titlePresence", {
      ...presence,
      selected: { ...presence.selected, id: 911 },
    }),
    { ...privateSource, state: "expired" },
  );
  assert.equal(hits.length, beforeInvalid);
  const movieForPresence = await mcpSearch(secondMcp, {
    ...privateFilm,
    title: "balises",
  });
  const deniedKind = await call(secondMcp, presenceTool, {
    ...privateFilm,
    selected: movieForPresence.candidates[0],
    searchId: movieForPresence.searchId,
    query: { title: "balises" },
    targets: [second.id, third.id],
  });
  assert.deepEqual(deniedKind.structuredContent.items, [
    {
      source: second.id,
      presence: { state: "existing", nativeId: 83, fileObserved: false },
    },
  ]);
  assert.deepEqual(hits.slice(beforeInvalid), ["/other/api/v3/movie"]);
  thirdReply = [];
  const destination = {
    ...privateSource,
    query: presence.query,
    selected: presence.selected,
    searchId: presence.searchId,
    target: third.id,
    intent: {
      kind: "sonarr",
      mode: "manual-later",
      seasons: { mode: "exact", numbers: [0, 3] },
      futureSeasons: false,
    },
  };
  const mcpDestination = { ...destination, searchId: mcpTitle.searchId };
  const starting = hits.length;
  const reference = await readReview("titleDestination", destination);
  const proofMcp = (
    await call(comparisonClient, destinationTool, mcpDestination)
  ).structuredContent;
  assert.equal(reference.state, "references");
  assert.notEqual(proofMcp.proof, reference.proof);
  assert.deepEqual({ ...proofMcp, proof: reference.proof }, reference);
  assert.deepEqual(hits.slice(starting), [
    "/third/api/v3/series",
    "/third/api/v3/qualityprofile",
    "/third/api/v3/rootfolder",
    "/third/api/v3/series",
    "/third/api/v3/qualityprofile",
    "/third/api/v3/rootfolder",
  ]);
  assert.equal(reference.references.profiles.rows[0].name, "Profil tiers");
  assert.equal(reference.references.folders.rows[0].path, "/test-third-series");
  const explicit = {
    proof: reference.proof,
    profile: reference.references.profiles.rows[0],
    folder: reference.references.folders.rows[0],
  };
  const webReady = await readReview("titleDestination", {
    ...destination,
    choice: explicit,
  });
  assert.equal(webReady.destination.state, "confirmed");
  assert.equal(webReady.intent.state, "described");
  assert.deepEqual(webReady.intent.numbers, [0, 3]);
  assert.deepEqual(
    (
      await call(comparisonClient, destinationTool, {
        ...mcpDestination,
        choice: { ...explicit, proof: proofMcp.proof },
      })
    ).structuredContent,
    webReady,
  );
  const boundDestination = await readReview("titleDestination", {
    ...destination,
    choice: explicit,
    prepareBatch: true,
  });
  assert.equal(boundDestination.state, "batch-choice");
  const alternateSeries = boundDestination.selection;
  assert.equal(alternateSeries.source, third.id);
  assert.notEqual(alternateSeries.searchId, destination.searchId);
  assert.deepEqual(alternateSeries.profile, explicit.profile);
  assert.deepEqual(alternateSeries.folder, explicit.folder);
  const targetBatch = await readReview("titleBatch", {
    items: [alternateSeries],
  });
  assert.equal(targetBatch.items[0].state, "preview");
  assert.deepEqual(targetBatch.items[0].report.intent.numbers, [0, 3]);
  const mcpBound = (
    await call(comparisonClient, destinationTool, {
      ...mcpDestination,
      choice: { ...explicit, proof: proofMcp.proof },
      prepareBatch: true,
    })
  ).structuredContent;
  assert.equal(mcpBound.state, "batch-choice");
  assert.notEqual(mcpBound.selection.searchId, alternateSeries.searchId);
  assert.deepEqual(
    { ...mcpBound.selection, searchId: alternateSeries.searchId },
    alternateSeries,
  );
  assert.equal(
    (await readReview("titleBatch", { items: [mcpBound.selection] })).items[0]
      .state,
    "expired",
  );
  const noSourceRead = hits.length;
  const changedIntent = {
    ...destination,
    intent: { ...destination.intent, seasons: { mode: "exact", numbers: [3] } },
  };
  assert.deepEqual(
    await readReview("titleDestination", {
      ...changedIntent,
      choice: explicit,
    }),
    { ...privateSource, state: "target-changed" },
  );
  assert.deepEqual(
    (
      await call(comparisonClient, destinationTool, {
        ...mcpDestination,
        choice: explicit,
      })
    ).structuredContent,
    { ...privateSource, state: "target-changed" },
  );
  assert.equal(
    (
      await call(review, destinationTool, {
        ...destination,
        searchId: reducedClientTitle.searchId,
      })
    ).isError,
    true,
  );
  assert.equal(hits.length, noSourceRead);
  thirdProfile = "Tiers renommé";
  const updated = await readReview("titleDestination", {
    ...destination,
    choice: explicit,
  });
  assert.deepEqual(
    await readReview("titleDestination", {
      ...destination,
      choice: explicit,
      prepareBatch: true,
    }),
    { ...privateSource, state: "target-changed" },
  );
  assert.equal(updated.destination.profile.state, "changed");
  assert.equal(updated.destination.folder.state, "confirmed");
  assert.deepEqual(updated.intent, {
    kind: "sonarr",
    state: "destination-unconfirmed",
  });
  thirdReply = [{ id: 76, tvdbId: 912 }];
  const beforeDuplicate = hits.length;
  const blocked = await readReview("titleDestination", {
    ...destination,
    choice: explicit,
  });
  assert.deepEqual(blocked.registration, { state: "existing", nativeId: 76 });
  assert.equal("references" in blocked, false);
  assert.deepEqual(hits.slice(beforeDuplicate), ["/third/api/v3/series"]);
  thirdReply = [];
  onThirdCatalogue = () => ungrant(third.id);
  const beforeHidden = hits.length;
  assert.equal(
    (await call(comparisonClient, destinationTool, mcpDestination)).isError,
    true,
  );
  assert.deepEqual(hits.slice(beforeHidden), ["/third/api/v3/series"]);
  onThirdCatalogue = undefined;
  ungrant(third.id);
  const movieCollection = {
    ...movieDetails,
    searchId: foundFilm.searchId,
    target: second.id,
  };
  const mcpMovieCollection = {
    ...movieCollection,
    searchId: foundFilmMcp.searchId,
  };
  const beforeCollection = hits.length;
  const webCollection = await readReview("movieCollection", movieCollection);
  const sdkCollection = (
    await call(secondMcp, collectionTool, mcpMovieCollection)
  ).structuredContent;
  assert.equal(webCollection.state, "collection-observed");
  assert.notEqual(sdkCollection.revision, webCollection.revision);
  assert.deepEqual(
    { ...sdkCollection, revision: webCollection.revision },
    webCollection,
  );
  assert.equal(webCollection.collection.completeness, "partial");
  assert.deepEqual(
    webCollection.collection.members.map(
      ({ tmdbId, presence, availability }) => [
        tmdbId,
        presence.state,
        availability,
      ],
    ),
    [
      [913, "existing", "released"],
      [916, "not-observed", "released"],
      [917, "not-observed", "future"],
    ],
  );
  assert.deepEqual(hits.slice(beforeCollection), [
    "/other/api/v3/movie",
    "/other/api/v3/movie",
  ]);
  const selectedTitles = [916, 917];
  const previewCollection = await readReview("movieCollection", {
    ...movieCollection,
    selection: { revision: webCollection.revision, ids: selectedTitles },
  });
  assert.equal(previewCollection.state, "selection-preview");
  assert.deepEqual(
    previewCollection.selected.map(({ tmdbId, preparation }) => [
      tmdbId,
      preparation,
    ]),
    [
      [916, "eligible"],
      [917, "future"],
    ],
  );
  assert.deepEqual(
    (
      await call(secondMcp, collectionTool, {
        ...mcpMovieCollection,
        selection: { revision: sdkCollection.revision, ids: selectedTitles },
      })
    ).structuredContent,
    previewCollection,
  );
  const staleCollection = await call(secondMcp, collectionTool, {
    ...mcpMovieCollection,
    selection: { revision: webCollection.revision, ids: selectedTitles },
  });
  assert.equal(staleCollection.structuredContent.state, "selection-stale");
  const notAllowed = hits.length;
  assert.equal(
    (
      await call(secondMcp, collectionTool, {
        ...mcpMovieCollection,
        target: third.id,
      })
    ).isError,
    true,
  );
  assert.equal(hits.length, notAllowed);
  const webLot = {
    ...movieCollection,
    selection: { revision: webCollection.revision, ids: [916, 917, 913] },
  };
  const sdkLot = {
    ...mcpMovieCollection,
    selection: { revision: sdkCollection.revision, ids: [916, 917, 913] },
  };
  const collectionWeb = (preparation, expected) =>
    readReview("movieCollection", { ...webLot, preparation }, expected);
  const collectionSdk = async (preparation) =>
    call(secondMcp, collectionTool, { ...sdkLot, preparation });
  const expectedRequests = [
    "/other/api/v3/movie",
    "/other/api/v3/qualityprofile",
    "/other/api/v3/rootfolder",
  ];
  const beforeReferences = hits.length;
  const webRefs = await collectionWeb({ stage: "references" });
  const sdkRefs = (await collectionSdk({ stage: "references" }))
    .structuredContent;
  assert.equal(webRefs.state, "destination-references");
  assert.deepEqual(webRefs, sdkRefs);
  assert.deepEqual(hits.slice(beforeReferences), [
    ...expectedRequests,
    ...expectedRequests,
  ]);
  const values = {
    profile: webRefs.references.profiles.rows[0],
    folder: webRefs.references.folders.rows[0],
  };
  assert.deepEqual(values, {
    profile: { id: 5, name: "Profil de film" },
    folder: { id: 9, path: "/test-films" },
  });
  const webReview = await collectionWeb({ stage: "review", ...values });
  const sdkReview = (await collectionSdk({ stage: "review", ...values }))
    .structuredContent;
  assert.equal(webReview.state, "destination-review");
  assert.equal(webReview.destination.state, "confirmed");
  assert.notEqual(sdkReview.proof, webReview.proof);
  assert.deepEqual({ ...sdkReview, proof: webReview.proof }, webReview);
  assert.equal(
    (
      await collectionSdk({
        stage: "simulate",
        ...values,
        confirmed: false,
        proof: sdkReview.proof,
      })
    ).isError,
    true,
  );
  const simulate = {
    stage: "simulate",
    ...values,
    confirmed: true,
    proof: webReview.proof,
  };
  const beforeSimulation = hits.length;
  const webSimulated = await collectionWeb(simulate);
  assert.equal(webSimulated.state, "collection-simulated");
  assert.deepEqual(
    webSimulated.selected.map(({ tmdbId, preparation }) => [
      tmdbId,
      preparation,
    ]),
    [
      [916, "simulated"],
      [917, "future"],
      [913, "already-present"],
    ],
  );
  assert.equal(
    (await collectionSdk(simulate)).structuredContent.state,
    "review-stale",
  );
  assert.deepEqual(
    (await collectionSdk({ ...simulate, proof: sdkReview.proof }))
      .structuredContent,
    webSimulated,
  );
  assert.deepEqual(hits.slice(beforeSimulation), [
    ...expectedRequests,
    ...expectedRequests,
    ...expectedRequests,
  ]);
  radarrProfile = "Profil de film modifié";
  assert.equal((await collectionWeb(simulate)).state, "review-stale");
  radarrProfile = "Profil de film";
  const oldMovies = movies;
  movies = [...movies, { id: 101, tmdbId: 916 }];
  const beforeCollectionDuplicate = hits.length;
  assert.equal((await collectionWeb(simulate)).state, "selection-stale");
  assert.deepEqual(hits.slice(beforeCollectionDuplicate), [
    "/other/api/v3/movie",
  ]);
  movies = oldMovies;
  onRadarrReferences = () => ungrant(second.id);
  const beforeCollectionRevocation = hits.length;
  assert.equal(
    (await collectionSdk({ ...simulate, proof: sdkReview.proof })).isError,
    true,
  );
  assert.deepEqual(hits.slice(beforeCollectionRevocation), [
    "/other/api/v3/movie",
    "/other/api/v3/qualityprofile",
  ]);
  onRadarrReferences = undefined;
  grant(second.id);
  const recordInput = {
    ...webLot,
    preparation: { ...simulate, stage: "record" },
  };
  const initiallyStored = await readReview("movieCollection", movieCollection);
  assert.deepEqual(initiallyStored.rehearsal, []);
  assert.equal(
    (
      await call(secondMcp, collectionTool, {
        ...sdkLot,
        preparation: { ...recordInput.preparation, proof: sdkReview.proof },
      })
    ).isError,
    true,
    "OAuth read scope cannot record a rehearsal",
  );
  assert.equal(
    await readReview(
      "movieCollectionRecord",
      {
        ...recordInput,
        preparation: { ...recordInput.preparation, confirmed: false },
      },
      400,
    ),
    null,
  );
  const stored = await readReview("movieCollectionRecord", recordInput);
  assert.equal(stored.state, "collection-recorded");
  assert.deepEqual(stored.rehearsal, [
    {
      tmdbId: 916,
      title: "D’autres balises",
      year: null,
      collectionId: 925,
      profile: { id: 5, name: "Profil de film" },
      folder: { id: 9, path: "/test-films" },
    },
  ]);
  assert.deepEqual(
    (await readReview("seriesRehearsalRead", privateSource)).rows,
    [],
  );
  const firstObservation = fixtureMetadata[0];
  fixtureMetadata[0] = {
    ...firstObservation,
    seasons: [0, 1, 3, 5].map((seasonNumber) => ({ seasonNumber })),
  };
  const pageForRehearsal = await readReview("titleSearch", discoveryInput);
  assert.equal(pageForRehearsal.state, "observed");
  const selectedForRehearsal = {
    ...titleSelection,
    searchId: pageForRehearsal.searchId,
    selected: pageForRehearsal.candidates[0],
  };
  assert.equal(
    (
      await readReview("seriesRehearsal", {
        stage: "review",
        selection: selectedForRehearsal,
      })
    ).state,
    "series-not-ready",
    "a native duplicate cannot be recorded",
  );
  rows = [];
  const reviewAll = await readReview("seriesRehearsal", {
    stage: "review",
    selection: selectedForRehearsal,
  });
  assert.equal(reviewAll.state, "series-review");
  assert.deepEqual(reviewAll.row.seasons, [1, 3, 5]);
  const latest = {
    ...selectedForRehearsal,
    intent: {
      ...selectedForRehearsal.intent,
      seasons: { mode: "latest", count: 2, includeSpecials: false },
    },
  };
  const reviewLatest = await readReview("seriesRehearsal", {
    stage: "review",
    selection: latest,
  });
  assert.equal(reviewLatest.state, "series-review");
  assert.deepEqual(reviewLatest.row.seasons, [3, 5]);
  const exactForRehearsal = {
    ...selectedForRehearsal,
    intent: {
      ...selectedForRehearsal.intent,
      seasons: { mode: "exact", numbers: [5, 0] },
    },
  };
  const missing = {
    ...exactForRehearsal,
    intent: {
      ...exactForRehearsal.intent,
      seasons: { mode: "exact", numbers: [0, 2] },
    },
  };
  assert.equal(
    (
      await readReview("seriesRehearsal", {
        stage: "review",
        selection: missing,
      })
    ).state,
    "series-not-ready",
    "an unknown season blocks the exact selection instead of recording a subset",
  );
  const exactPreview = await readReview("titlePreview", exactForRehearsal);
  assert.deepEqual(exactPreview.intent.numbers, [0, 5]);
  const mcpPageForRehearsal = (
    await call(review, discoveryTool, discoveryInput)
  ).structuredContent;
  assert.equal(mcpPageForRehearsal.state, "observed");
  assert.deepEqual(
    (
      await call(review, discoveryPreviewTool, {
        ...exactForRehearsal,
        searchId: mcpPageForRehearsal.searchId,
        selected: mcpPageForRehearsal.candidates[0],
      })
    ).structuredContent,
    exactPreview,
  );
  const reviewExact = await readReview("seriesRehearsal", {
    stage: "review",
    selection: exactForRehearsal,
  });
  assert.equal(reviewExact.state, "series-review");
  assert.equal(reviewExact.row.selection, "exact");
  assert.deepEqual(reviewExact.row.seasons, [0, 5]);
  const confirmSeries = {
    stage: "record",
    selection: exactForRehearsal,
    confirmed: true,
    proof: reviewExact.proof,
  };
  assert.equal(
    (
      await call(review, seriesRehearsalTool, {
        ...privateSource,
        ...confirmSeries,
      })
    ).isError,
    true,
  );
  assert.equal(
    (await call(secondMcp, seriesRehearsalTool, privateSource)).isError,
    true,
  );
  await readReview(
    "seriesRehearsal",
    { ...confirmSeries, confirmed: false },
    400,
  );
  assert.equal(
    (
      await readReview("seriesRehearsal", {
        ...confirmSeries,
        proof: reviewAll.proof,
      })
    ).state,
    "series-stale",
  );
  const previousProfile = sonarrProfile;
  sonarrProfile = "Profil changé pendant la confirmation";
  assert.equal(
    (await readReview("seriesRehearsal", confirmSeries)).state,
    "series-not-ready",
  );
  sonarrProfile = previousProfile;
  const wrongSourceSeries = {
    ...confirmSeries,
    selection: { ...confirmSeries.selection, source: second.id },
  };
  const batchSeries = {
    stage: "record",
    items: [confirmSeries, wrongSourceSeries],
  };
  const firstBatch = await readReview("seriesBatchRehearsal", batchSeries);
  assert.equal(firstBatch.mode, "series-batch-rehearsal");
  assert.equal(firstBatch.items[0].state, "outcome");
  assert.deepEqual(firstBatch.items[1], { ordinal: 2, state: "not-visible" });
  const storedSeries = firstBatch.items[0].report;
  assert.equal(storedSeries.state, "series-recorded");
  assert.deepEqual(storedSeries.row, reviewExact.row);
  assert.deepEqual(
    await readReview("seriesRehearsal", confirmSeries),
    storedSeries,
    "the identical approved command returns its original result",
  );
  fixtureMetadata[0].seasons.push({ seasonNumber: 7 });
  rehearsalDb.close();
  rehearsalDb = new DatabaseSync(rehearsalFile);
  catalogue = createSqliteFixtureRehearsalCatalogue(rehearsalDb);
  assert.deepEqual(
    await readReview("seriesRehearsal", confirmSeries),
    storedSeries,
    "the committed result survives reopening SQLite and newer native seasons",
  );
  assert.deepEqual(
    await readReview("seriesBatchRehearsal", batchSeries),
    {
      mode: "series-batch-rehearsal",
      items: [
        { ordinal: 1, state: "outcome", report: storedSeries },
        { ordinal: 2, state: "not-visible" },
      ],
    },
    "a stored result survives independently of an incompatible source",
  );
  assert.deepEqual(
    await readReview("seriesBatchRehearsal", {
      stage: "record",
      items: [confirmSeries, confirmSeries],
    }),
    {
      mode: "series-batch-rehearsal",
      items: [
        { ordinal: 1, state: "duplicate-choice" },
        { ordinal: 2, state: "duplicate-choice" },
      ],
    },
  );
  await readReview(
    "seriesBatchRehearsal",
    {
      stage: "record",
      items: [confirmSeries, { ...wrongSourceSeries, confirmed: false }],
    },
    400,
  );
  const seriesViaWeb = await readReview("seriesRehearsalRead", privateSource);
  assert.deepEqual(seriesViaWeb.rows, [storedSeries.row]);
  assert.deepEqual(
    (await call(review, seriesRehearsalTool, privateSource)).structuredContent,
    seriesViaWeb,
  );
  const newNativePage = await readReview("titleSearch", discoveryInput);
  const currentSeries = await readReview("titlePreview", {
    ...latest,
    searchId: newNativePage.searchId,
    selected: newNativePage.candidates[0],
  });
  assert.equal(
    (
      await readReview("seriesRehearsal", {
        stage: "review",
        selection: {
          ...latest,
          searchId: newNativePage.searchId,
          selected: newNativePage.candidates[0],
        },
      })
    ).state,
    "series-duplicate",
    "a new review is not treated as a replay of the approved command",
  );
  assert.equal(currentSeries.registration.state, "not-observed");
  assert.deepEqual(currentSeries.intent.numbers, [5, 7]);
  ungrant(draft.id);
  assert.equal(
    (await call(review, seriesRehearsalTool, privateSource)).isError,
    true,
  );
  assert.deepEqual(
    await readReview("seriesRehearsalRead", privateSource),
    seriesViaWeb,
    "revoking the MCP source grant does not revoke the independent Web administrator session",
  );
  grant(draft.id);
  const storedViaWeb = await readReview("movieCollection", movieCollection);
  const storedViaMcp = (
    await call(secondMcp, collectionTool, mcpMovieCollection)
  ).structuredContent;
  assert.deepEqual(storedViaWeb.rehearsal, stored.rehearsal);
  assert.deepEqual(storedViaMcp.rehearsal, stored.rehearsal);
  assert.equal(
    storedViaWeb.collection.members[1].presence.state,
    "not-observed",
  );
  const beforeCollectionReplay = hits.length;
  assert.deepEqual(
    await readReview("movieCollectionRecord", recordInput),
    stored,
    "the exact Web confirmation returns the recorded collection after reopening SQLite",
  );
  assert.equal(hits.length, beforeCollectionReplay);
  assert.equal(
    (
      await readReview("movieCollectionRecord", {
        ...recordInput,
        preparation: { ...recordInput.preparation, proof: "x".repeat(43) },
      })
    ).state,
    "review-stale",
    "an unrelated proof cannot recover a committed collection",
  );
  ungrant(second.id);
  assert.equal(
    (await call(secondMcp, collectionTool, mcpMovieCollection)).isError,
    true,
  );
  grant(second.id);
  assert.equal(
    (await readReview("movieCollection", movieCollection)).rehearsal.length,
    1,
  );
  const freshFilm = await readReview("titleSearch", {
    ...privateFilm,
    title: "balises",
  });
  const individualFilm = {
    ...movieDetails,
    searchId: freshFilm.searchId,
    selected: freshFilm.candidates[0],
    intent: { kind: "radarr", mode: "manual-later" },
    profile: { id: 5, name: "Profil de film" },
    folder: { id: 9, path: "/test-films" },
  };
  const filmReview = { stage: "review", selection: individualFilm };
  assert.equal(
    (await readReview("filmRehearsal", filmReview)).state,
    "film-not-ready",
  );
  const keepMovies = movies;
  movies = [];
  const checkedFilm = await readReview("filmRehearsal", filmReview);
  assert.equal(checkedFilm.state, "film-review");
  assert.equal(checkedFilm.row.tmdbId, 913);
  assert.equal(checkedFilm.row.collectionId, null);
  const confirmFilm = {
    stage: "record",
    confirmed: true,
    selection: individualFilm,
    proof: checkedFilm.proof,
  };
  const recordedFilm = await readReview("filmRehearsal", confirmFilm);
  assert.equal(recordedFilm.state, "film-recorded");
  assert.deepEqual(recordedFilm.row, checkedFilm.row);
  rehearsalDb.close();
  rehearsalDb = new DatabaseSync(rehearsalFile);
  catalogue = createSqliteFixtureRehearsalCatalogue(rehearsalDb);
  const beforeFilmReplay = hits.length;
  assert.deepEqual(
    await readReview("filmRehearsal", confirmFilm),
    recordedFilm,
  );
  assert.equal(hits.length, beforeFilmReplay);
  const filmsOnly = await readReview("filmRehearsal", {
    stage: "read",
    source: privateFilm,
  });
  assert.deepEqual(filmsOnly.rows, [recordedFilm.row]);
  assert.equal(
    (await readReview("filmRehearsal", filmReview)).state,
    "film-duplicate",
  );
  movies = keepMovies;
  assert.ok(
    hitMethods.length > 0 && hitMethods.every((method) => method === "GET"),
  );
  const beforeChange = hits.length;

  const changed = await lease.changeArrDraftAddress(f.adminId, {
    draftId: draft.id,
    expectedBaseUrl: baseUrl,
    baseUrl: "https://another.fixture.invalid/",
  });
  assert.equal(changed, "changed");
  assert.deepEqual(await readWeb(), { state: "draft-changed" });
  await readReview("addition", seriesChoice, 404);
  await readReview("seriesRehearsalRead", privateSource, 404);
  assert.equal(
    (await call(review, seriesRehearsalTool, privateSource)).isError,
    true,
  );
  assert.equal((await call(review, previewTool, seriesChoice)).isError, true);
  assert.equal(hits.length, beforeChange);
  ungrant(draft.id);
  ungrant(second.id);
  f.withDb((db) => {
    assert.equal(
      db
        .prepare("SELECT is_enabled FROM arr_instances WHERE id=?")
        .get(draft.id).is_enabled,
      0,
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM arr_instance_grants").get().n,
      0,
    );
  });
});
