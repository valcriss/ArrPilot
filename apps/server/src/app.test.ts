import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";

const servers: ReturnType<typeof buildApp>[] = [];

function server() {
  const app = buildApp();
  servers.push(app);
  return app;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((app) => app.close()));
});

describe("foundation HTTP routes", () => {
  it("reports liveness without claiming the app is ready", async () => {
    const app = server();
    const live = await app.inject("/health/live");
    const ready = await app.inject("/health/ready");
    expect(live.statusCode).toBe(200);
    expect(live.headers["cache-control"]).toBe("no-store");
    expect(live.json()).toEqual({ status: "ok" });
    expect(ready.statusCode).toBe(503);
    expect(ready.headers["cache-control"]).toBe("no-store");
    expect(ready.json()).toEqual({ status: "not_ready" });
  });

  it("checks a configured database once, stays live, and never creates a missing database", async () => {
    const dir = await mkdtemp(join(tmpdir(), "arrpilot-startup-"));
    const onDatabaseCheck = vi.fn();
    const app = buildApp({
      databaseFile: join(dir, "fixture.sqlite"),
      onDatabaseCheck,
    });
    try {
      expect((await app.inject("/health/live")).statusCode).toBe(200);
      const ready = await app.inject("/health/ready");
      expect(ready.statusCode).toBe(503);
      expect(ready.json()).toEqual({ status: "not_ready" });
      expect(onDatabaseCheck).toHaveBeenCalledExactlyOnceWith({
        status: "blocked",
        code: "DATABASE_SCHEMA_UNVERIFIED",
      });
      expect(await readdir(dir)).toEqual([]);
    } finally {
      await app.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("does not expose MCP, admin or internal diagnostics yet", async () => {
    const app = server();
    for (const route of ["/mcp", "/api/v1/admin", "/health/details"]) {
      expect((await app.inject(route)).statusCode).toBe(404);
    }
  });
});

describe("public HTTP error contract", () => {
  it("assigns an independent request ID without trusting incoming headers", async () => {
    const app = server();
    const headers = {
      "x-request-id": "caller-controlled",
      "x-forwarded-for": "192.0.2.1",
    };
    const first = await app.inject({
      url: "/api/v1/unknown?query=fixture-sensitive-string",
      headers,
    });
    const second = await app.inject({ url: "/api/v1/unknown", headers });
    const requestId = first.headers["x-request-id"];
    expect(requestId).toMatch(/^[a-f0-9-]{36}$/);
    expect(second.headers["x-request-id"]).not.toBe(requestId);
    expect(first.headers["cache-control"]).toBe("no-store");
    expect(first.json()).toEqual({ error: { code: "NOT_FOUND", requestId } });
  });

  it("returns parser and size errors without exposing submitted data", async () => {
    const app = server();
    app.post("/fixture", { bodyLimit: 64 }, async () => ({ status: "ok" }));
    const fixtures = [
      {
        type: "application/json",
        payload: "{fixture-sensitive-string",
        status: 400,
        code: "INVALID_REQUEST",
      },
      {
        type: "application/json",
        payload: JSON.stringify({ fixture: "x".repeat(90) }),
        status: 413,
        code: "PAYLOAD_TOO_LARGE",
      },
      {
        type: "application/fictional",
        payload: "fixture-sensitive-string",
        status: 415,
        code: "UNSUPPORTED_MEDIA_TYPE",
      },
    ];
    for (const { type, payload, status, code } of fixtures) {
      const result = await app.inject({
        method: "POST",
        url: "/fixture",
        headers: { "content-type": type },
        payload,
      });
      expect(result.statusCode).toBe(status);
      expect(result.json()).toEqual({
        error: { code, requestId: result.headers["x-request-id"] },
      });
    }
  });

  it("normalizes router input errors before route hooks run", async () => {
    const app = server();
    app.get("/fixture/:id", async () => ({ status: "ok" }));
    const malformed = await app.inject("/fixture/%ZZ");
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json()).toEqual({
      error: {
        code: "INVALID_REQUEST",
        requestId: malformed.headers["x-request-id"],
      },
    });
    const long = await app.inject("/fixture/" + "x".repeat(150));
    expect(long.statusCode).toBe(414);
    expect(long.json()).toEqual({
      error: { code: "URI_TOO_LONG", requestId: long.headers["x-request-id"] },
    });
  });

  it("maps internal failures to a safe response while leaving probes independent", async () => {
    const app = server();
    app.get("/fixture", async () => {
      throw new Error("fixture-private-value");
    });
    const result = await app.inject("/fixture");
    expect(result.statusCode).toBe(500);
    expect(result.json()).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        requestId: result.headers["x-request-id"],
      },
    });
    expect(result.body).not.toContain("fixture-private-value");
    expect((await app.inject("/health/ready")).statusCode).toBe(503);
  });
});
