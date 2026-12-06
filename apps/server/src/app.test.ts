import { afterEach, describe, expect, it } from "vitest";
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

  it("does not expose MCP, admin or internal diagnostics yet", async () => {
    const app = server();
    for (const route of ["/mcp", "/api/v1/admin", "/health/details"]) {
      expect((await app.inject(route)).statusCode).toBe(404);
    }
  });
});
