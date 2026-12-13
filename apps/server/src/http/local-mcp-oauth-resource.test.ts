import { expect, test, vi } from "vitest";
import { createLocalMcpOAuthResource } from "./local-mcp-oauth-resource.js";

const resourceOrigin = "http://127.0.0.1:30801";
const issuer = "http://127.0.0.1:30802";
const metadata = "/.well-known/oauth-protected-resource/mcp";
const expiresAt = Math.floor(Date.now() / 1000) + 60;

function fixture(
  options: { resource?: URL; scopes?: readonly string[]; expiry?: number } = {},
) {
  const verifyAccessToken = vi.fn(async (token: string) => ({
    token,
    clientId: "local-fixture",
    expiresAt: options.expiry ?? expiresAt,
    scopes: [...(options.scopes ?? ["library:read"])],
    resource: options.resource ?? new URL("/mcp", resourceOrigin),
  }));
  const read = vi.fn(async () => Response.json({ fixture: true }));
  const handler = createLocalMcpOAuthResource({
    resourceOrigin,
    issuer,
    verifier: { verifyAccessToken },
    read,
  });
  return { handler, read, verifyAccessToken };
}

test("advertises only the local protected resource and a fixed fixture issuer", async () => {
  const f = fixture();
  const response = await f.handler(new Request(resourceOrigin + metadata));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    resource: resourceOrigin + "/mcp",
    authorization_servers: [issuer],
    scopes_supported: ["library:read"],
  });
  const authServer = await f.handler(
    new Request(resourceOrigin + "/.well-known/oauth-authorization-server"),
  );
  expect(authServer.status).toBe(404);
  expect(f.verifyAccessToken).not.toHaveBeenCalled();
  expect(f.read).not.toHaveBeenCalled();
  expect(() =>
    createLocalMcpOAuthResource({
      resourceOrigin: "https://example.invalid",
      issuer,
      verifier: f,
      read: f.read,
    }),
  ).toThrow("loopback");
});

test("requires a scoped bearer token and advertises discovery on an unauthenticated request", async () => {
  const f = fixture();
  const response = await f.handler(new Request(resourceOrigin + "/mcp"));
  expect(response.status).toBe(401);
  expect(response.headers.get("WWW-Authenticate")).toContain(
    resourceOrigin + metadata,
  );
  const read = await f.handler(
    new Request(resourceOrigin + "/mcp", {
      headers: { authorization: "Bearer fixture-token" },
    }),
  );
  expect(read.status).toBe(200);
  expect(read.headers.get("cache-control")).toBe("no-store");
  expect(f.read).toHaveBeenCalledExactlyOnceWith(
    expect.any(Request),
    expect.objectContaining({ clientId: "local-fixture" }),
  );
});

test("refuses other origins, wrong resource, expired access and omitted scope", async () => {
  const request = () =>
    new Request(resourceOrigin + "/mcp", {
      headers: { authorization: "Bearer fixture-token" },
    });
  for (const [options, status] of [
    [{ resource: new URL(issuer + "/mcp") }, 401],
    [{ resource: new URL(resourceOrigin + "/mcp/") }, 401],
    [{ expiry: expiresAt - 120 }, 401],
    [{ expiry: Infinity }, 401],
    [{ scopes: [] }, 403],
  ] as const) {
    const f = fixture(options);
    expect((await f.handler(request())).status).toBe(status);
    expect(f.read).not.toHaveBeenCalled();
  }
  const f = fixture();
  expect((await f.handler(new Request(issuer + "/mcp"))).status).toBe(403);
  expect(
    (await f.handler(new Request(resourceOrigin + "/mcp?unexpected=true")))
      .status,
  ).toBe(404);
  expect(
    (
      await f.handler(
        new Request(resourceOrigin + "/mcp", { headers: { origin: issuer } }),
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await f.handler(
        new Request(resourceOrigin + "/mcp", {
          headers: { authorization: "Bearer fixture-token, Bearer second" },
        }),
      )
    ).status,
  ).toBe(401);
  expect(f.verifyAccessToken).not.toHaveBeenCalled();
});
