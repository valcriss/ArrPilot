import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { handleHttpError, registerHttpErrors } from "./http/errors.js";
import { registerHealthRoutes } from "./http/health.js";

export function buildApp() {
  const app = Fastify({
    logger: false,
    trustProxy: false,
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    frameworkErrors: handleHttpError,
  });

  app.addHook("onRequest", async (request, reply) => {
    void reply.header("X-Request-Id", request.id);
  });
  registerHttpErrors(app);
  registerHealthRoutes(app);

  return app;
}
