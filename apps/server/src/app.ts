import { randomUUID } from "node:crypto";
import type { StartupDatabaseCheck } from "@arrpilot/database";
import Fastify from "fastify";
import { registerHttpContext } from "./http/context.js";
import { handleHttpError, registerHttpErrors } from "./http/errors.js";
import { httpContracts } from "./http/contracts.js";
import { registerHealthRoutes } from "./http/health.js";
import { registerStaticJson } from "./http/public-routes.js";

export function buildApp(
  options: {
    readonly databaseFile?: string;
    readonly onDatabaseCheck?: (result: StartupDatabaseCheck) => void;
  } = {},
) {
  const app = Fastify({
    logger: false,
    trustProxy: false,
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    frameworkErrors: handleHttpError,
  });

  const { databaseFile, onDatabaseCheck } = options;
  if (databaseFile !== undefined) {
    let releaseDatabase: (() => Promise<void>) | undefined;
    app.addHook("onClose", async () => {
      await releaseDatabase?.();
    });
    app.addHook("onReady", async () => {
      const { acquireStartupDatabase } = await import("@arrpilot/database");
      const result = await acquireStartupDatabase(databaseFile);
      if (result.status === "verified") {
        releaseDatabase = result.release;
        onDatabaseCheck?.({ status: "verified" });
      } else {
        onDatabaseCheck?.(result);
      }
    });
  }

  registerHttpContext(app);
  registerHttpErrors(app);
  registerHealthRoutes(app);
  registerStaticJson(app, httpContracts.apiInfo);

  return app;
}
