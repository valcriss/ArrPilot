import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { createPrivateArrDraftInspection } from "../dist/application/private-arr-draft-inspection.js";
import { resolveWebSession } from "../dist/application/resolve-web-session.js";
import { createLocalWebLoginRoutes } from "../dist/http/local-web-login-routes.js";
import { registerDemoLibrarySourcesReadTool } from "../dist/http/demo-series-mcp.js";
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

test("an encrypted draft remains disabled while the private Web and MCP fixture agree on its verified read", async (t) => {
  const { key, cert, ca } = await makeFixtureCertificate(identity);
  const hits = [];
  const onlyKey = "fictitious-e2e-approved-key";
  const media = [
    { id: 83, title: "Catalogue privé fictif", year: 2026, monitored: true },
  ];
  const vendor = createServer(
    { key, cert, minVersion: "TLSv1.2" },
    (req, res) => {
      hits.push(req.url);
      if (req.method !== "GET" || req.headers["x-api-key"] !== onlyKey) {
        res.writeHead(403).end();
        return;
      }
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(
          JSON.stringify(
            req.url === "/fixture/api/v3/system/status"
              ? { appName: "Sonarr", version: "4.0.20.3014" }
              : media,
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
  const f = await localPreviewFixture({ after: (work) => cleanup.push(work) });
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
  // Only this test admits an ephemeral loopback vendor. The file loader
  // intentionally rejects loopback, and normal runtime does not use this rule.
  const approval = {
    find: (id) =>
      id === draft.id
        ? {
            draftId: draft.id,
            baseUrl,
            address,
            keySha256: createHash("sha256").update(onlyKey).digest("hex"),
          }
        : null,
    admit: (id, url, pins) =>
      id === draft.id &&
      url === baseUrl &&
      pins.length === 1 &&
      pins[0] === address
        ? {
            hostname: identity,
            authority: identity + ":" + port,
            port,
            secure: true,
            basePath: "/fixture",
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
    drafts: {
      list: lease.listArrDrafts,
      create: (actor, input) => lease.createArrDraft(actor, input, vault),
    },
    inspectPrivateDraft: (...args) => inspect(...args),
  });
  const cookie = "arrpilot-dev-session=" + f.previous;
  const api = "/api/v1/demo/instance-drafts";
  const browser = await globalThis.fetch(origin + api, {
    headers: { Cookie: cookie },
  });
  const details = await browser.json();
  assert.equal(details.privateReadAvailable, true);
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
  const readMcp = async (token) => {
    // In-memory test SDK only; no MCP URL is served by the private CLI.
    const handler = createMcpHandler(
      () => {
        const mcp = new McpServer({
          name: "private-read-recipe",
          version: "0.0.0",
        });
        registerDemoLibrarySourcesReadTool(mcp, async () => {
          if (!token) return null;
          const auth = await resolveSession(token);
          if (!auth) return null;
          const result = await inspect(auth.userId, draft.id, {
            signal: globalThis.AbortSignal.timeout(6000),
            stillSignedIn: async () =>
              (await resolveSession(token))?.userId === auth.userId,
          });
          return result.state === "available"
            ? {
                sources: [
                  {
                    id: draft.id,
                    kind: result.kind,
                    status: "available",
                    library: result.library,
                  },
                ],
              }
            : null;
        });
        return mcp;
      },
      { maxRequestBodySize: 16 * 1024 },
    );
    try {
      const response = await handler.fetch(
        new globalThis.Request(origin + "/mcp", {
          method: "POST",
          headers: {
            Accept: "application/json, text/event-stream",
            "Content-Type": "application/json",
            "MCP-Protocol-Version": "2025-11-25",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: "list_demo_library_sources", arguments: {} },
          }),
        }),
      );
      assert.equal(response.status, 200);
      const text = await response.text();
      const json = response.headers
        .get("content-type")
        ?.startsWith("text/event-stream")
        ? text
            .split("\n")
            .find((line) => line.startsWith("data: "))
            ?.slice(6)
        : text;
      assert.ok(json);
      return JSON.parse(json).result;
    } finally {
      await handler.close();
    }
  };

  assert.equal((await readMcp()).isError, true);
  assert.deepEqual(hits, []);
  inspect = makeInspector(false);
  assert.deepEqual(await readWeb(), { state: "unavailable" });
  assert.deepEqual(hits, []);
  inspect = makeInspector(true);
  const read = await readWeb();
  assert.equal(read.state, "available");
  assert.deepEqual(read.library, { series: media });
  assert.deepEqual((await readMcp(f.previous)).structuredContent, {
    sources: [
      {
        id: draft.id,
        kind: "sonarr",
        status: "available",
        library: read.library,
      },
    ],
  });
  assert.equal(hits.length, 4);
  const changed = await lease.changeArrDraftAddress(f.adminId, {
    draftId: draft.id,
    expectedBaseUrl: baseUrl,
    baseUrl: "https://another.fixture.invalid/",
  });
  assert.equal(changed, "changed");
  assert.deepEqual(await readWeb(), { state: "draft-changed" });
  assert.equal((await readMcp(f.previous)).isError, true);
  assert.equal(hits.length, 4);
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
