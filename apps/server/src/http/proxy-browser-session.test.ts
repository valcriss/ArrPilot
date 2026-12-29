import { demoLibraryPath } from "@arrpilot/core";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { createServer, request as httpsRequest } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { buildApp } from "../app.js";
import { createPrivateWebLogin } from "../application/private-web-login.js";

type Store = Parameters<typeof createPrivateWebLogin>[0];
const proof = Object.freeze({}) as NonNullable<
  Awaited<ReturnType<Store["issueWebLoginPasswordProof"]>>
>;
const hostname = "arrpilot.example.test";
const fixtureSession = "ws1_" + "A".repeat(43);

test("proxy-only session cannot be attached to the default local transport", () => {
  const login = createPrivateWebLogin(
    {
      issueWebLoginPasswordProof: async () => null,
      cancelWebLoginPasswordProof: async () => {},
      completeWebLoginTotp: async () => null,
    },
    () => null,
  );
  expect(() =>
    buildApp({
      proxyBrowserSession: { login, resolveSession: async () => null },
    }),
  ).toThrow("Browser sessions require trusted proxy transport.");
});

test(
  "password and second factor yield a secure session through a real local TLS edge",
  { timeout: 15_000 },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "arrpilot-proxy-browser-"));
    const keyFile = join(directory, "fixture.key");
    const certFile = join(directory, "fixture.pem");
    const factors = {
      issueWebLoginPasswordProof: vi.fn<Store["issueWebLoginPasswordProof"]>(
        async (_attempt, email, password) =>
          email === "fixture@example.test" &&
          password === "A fictitious passphrase"
            ? proof
            : null,
      ),
      cancelWebLoginPasswordProof: vi.fn<Store["cancelWebLoginPasswordProof"]>(
        async () => {},
      ),
      completeWebLoginTotp: vi.fn<Store["completeWebLoginTotp"]>(
        async (_attempt, _proof, code) =>
          code === "123456" ? { token: fixtureSession } : null,
      ),
    };
    const login = createPrivateWebLogin(factors, () => null);
    const beginBrowser = vi.fn(login.beginBrowser);
    const completeBrowser = vi.fn(login.completeBrowser);
    const resolveSession = vi.fn(async (token: string) =>
      token === fixtureSession ? { userId: "synthetic-account" } : null,
    );
    const readLibrary = vi.fn(async (actor: string) =>
      actor === "synthetic-account" ? { sources: [] } : null,
    );
    let app: ReturnType<typeof buildApp> | undefined;
    let backend: AddressInfo | undefined;
    let edge: ReturnType<typeof createServer> | undefined;
    try {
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
      edge = createServer({ key, cert }, (incoming, response) => {
        if (!backend) {
          response.writeHead(503).end();
          return;
        }
        const rawHeaders = [
          "Host",
          incoming.headers.host ?? "",
          "X-Forwarded-Proto",
          "https",
          "X-Forwarded-For",
          incoming.socket.remoteAddress ?? "",
        ];
        for (const header of [
          "origin",
          "sec-fetch-site",
          "sec-fetch-mode",
          "sec-fetch-dest",
          "sec-fetch-user",
          "cookie",
          "content-type",
          "content-length",
        ]) {
          const value = incoming.headers[header];
          if (typeof value === "string") rawHeaders.push(header, value);
        }
        const outgoing = httpRequest(
          {
            hostname: "127.0.0.1",
            port: backend.port,
            path: incoming.url,
            method: incoming.method,
            headers: rawHeaders,
          },
          (reply) => {
            response.writeHead(reply.statusCode ?? 502, reply.headers);
            reply.pipe(response);
          },
        );
        outgoing.once("error", () => response.writeHead(502).end());
        incoming.pipe(outgoing);
      });
      const proxy = edge;
      await new Promise<void>((resolve, reject) => {
        proxy.once("error", reject);
        proxy.listen(0, "127.0.0.1", resolve);
      });
      const port = (proxy.address() as AddressInfo).port;
      const origin = "https://" + hostname + ":" + port;
      app = buildApp({
        trustedProxyTransport: { origin, proxyAddresses: ["127.0.0.1"] },
        proxyBrowserSession: {
          login: {
            beginBrowser,
            completeBrowser,
            cancelBrowser: login.cancelBrowser,
          },
          resolveSession,
          readLibrary,
          page: {
            html: '<div id="root" data-packaged-preview></div>',
            assets: new Map([
              [
                "/assets/fake.js",
                {
                  contentType: "text/javascript; charset=utf-8",
                  body: Buffer.from("/* fixture asset */"),
                },
              ],
            ]),
          },
        },
      });
      await app.listen({ host: "127.0.0.1", port: 0 });
      backend = app.server.address() as AddressInfo;

      type Result = {
        status: number | undefined;
        cookies: string[];
        cache?: string | undefined;
        location?: string | undefined;
        policy?: string | undefined;
        body: string;
      };
      function send(
        path: string,
        value?: object,
        cookie?: string,
        from = origin,
        pagePath?: string,
        browserHeaders: Record<string, string | undefined> = {},
      ): Promise<Result> {
        const body = value === undefined ? undefined : JSON.stringify(value);
        const headers = {
          host: hostname + ":" + port,
          origin: from,
          "sec-fetch-site": "same-origin",
          ...browserHeaders,
          ...(cookie === undefined ? {} : { cookie }),
          ...(body === undefined
            ? {}
            : {
                "content-type": "application/json",
                "content-length": Buffer.byteLength(body),
              }),
        };
        return new Promise((resolve, reject) => {
          const req = httpsRequest(
            {
              hostname: "127.0.0.1",
              port,
              servername: hostname,
              ca: cert,
              method: body === undefined ? "GET" : "POST",
              path:
                pagePath ??
                (path === demoLibraryPath ? path : "/api/v1/session" + path),
              headers: Object.fromEntries(
                Object.entries(headers).filter(
                  (entry): entry is [string, string | number] =>
                    entry[1] !== undefined,
                ),
              ),
            },
            (res) => {
              let body = "";
              res.setEncoding("utf8");
              res.on("data", (chunk: string) => {
                body += chunk;
              });
              res.once("end", () =>
                resolve({
                  status: res.statusCode,
                  cookies: res.headers["set-cookie"] ?? [],
                  cache: res.headers["cache-control"],
                  location: res.headers.location,
                  policy:
                    typeof res.headers["content-security-policy"] === "string"
                      ? res.headers["content-security-policy"]
                      : undefined,
                  body,
                }),
              );
              res.once("error", reject);
            },
          );
          req.setTimeout(3000, () =>
            req.destroy(new Error("Fixture request timed out")),
          );
          req.once("error", reject);
          req.end(body);
        });
      }
      const credentials = {
        email: "fixture@example.test",
        password: "A fictitious passphrase",
      };
      expect((await send("")).status).toBe(401);
      const navigate = (path: string, session?: string) =>
        send("", undefined, session, origin, path);
      expect(await navigate("/")).toMatchObject({
        status: 303,
        location: "/login",
        cache: "no-store",
      });
      const loginPage = await navigate("/login");
      expect(loginPage).toMatchObject({ status: 200, cache: "no-store" });
      expect(loginPage.policy).toContain("script-src 'sha256-");
      expect(loginPage.body).toContain('"/api/v1/session/"');
      expect(loginPage.body).not.toContain("#oauth-consent");
      const crossNavigation = {
        origin: undefined,
        "sec-fetch-site": "cross-site",
        "sec-fetch-mode": "navigate",
        "sec-fetch-dest": "document",
        "sec-fetch-user": "?1",
      };
      expect(
        (
          await send(
            "",
            undefined,
            undefined,
            origin,
            "/login",
            crossNavigation,
          )
        ).status,
      ).toBe(200);
      expect(
        (
          await send(
            "",
            undefined,
            undefined,
            origin,
            "/login?unexpected=1",
            crossNavigation,
          )
        ).status,
      ).toBe(403);
      expect(
        (await send("", undefined, undefined, origin, "/", crossNavigation))
          .status,
      ).toBe(403);
      expect(
        (
          await send("", undefined, undefined, origin, "/login", {
            ...crossNavigation,
            "sec-fetch-user": undefined,
          })
        ).status,
      ).toBe(403);

      expect(await navigate("/assets/fake.js")).toMatchObject({
        status: 200,
        body: "/* fixture asset */",
      });
      expect((await navigate("/assets/missing.js")).status).toBe(404);
      expect((await send(demoLibraryPath)).status).toBe(401);
      expect(
        (
          await send(
            "/password",
            credentials,
            undefined,
            "https://other.example.test",
          )
        ).status,
      ).toBe(403);
      expect(factors.issueWebLoginPasswordProof).not.toHaveBeenCalled();
      const begun = await send(
        "/password",
        credentials,
        undefined,
        origin,
        undefined,
        { "x-forwarded-for": "203.0.113.88" },
      );
      expect(begun.status).toBe(204);
      expect(beginBrowser).toHaveBeenCalledExactlyOnceWith({
        peerIp: "127.0.0.1",
        ...credentials,
      });
      expect(begun.cache).toBe("no-store");
      expect(begun.cookies[0]).toMatch(
        /^__Host-arrpilot-challenge=.*; Path=\/; HttpOnly; SameSite=Lax; Secure; Max-Age=/u,
      );
      const pending = begun.cookies[0]!.split(";")[0]!;
      expect((await send("", undefined, pending)).status).toBe(401);
      expect((await send(demoLibraryPath, undefined, pending)).status).toBe(
        401,
      );
      expect(readLibrary).not.toHaveBeenCalled();
      expect((await navigate("/", pending)).status).toBe(303);
      expect((await send("/totp", { code: "111111" }, pending)).status).toBe(
        401,
      );
      const signedIn = await send("/totp", { code: "123456" }, pending);
      expect(signedIn.status).toBe(204);
      expect(completeBrowser).toHaveBeenLastCalledWith(
        "127.0.0.1",
        expect.any(String),
        "123456",
      );
      expect(signedIn.cookies).toHaveLength(2);
      expect(signedIn.cookies[0]).toMatch(
        /^__Host-arrpilot-challenge=; .*; Max-Age=0$/u,
      );
      expect(signedIn.cookies[1]).toMatch(
        /^__Host-arrpilot-session=.*; Path=\/; HttpOnly; SameSite=Lax; Secure; Max-Age=900$/u,
      );
      const session = signedIn.cookies[1]!.split(";")[0]!;
      expect((await send("", undefined, session)).status).toBe(204);
      expect(resolveSession).toHaveBeenCalledExactlyOnceWith(fixtureSession);
      expect(await navigate("/", session)).toMatchObject({
        status: 200,
        cache: "no-store",
        body: '<div id="root" data-proxy-library-preview></div>',
      });
      expect((await send(demoLibraryPath, undefined, session)).status).toBe(
        200,
      );
      expect(readLibrary).toHaveBeenCalledExactlyOnceWith("synthetic-account");
      const previousReads = readLibrary.mock.calls.length;
      expect(
        (
          await send(
            demoLibraryPath,
            undefined,
            session,
            "https://other.example.test",
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await send(
            demoLibraryPath,
            undefined,
            session,
            origin,
            undefined,
            crossNavigation,
          )
        ).status,
      ).toBe(403);
      expect(readLibrary.mock.calls).toHaveLength(previousReads);

      expect((await send("/totp", { code: "123456" }, pending)).status).toBe(
        401,
      );
      expect(factors.completeWebLoginTotp).toHaveBeenCalledTimes(2);
      readLibrary.mockImplementationOnce(async () => {
        resolveSession.mockResolvedValueOnce(null);
        return { sources: [] };
      });
      const revokedDuringRead = await send(demoLibraryPath, undefined, session);
      expect(revokedDuringRead).toMatchObject({ status: 401, body: "" });
    } finally {
      await login.close();
      if (edge?.listening)
        await new Promise<void>((resolve, reject) =>
          edge!.close((error) => (error ? reject(error) : resolve())),
        );
      await app?.close();
      await rm(directory, { recursive: true, force: true });
    }
  },
);
