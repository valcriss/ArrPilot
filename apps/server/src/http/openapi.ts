import { z } from "zod";
import { errorResponse, httpContracts } from "./contracts.js";

function schemaFor(schema: z.ZodType) {
  const result = z.toJSONSchema(schema, { target: "draft-2020-12" });
  delete result.$schema; // OpenAPI 3.1 supplies the enclosing schema dialect.
  return result;
}

const requestIdHeader = {
  "X-Request-Id": {
    description: "Server-generated request identifier.",
    required: true,
    schema: { type: "string", format: "uuid" },
  },
} as const;

export function createOpenApiDocument() {
  const metadata = httpContracts.apiInfo.example;
  const paths = Object.fromEntries(
    Object.entries(httpContracts).map(([operationId, entry]) => [
      entry.path,
      {
        get: {
          operationId,
          summary: entry.summary,
          security: [],
          responses: {
            [entry.status]: {
              description: entry.summary,
              headers: requestIdHeader,
              content: {
                "application/json": {
                  schema: schemaFor(entry.schema),
                  example: entry.example,
                },
              },
            },
            500: {
              description:
                "Unexpected server error without internal diagnostics.",
              headers: requestIdHeader,
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/HttpError" },
                  example: {
                    error: {
                      code: "INTERNAL_ERROR",
                      requestId: "123e4567-e89b-42d3-a456-426614174000",
                    },
                  },
                },
              },
            },
          },
        },
      },
    ]),
  );

  return {
    openapi: "3.1.0",
    info: { title: "ArrPilot HTTP API", version: metadata.apiVersion },
    paths,
    components: { schemas: { HttpError: schemaFor(errorResponse) } },
  };
}
