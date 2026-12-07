import { describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { errorResponse, httpContracts, responseErrors } from "./contracts.js";
import { createOpenApiDocument } from "./openapi.js";

describe("versioned public REST contracts", () => {
  it("uses the same paths, statuses, validated payloads and examples over HTTP and in OpenAPI", async () => {
    const app = buildApp();
    const document = createOpenApiDocument();
    try {
      expect(document.openapi).toBe("3.1.0");
      expect(Object.keys(document.paths).sort()).toEqual([
        "/api/v1/",
        "/health/live",
        "/health/ready",
      ]);
      for (const entry of Object.values(httpContracts)) {
        const response = await app.inject(entry.path);
        expect(response.statusCode).toBe(entry.status);
        expect(response.headers["cache-control"]).toBe("no-store");
        expect(response.headers["x-request-id"]).toMatch(/^[a-f0-9-]{36}$/);
        const description =
          document.paths[entry.path]?.get.responses[entry.status];
        expect(description?.headers["X-Request-Id"].required).toBe(true);
        expect(description?.content["application/json"].example).toEqual(
          response.json(),
        );
        expect(entry.schema.parse(response.json())).toEqual(entry.example);
      }
    } finally {
      await app.close();
    }
  });

  it("defines stable error codes and never serves OpenAPI, Swagger or private routes", async () => {
    const app = buildApp();
    try {
      const paths = [
        "/openapi.json",
        "/docs",
        "/api/v1/openapi.json",
        "/api/v1/admin",
        "/api/v2/",
      ];
      for (const url of paths) {
        const response = await app.inject(url);
        expect(response.statusCode).toBe(404);
        expect(errorResponse.parse(response.json()).error).toEqual({
          code: "NOT_FOUND",
          requestId: response.headers["x-request-id"],
        });
      }
      const schema = createOpenApiDocument().components.schemas.HttpError;
      expect(schema).toMatchObject({
        properties: {
          error: {
            properties: {
              code: { enum: Object.keys(responseErrors) },
              requestId: { type: "string", format: "uuid" },
            },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      });
    } finally {
      await app.close();
    }
  });
});
