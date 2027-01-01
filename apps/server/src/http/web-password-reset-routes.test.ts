import { Buffer } from "node:buffer";
import { once } from "node:events";
import { createServer, request, type IncomingHttpHeaders } from "node:http";
import { expect, test, vi } from "vitest";
import { createWebPasswordResetRoutes } from "./web-password-reset-routes.js";
import { webPasswordResetPage } from "./web-password-reset-page.js";

test("reset route is neutral and only accepts a bounded same-origin HTTPS POST through the admitted edge", async () => {
  const origin = "https://fixture.example.invalid",
    token = "apr1_" + "A".repeat(43),
    password = "fixture password",
    code = "123456";
  const service = { reset: vi.fn(async () => true), close: vi.fn() };
  const handler = createWebPasswordResetRoutes(
    { origin, proxyAddresses: ["127.0.0.1"] },
    service,
  );
  const server = createServer((req, res) => {
    void handler(req, res).then((ok) => {
      if (!ok) res.writeHead(404).end();
    });
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("fixture listener");
  const port = address.port;
  function send(
    path: string,
    body?: unknown,
    override: Record<string, string> = {},
  ) {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return new Promise<{
      status: number;
      body: string;
      headers: IncomingHttpHeaders;
    }>((resolve, reject) => {
      const req = request(
        {
          host: "127.0.0.1",
          port,
          path,
          method: payload ? "POST" : "GET",
          headers: {
            Host: "fixture.example.invalid",
            "X-Forwarded-Proto": "https",
            "X-Forwarded-For": "192.0.2.1",
            ...(payload
              ? {
                  Origin: origin,
                  "Sec-Fetch-Site": "same-origin",
                  "Content-Type": "application/json",
                  "Content-Length": Buffer.byteLength(payload),
                }
              : {}),
            ...override,
          },
        },
        (res) => {
          let text = "";
          res.setEncoding("utf8");
          res.on("data", (chunk) => {
            text += chunk;
          });
          res.on("end", () =>
            resolve({
              status: res.statusCode!,
              body: text,
              headers: res.headers,
            }),
          );
        },
      );
      req.on("error", reject);
      req.end(payload);
    });
  }
  try {
    const doc = await send("/password-reset");
    expect(doc.status).toBe(200);
    expect(doc.body).toBe(webPasswordResetPage.html);
    expect(doc.body).not.toContain(token);
    expect(doc.headers["cache-control"]).toBe("no-store");
    expect(doc.headers["referrer-policy"]).toBe("no-referrer");
    expect(doc.headers["content-security-policy"]).toContain(
      "default-src 'none'",
    );
    expect((await send("/password-reset?token=" + token)).status).toBe(404);
    expect((await send("/password-reset/" + token)).status).toBe(404);
    expect((await send("/api/v1/password-reset")).status).toBe(404);
    expect(
      (
        await send(
          "/api/v1/password-reset",
          { token, password, code },
          { Origin: "https://other.invalid" },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await send(
          "/api/v1/password-reset",
          { token, password, code },
          { "X-Forwarded-Unknown": "forged" },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await send("/api/v1/password-reset", {
          token,
          password,
          code,
          email: "fixture@example.invalid",
        })
      ).status,
    ).toBe(400);
    expect(service.reset).not.toHaveBeenCalled();
    const success = await send("/api/v1/password-reset", {
      token,
      password,
      code,
    });
    expect(success.status).toBe(204);
    expect(success.body).toBe("");
    expect(success.headers["set-cookie"]).toBeUndefined();
    expect(service.reset).toHaveBeenCalledExactlyOnceWith(
      "192.0.2.1",
      token,
      password,
      code,
      expect.any(AbortSignal),
    );
    service.reset.mockResolvedValue(false);
    const denied = await send("/api/v1/password-reset", {
      token,
      password,
      code,
    });
    expect(denied.status).toBe(400);
    expect(denied.body).toBe("");
    service.reset.mockRejectedValue(new Error(token));
    const failed = await send("/api/v1/password-reset", {
      token,
      password,
      code,
    });
    expect(failed.status).toBe(400);
    expect(failed.body).toBe("");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
