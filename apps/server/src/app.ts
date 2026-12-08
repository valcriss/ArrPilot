import { randomUUID } from "node:crypto";
import type {
  InstallationSettings,
  StartupDatabaseCheck,
} from "@arrpilot/database";
import Fastify from "fastify";
import { createStartupAdministratorService } from "./application/initialize-administrator.js";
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

  // Internal only; no public route or startup observer receives this capability.
  type BootstrapService = ReturnType<typeof createStartupAdministratorService>;
  const installation: {
    settings: InstallationSettings | null;
    initializeAdministrator: BootstrapService["initialize"] | null;
  } = {
    settings: null,
    initializeAdministrator: null,
  };
  app.decorate("arrpilotInstallation", installation);

  const { databaseFile, onDatabaseCheck } = options;
  if (databaseFile !== undefined) {
    const loadDatabase = async () => {
      const { acquireStartupDatabase } = await import("@arrpilot/database");
      return acquireStartupDatabase(databaseFile);
    };
    let startup: ReturnType<typeof loadDatabase> | undefined;
    let bootstrap: BootstrapService | undefined;
    let closing = false;
    app.addHook("onClose", async () => {
      closing = true;
      bootstrap?.stop();
      installation.initializeAdministrator = null;
      // If startup failed or timed out, don't abandon a lease obtained later.
      const result = await startup?.catch(() => undefined);
      if (result?.status === "verified") await result.release();
    });
    app.addHook("onReady", async () => {
      const result = await (startup = loadDatabase());
      if (result.status === "verified") {
        installation.settings = result.settings;
        if (!closing) {
          bootstrap = createStartupAdministratorService(
            result.hasPendingBootstrapProof,
            result.commitFirstAdministrator,
          );
          installation.initializeAdministrator = bootstrap.initialize;
        }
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
