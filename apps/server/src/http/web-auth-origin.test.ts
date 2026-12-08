import { createServer } from "node:http";
import { once } from "node:events";
import { expect, test } from "vitest";
import { createWebAuthOriginPolicy } from "./web-auth-origin.js";

const origin = "https://arrpilot.example.test:8443";
const request = {
  method: "POST",
  socket: { encrypted: true, localPort: 8443 },
  rawHeaders: ["Host", "ArrPilot.example.test:8443", "Origin", origin],
};
const tlsPolicy = () =>
  createWebAuthOriginPolicy({ origin, transport: "direct-https" });

test("origin configuration fails closed and never reports its raw value", () => {
  expect(createWebAuthOriginPolicy()(request)).toBe(false);
  for (const value of [
    "unrecognized-private-value",
    "https://alice:private@example.test",
    "https://example.test/",
    "https://example.test/path",
    "https://example.test?test",
    "https://example.test#test",
    "https://example.test:443",
    "https://EXAMPLE.test",
    "https://example.test.",
    "http://127.0.0.1:8080",
    "ftp://example.test",
    "file:///test",
  ]) {
    expect(() =>
      createWebAuthOriginPolicy({ origin: value, transport: "direct-https" }),
    ).toThrow(/^Invalid web authentication origin$/);
  }
  for (const value of [
    "https://127.0.0.1",
    "http://localhost:3000",
    "http://192.0.2.3",
    "http://127.0.0.2",
  ]) {
    expect(() =>
      createWebAuthOriginPolicy({
        origin: value,
        transport: "loopback-development",
      }),
    ).toThrow(/^Invalid web authentication origin$/);
  }
});

test("direct HTTPS requires the exact origin, authority, POST and the TLS socket", () => {
  const allows = tlsPolicy();
  expect(
    allows({
      method: request.method,
      rawHeaders: request.rawHeaders,
      socket: request.socket,
    }),
  ).toBe(true);
  expect(
    allows({
      ...request,
      rawHeaders: [...request.rawHeaders, "Sec-Fetch-Site", "same-origin"],
    }),
  ).toBe(true);
  expect(allows({ ...request, method: "GET" })).toBe(false);
  expect(allows({ ...request, socket: { encrypted: false } })).toBe(false);
  for (const rawHeaders of [
    [],
    ["Host", "arrpilot.example.test:8443"],
    ["Origin", origin],
    ["Host", "arrpilot.example.test", "Origin", origin],
    ["Host", request.rawHeaders[1]!, "Origin", "null"],
    ["Host", request.rawHeaders[1]!, "Origin", "https://example.test:8443"],
    ["Host", request.rawHeaders[1]!, "Origin", origin + " "],
    ["Host", request.rawHeaders[1]!, "Origin", origin + ", " + origin],
    [...request.rawHeaders, "Sec-Fetch-Site", "cross-site"],
    [...request.rawHeaders, "Sec-Fetch-Site", "same-site"],
    [...request.rawHeaders, "Sec-Fetch-Site", "none"],
    [...request.rawHeaders, "Origin", origin],
    [...request.rawHeaders, "host", request.rawHeaders[1]!],
    [
      ...request.rawHeaders,
      "Sec-Fetch-Site",
      "same-origin",
      "sec-fetch-site",
      "same-origin",
    ],
    [...request.rawHeaders, "Other"],
  ])
    expect(allows({ ...request, rawHeaders })).toBe(false);
});

test("the direct policy never trusts proxy headers or relay hints", () => {
  const allows = tlsPolicy();
  for (const [field, value] of [
    ["Forwarded", "proto=https"],
    ["X-Forwarded-Proto", "https"],
    ["X-Forwarded-For", "192.0.2.31"],
    ["X-Forwarded-Host", "arrpilot.example.test:8443"],
    ["X-Real-IP", "192.0.2.31"],
    ["Via", "1.1 fixture"],
  ] as const) {
    expect(
      allows({ ...request, rawHeaders: [...request.rawHeaders, field, value] }),
    ).toBe(false);
    expect(
      allows({
        ...request,
        socket: {},
        rawHeaders: [...request.rawHeaders, field, value],
      }),
    ).toBe(false);
  }
});

test("cleartext exists only with explicit loopback development mode and a matching socket", () => {
  for (const [host, address] of [
    ["127.0.0.1", "127.0.0.1"],
    ["[::1]", "::1"],
  ] as const) {
    const authority = host + ":3000";
    const origin = "http://" + authority;
    const allows = createWebAuthOriginPolicy({
      origin,
      transport: "loopback-development",
    });
    const direct = {
      method: "POST",
      rawHeaders: [
        "Host",
        authority,
        "Origin",
        origin,
        "Sec-Fetch-Site",
        "same-origin",
      ],
      socket: {
        localPort: 3000,
        localAddress: address,
        remoteAddress: address,
      },
    };
    expect(allows(direct)).toBe(true);
    for (const patch of [
      { encrypted: true },
      { localPort: 3001 },
      { localAddress: "0.0.0.0" },
      { remoteAddress: "192.0.2.3" },
    ])
      expect(
        allows({ ...direct, socket: { ...direct.socket, ...patch } }),
      ).toBe(false);
  }
});

test("the development guard admits a real loopback POST before dispatch", async () => {
  let allows: ReturnType<typeof createWebAuthOriginPolicy>;
  let dispatched = 0;
  const server = createServer((request, response) => {
    if (
      !allows({
        method: request.method,
        rawHeaders: request.rawHeaders,
        socket: request.socket,
      })
    )
      return response.writeHead(403, { Connection: "close" }).end();
    dispatched += 1;
    return response.writeHead(204, { Connection: "close" }).end();
  });
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const address = server.address();
    if (address === null || typeof address === "string")
      throw new Error("Missing local socket");
    const origin = "http://127.0.0.1:" + address.port;
    allows = createWebAuthOriginPolicy({
      origin,
      transport: "loopback-development",
    });
    expect((await fetch(origin, { method: "POST" })).status).toBe(403);
    expect(dispatched).toBe(0);
    expect(
      (await fetch(origin, { method: "POST", headers: { Origin: origin } }))
        .status,
    ).toBe(204);
    expect(dispatched).toBe(1);
  } finally {
    await new Promise<void>((done, fail) =>
      server.close((error) => (error ? fail(error) : done())),
    );
  }
});
