import { describe, expect, it } from "vitest";
import { createLocalBootstrapAdmission } from "./local-bootstrap-admission.js";

const host = "127.0.0.1";
const port = 48105;
const authority = `${host}:${port}`;
const headers = ["Host", authority, "Origin", `http://${authority}`];
const direct = {
  method: "POST",
  socket: { localAddress: host, localPort: port, remoteAddress: host },
  rawHeaders: headers,
};
const admits = createLocalBootstrapAdmission({ host, port });

describe("admission for a local bootstrap mutation", () => {
  it("fails closed with no dedicated listener", () => {
    expect(createLocalBootstrapAdmission()(direct)).toBe(false);
  });

  it.each([
    { host: "0.0.0.0", port },
    { host: "0.0.0.0", port: 0 },
    { host, port: 0 },
    { host, port: 65_536 },
    { host, port: 1.5 },
  ])("rejects invalid listener configuration", (listener) => {
    // Invalid configuration is not representable in the typed caller.
    expect(() =>
      createLocalBootstrapAdmission(
        listener as Parameters<typeof createLocalBootstrapAdmission>[0],
      ),
    ).toThrow(/concrete loopback address/);
  });

  it("allows direct same-origin requests on IPv4 and IPv6 loopback", () => {
    expect(admits(direct)).toBe(true);
    expect(
      admits({
        ...direct,
        rawHeaders: [
          ...headers,
          "Sec-Fetch-Site",
          "same-origin",
          "Content-Type",
          "application/json",
        ],
      }),
    ).toBe(true);
    expect(
      createLocalBootstrapAdmission({ host: "::1", port: 80 })({
        ...direct,
        socket: { localAddress: "::1", localPort: 80, remoteAddress: "::1" },
        rawHeaders: ["Host", "[::1]", "Origin", "http://[::1]"],
      }),
    ).toBe(true);
  });

  it.each([
    { localAddress: "10.0.0.10" },
    { remoteAddress: "10.0.0.11" },
    { remoteAddress: undefined },
    { localPort: port + 1 },
  ])("requires the actual direct loopback socket", (different) => {
    expect(
      admits({ ...direct, socket: { ...direct.socket, ...different } }),
    ).toBe(false);
  });

  it("refuses other methods", () => {
    expect(admits({ ...direct, method: "GET" })).toBe(false);
  });

  it.each(
    [
      ["Host", authority],
      ["Origin", `http://${authority}`],
      ["Host", authority, "Origin", "null"],
      ["Host", authority, "Origin", `https://${authority}`],
      ["Host", authority, "Origin", "http://localhost:48105"],
      ["Host", "localhost:48105", "Origin", `http://${authority}`],
      [...headers, "hOsT", authority],
      [...headers, "oRiGiN", `http://${authority}`],
      [...headers, "Sec-Fetch-Site", "cross-site"],
      [
        ...headers,
        "Sec-Fetch-Site",
        "same-origin",
        "sec-fetch-site",
        "same-origin",
      ],
      [...headers, "Forwarded", "proto=http"],
      [...headers, "X-Forwarded-Proto", "http"],
      [...headers, "X-Real-IP", host],
      [...headers, "Via", "1.1 fixture"],
      [...headers, "Unknown-Field"],
    ].map((values) => ({ values })),
  )("refuses ambiguous or unexpected headers", ({ values }) => {
    expect(admits({ ...direct, rawHeaders: values })).toBe(false);
  });
});

describe("direct navigation to the local setup page", () => {
  const page = createLocalBootstrapAdmission({ host, port }, "GET");
  const visit = { ...direct, method: "GET", rawHeaders: ["Host", authority] };

  it("allows address-bar and same-origin browsing without an Origin header", () => {
    expect(page(visit)).toBe(true);
    for (const value of ["none", "same-origin"]) {
      expect(
        page({
          ...visit,
          rawHeaders: [...visit.rawHeaders, "Sec-Fetch-Site", value],
        }),
      ).toBe(true);
    }
    expect(admits(visit)).toBe(false);
    expect(page(direct)).toBe(false);
    expect(
      admits({ ...direct, rawHeaders: [...headers, "Sec-Fetch-Site", "none"] }),
    ).toBe(false);
  });

  it.each([
    ["Host", "localhost:48105"],
    ["Host", authority, "Host", authority],
    ["Host", authority, "Origin", "http://localhost:48105"],
    ["Host", authority, "Sec-Fetch-Site", "cross-site"],
    ["Host", authority, "Sec-Fetch-Site", "same-site"],
    ["Host", authority, "Forwarded", "proto=http"],
  ])("rejects ambiguous or cross-site navigation", (...rawHeaders) => {
    expect(page({ ...visit, rawHeaders })).toBe(false);
  });
});
