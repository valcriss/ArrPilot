import { Buffer } from "node:buffer";
import { URL, URLSearchParams } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { createHash } from "node:crypto";
import { projectPrivateCataloguePage } from "../dist/application/local-mcp-private-catalogue-page.js";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
} from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { createServer, request as httpsRequest } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { readWebSessionDigest } from "@arrpilot/security";
import { acquireStartupDatabase } from "@arrpilot/database";
import { startPersistentWebRehearsal } from "../dist/application/start-persistent-web-rehearsal.js";
import { fixture } from "./bootstrap-fixture.mjs";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "./local-preview-fixture.mjs";

const { fetch, Request, Headers, Response } = globalThis;
const supported =
  process.platform === "linux" && (process.geteuid?.() ?? 0) > 0;
const hostname = "arrpilot.example.test";
async function preparation(t, seed) {
  const root = await mkdtemp(join(tmpdir(), "arrpilot-persistent-web-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const data = join(root, "data"),
    backup = join(root, "backups"),
    file = join(data, "arrpilot.sqlite");
  await mkdir(data, { mode: 0o700 });
  await mkdir(backup, { mode: 0o700 });
  seed.withDb((db) => db.exec("PRAGMA wal_checkpoint(TRUNCATE)"));
  await copyFile(seed.file, file);
  await chmod(file, 0o600);
  return {
    root,
    file,
    env: {
      ARRPILOT_PUBLIC_URL: `https://${hostname}:8443`,
      ARRPILOT_TRUST_PROXY: "127.0.0.1",
      ARRPILOT_DATA_PATH: data,
      ARRPILOT_BACKUP_PATH: backup,
      ARRPILOT_SESSION_SECRET: "cd".repeat(32),
      ...(seed.env?.ARRPILOT_ENCRYPTION_KEY_FILE
        ? {
            ARRPILOT_ENCRYPTION_KEY_FILE: seed.env.ARRPILOT_ENCRYPTION_KEY_FILE,
          }
        : { ARRPILOT_ENCRYPTION_KEY: "ab".repeat(32) }),
    },
  };
}

test(
  "persistent Web admission refuses unknown flags, public names and unbootstrapped databases before listening",
  { skip: !supported, timeout: 30000 },
  async (t) => {
    const seed = await fixture(t);
    const { env, file } = await preparation(t, seed);
    await assert.rejects(
      startPersistentWebRehearsal({
        ...env,
        ARRPILOT_PUBLIC_URL: "https://public.example.com:8443",
      }),
      /Invalid persistent Web rehearsal configuration/,
    );
    await assert.rejects(
      startPersistentWebRehearsal({
        ...env,
        ARRPILOT_ACTIVE_LOCAL_SOURCES: "1",
      }),
      /Invalid persistent Web rehearsal configuration/,
    );
    await assert.rejects(
      startPersistentWebRehearsal({
        ...env,
        ARRPILOT_TRUST_PROXY: "0.0.0.0/0",
      }),
      /Invalid persistent Web rehearsal configuration/,
    );
    await assert.rejects(
      startPersistentWebRehearsal(env),
      /requires offline bootstrap and confirmed MFA/,
    );
    const lease = await acquireStartupDatabase(file);
    assert.equal(lease.status, "verified");
    try {
      assert.deepEqual(await lease.readInstallationAdmission(), {
        database: "verified",
        administrator: "missing",
        secondFactor: "unchecked",
      });
    } finally {
      await lease.release();
    }
  },
);

for (const mode of [
  "ephemeral",
  "durable",
  "refresh",
  "refresh-race",
  "dcr",
  "cimd",
]) {
  const persistReadConsent = mode !== "ephemeral";
  const exerciseClientMetadata = mode === "cimd";
  const exerciseDynamicRegistration = mode === "dcr" || exerciseClientMetadata;
  const exerciseRefreshRotation =
    mode.startsWith("refresh") || exerciseDynamicRegistration;
  const exerciseConcurrentRefresh = mode === "refresh-race";
  test(
    exerciseClientMetadata
      ? "real HTTPS CIMD admits an exact pinned metadata document and rejects foreign client URLs"
      : exerciseDynamicRegistration
        ? "real HTTPS dynamic registration creates distinct durable clients and binds consent, refresh and logout"
        : exerciseConcurrentRefresh
          ? "real concurrent HTTPS refresh replay denies the family without invalidating another grant"
          : exerciseRefreshRotation
            ? "real OAuth refresh rotates, replay revokes only its family after restart, and logout denies renewal"
            : persistReadConsent
              ? "real durable read consent survives restart, retains only approved sources, and is revoked with its exact session"
              : "real persisted MFA sessions through TLS survive restart with the admitted key and fail after rotation or revocation",
    { skip: !supported, timeout: 45000 },
    async (t) => {
      const seed = await localPreviewFixture(t, {
        previousSessionLifetimeMs: 300000,
      });
      const { root, file, env } = await preparation(t, seed);
      // The local login fixture enrolls MFA but does not initialize installation
      // settings. Startup must refuse that incomplete state rather than migrate.
      const check = await acquireStartupDatabase(file);
      assert.equal(check.status, "verified");
      try {
        assert.deepEqual(await check.readInstallationAdmission(), {
          database: "verified",
          administrator: "configured",
          secondFactor: "confirmed",
        });
        assert.equal(await check.readLocalReadiness(), false);
      } finally {
        await check.release();
      }
      await assert.rejects(
        startPersistentWebRehearsal(env),
        /requires offline bootstrap and confirmed MFA/,
      );
      const source = "arr-f565db0e-21a1-448b-94bb-506d7ed92a30",
        secondSource = "arr-f565db0e-21a1-448b-94bb-506d7ed92a31";
      const configured = new DatabaseSync(file);
      try {
        configured
          .prepare(
            "INSERT INTO installation_settings VALUES(1,'fr','UTC') ON CONFLICT(id) DO UPDATE SET locale=excluded.locale, timeZone=excluded.timeZone",
          )
          .run();
        for (const id of [source, secondSource]) {
          configured
            .prepare(
              "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'sonarr','Synthetic',1)",
            )
            .run(id);
          configured
            .prepare(
              "INSERT INTO arr_instance_grants(user_id,instance_id,level) VALUES (?,?,'read')",
            )
            .run(seed.adminId, id);
        }
      } finally {
        configured.close();
      }

      const keyFile = join(root, "edge-key.pem"),
        certFile = join(root, "edge-cert.pem");
      execFileSync(
        "openssl",
        [
          "req",
          "-new",
          "-x509",
          "-nodes",
          "-newkey",
          "ec",
          "-pkeyopt",
          "ec_paramgen_curve:prime256v1",
          "-days",
          "1",
          "-subj",
          "/CN=" + hostname,
          "-addext",
          "subjectAltName=DNS:" + hostname,
          "-keyout",
          keyFile,
          "-out",
          certFile,
        ],
        { stdio: "ignore", timeout: 5000 },
      );
      const [key, cert] = await Promise.all([
        readFile(keyFile),
        readFile(certFile),
      ]);
      let backend;
      let runtime;
      let client;
      let metadataServer;
      let metadataRequests = 0;
      let metadataDocument;
      let metadataCA;
      let metadataBody;
      const edge = createServer({ key, cert }, (request, response) => {
        if (!backend) return void response.writeHead(503).end();
        const headers = [
          "Host",
          request.headers.host ?? "",
          "X-Forwarded-Proto",
          "https",
          "X-Forwarded-For",
          request.socket.remoteAddress ?? "",
        ];
        for (let i = 0; i < request.rawHeaders.length; i += 2) {
          const name = request.rawHeaders[i].toLowerCase();
          if (
            [
              "origin",
              "sec-fetch-site",
              "content-type",
              "content-length",
              "cookie",
              "authorization",
              "accept",
              "mcp-protocol-version",
              "x-arrpilot-csrf",
            ].includes(name)
          )
            headers.push(name, request.rawHeaders[i + 1]);
        }
        const outgoing = httpRequest(
          {
            hostname: "127.0.0.1",
            port: backend,
            path: request.url,
            method: request.method,
            headers,
          },
          (reply) => {
            response.writeHead(reply.statusCode, reply.headers);
            reply.pipe(response);
          },
        );
        outgoing.on("error", () => response.writeHead(502).end());
        request.pipe(outgoing);
      });
      try {
        const listening = once(edge, "listening");
        edge.listen(0, "127.0.0.1");
        await listening;
        const port = edge.address().port;
        const origin = `https://${hostname}:${port}`;
        const config = { ...env, ARRPILOT_PUBLIC_URL: origin };
        async function start(extra = {}, syntheticCatalogue) {
          runtime = await startPersistentWebRehearsal(
            { ...config, ...extra },
            undefined,
            syntheticCatalogue,
          );
          assert.equal(runtime.releaseReady, false);
          backend = runtime.port;
        }
        async function stop() {
          await runtime?.close();
          runtime = undefined;
          backend = undefined;
        }
        function send(path, body, cookie, overrides = {}) {
          const payload = body === undefined ? undefined : JSON.stringify(body);
          return new Promise((resolve, reject) => {
            const req = httpsRequest(
              {
                hostname: "127.0.0.1",
                port,
                servername: hostname,
                ca: cert,
                path,
                method: payload === undefined ? "GET" : "POST",
                headers: {
                  Host: new URL(origin).host,
                  Origin: origin,
                  "Sec-Fetch-Site": "same-origin",
                  ...(cookie ? { Cookie: cookie } : {}),
                  ...(payload
                    ? {
                        "Content-Type": "application/json",
                        "Content-Length": Buffer.byteLength(payload),
                      }
                    : {}),
                  ...overrides,
                },
              },
              (res) => {
                res.resume();
                res.once("end", () =>
                  resolve({
                    status: res.statusCode,
                    cookies: res.headers["set-cookie"] ?? [],
                  }),
                );
                res.on("error", reject);
              },
            );
            req.setTimeout(5000, () =>
              req.destroy(new Error("Fixture deadline")),
            );
            req.on("error", reject);
            req.end(payload);
          });
        }
        await start();
        const sessionPath = "/api/v1/session";
        assert.equal((await send(sessionPath)).status, 401);
        assert.equal(
          (
            await send(
              sessionPath,
              undefined,
              "__Host-arrpilot-session=" + seed.previous,
            )
          ).status,
          401,
        );
        assert.equal(
          (await fetch(`http://127.0.0.1:${backend}${sessionPath}`)).status,
          403,
        );
        assert.equal((await send("/health/ready")).status, 503);
        const credentials = { email: seed.email, password: seed.password };
        assert.equal(
          (
            await send(sessionPath + "/password", credentials, undefined, {
              Origin: "https://other.invalid",
            })
          ).status,
          403,
        );
        const begun = await send(
          sessionPath + "/password",
          credentials,
          undefined,
          { "X-Forwarded-For": "203.0.113.31" },
        );
        assert.equal(begun.status, 204);
        assert.match(
          begun.cookies[0],
          /^__Host-arrpilot-challenge=wc1_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Secure;/,
        );
        const challenge = begun.cookies[0].split(";")[0];
        assert.equal(
          (
            await send(
              sessionPath + "/totp",
              { code: localPreviewFixtureCode() },
              challenge.slice(0, challenge.lastIndexOf(".")),
            )
          ).status,
          401,
        );
        const signed = await send(
          sessionPath + "/totp",
          { code: localPreviewFixtureCode() },
          challenge,
        );
        assert.equal(signed.status, 204);
        assert.match(
          signed.cookies[1],
          /^__Host-arrpilot-session=ws1_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Secure;/,
        );
        const session = signed.cookies[1].split(";")[0];
        assert.equal((await send(sessionPath, undefined, session)).status, 204);
        assert.equal(
          (
            await send(
              sessionPath,
              undefined,
              session.slice(0, -1) + (session.endsWith("A") ? "E" : "A"),
            )
          ).status,
          401,
        );
        assert.equal(
          (
            await send("/api/v1/session/password", credentials, undefined, {
              "Sec-Fetch-Site": "cross-site",
            })
          ).status,
          403,
        );
        assert.equal((await send("/mcp")).status, 404);
        assert.equal((await send("/auth")).status, 404);
        await stop();
        await start();
        assert.equal((await send(sessionPath, undefined, session)).status, 204);
        await stop();
        await start({ ARRPILOT_SESSION_SECRET: "ef".repeat(32) });
        assert.equal((await send(sessionPath, undefined, session)).status, 401);
        await stop();
        await start();
        assert.equal((await send(sessionPath, undefined, session)).status, 204);
        await stop();
        let callback = "https://client.example.test/callback";
        if (exerciseClientMetadata) {
          const keyPath = join(root, "metadata-key.pem"),
            certPath = join(root, "metadata-cert.pem");
          execFileSync(
            "openssl",
            [
              "req",
              "-new",
              "-x509",
              "-nodes",
              "-newkey",
              "ec",
              "-pkeyopt",
              "ec_paramgen_curve:prime256v1",
              "-days",
              "1",
              "-subj",
              "/CN=client.example.test",
              "-addext",
              "subjectAltName=DNS:client.example.test",
              "-keyout",
              keyPath,
              "-out",
              certPath,
            ],
            { stdio: "ignore", timeout: 5000 },
          );
          metadataCA = await readFile(certPath);
          metadataServer = createServer(
            { key: await readFile(keyPath), cert: metadataCA },
            (request, response) => {
              metadataRequests++;
              if (
                request.method !== "GET" ||
                request.url !== "/metadata.json"
              ) {
                response.writeHead(404).end();
                return;
              }
              response.setHeader("Content-Type", "application/json");
              response.end(JSON.stringify(metadataBody));
            },
          ).listen(0, "127.0.0.1");
          await once(metadataServer, "listening");
          const metadataOrigin =
            "https://client.example.test:" + metadataServer.address().port;
          callback = metadataOrigin + "/callback";
          metadataDocument = metadataOrigin + "/metadata.json";
          metadataBody = {
            client_id: metadataDocument,
            redirect_uris: [callback],
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
            token_endpoint_auth_method: "none",
            application_type: "web",
            client_name: "Synthetic metadata client",
          };
        }
        let clientId = "persisted-session-fixture";
        const fixtureCatalogue = {
          accountId: seed.adminId,
          clientId,
          persistOAuthState: true,
          ...(persistReadConsent ? { persistReadConsent: true } : {}),
          ...(exerciseRefreshRotation ? { exerciseRefreshRotation: true } : {}),
          ...(exerciseDynamicRegistration
            ? { exerciseDynamicRegistration: true }
            : {}),
          ...(exerciseClientMetadata
            ? {
                clientMetadataFixture: {
                  document: metadataDocument,
                  ca: metadataCA,
                },
              }
            : {}),
          redirectUri: callback,
          sources: [source, secondSource],
          async readPage(_auth, input) {
            return projectPrivateCataloguePage(
              {
                kind: "sonarr",
                library: {
                  series: [
                    {
                      id: 7,
                      title:
                        input.source === source
                          ? "Synthetic first"
                          : "Synthetic second",
                      year: 2026,
                      monitored: true,
                    },
                  ],
                },
              },
              input,
            );
          },
        };
        await start({}, fixtureCatalogue);
        assert.equal((await send(sessionPath, undefined, session)).status, 204);
        const fixtureFetch = async (input, init) => {
          const req = new Request(input, init);
          const url = new URL(req.url);
          if (url.origin !== origin)
            throw new Error("Fixture destination refused");
          const body = req.body ? Buffer.from(await req.arrayBuffer()) : null;
          const headers = Object.fromEntries(req.headers);
          headers.host = url.host;
          if (body) headers["content-length"] = String(body.length);
          return new Promise((resolve, reject) => {
            const outgoing = httpsRequest(
              {
                hostname: "127.0.0.1",
                port,
                servername: hostname,
                ca: cert,
                path: url.pathname + url.search,
                method: req.method,
                headers,
                signal: req.signal,
              },
              (reply) => {
                const chunks = [];
                reply.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
                reply.once("error", reject);
                reply.once("end", () => {
                  const h = new Headers();
                  for (let i = 0; i < reply.rawHeaders.length; i += 2)
                    h.append(reply.rawHeaders[i], reply.rawHeaders[i + 1]);
                  const status = reply.statusCode;
                  resolve(
                    new Response(
                      [204, 205, 304].includes(status)
                        ? null
                        : new Uint8Array(Buffer.concat(chunks)),
                      { status, headers: h },
                    ),
                  );
                });
              },
            );
            outgoing.setTimeout(5000, () =>
              outgoing.destroy(new Error("Fixture deadline")),
            );
            outgoing.once("error", reject);
            outgoing.end(body ?? undefined);
          });
        };
        const registrationMetadata = {
          redirect_uris: [callback],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
          application_type: "web",
          client_name: "Synthetic MCP client",
        };
        async function registerClient(metadata = registrationMetadata) {
          return fixtureFetch(origin + "/reg", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(metadata),
          });
        }
        let secondClientId = clientId;
        if (exerciseDynamicRegistration) {
          const discovery = await fixtureFetch(
            origin + "/.well-known/oauth-authorization-server",
          );
          assert.equal(discovery.status, 200);
          const discoveryBody = await discovery.json();
          assert.equal(discoveryBody.registration_endpoint, origin + "/reg");
          if (exerciseClientMetadata)
            assert.equal(
              discoveryBody.client_id_metadata_document_supported,
              true,
            );
          for (const bad of [
            {
              ...registrationMetadata,
              redirect_uris: ["https://other.invalid/callback"],
            },
            { ...registrationMetadata, jwks_uri: "https://other.invalid/keys" },
            {
              ...registrationMetadata,
              sector_identifier_uri: "https://other.invalid/sector",
            },
            {
              ...registrationMetadata,
              token_endpoint_auth_method: "client_secret_basic",
            },
          ])
            assert.equal((await registerClient(bad)).status, 400);
          const registered = await registerClient();
          assert.equal(registered.status, 201);
          const data = await registered.json();
          assert.match(data.client_id, /^fixture-dcr-[a-f0-9-]{36}$/u);
          assert.equal(data.client_secret, undefined);
          assert.equal(data.registration_access_token, undefined);
          assert.equal(data.registration_client_uri, undefined);
          assert.deepEqual(data.redirect_uris, [callback]);
          clientId = data.client_id;
          const other = await registerClient();
          assert.equal(other.status, 201);
          secondClientId = (await other.json()).client_id;
          assert.notEqual(secondClientId, clientId);
          assert.equal(
            (
              await registerClient({
                ...registrationMetadata,
                client_secret: "bad",
              })
            ).status,
            400,
          );
          assert.equal(
            (
              await registerClient({
                ...registrationMetadata,
                scope: "library:read media:add",
              })
            ).status,
            400,
          );
          assert.equal((await registerClient()).status, 429);
          assert.equal(
            (await fixtureFetch(origin + "/reg/" + clientId)).status,
            404,
          );
        } else {
          assert.equal((await registerClient()).status, 404);
        }
        if (exerciseClientMetadata) clientId = metadataDocument;
        const jwks = await fixtureFetch(origin + "/jwks");
        assert.equal(jwks.status, 200);
        const publicKeys = await jwks.json();
        assert.equal(publicKeys.keys.length, 1);
        assert.equal(publicKeys.keys[0].d, undefined);
        const resource = new URL("/mcp", origin),
          verifier = "c".repeat(64),
          authorize = new URL("/auth", origin);
        authorize.search = new URLSearchParams({
          response_type: "code",
          client_id: clientId,
          redirect_uri: callback,
          scope: "library:read",
          state: "persistent-web-state",
          resource: resource.href,
          code_challenge_method: "S256",
          code_challenge: createHash("sha256")
            .update(verifier)
            .digest("base64url"),
        }).toString();
        if (exerciseClientMetadata) {
          const foreign = new URL(authorize.href);
          foreign.searchParams.set(
            "client_id",
            "https://foreign.invalid/metadata.json",
          );
          const before = metadataRequests;
          const denied = await fixtureFetch(foreign, { redirect: "manual" });
          assert.equal(denied.status, 400);
          assert.equal(metadataRequests, before);
        }
        const jar = new Map([
          [
            session.slice(0, session.indexOf("=")),
            session.slice(session.indexOf("=") + 1),
          ],
        ]);
        function absorb(response) {
          for (const cookie of response.headers.getSetCookie()) {
            const match = /^([^=]+)=([^;]*)/u.exec(cookie);
            if (match?.[2]) jar.set(match[1], match[2]);
            else if (match) jar.delete(match[1]);
          }
        }
        const browserHeaders = () => ({
          Cookie: [...jar].map(([key, value]) => key + "=" + value).join("; "),
        });
        const started = await fixtureFetch(authorize, {
          headers: browserHeaders(),
        });
        absorb(started);
        assert.ok([302, 303].includes(started.status));
        let next = new URL(started.headers.get("location"), origin);
        assert.equal(next.origin, origin);
        assert.match(next.pathname, /^\/private-interaction\/[A-Za-z0-9_-]+$/u);
        const waiting = await fixtureFetch(next, { headers: browserHeaders() });
        absorb(waiting);
        assert.equal(waiting.status, 200);
        const { handle } = await waiting.json();
        const consent = origin + "/api/v1/local-mcp/consent/" + handle;
        assert.equal((await fixtureFetch(consent)).status, 401);
        const preview = await fixtureFetch(consent, {
          headers: browserHeaders(),
        });
        assert.equal(preview.status, 200);
        const review = await preview.json();
        assert.equal(review.scope, "library:read");
        if (exerciseDynamicRegistration) assert.equal(review.client, clientId);
        assert.deepEqual(
          new Set(review.sources),
          new Set([source, secondSource]),
        );
        const approve = (payload, csrf, extra = {}) =>
          fixtureFetch(consent, {
            method: "POST",
            headers: {
              ...browserHeaders(),
              Origin: origin,
              "Content-Type": "application/json",
              ...(csrf ? { "X-ArrPilot-Csrf": csrf } : {}),
              ...extra,
            },
            body: JSON.stringify(payload),
          });
        assert.equal(
          (await approve({ kind: "approve", sources: [source] }, undefined))
            .status,
          403,
        );
        assert.equal(
          (
            await approve({ kind: "approve", sources: [source] }, review.csrf, {
              Origin: "https://other.invalid",
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await approve(
              { kind: "approve", sources: [source], mediaAdd: true },
              review.csrf,
            )
          ).status,
          400,
        );
        assert.equal(
          (
            await approve(
              {
                kind: "approve",
                sources: ["arr-f565db0e-21a1-448b-94bb-506d7ed92a32"],
              },
              review.csrf,
            )
          ).status,
          404,
        );
        assert.equal(
          (await approve({ kind: "approve", sources: [source] }, review.csrf))
            .status,
          204,
        );
        for (let hop = 0; hop < 5 && next.origin === origin; hop++) {
          const response = await fixtureFetch(next, {
            headers: browserHeaders(),
          });
          absorb(response);
          assert.ok([302, 303].includes(response.status));
          next = new URL(response.headers.get("location"), origin);
        }
        assert.equal(next.origin + next.pathname, callback);
        assert.equal(next.searchParams.get("state"), "persistent-web-state");
        const code = next.searchParams.get("code");
        assert.ok(code);
        const exchanged = await fixtureFetch(origin + "/token", {
          method: "POST",
          body: new URLSearchParams({
            grant_type: "authorization_code",
            client_id: clientId,
            redirect_uri: callback,
            code,
            code_verifier: verifier,
            resource: resource.href,
          }),
        });
        assert.equal(exchanged.status, 200);
        if (exerciseClientMetadata) assert.ok(metadataRequests > 0);
        const issued = await exchanged.json();
        assert.ok(issued.access_token);
        if (exerciseRefreshRotation) assert.ok(issued.refresh_token);
        else assert.equal(issued.refresh_token, undefined);
        async function connectToken(token) {
          const c = new Client({
            name: "persisted-web-rehearsal",
            version: "1.0.0",
          });
          await c.connect(
            new StreamableHTTPClientTransport(resource, {
              fetch: fixtureFetch,
              authProvider: { token: async () => token },
            }),
          );
          return c;
        }
        client = await connectToken(issued.access_token);
        const readTool = "read_local_arr_catalogue_page";
        assert.equal(
          (await client.callTool({ name: readTool, arguments: { source } }))
            .structuredContent.rows[0].title,
          "Synthetic first",
        );
        assert.equal(
          (
            await client.callTool({
              name: readTool,
              arguments: { source: secondSource },
            })
          ).isError,
          true,
        );
        let secondAccessToken, secondRefreshToken;
        async function refreshCall(refreshToken, extra = {}) {
          return fixtureFetch(origin + "/token", {
            method: "POST",
            body: new URLSearchParams({
              grant_type: "refresh_token",
              client_id: clientId,
              refresh_token: refreshToken,
              resource: resource.href,
              ...extra,
            }),
          });
        }
        async function tokenStatus(token) {
          return (
            await fixtureFetch(resource, {
              method: "POST",
              headers: {
                Authorization: "Bearer " + token,
                Accept: "application/json, text/event-stream",
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                jsonrpc: "2.0",
                id: 12,
                method: "tools/list",
                params: {},
              }),
            })
          ).status;
        }
        if (exerciseClientMetadata) {
          const trusted = metadataBody;
          metadataBody = {
            ...trusted,
            jwks_uri: "https://foreign.invalid/keys",
          };
          assert.equal(await tokenStatus(issued.access_token), 401);
          metadataBody = trusted;
          // Transient invalid metadata is not a permanent revocation; the
          // precise admitted document must again pass the live check.
          assert.equal(await tokenStatus(issued.access_token), 200);
        }
        if (persistReadConsent) {
          await client.close();
          client = undefined;
          await stop();
          const state = new DatabaseSync(file, {
            readOnly: true,
            allowExtension: false,
          });
          try {
            const grants = state
              .prepare(
                "SELECT grant_digest,issuer_digest,client_digest,revoked FROM oauth_read_consents",
              )
              .all();
            assert.equal(grants.length, 1);
            assert.equal(grants[0].revoked, 0);
            for (const field of [
              "grant_digest",
              "issuer_digest",
              "client_digest",
            ])
              assert.match(grants[0][field], /^[a-f0-9]{64}$/u);
            assert.deepEqual(
              state
                .prepare(
                  "SELECT source_id AS id FROM oauth_read_consent_sources",
                )
                .all()
                .map((row) => row.id),
              [source],
            );
          } finally {
            state.close();
          }
          await start({}, fixtureCatalogue);
          assert.equal(
            (await send(sessionPath, undefined, session)).status,
            204,
          );
          assert.deepEqual(
            await (await fixtureFetch(origin + "/jwks")).json(),
            publicKeys,
          );
          client = await connectToken(issued.access_token);
          assert.equal(
            (await client.callTool({ name: readTool, arguments: { source } }))
              .structuredContent.rows[0].title,
            "Synthetic first",
          );
          assert.equal(
            (
              await client.callTool({
                name: readTool,
                arguments: { source: secondSource },
              })
            ).isError,
            true,
          );
          await client.close();
          client = undefined;

          // A second authorization uses the same browser session but a fresh
          // PKCE exchange and explicit wider source selection. The first grant
          // does not inherit that source, even after the second is issued.
          const verifier2 = "d".repeat(64),
            state2 = "durable-second-consent";
          let next2 = new URL(authorize.href);
          next2.searchParams.set("client_id", secondClientId);
          next2.searchParams.set("state", state2);
          next2.searchParams.set(
            "code_challenge",
            createHash("sha256").update(verifier2).digest("base64url"),
          );
          let approved2 = false;
          for (let hop = 0; hop < 8 && next2.origin === origin; hop++) {
            const response = await fixtureFetch(next2, {
              headers: browserHeaders(),
            });
            absorb(response);
            if (response.status === 200) {
              assert.equal(approved2, false);
              const { handle: h } = await response.json();
              const endpoint = origin + "/api/v1/local-mcp/consent/" + h;
              const review2 = await fixtureFetch(endpoint, {
                headers: browserHeaders(),
              });
              assert.equal(review2.status, 200);
              const data = await review2.json();
              if (exerciseDynamicRegistration)
                assert.equal(data.client, secondClientId);
              assert.deepEqual(
                new Set(data.sources),
                new Set([source, secondSource]),
              );
              const approval = await fixtureFetch(endpoint, {
                method: "POST",
                headers: {
                  ...browserHeaders(),
                  Origin: origin,
                  "Content-Type": "application/json",
                  "X-ArrPilot-Csrf": data.csrf,
                },
                body: JSON.stringify({
                  kind: "approve",
                  sources: [source, secondSource],
                }),
              });
              assert.equal(approval.status, 204);
              approved2 = true;
            } else {
              assert.ok([302, 303].includes(response.status));
              next2 = new URL(response.headers.get("location"), origin);
            }
          }
          assert.equal(approved2, true);
          assert.equal(next2.origin + next2.pathname, callback);
          assert.equal(next2.searchParams.get("state"), state2);
          const code2 = next2.searchParams.get("code");
          assert.ok(code2);
          const exchanged2 = await fixtureFetch(origin + "/token", {
            method: "POST",
            body: new URLSearchParams({
              grant_type: "authorization_code",
              client_id: secondClientId,
              redirect_uri: callback,
              code: code2,
              code_verifier: verifier2,
              resource: resource.href,
            }),
          });
          assert.equal(exchanged2.status, 200);
          const second = await exchanged2.json();
          secondAccessToken = second.access_token;
          secondRefreshToken = second.refresh_token;
          assert.ok(secondAccessToken);
          if (exerciseRefreshRotation) assert.ok(secondRefreshToken);
          client = await connectToken(issued.access_token);
          assert.equal(
            (
              await client.callTool({
                name: readTool,
                arguments: { source: secondSource },
              })
            ).isError,
            true,
          );
          await client.close();
          client = await connectToken(secondAccessToken);
          assert.equal(
            (
              await client.callTool({
                name: readTool,
                arguments: { source: secondSource },
              })
            ).structuredContent.rows[0].title,
            "Synthetic second",
          );
          await client.close();
          client = undefined;
          if (exerciseConcurrentRefresh) {
            const outcomes = await Promise.all([
              refreshCall(issued.refresh_token),
              refreshCall(issued.refresh_token),
            ]);
            const results = await Promise.all(
              outcomes.map(async (response) => ({
                status: response.status,
                body: await response.json(),
              })),
            );
            assert.ok(results.some((result) => result.status === 400));
            for (const result of results) {
              assert.ok([200, 400].includes(result.status));
              if (result.status === 400) {
                assert.equal(result.body.error, "invalid_grant");
                assert.equal(result.body.access_token, undefined);
                assert.equal(result.body.refresh_token, undefined);
              }
            }
            assert.ok(
              results.filter((result) => result.status === 200).length <= 1,
            );
            assert.equal(await tokenStatus(issued.access_token), 401);
            for (const result of results.filter(
              (result) => result.status === 200,
            )) {
              assert.ok(result.body.access_token);
              assert.ok(result.body.refresh_token);
              assert.equal(await tokenStatus(result.body.access_token), 401);
              const again = await refreshCall(result.body.refresh_token);
              assert.equal(again.status, 400);
              assert.equal((await again.json()).error, "invalid_grant");
            }
            await stop();
            const settled = new DatabaseSync(file, {
              readOnly: true,
              allowExtension: false,
            });
            try {
              assert.deepEqual(
                settled
                  .prepare(
                    "SELECT revoked,count(*) AS n FROM oauth_read_consents GROUP BY revoked ORDER BY revoked",
                  )
                  .all()
                  .map((row) => [row.revoked, row.n]),
                [
                  [0, 1],
                  [1, 1],
                ],
              );
              assert.equal(
                settled
                  .prepare(
                    "SELECT count(*) AS n FROM oauth_provider_revocations WHERE reason='refresh-replay'",
                  )
                  .get().n,
                1,
              );
            } finally {
              settled.close();
            }
            await start({}, fixtureCatalogue);
            assert.equal(await tokenStatus(issued.access_token), 401);
            const again = await refreshCall(issued.refresh_token);
            assert.equal(again.status, 400);
            assert.equal((await again.json()).error, "invalid_grant");
            client = await connectToken(secondAccessToken);
            assert.equal(
              (
                await client.callTool({
                  name: readTool,
                  arguments: { source: secondSource },
                })
              ).structuredContent.rows[0].title,
              "Synthetic second",
            );
          } else if (exerciseRefreshRotation) {
            if (exerciseDynamicRegistration) {
              const wrongClient = await refreshCall(issued.refresh_token, {
                client_id: secondClientId,
              });
              assert.equal(wrongClient.status, 400);
              assert.equal((await wrongClient.json()).error, "invalid_grant");
            }
            const wider = await refreshCall(issued.refresh_token, {
              scope: "library:read media:add",
            });
            assert.equal(wider.status, 400);
            const wrongAudience = await refreshCall(issued.refresh_token, {
              resource: "https://other.invalid/mcp",
            });
            assert.equal(wrongAudience.status, 400);
            const refreshed = await refreshCall(issued.refresh_token);
            assert.equal(refreshed.status, 200);
            const rotated = await refreshed.json();
            assert.ok(rotated.access_token);
            assert.ok(rotated.refresh_token);
            assert.notEqual(rotated.refresh_token, issued.refresh_token);
            assert.notEqual(rotated.access_token, issued.access_token);
            client = await connectToken(rotated.access_token);
            assert.equal(
              (await client.callTool({ name: readTool, arguments: { source } }))
                .structuredContent.rows[0].title,
              "Synthetic first",
            );
            assert.equal(
              (
                await client.callTool({
                  name: readTool,
                  arguments: { source: secondSource },
                })
              ).isError,
              true,
            );
            await client.close();
            client = undefined;
            await stop();
            await start({}, fixtureCatalogue);
            assert.equal(
              (await send(sessionPath, undefined, session)).status,
              204,
            );
            const replayed = await refreshCall(issued.refresh_token);
            assert.equal(replayed.status, 400);
            assert.equal((await replayed.json()).error, "invalid_grant");
            assert.equal(await tokenStatus(issued.access_token), 401);
            assert.equal(await tokenStatus(rotated.access_token), 401);
            const refused = await refreshCall(rotated.refresh_token);
            assert.equal(refused.status, 400);
            assert.equal((await refused.json()).error, "invalid_grant");
            client = await connectToken(secondAccessToken);
            assert.equal(
              (
                await client.callTool({
                  name: readTool,
                  arguments: { source: secondSource },
                })
              ).structuredContent.rows[0].title,
              "Synthetic second",
            );
          } else {
            await stop();
            // Revoke and regrant A before restart. The exact old grants must
            // remain reduced, even though the account now holds A again.
            const changed = new DatabaseSync(file, { allowExtension: false });
            try {
              changed.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
              changed
                .prepare(
                  "DELETE FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
                )
                .run(seed.adminId, source);
              changed
                .prepare("INSERT INTO arr_instance_grants VALUES(?,?,'read')")
                .run(seed.adminId, source);
              changed.exec("COMMIT");
            } finally {
              changed.close();
            }
            await start({}, fixtureCatalogue);
            assert.equal(
              (await send(sessionPath, undefined, session)).status,
              204,
            );
            assert.equal(await tokenStatus(issued.access_token), 401);
            client = await connectToken(secondAccessToken);
            assert.equal(
              (await client.callTool({ name: readTool, arguments: { source } }))
                .isError,
              true,
            );
            assert.equal(
              (
                await client.callTool({
                  name: readTool,
                  arguments: { source: secondSource },
                })
              ).structuredContent.rows[0].title,
              "Synthetic second",
            );
          }
        }
        assert.equal(
          (
            await send(sessionPath + "/logout", {}, session, {
              Origin: "https://other.invalid",
            })
          ).status,
          403,
        );
        const loggedOut = await send(sessionPath + "/logout", {}, session);
        assert.equal(loggedOut.status, 204);
        assert.ok(
          loggedOut.cookies.every((cookie) => cookie.includes("Max-Age=0")),
        );
        assert.equal((await send(sessionPath, undefined, session)).status, 401);
        const denied = await fixtureFetch(resource, {
          method: "POST",
          headers: {
            Authorization: "Bearer " + issued.access_token,
            Accept: "application/json, text/event-stream",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/list",
            params: {},
          }),
        });
        assert.equal(denied.status, 401);
        if (secondAccessToken)
          assert.equal(await tokenStatus(secondAccessToken), 401);
        if (exerciseRefreshRotation && secondRefreshToken) {
          const noRenewal = await refreshCall(secondRefreshToken, {
            client_id: secondClientId,
          });
          assert.equal(noRenewal.status, 400);
          assert.equal((await noRenewal.json()).error, "invalid_grant");
        }
        await client.close();
        client = undefined;
        await stop();
        const persisted = new DatabaseSync(file, {
          readOnly: true,
          allowExtension: false,
        });
        try {
          const models = persisted
            .prepare(
              "SELECT model,count(*) AS n FROM oauth_provider_state GROUP BY model",
            )
            .all();
          assert.ok(
            models.some((row) => row.model === "ProviderKeySet" && row.n === 1),
          );
          if (persistReadConsent) {
            const grants = persisted
              .prepare("SELECT revoked FROM oauth_read_consents")
              .all();
            assert.equal(grants.length, 2);
            assert.ok(grants.every((row) => row.revoked === 1));
            assert.equal(
              persisted
                .prepare("SELECT count(*) AS n FROM oauth_read_consent_sources")
                .get().n,
              0,
            );
          }
          if (exerciseDynamicRegistration)
            assert.ok(
              models.some((row) => row.model === "Client" && row.n === 2),
            );
          assert.ok(models.some((row) => row.model === "Grant"));
          assert.ok(models.some((row) => row.model === "AccessToken"));
          assert.ok(models.some((row) => row.model === "AuthorizationCode"));
          if (exerciseRefreshRotation) {
            assert.ok(models.some((row) => row.model === "RefreshToken"));
            assert.ok(
              persisted
                .prepare(
                  "SELECT 1 FROM oauth_provider_revocations WHERE reason='refresh-replay'",
                )
                .get(),
            );
          }
          for (const row of persisted
            .prepare("SELECT id_digest, envelope FROM oauth_provider_state")
            .all()) {
            assert.match(row.id_digest, /^[a-f0-9]{64}$/u);
            assert.equal(row.envelope.includes(issued.access_token), false);
            assert.equal(row.envelope.includes(code), false);
          }
        } finally {
          persisted.close();
        }
        await start({}, fixtureCatalogue);
        assert.equal((await send(sessionPath, undefined, session)).status, 401);
        const restartedJwks = await fixtureFetch(origin + "/jwks");
        assert.equal(restartedJwks.status, 200);
        assert.deepEqual(await restartedJwks.json(), publicKeys);
        // A revoked session cannot revive a durable grant after restart;
        // without opt-in consent persistence the record alone is not approval.
        const refusedAfterRestart = await fixtureFetch(resource, {
          method: "POST",
          headers: {
            Authorization: "Bearer " + issued.access_token,
            Accept: "application/json, text/event-stream",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 2,
            method: "tools/list",
            params: {},
          }),
        });
        assert.equal(refusedAfterRestart.status, 401);
        const replay = await fixtureFetch(origin + "/token", {
          method: "POST",
          body: new URLSearchParams({
            grant_type: "authorization_code",
            client_id: clientId,
            redirect_uri: callback,
            code,
            code_verifier: verifier,
            resource: resource.href,
          }),
        });
        assert.equal(replay.status, 400);
        assert.equal((await replay.json()).error, "invalid_grant");
        await stop();
        await assert.rejects(
          start({ ARRPILOT_SESSION_SECRET: "ef".repeat(32) }, fixtureCatalogue),
          /OAuth provider state unavailable/,
        );
        await start({}, fixtureCatalogue);
        assert.equal((await send(sessionPath, undefined, session)).status, 401);
        await stop();
        const opaque = session.slice(
          session.indexOf("=") + 1,
          session.lastIndexOf("."),
        );
        const digest = readWebSessionDigest(opaque);
        assert.ok(digest);
        const db = new DatabaseSync(file, {
          readOnly: true,
          allowExtension: false,
        });
        try {
          assert.ok(
            db
              .prepare(
                "SELECT revoked_at_ms AS revoked FROM web_sessions WHERE token_digest=?",
              )
              .get(digest).revoked,
          );
          assert.equal(
            db
              .prepare(
                "SELECT revoked_at_ms AS revoked FROM web_sessions WHERE id='prior-preview-session'",
              )
              .get().revoked,
            null,
          );
        } finally {
          digest.fill(0);
          db.close();
        }
      } finally {
        await client?.close();
        await runtime?.close();
        if (metadataServer) {
          await new Promise((resolve) => metadataServer.close(resolve));
        }
        await new Promise((resolve, reject) =>
          edge.close((error) => (error ? reject(error) : resolve())),
        );
      }
    },
  );
}
