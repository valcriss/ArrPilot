import { Buffer } from "node:buffer";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import process from "node:process";
import { URL } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope } from "@arrpilot/security";
import { initializeOfflineAdministrator } from "../dist/infrastructure/offline-bootstrap.js";
import { createPrivateWebLogin } from "../dist/application/private-web-login.js";
import { resolveWebSession } from "../dist/application/resolve-web-session.js";
import { createDemoSeriesMcpHandler } from "../dist/http/demo-series-mcp.js";
import { createLocalWebLoginRoutes } from "../dist/http/local-web-login-routes.js";
import { collectDemoLibraries } from "../dist/application/demo-library-sources.js";
import { fixture } from "./bootstrap-fixture.mjs";
import {
  readDemoMoviesFromLocalHttp,
  readDemoSeriesFromLocalHttp,
  readDemoSecondSonarr,
  readDemoUnavailableSonarr,
} from "./arr-http-fixtures.mjs";

const seed = Buffer.from("12345678901234567890", "ascii"); // RFC 4226 public test vector only

function fixtureCode() {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac("sha1", seed).update(counter).digest();
  return String(
    (digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1_000_000,
  ).padStart(6, "0");
}

const output = new URL("../../web/dist/", import.meta.url);

async function assetsForFixture() {
  const index = await readFile(new URL("index.html", output), "utf8");
  if (!index.includes('<div id="root"></div>'))
    throw new Error("Missing demo root");
  const names = await readdir(new URL("assets/", output));
  const assets = new Map();
  for (const name of names) {
    if (!/^[\w-]+\.(?:js|css)$/.test(name)) continue;
    assets.set("/assets/" + name, {
      body: await readFile(new URL("assets/" + name, output)),
      contentType: name.endsWith(".js")
        ? "text/javascript; charset=utf-8"
        : "text/css; charset=utf-8",
    });
  }
  return {
    html: index.replace(
      '<div id="root"></div>',
      '<div id="root" data-sonarr-fixture data-radarr-fixture data-library-fixture></div>',
    ),
    assets,
  };
}

async function serveFixture() {
  const cleanup = [];
  let release;
  let login;
  let mcp;
  let routes;
  let origin;
  const token = randomBytes(32).toString("base64url");
  const expected = Buffer.from("Bearer " + token);
  const server = createServer((request, response) => {
    if (request.url === "/mcp") {
      void serveMcp(request, response);
      return;
    }
    void routes(request, response);
  });
  async function serveMcp(request, response) {
    const reply = (code) => {
      if (!response.destroyed && !response.headersSent)
        response
          .writeHead(code, { "Cache-Control": "no-store", Connection: "close" })
          .end();
    };
    try {
      const sock = request.socket;
      const auth = Buffer.from(request.headers.authorization ?? "");
      const allowedKeys = [
        "accept",
        "content-type",
        "mcp-protocol-version",
        "mcp-session-id",
      ];
      const headers = new globalThis.Headers();
      let host;
      let browserOrigin;
      let sawAuth = false;
      for (let i = 0; i < request.rawHeaders.length; i += 2) {
        const name = request.rawHeaders[i].toLowerCase();
        const value = request.rawHeaders[i + 1];
        if (name === "authorization") {
          if (sawAuth) return reply(400);
          sawAuth = true;
        } else if (name === "host") {
          if (host !== undefined) return reply(400);
          host = value;
        } else if (name === "origin") {
          if (browserOrigin !== undefined) return reply(400);
          browserOrigin = value;
        } else if (allowedKeys.includes(name)) {
          if (headers.has(name)) return reply(400);
          headers.set(name, value);
        } else if (
          name === "forwarded" ||
          name === "via" ||
          name === "x-real-ip" ||
          name.startsWith("x-forwarded-")
        ) {
          return reply(403);
        }
      }
      if (
        request.method !== "POST" ||
        sock.localAddress !== "127.0.0.1" ||
        sock.remoteAddress !== "127.0.0.1" ||
        host !== new URL(origin).host ||
        (browserOrigin !== undefined && browserOrigin !== origin)
      )
        return reply(403);
      if (auth.length !== expected.length || !timingSafeEqual(auth, expected))
        return reply(401);
      const declared = request.headers["content-length"];
      if (
        !declared ||
        !/^[1-9][0-9]{0,3}$/.test(declared) ||
        Number(declared) > 8192
      )
        return reply(413);
      const parts = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > Number(declared)) return reply(413);
        parts.push(chunk);
      }
      if (size !== Number(declared)) return reply(400);
      const result = await mcp.fetch(
        new globalThis.Request(origin + "/mcp", {
          method: "POST",
          headers,
          body: Buffer.concat(parts, size),
        }),
      );
      response.writeHead(result.status, {
        ...Object.fromEntries(result.headers),
        "Cache-Control": "no-store",
        Connection: "close",
      });
      if (result.body === null) response.end();
      else await pipeline(Readable.fromWeb(result.body), response);
    } catch {
      reply(503);
    }
  }

  try {
    const page = await assetsForFixture();
    const sources = await collectDemoLibraries([
      { id: "sonarr-main", kind: "sonarr", read: readDemoSeriesFromLocalHttp },
      { id: "sonarr-east", kind: "sonarr", read: readDemoSecondSonarr },
      { id: "sonarr-offline", kind: "sonarr", read: readDemoUnavailableSonarr },
      { id: "radarr-main", kind: "radarr", read: readDemoMoviesFromLocalHttp },
    ]);
    const series = sources.find((source) => source.id === "sonarr-main");
    const movies = sources.find((source) => source.id === "radarr-main");
    if (series?.status !== "available" || movies?.status !== "available") {
      throw new Error("Missing required demo library");
    }
    const readSeries = () => series.library;
    const readMovies = () => movies.library;
    const readLibrary = () => ({ sources });
    const { file, input, withDb } = await fixture({
      after: (dispose) => cleanup.push(dispose),
    });
    const admin = await initializeOfflineAdministrator(file, input);
    if (admin.kind !== "created")
      throw new Error("Cannot seed demo administrator");
    const vault = createSecretEnvelope(
      "fixture-key",
      new Map([["fixture-key", randomBytes(32)]]),
    );
    const recordId = "fixture-demo-factor";
    const enrolled = Date.now() - 90_000;
    const secret = vault.seal(seed, {
      purpose: "totp",
      ownerId: admin.id,
      recordId,
    });
    withDb((db) =>
      db
        .prepare(
          "INSERT INTO totp_factors (id,user_id,secret_envelope,created_at_ms,confirmed_at_ms,last_accepted_step) VALUES (?,?,?,?,?,?)",
        )
        .run(
          recordId,
          admin.id,
          secret,
          enrolled,
          enrolled,
          Math.floor(enrolled / 30_000),
        ),
    );
    const lease = await acquireStartupDatabase(file);
    if (lease.status !== "verified")
      throw new Error("Demo database unavailable");
    release = lease.release;
    login = createPrivateWebLogin(lease, vault.open);
    mcp = createDemoSeriesMcpHandler(readSeries, readMovies, readLibrary);
    const listening = once(server, "listening");
    server.listen(0, "127.0.0.1");
    await listening;
    const { port } = server.address();
    origin = "http://127.0.0.1:" + port;
    routes = createLocalWebLoginRoutes({
      port,
      login,
      page,
      readSeries,
      readMovies,
      readLibrary,
      resolveSession: (cookie) =>
        resolveWebSession(cookie, lease.readWebSession),
    });
    const stop = Promise.withResolvers();
    process.once("SIGINT", stop.resolve);
    process.once("SIGTERM", stop.resolve);
    // Deliberate terminal handoff for a disposable localhost fixture. No real credentials.
    process.stdout.write(
      JSON.stringify({
        url: origin,
        email: "fixture.admin@xn--exmple-cua.invalid",
        password: input.password,
        mcpUrl: origin + "/mcp",
        fixtureMcpToken: token,
      }) + "\n",
    );
    await stop.promise;
  } finally {
    server.closeAllConnections();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    await mcp?.close();
    await login?.close();
    await release?.();
    for (const dispose of cleanup.reverse()) await dispose();
    expected.fill(0);
  }
}

if (process.argv.length === 3 && process.argv[2] === "--code") {
  process.stdout.write(fixtureCode() + "\n");
} else if (process.argv.length === 2) {
  try {
    await serveFixture();
  } catch {
    process.stderr.write(
      "Démonstration indisponible : construire le dépôt et vérifier les fixtures.\n",
    );
    process.exitCode = 1;
  }
} else {
  process.exitCode = 2;
}
