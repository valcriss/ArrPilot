import { once } from "node:events";
import { createServer, request } from "node:http";
import { expect, test } from "vitest";
import { createTrustedProxyWebAuthOriginPolicy } from "./web-auth-origin.js";

const origin = "https://arrpilot.example.test:8443";
const browser = ["host", "arrpilot.example.test:8443", "origin", origin];
const proxy = ["X-Forwarded-Proto", "https", "X-Forwarded-For", "192.0.2.31"];
const envelope = {
  method: "POST",
  socket: { remoteAddress: "10.0.0.2" },
  rawHeaders: [...browser, ...proxy],
};
const allows = createTrustedProxyWebAuthOriginPolicy({
  origin,
  proxyAddresses: ["10.0.0.2", "2001:db8::1"],
});

test("proxy config requires a bounded nonempty set of distinct IPs or CIDRs", () => {
  for (const proxyAddresses of [
    [],
    ["*"],
    ["0.0.0.0"],
    ["::"],
    ["::ffff:0.0.0.0"],
    ["0.0.0.0/0"],
    ["10.0.0.2/24"],
    ["proxy.example.test"],
    ["fe80::a%eth0"],
    ["10.0.0.2", "::ffff:a00:2"],
    Array.from({ length: 33 }, (_, i) => "10.0.0." + (i + 1)),
  ]) {
    expect(() =>
      createTrustedProxyWebAuthOriginPolicy({ origin, proxyAddresses }),
    ).toThrow(/^Invalid web authentication proxy addresses$/);
  }
  expect(() =>
    createTrustedProxyWebAuthOriginPolicy({
      origin: "http://arrpilot.example.test",
      proxyAddresses: ["10.0.0.2"],
    }),
  ).toThrow(/^Invalid web authentication origin$/);
});

test("only the immediate socket peer can establish proxy trust", () => {
  expect(allows(envelope)).toBe("192.0.2.31");
  // Even an otherwise trusted address is not an admitted plaintext backend
  // proxy connection when the socket itself is encrypted.
  expect(
    allows({ ...envelope, socket: { ...envelope.socket, encrypted: true } }),
  ).toBeNull();
  for (const peer of ["::ffff:10.0.0.2", "2001:DB8:0:0:0:0:0:1"]) {
    expect(
      allows({
        ...envelope,
        socket: { remoteAddress: peer },
        rawHeaders: [...browser, ...proxy.slice(0, -1), "::ffff:c000:21f"],
      }),
    ).toBe("192.0.2.31");
  }
  expect(
    allows({
      ...envelope,
      rawHeaders: [...browser, ...proxy.slice(0, -1), "2001:DB8:0000::0005"],
    }),
  ).toBe("2001:db8::5");
  for (const peer of [undefined, "10.0.0.3", "192.0.2.31", "2001:db8::2"]) {
    expect(
      allows({ ...envelope, socket: { remoteAddress: peer, encrypted: true } }),
    ).toBeNull();
  }
});

test("a trusted peer must still send unambiguous HTTPS, client IP and browser authority", () => {
  expect(allows({ ...envelope, method: "GET" })).toBeNull();
  for (const rawHeaders of [
    browser,
    proxy,
    [...browser, ...proxy.slice(0, 2)],
    [...browser, ...proxy.slice(2)],
    [...browser, "X-Forwarded-Proto", "http", ...proxy.slice(2)],
    [...browser, "X-Forwarded-Proto", "https, https", ...proxy.slice(2)],
    [...browser, ...proxy, "x-forwarded-proto", "https"],
    [...browser, ...proxy, "x-forwarded-for", "192.0.2.31"],
    [...browser, ...proxy, "Forwarded", "proto=https"],
    [...browser, ...proxy, "Via", "1.1 fixture"],
    [...browser, ...proxy, "X-Real-IP", "192.0.2.31"],
    [...browser, ...proxy, "X-Forwarded-Host", browser[1]!],
    [...browser, ...proxy, "Sec-Fetch-Site", "cross-site"],
    ["host", "arrpilot.example.test", ...browser.slice(2), ...proxy],
    [...browser.slice(0, 2), "origin", "https://other.example.test", ...proxy],
  ]) {
    expect(allows({ ...envelope, rawHeaders })).toBeNull();
  }
  for (const ip of [
    "192.0.2.31, 192.0.2.32",
    "[2001:db8::1]",
    "192.0.2.31:4000",
    " 192.0.2.31",
    "0.0.0.0",
    "::",
  ]) {
    expect(
      allows({
        ...envelope,
        rawHeaders: [...browser, ...proxy.slice(0, -1), ip],
      }),
    ).toBeNull();
  }
});

test("a real local request yields a client IP only with the configured proxy peer", async () => {
  const policies = ["192.0.2.0/24", "127.0.0.0/30"].map((ip) =>
    createTrustedProxyWebAuthOriginPolicy({ origin, proxyAddresses: [ip] }),
  );
  const observed: Array<string | null> = [];
  const server = createServer((incoming, response) => {
    observed.push(policies[observed.length]!(incoming));
    response.writeHead(observed.at(-1) === null ? 403 : 204).end();
  });
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const endpoint = server.address();
    if (endpoint === null || typeof endpoint === "string")
      throw new Error("Missing local socket");
    const status = () =>
      new Promise<number | undefined>((resolve, reject) => {
        request(
          {
            host: "127.0.0.1",
            port: endpoint.port,
            method: "POST",
            headers: [...browser, ...proxy],
          },
          (response) => {
            response.resume();
            resolve(response.statusCode);
          },
        )
          .on("error", reject)
          .end();
      });
    expect(await status()).toBe(403);
    expect(await status()).toBe(204);
    expect(observed).toEqual([null, "192.0.2.31"]);
  } finally {
    await new Promise<void>((done, fail) =>
      server.close((error) => (error ? fail(error) : done())),
    );
  }
});
