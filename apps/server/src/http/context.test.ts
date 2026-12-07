import { describe, expect, it } from "vitest";
import { buildApp } from "../app.js";

describe("HTTP execution context", () => {
  it("initializes separate anonymous contexts and keeps caller claims out", async () => {
    const app = buildApp();
    // In-process fixture route only. No context or identity endpoint ships.
    app.get("/fixture", async (request) => request.arrpilotContext);
    const headers = {
      "x-request-id": "fixture-request",
      "x-correlation-id": "fixture-correlation",
      "x-arrpilot-source": "scheduler",
      "x-user-id": "fixture-user",
      "x-role": "fixture-admin",
      "x-client-id": "fixture-client",
      "x-on-behalf-of-user-id": "fixture-other-user",
      "accept-language": "en-GB",
    };
    try {
      const first = await app.inject({ url: "/fixture", headers });
      const second = await app.inject({ url: "/fixture", headers });
      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(200);
      const firstId = first.headers["x-request-id"];
      const secondId = second.headers["x-request-id"];
      expect(firstId).toMatch(/^[a-f0-9-]{36}$/);
      expect(secondId).toMatch(/^[a-f0-9-]{36}$/);
      expect(firstId).not.toBe(secondId);
      for (const [result, id] of [
        [first, firstId],
        [second, secondId],
      ] as const) {
        expect(result.json()).toEqual({
          source: "web",
          actor: { kind: "anonymous" },
          requestId: id,
          correlationId: id,
        });
      }
      const live = await app.inject("/health/live");
      expect(live.json()).toEqual({ status: "ok" });
    } finally {
      await app.close();
    }
  });
});
