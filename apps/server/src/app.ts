import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { registerHttpContext } from "./http/context.js";
import { handleHttpError, registerHttpErrors } from "./http/errors.js";
import { httpContracts } from "./http/contracts.js";
import { registerHealthRoutes } from "./http/health.js";
import { registerStaticJson } from "./http/public-routes.js";

export function buildApp() {
  const app = Fastify({
    logger: false,
    trustProxy: false,
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    frameworkErrors: handleHttpError,
  });

  registerHttpContext(app);
  registerHttpErrors(app);
  registerHealthRoutes(app);
  registerStaticJson(app, httpContracts.apiInfo);

  return app;
}
