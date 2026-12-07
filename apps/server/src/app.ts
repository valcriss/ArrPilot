import { randomUUID } from "node:crypto";
import type {
  InstallationSettings,
  StartupDatabaseCheck,
} from "@arrpilot/database";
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

  // Internal snapshot; no public route serializes it.
  const installation: { settings: InstallationSettings | null } = {
    settings: null,
  };
  app.decorate("arrpilotInstallation", installation);

  const { databaseFile, onDatabaseCheck } = options;
  if (databaseFile !== undefined) {
    const loadDatabase = async () => {
      const { acquireStartupDatabase } = await import("@arrpilot/database");
      return acquireStartupDatabase(databaseFile);
    };
    let startup: ReturnType<typeof loadDatabase> | undefined;
    app.addHook("onClose", async () => {
      // If startup failed or timed out, don't abandon a lease obtained later.
      const result = await startup?.catch(() => undefined);
      if (result?.status === "verified") await result.release();
    });
    app.addHook("onReady", async () => {
      const result = await (startup = loadDatabase());
      if (result.status === "verified") {
        installation.settings = result.settings;
        onDatabaseCheck?.({ status: "verified", settings: result.settings });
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
