import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "vitest";
import { buildApp } from "../app.js";

const origin = "https://arrpilot.example.test:8443";
const trustedProxyTransport = { origin, proxyAddresses: ["127.0.0.1"] };
const good = [
  "Host",
  "arrpilot.example.test:8443",
  "X-Forwarded-Proto",
  "https",
  "X-Forwarded-For",
  "192.0.2.31",
];

test("the opt-in transport checks real request envelopes before dispatch", async () => {
  const accepted = buildApp({ trustedProxyTransport });
  const untrusted = buildApp({
    trustedProxyTransport: { origin, proxyAddresses: ["192.0.2.2"] },
  });
  const direct = buildApp();
  const apps = [accepted, untrusted, direct];
  const send = (app: (typeof apps)[number], headers?: string[]) =>
    new Promise<{ status: number | undefined; body: string }>(
      (resolve, reject) => {
        const address = app.server.address() as AddressInfo;
        const req = request(
          {
            hostname: "127.0.0.1",
            port: address.port,
            path: "/health/live",
            headers,
          },
          (res) => {
            res.setEncoding("utf8");
            let body = "";
            res.on("data", (chunk: string) => {
              body += chunk;
            });
            res.on("error", reject);
            res.on("end", () => {
              resolve({ status: res.statusCode, body });
            });
          },
        );
        req.on("error", reject);
        req.end();
      },
    );
  try {
    await Promise.all(
      apps.map((app) => app.listen({ host: "127.0.0.1", port: 0 })),
    );
    expect((await send(direct)).status).toBe(200);
    expect((await send(accepted, good)).status).toBe(200);
    expect(await send(untrusted, good)).toEqual({ status: 403, body: "" });
    for (const headers of [
      undefined,
      good.slice(0, -2),
      [...good, "X-Forwarded-For", "192.0.2.32"],
      [...good, "Forwarded", "proto=https"],
      good.map((value) => (value === "https" ? "http" : value)),
      good.map((value) =>
        value === "arrpilot.example.test:8443" ? "other.example.test" : value,
      ),
    ]) {
      expect(await send(accepted, headers)).toEqual({ status: 403, body: "" });
    }
  } finally {
    await Promise.all(apps.map((app) => app.close()));
  }
});

test("construction refuses missing proxy peers without starting a listener", () => {
  expect(() =>
    buildApp({ trustedProxyTransport: { origin, proxyAddresses: [] } }),
  ).toThrow("Invalid web authentication proxy addresses");
});
