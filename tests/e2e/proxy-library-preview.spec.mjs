import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { URL } from "node:url";
import { expect, test } from "@playwright/test";
import { buildApp } from "../../apps/server/dist/app.js";
import { createPrivateWebLogin } from "../../apps/server/dist/application/private-web-login.js";
import { loadLocalWebPreviewBundle } from "../../apps/server/dist/infrastructure/local-web-preview-bundle.js";

// This exception is scoped to the test's own ephemeral loopback certificate.
test.use({ ignoreHTTPSErrors: true });

test("private HTTPS library uses a real browser, and never shows data before both factors", async ({
  page,
}) => {
  const host = "127.0.0.1";
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-browser-tls-"));
  const email = "browser-fixture@example.test";
  const password = "Fictitious browser fixture passphrase";
  const proof = Object.freeze({});
  const sessionToken = "ws1_" + "A".repeat(43);
  const title = "Série fictive HTTPS";
  let allowed = true;
  let catalogueReads = 0;
  let backendPort;
  let edge;
  let app;
  const edgeSockets = new Set();
  const login = createPrivateWebLogin(
    {
      async issueWebLoginPasswordProof(_challenge, account, phrase) {
        return account === email && phrase === password ? proof : null;
      },
      async cancelWebLoginPasswordProof() {},
      async completeWebLoginTotp(_challenge, supplied, code) {
        return supplied === proof && code === "123456"
          ? { token: sessionToken }
          : null;
      },
    },
    () => null,
  );
  try {
    const keyFile = join(dir, "temp.key");
    const certFile = join(dir, "temp.pem");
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
        "/CN=arrpilot.browser-rehearsal.test",
        "-addext",
        "subjectAltName=IP:127.0.0.1",
        "-keyout",
        keyFile,
        "-out",
        certFile,
      ],
      { stdio: "ignore", timeout: 5000 },
    );
    edge = createServer(
      {
        key: await readFile(keyFile),
        cert: await readFile(certFile),
      },
      (incoming, response) => {
        if (backendPort === undefined) {
          response.writeHead(503).end();
          return;
        }
        const headers = {
          host: incoming.headers.host,
          "x-forwarded-proto": "https",
          "x-forwarded-for": "192.0.2.31",
        };
        for (const header of [
          "origin",
          "sec-fetch-site",
          "cookie",
          "content-type",
          "content-length",
        ]) {
          const value = incoming.headers[header];
          if (typeof value === "string") headers[header] = value;
        }
        const outgoing = httpRequest(
          {
            hostname: host,
            port: backendPort,
            path: incoming.url,
            method: incoming.method,
            headers,
          },
          (reply) => {
            response.writeHead(reply.statusCode ?? 502, reply.headers);
            reply.pipe(response);
          },
        );
        outgoing.once("error", () => response.writeHead(502).end());
        incoming.pipe(outgoing);
      },
    );
    edge.on("connection", (socket) => {
      edgeSockets.add(socket);
      socket.once("close", () => edgeSockets.delete(socket));
    });
    const listening = once(edge, "listening");
    edge.listen(0, host);
    await listening;
    const origin = "https://" + host + ":" + edge.address().port;
    app = buildApp({
      trustedProxyTransport: { origin, proxyAddresses: [host] },
      proxyBrowserSession: {
        login,
        page: await loadLocalWebPreviewBundle(),
        resolveSession: async (token) =>
          allowed && token === sessionToken
            ? { userId: "browser-fixture" }
            : null,
        async readLibrary(actor) {
          expect(actor).toBe("browser-fixture");
          catalogueReads++;
          return {
            sources: [
              {
                id: "sonarr-test",
                kind: "sonarr",
                status: "available",
                library: {
                  series: [{ id: 1, title, year: 2026, monitored: true }],
                },
              },
              { id: "radarr-test", kind: "radarr", status: "unavailable" },
            ],
          };
        },
      },
    });
    await app.listen({ host, port: 0 });
    backendPort = app.server.address().port;
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : route.abort(),
    );
    const api = origin + "/api/v1/demo/library";
    expect((await page.request.get(api)).status()).toBe(401);
    await page.goto(origin);
    await expect(page).toHaveURL(origin + "/login");
    await page.getByLabel("Adresse e-mail").fill(email);
    await page.getByLabel("Mot de passe").fill(password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(page.getByLabel("Code de vérification")).toBeVisible();
    expect((await page.request.get(api)).status()).toBe(401);
    expect(catalogueReads).toBe(0);
    await page.getByLabel("Code de vérification").fill("111111");
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(page.getByRole("status")).toContainText("Code refusé");
    await page.getByLabel("Code de vérification").fill("123456");
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(
      page.getByRole("heading", { name: "Catalogue privé" }),
    ).toBeVisible();
    await expect(page.getByText(title, { exact: false })).toBeVisible();
    await expect(page.getByText("Source indisponible.")).toBeVisible();
    const cookies = await page.context().cookies(origin);
    expect(
      cookies.map(({ name, httpOnly, secure }) => ({ name, httpOnly, secure })),
    ).toEqual([
      { name: "__Host-arrpilot-session", httpOnly: true, secure: true },
    ]);
    await page.getByLabel("Langue").selectOption("en");
    await expect(
      page.getByRole("heading", { name: "Private catalogue" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
    ).toBe(true);
    allowed = false;
    await page.getByRole("button", { name: "Refresh" }).click();
    await expect(page).toHaveURL(origin + "/login");
    await expect(page.getByText(title, { exact: false })).toHaveCount(0);
  } finally {
    try {
      if (edge?.listening)
        await new Promise((resolve, reject) => {
          edge.close((error) => (error ? reject(error) : resolve()));
          for (const socket of edgeSockets) socket.destroy();
        });
    } finally {
      try {
        await app?.close();
        await login.close();
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }
  }
});
