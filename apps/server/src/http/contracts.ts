import { z } from "zod";

export const responseErrors = {
  INVALID_REQUEST: 400,
  NOT_FOUND: 404,
  PAYLOAD_TOO_LARGE: 413,
  URI_TOO_LONG: 414,
  UNSUPPORTED_MEDIA_TYPE: 415,
  INTERNAL_ERROR: 500,
} as const;

export type ErrorCode = keyof typeof responseErrors;

export const errorResponse = z.strictObject({
  error: z.strictObject({
    code: z.enum(Object.keys(responseErrors) as ErrorCode[]),
    requestId: z.uuid(),
  }),
});

const prefix = "/api/v1";

export const httpContracts = {
  apiInfo: {
    path: `${prefix}/`,
    summary: "REST API version",
    status: 200,
    schema: z.strictObject({
      service: z.literal("arrpilot"),
      apiVersion: z.literal("v1"),
    }),
    example: { service: "arrpilot", apiVersion: "v1" },
  },
  live: {
    path: "/health/live",
    summary: "Process liveness",
    status: 200,
    schema: z.strictObject({ status: z.literal("ok") }),
    example: { status: "ok" },
  },
  ready: {
    path: "/health/ready",
    summary: "Startup dependencies are not ready",
    status: 503,
    schema: z.strictObject({ status: z.literal("not_ready") }),
    example: { status: "not_ready" },
  },
} as const;
