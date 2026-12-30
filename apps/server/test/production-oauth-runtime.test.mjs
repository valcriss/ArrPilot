import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import {
  createServer as createBackend,
  request as httpRequest,
} from "node:http";
import {
  createServer as createEdge,
  request as httpsRequest,
} from "node:https";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { URL, URLSearchParams } from "node:url";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { createSecretEnvelope } from "@arrpilot/security";
import { assembleProductionWebRuntime } from "../dist/application/assemble-production-web-runtime.js";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "./local-preview-fixture.mjs";
const supported =
  process.platform === "linux" && (process.geteuid?.() ?? 0) > 0;

test(
  "explicit production OAuth Web consent, PKCE, opaque SDK admission, refresh rotation and replay notice on a real TLS edge",
  { skip: !supported, timeout: 60000 },
  async (t) => {
    const seed = await localPreviewFixture(t),
      root = await mkdtemp(join(tmpdir(), "arrpilot-production-oauth-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const data = join(root, "data"),
      backups = join(root, "backups"),
      file = join(data, "arrpilot.sqlite");
    await mkdir(data, { mode: 0o700 });
    await mkdir(backups, { mode: 0o700 });
    seed.withDb((db) => db.exec("PRAGMA wal_checkpoint(TRUNCATE)"));
    await copyFile(seed.file, file);
    await chmod(file, 0o600);
    const source = "arr-11111111-1111-4111-8111-111111111111",
      foreign = "arr-22222222-2222-4222-8222-222222222222";
    const apiKey = "fixture-only-key",
      address = "192.168.244.1",
      sourceUrl = "https://synthetic.invalid/";
    const vaultKey = Buffer.from(
        (await readFile(seed.env.ARRPILOT_ENCRYPTION_KEY_FILE, "utf8")).trim(),
        "hex",
      ),
      vault = createSecretEnvelope(
        "installation-v1",
        new Map([["installation-v1", vaultKey]]),
      );
    vaultKey.fill(0);
    const db = new DatabaseSync(file);
    try {
      db.exec("PRAGMA foreign_keys=ON");
      db.prepare(
        "INSERT INTO installation_settings VALUES(1,'fr','UTC')",
      ).run();
      for (const id of [source, foreign]) {
        db.prepare("INSERT INTO arr_instances VALUES(?,?,?,1)").run(
          id,
          "radarr",
          id === source ? "Approved fixture" : "Foreign fixture",
        );
        db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,?)").run(
          seed.adminId,
          id,
          "read",
        );
        const envelope = vault.seal(Buffer.from(apiKey), {
          purpose: "arr-api-key",
          recordId: id,
          ownerId: "arrpilot-instance",
        });
        db.prepare(
          "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
        ).run(
          id,
          sourceUrl,
          envelope,
          address,
          "7.0.3.10918",
          Date.now(),
          id.slice(4),
        );
      }
    } finally {
      db.close();
    }
    const approval = join(root, "approval.json");
    await writeFile(
      approval,
      JSON.stringify({
        version: 1,
        sources: [
          {
            draftId: source,
            baseUrl: sourceUrl,
            address,
            keySha256: createHash("sha256").update(apiKey).digest("hex"),
          },
        ],
      }),
      { mode: 0o600 },
    );
    const hostname = "arrpilot.example.com",
      keyFile = join(root, "key.pem"),
      certFile = join(root, "cert.pem");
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
    const key = await readFile(keyFile),
      cert = await readFile(certFile);
    let runtime, backend;
    const edge = createEdge({ key, cert }, (req, res) => {
      if (!backend) {
        res.writeHead(503).end();
        return;
      }
      const outbound = httpRequest(
        {
          host: "127.0.0.1",
          port: backend.address().port,
          path: req.url,
          method: req.method,
          headers: {
            ...Object.fromEntries(
              Object.entries(req.headers).filter(
                ([name]) =>
                  name !== "forwarded" &&
                  !name.startsWith("x-forwarded-") &&
                  name !== "x-real-ip" &&
                  name !== "via",
              ),
            ),
            "x-forwarded-proto": "https",
            "x-forwarded-for": "203.0.113.11",
          },
        },
        (reply) => {
          res.writeHead(reply.statusCode, reply.headers);
          reply.pipe(res);
        },
      );
      outbound.on("error", () => {
        if (!res.headersSent) res.writeHead(503).end();
      });
      req.pipe(outbound);
    }).listen(0, "127.0.0.1");
    await once(edge, "listening");
    const port = edge.address().port,
      origin = "https://" + hostname + ":" + port,
      client = "arrpilot-manual-fixture123",
      callback = "https://claude.ai/api/mcp/auth_callback",
      resource = origin + "/mcp";
    const jar = new Map();
    async function send(
      path,
      { body, form, authorization, headers = {} } = {},
    ) {
      const payload = form
        ? new URLSearchParams(form).toString()
        : body === undefined
          ? undefined
          : JSON.stringify(body);
      return new Promise((resolve, reject) => {
        const req = httpsRequest(
          {
            host: "127.0.0.1",
            port,
            servername: hostname,
            ca: cert,
            path,
            method: payload === undefined ? "GET" : "POST",
            headers: {
              Host: new URL(origin).host,
              ...(path === "/token" || path === "/reg"
                ? {}
                : { Origin: origin }),
              "Sec-Fetch-Site": "same-origin",
              ...(jar.size
                ? { Cookie: [...jar].map(([n, v]) => n + "=" + v).join("; ") }
                : {}),
              ...(payload === undefined
                ? {}
                : {
                    "Content-Type": form
                      ? "application/x-www-form-urlencoded"
                      : "application/json",
                    "Content-Length": Buffer.byteLength(payload),
                  }),
              ...(authorization
                ? { Authorization: "Bearer " + authorization }
                : {}),
              ...headers,
            },
          },
          (res) => {
            const chunks = [];
            for (const value of res.headers["set-cookie"] ?? []) {
              const pair = value.split(";")[0],
                eq = pair.indexOf("=");
              if (pair.slice(eq + 1))
                jar.set(pair.slice(0, eq), pair.slice(eq + 1));
              else jar.delete(pair.slice(0, eq));
            }
            res.on("data", (chunk) => chunks.push(chunk));
            res.on("end", () =>
              resolve({
                status: res.statusCode,
                location: res.headers.location,
                body: Buffer.concat(chunks).toString(),
                headers: res.headers,
              }),
            );
          },
        );
        req.setTimeout(8000, () => req.destroy(new Error("fixture deadline")));
        req.on("error", reject);
        req.end(payload);
      });
    }
    const env = {
      ARRPILOT_RUNTIME_MODE: "production",
      ARRPILOT_PUBLIC_URL: origin,
      ARRPILOT_BIND_IP: "127.0.0.1",
      ARRPILOT_PORT: "8080",
      ARRPILOT_TRUST_PROXY: "127.0.0.1",
      ARRPILOT_DATA_PATH: data,
      ARRPILOT_BACKUP_PATH: backups,
      ARRPILOT_ENCRYPTION_KEY_FILE: seed.env.ARRPILOT_ENCRYPTION_KEY_FILE,
      ARRPILOT_SESSION_SECRET: "cd".repeat(32),
      ARRPILOT_SOURCE_APPROVAL_FILE: approval,
      ARRPILOT_PRODUCTION_MCP: "1",
      ARRPILOT_OAUTH_MANUAL_CLIENT_ID: client,
      ARRPILOT_OAUTH_MANUAL_REDIRECT_URI: callback,
    };
    try {
      runtime = await assembleProductionWebRuntime(env);
      backend = createBackend(
        (req, res) => void runtime.handler(req, res),
      ).listen(0, "127.0.0.1");
      await once(backend, "listening");
      const meta = await send("/.well-known/oauth-authorization-server");
      assert.equal(meta.status, 200, meta.body);
      const discovered = JSON.parse(meta.body);
      assert.equal(discovered.issuer, origin);
      assert.ok(discovered.code_challenge_methods_supported.includes("S256"));
      const registered = await send("/reg", {
        body: {
          client_name: "Fixture registered client",
          redirect_uris: [callback],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
          application_type: "web",
          scope: "library:read",
        },
      });
      assert.equal(registered.status, 201, registered.body);
      assert.match(
        JSON.parse(registered.body).client_id,
        /^aprod-[A-Za-z0-9_-]{32}$/u,
      );
      const verifier = "a".repeat(64),
        challenge = createHash("sha256").update(verifier).digest("base64url");
      const query = new URLSearchParams({
        client_id: client,
        redirect_uri: callback,
        response_type: "code",
        scope: "library:read",
        resource,
        code_challenge: challenge,
        code_challenge_method: "S256",
        state: "fixture-state",
      });
      let next = await send("/auth?" + query);
      assert.ok([302, 303].includes(next.status), next.body);
      let interaction = new URL(next.location, origin);
      assert.equal(interaction.origin, origin);
      assert.match(interaction.pathname, /^\/private-interaction\//u);
      const unauthenticated = await send(interaction.pathname);
      assert.equal(unauthenticated.status, 303);
      assert.match(unauthenticated.location, /^\/login#oauth-resume=/u);
      const login = await send("/login");
      assert.equal(login.status, 200);
      assert.ok(login.body.includes("oauth-resume"));
      assert.equal(
        (
          await send("/api/v1/demo/login/password", {
            body: { email: seed.email, password: seed.password },
          })
        ).status,
        204,
      );
      assert.equal(
        (
          await send("/api/v1/demo/login/totp", {
            body: { code: localPreviewFixtureCode() },
          })
        ).status,
        204,
      );
      const page = await send(interaction.pathname);
      assert.equal(page.status, 200, page.body);
      assert.ok(page.body.includes("Approved fixture"));
      assert.ok(!page.body.includes("Foreign fixture"));
      const csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(page.body)?.[1];
      assert.ok(csrf);
      const bad = await send(interaction.pathname, {
        form: { csrf: "a".repeat(64), decision: "approve", source },
      });
      assert.equal(bad.status, 403);
      next = await send(interaction.pathname, {
        form: { csrf, decision: "approve", source },
      });
      assert.ok([302, 303].includes(next.status), next.body);
      for (let i = 0; i < 5; i++) {
        const location = new URL(next.location, origin);
        if (location.origin !== origin) {
          assert.equal(location.origin, new URL(callback).origin);
          assert.equal(location.pathname, new URL(callback).pathname);
          assert.equal(location.searchParams.get("state"), "fixture-state");
          assert.equal(location.searchParams.get("iss"), origin);
          const code = location.searchParams.get("code");
          assert.ok(code);
          const token = await send("/token", {
            form: {
              grant_type: "authorization_code",
              client_id: client,
              code,
              redirect_uri: callback,
              code_verifier: verifier,
              resource,
            },
          });
          assert.equal(token.status, 200, token.body);
          const access = JSON.parse(token.body);
          assert.equal(access.expires_in, 900);
          assert.ok(access.access_token && access.refresh_token);
          // SDK initialize does not contact the fake Arr target. No real source
          // or vendor callback is ever contacted by this fixture.
          const init = await send("/mcp", {
            authorization: access.access_token,
            body: {
              jsonrpc: "2.0",
              id: 1,
              method: "initialize",
              params: {
                protocolVersion: "2025-11-25",
                capabilities: {},
                clientInfo: { name: "fixture", version: "1.0" },
              },
            },
            headers: { Accept: "application/json, text/event-stream" },
          });
          assert.equal(init.status, 200, init.body);
          const grantsView = await send("/api/v1/session/oauth-grants");
          assert.equal(grantsView.status, 200, grantsView.body);
          const grants = JSON.parse(grantsView.body);
          assert.equal(grants.items.length, 1);
          assert.equal(grants.items[0].clientKind, "manual-client");
          assert.equal(
            (
              await send("/api/v1/session/oauth-grants/revoke", {
                body: { id: grants.items[0].id, csrf: "a".repeat(64) },
              })
            ).status,
            403,
          );
          const refresh = await send("/token", {
            form: {
              grant_type: "refresh_token",
              client_id: client,
              refresh_token: access.refresh_token,
              resource,
            },
          });
          assert.equal(refresh.status, 200, refresh.body);
          const rotated = JSON.parse(refresh.body);
          assert.notEqual(rotated.refresh_token, access.refresh_token);
          const replay = await send("/token", {
            form: {
              grant_type: "refresh_token",
              client_id: client,
              refresh_token: access.refresh_token,
              resource,
            },
          });
          assert.equal(replay.status, 400, replay.body);
          assert.equal(JSON.parse(replay.body).error, "invalid_grant");
          const deniedMcp = await send("/mcp", {
            authorization: rotated.access_token,
            body: {
              jsonrpc: "2.0",
              id: 2,
              method: "initialize",
              params: {
                protocolVersion: "2025-11-25",
                capabilities: {},
                clientInfo: { name: "fixture", version: "1.0" },
              },
            },
            headers: { Accept: "application/json, text/event-stream" },
          });
          assert.equal(deniedMcp.status, 401, deniedMcp.body);
          assert.equal(
            JSON.parse((await send("/api/v1/session/oauth-grants")).body).items
              .length,
            0,
          );
          const notice = await send("/api/v1/private/account-security");
          assert.equal(notice.status, 200, notice.body);
          assert.ok(
            JSON.parse(notice.body).items.some(
              (row) => row.code === "oauth-refresh-replay",
            ),
          );
          return;
        }
        next = await send(location.pathname + location.search);
        assert.ok(
          [302, 303].includes(next.status),
          JSON.stringify({
            status: next.status,
            path: location.pathname,
            body: next.body,
          }),
        );
      }
      assert.fail("No admitted client callback");
    } finally {
      if (backend) await new Promise((resolve) => backend.close(resolve));
      await runtime?.close();
      await new Promise((resolve) => edge.close(resolve));
    }
  },
);
