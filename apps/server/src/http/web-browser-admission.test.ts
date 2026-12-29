import { expect, test } from "vitest";
import { createWebBrowserAdmission } from "./web-browser-admission.js";

const origin = "https://arrpilot.example.test:8443";
const edge = createWebBrowserAdmission({
  kind: "trusted-https-edge",
  origin,
  proxyAddresses: ["192.0.2.10"],
});
const request = {
  method: "GET",
  url: "/api/v1/session",
  socket: { remoteAddress: "192.0.2.10", localPort: 8080 },
  rawHeaders: [
    "Host",
    "arrpilot.example.test:8443",
    "X-Forwarded-Proto",
    "https",
    "X-Forwarded-For",
    "203.0.113.8",
  ],
};
const navigation = [
  "Sec-Fetch-Site",
  "cross-site",
  "Sec-Fetch-Mode",
  "navigate",
  "Sec-Fetch-Dest",
  "document",
  "Sec-Fetch-User",
  "?1",
];

test("trusted edge admits only the exact browser envelope, including protected reads", () => {
  expect(edge.admitsRequest(request)).toBe(true);
  expect(edge.origin).toBe(origin);
  for (const rawHeaders of [
    [...request.rawHeaders, "Origin", "https://other.example.test"],
    [...request.rawHeaders, "Origin", origin, "origin", origin],
    [...request.rawHeaders, "Sec-Fetch-Site", "same-site"],
    [...request.rawHeaders, "Sec-Fetch-Site", "cross-site"],
    [
      ...request.rawHeaders,
      "Sec-Fetch-Site",
      "same-origin",
      "sec-fetch-site",
      "same-origin",
    ],
    [...request.rawHeaders, "X-Forwarded-For", "203.0.113.9"],
    request.rawHeaders.slice(0, -1),
  ])
    expect(edge.admitsRequest({ ...request, rawHeaders })).toBe(false);
  expect(
    edge.admitsRequest({
      ...request,
      socket: { remoteAddress: "203.0.113.8" },
    }),
  ).toBe(false);
  expect(
    edge.admitsRequest({
      ...request,
      socket: { ...request.socket, encrypted: true },
    }),
  ).toBe(false);
});

test("only user-initiated external navigation to the public login page is allowed", () => {
  const login = {
    ...request,
    url: "/login",
    rawHeaders: [...request.rawHeaders, ...navigation],
  };
  expect(edge.admitsRequest(login)).toBe(true);
  expect(edge.mutationClient(login)).toBeNull();
  for (const other of [
    "/",
    "/login?return=foreign",
    "/api/v1/session",
    "/assets/a.js",
  ])
    expect(edge.admitsRequest({ ...login, url: other })).toBe(false);
  expect(edge.admitsRequest({ ...login, method: "POST" })).toBe(false);
  expect(
    edge.admitsRequest({ ...login, rawHeaders: login.rawHeaders.slice(0, -2) }),
  ).toBe(false);
  expect(
    edge.admitsRequest({
      ...login,
      rawHeaders: [...login.rawHeaders, "sec-fetch-user", "?1"],
    }),
  ).toBe(false);
});

test("mutations require exact origin and return only the trusted edge's canonical client IP", () => {
  const post = {
    ...request,
    method: "POST",
    rawHeaders: [
      ...request.rawHeaders,
      "Origin",
      origin,
      "Sec-Fetch-Site",
      "same-origin",
    ],
  };
  expect(edge.mutationClient(post)).toBe("203.0.113.8");
  expect(
    edge.mutationClient({ ...post, rawHeaders: request.rawHeaders }),
  ).toBeNull();
  expect(
    edge.mutationClient({ ...post, socket: { remoteAddress: "203.0.113.8" } }),
  ).toBeNull();
  expect(edge.cookies.set("session", "ws1_" + "A".repeat(43), 900)).toMatch(
    /^__Host-arrpilot-session=.*; Secure; Max-Age=900$/u,
  );
});

test("loopback mode preserves separate authorities, cookies and socket/forwarding restrictions", () => {
  const local = createWebBrowserAdmission({ kind: "loopback", port: 3000 });
  const localRequest = {
    method: "POST",
    url: "/api/v1/demo/login/password",
    socket: {
      localAddress: "127.0.0.1",
      remoteAddress: "127.0.0.1",
      localPort: 3000,
    },
    rawHeaders: ["Host", "127.0.0.1:3000", "Origin", "http://127.0.0.1:3000"],
  };
  expect(local.mutationClient(localRequest)).toBe("127.0.0.1");
  expect(
    local.cookies.set("session", "ws1_" + "A".repeat(43), 900),
  ).not.toContain("Secure");
  for (const field of ["forwarded", "via", "x-real-ip", "x-forwarded-for"])
    expect(
      local.admitsRequest({
        ...localRequest,
        rawHeaders: [...localRequest.rawHeaders, field, "127.0.0.1"],
      }),
    ).toBe(false);
  expect(
    local.admitsRequest({
      ...localRequest,
      socket: { ...localRequest.socket, encrypted: true },
    }),
  ).toBe(false);
  expect(
    local.admitsRequest({
      ...localRequest,
      socket: { ...localRequest.socket, localPort: 3001 },
    }),
  ).toBe(false);
  expect(
    local.admitsRequest({
      ...localRequest,
      rawHeaders: [...localRequest.rawHeaders, "Host", "127.0.0.1:3000"],
    }),
  ).toBe(false);
  expect(
    local.admitsRequest({
      ...localRequest,
      rawHeaders: ["Origin", "http://127.0.0.1:3000"],
    }),
  ).toBe(false);
  const privateLocal = createWebBrowserAdmission({
    kind: "loopback",
    port: 3000,
    privateLoginNavigation: true,
  });
  const login = {
    ...localRequest,
    method: "GET",
    url: "/login",
    rawHeaders: ["Host", "localhost:3000", ...navigation],
  };
  expect(privateLocal.admitsRequest(login)).toBe(true);
  expect(local.admitsRequest(login)).toBe(false);
  expect(privateLocal.admitsRequest({ ...login, url: "/api/v1/session" })).toBe(
    false,
  );
  expect(privateLocal.mutationClient({ ...login, method: "POST" })).toBeNull();
  expect(() =>
    createWebBrowserAdmission({ kind: "loopback", port: 0 }),
  ).toThrow("Invalid demo port");
});
