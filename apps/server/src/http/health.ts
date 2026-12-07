import type { FastifyInstance } from "fastify";
import { httpContracts } from "./contracts.js";
import { registerStaticJson } from "./public-routes.js";

export function registerHealthRoutes(app: FastifyInstance) {
  registerStaticJson(app, httpContracts.live);
  // Until persistence and startup checks are wired, fail closed for readiness.
  registerStaticJson(app, httpContracts.ready);
}
