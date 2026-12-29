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

test(
  "real persisted MFA sessions through TLS survive restart with the admitted key and fail after rotation or revocation",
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
        .prepare("INSERT INTO installation_settings VALUES(1,'fr','UTC')")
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
      const callback = "https://client.example.test/callback",
        clientId = "persisted-session-fixture";
      const fixtureCatalogue = {
        accountId: seed.adminId,
        clientId,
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
      const issued = await exchanged.json();
      assert.ok(issued.access_token);
      assert.equal(issued.refresh_token, undefined);
      client = new Client({
        name: "persisted-web-rehearsal",
        version: "1.0.0",
      });
      await client.connect(
        new StreamableHTTPClientTransport(resource, {
          fetch: fixtureFetch,
          authProvider: { token: async () => issued.access_token },
        }),
      );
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
      await client.close();
      client = undefined;
      await stop();
      await start();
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
      await new Promise((resolve, reject) =>
        edge.close((error) => (error ? reject(error) : resolve())),
      );
    }
  },
);
