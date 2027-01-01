import { createSecretKey } from "node:crypto";
import { once } from "node:events";
import { createServer, request, type IncomingHttpHeaders } from "node:http";
import { expect, test, vi } from "vitest";
import { createWebInvitationRoutes } from "./web-invitation-routes.js";
import { webInvitationPage } from "./web-invitation-page.js";

const origin = "https://fixture.example.invalid";
const bearer = "ari1_" + "A".repeat(43);
const challenge = "wi1_" + "A".repeat(43);
const recipient = "fixture@example.invalid";
const seed = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const uri = "otpauth://totp/Fixture?secret=" + seed;

test("trusted-edge routes require exact origin and separate authenticated invitation cookie, not a login cookie", async () => {
  const enrollment = {
    begin: vi.fn(async () => ({
      challenge,
      email: recipient,
      role: "observer" as const,
    })),
    stage: vi.fn(async () => ({ setupUri: uri })),
    confirm: vi.fn(async () => true),
    cancel: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  };
  const handler = createWebInvitationRoutes(
    {
      origin,
      proxyAddresses: ["127.0.0.1"],
      cookieBindingKey: createSecretKey(Buffer.alloc(32, 6)),
    },
    enrollment,
  );
  const server = createServer((req, res) => {
    void handler(req, res).then((handled) => {
      if (!handled) res.writeHead(404).end();
    });
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("fixture listener");
  const port = address.port;
  function send(
    path: string,
    method = "GET",
    body?: unknown,
    extra: Record<string, string> = {},
  ) {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return new Promise<{
      status: number;
      headers: IncomingHttpHeaders;
      body: string;
    }>((resolve, reject) => {
      const req = request(
        {
          host: "127.0.0.1",
          port,
          path,
          method,
          headers: {
            Host: "fixture.example.invalid",
            "X-Forwarded-Proto": "https",
            "X-Forwarded-For": "192.0.2.1",
            ...(method === "POST"
              ? { Origin: origin, "Sec-Fetch-Site": "same-origin" }
              : {}),
            ...(payload
              ? {
                  "Content-Type": "application/json",
                  "Content-Length": String(Buffer.byteLength(payload)),
                }
              : {}),
            ...extra,
          },
        },
        (res) => {
          let result = "";
          res.setEncoding("utf8");
          res.on("data", (chunk) => {
            result += chunk;
          });
          res.on("end", () =>
            resolve({
              status: res.statusCode!,
              headers: res.headers,
              body: result,
            }),
          );
        },
      );
      req.on("error", reject);
      req.end(payload);
    });
  }
  try {
    const doc = await send("/invitation", "GET", undefined, {
      "Sec-Fetch-Site": "cross-site",
    });
    expect(doc.status).toBe(200);
    expect(doc.body).toBe(webInvitationPage.html);
    expect(doc.body).not.toContain(bearer);
    expect(doc.headers["cache-control"]).toBe("no-store");
    expect(doc.headers["referrer-policy"]).toBe("no-referrer");
    expect(doc.headers["content-security-policy"]).toContain(
      "default-src 'none'",
    );
    expect(doc.headers["set-cookie"]).toBeUndefined();
    expect(enrollment.begin).not.toHaveBeenCalled();
    expect((await send("/invitation?token=" + bearer)).status).toBe(404);
    expect((await send("/invitation/" + bearer)).status).toBe(404);
    expect(
      (
        await send(
          "/api/v1/invitation/begin",
          "POST",
          { token: bearer },
          { Origin: "https://other.invalid" },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await send(
          "/api/v1/invitation/begin",
          "POST",
          { token: bearer },
          { "X-Forwarded-Unknown": "forged" },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await send(
          "/api/v1/invitation/begin",
          "POST",
          { token: bearer },
          { "Sec-Fetch-Site": "cross-site" },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await send("/api/v1/invitation/begin", "POST", {
          token: bearer,
          email: recipient,
        })
      ).status,
    ).toBe(400);
    expect(enrollment.begin).not.toHaveBeenCalled();
    const admitted = await send("/api/v1/invitation/begin", "POST", {
      token: bearer,
    });
    expect(admitted.status).toBe(200);
    expect(JSON.parse(admitted.body)).toEqual({
      email: recipient,
      role: "observer",
    });
    expect(admitted.body).not.toContain(challenge);
    const cookie = admitted.headers["set-cookie"]![0]!;
    expect(cookie).toMatch(/^__Host-arrpilot-invitation=wi1_/u);
    expect(cookie).toContain("HttpOnly; SameSite=Strict; Secure; Max-Age=120");
    expect(enrollment.begin).toHaveBeenCalledWith("192.0.2.1", bearer);
    const pair = cookie.split(";")[0]!;
    expect(
      (
        await send("/api/v1/invitation/password", "POST", {
          password: "fixture-long-password",
        })
      ).status,
    ).toBe(400);
    expect(enrollment.stage).not.toHaveBeenCalled();
    const forged = pair.slice(0, -1) + (pair.endsWith("A") ? "E" : "A");
    expect(
      (
        await send(
          "/api/v1/invitation/password",
          "POST",
          { password: "fixture-long-password" },
          { Cookie: forged },
        )
      ).status,
    ).toBe(400);
    expect(enrollment.stage).not.toHaveBeenCalled();
    const staged = await send(
      "/api/v1/invitation/password",
      "POST",
      { password: "fixture-long-password" },
      { Cookie: pair },
    );
    expect(staged.status).toBe(200);
    expect(JSON.parse(staged.body)).toEqual({ setupUri: uri });
    expect(enrollment.stage).toHaveBeenCalledWith(
      "192.0.2.1",
      challenge,
      "fixture-long-password",
      false,
    );
    const confirmed = await send(
      "/api/v1/invitation/confirm",
      "POST",
      { code: "123456" },
      { Cookie: pair },
    );
    expect(confirmed.status).toBe(204);
    expect(confirmed.body).toBe("");
    expect(confirmed.headers["set-cookie"]![0]).toBe(
      "__Host-arrpilot-invitation=; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=0",
    );
    expect(enrollment.confirm).toHaveBeenCalledWith(
      "192.0.2.1",
      challenge,
      "123456",
    );
    const cancelled = await send(
      "/api/v1/invitation/cancel",
      "POST",
      {},
      { Cookie: pair },
    );
    expect(cancelled.status).toBe(204);
    expect(enrollment.cancel).toHaveBeenCalledWith("192.0.2.1", challenge);
    expect((await send("/api/v1/invitation/confirm")).status).toBe(404);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
