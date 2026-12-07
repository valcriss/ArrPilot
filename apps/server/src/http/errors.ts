import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { responseErrors, type ErrorCode } from "./contracts.js";

function sendError(reply: FastifyReply, code: ErrorCode, requestId: string) {
  return reply
    .code(responseErrors[code])
    .header("Cache-Control", "no-store")
    .header("X-Request-Id", requestId)
    .send({ error: { code, requestId } });
}

export function handleHttpError(
  error: unknown,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  // Normalize framework and route errors; never expose raw messages, URLs,
  // validation values, headers, stack traces or arbitrary status codes.
  const status =
    error instanceof Error && "statusCode" in error
      ? error.statusCode
      : undefined;
  switch (status) {
    case 400:
      return sendError(reply, "INVALID_REQUEST", request.id);
    case 413:
      return sendError(reply, "PAYLOAD_TOO_LARGE", request.id);
    case 414:
      return sendError(reply, "URI_TOO_LONG", request.id);
    case 415:
      return sendError(reply, "UNSUPPORTED_MEDIA_TYPE", request.id);
    default:
      return sendError(reply, "INTERNAL_ERROR", request.id);
  }
}

export function registerHttpErrors(app: FastifyInstance) {
  app.setNotFoundHandler((request, reply) => {
    return sendError(reply, "NOT_FOUND", request.id);
  });
  app.setErrorHandler(handleHttpError);
}
