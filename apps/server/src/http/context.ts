import {
  createAnonymousExecutionContext,
  type AnonymousExecutionContext,
} from "@arrpilot/core";
import type { FastifyInstance } from "fastify";

declare module "fastify" {
  interface FastifyRequest {
    arrpilotContext: AnonymousExecutionContext | null;
  }
}

export function registerHttpContext(app: FastifyInstance) {
  app.decorateRequest("arrpilotContext", null);
  app.addHook("onRequest", async (request, reply) => {
    // The edge owns both the source and request ID; no request fields can
    // assign roles, users, a client identity, a delegation or a job actor.
    const context = createAnonymousExecutionContext("web", request.id);
    request.arrpilotContext = context;
    void reply.header("X-Request-Id", context.requestId);
  });
}
