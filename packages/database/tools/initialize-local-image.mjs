import console from "node:console";
import process from "node:process";
import { initializeLocalDatabase } from "../src/local-first-run.mjs";
import { deployPinnedPrismaMigrations } from "../src/pinned-prisma-deploy.mjs";
import {
  initializeMissingInstallationSettings,
  readInitialInstallationSettings,
} from "../src/local-installation-settings.mjs";

// The local maintenance target can initialize only its dedicated data volume.
// Neither an argument nor an inherited environment value can redirect it.
const database = "/var/lib/arrpilot/data/arrpilot.sqlite";

const repair =
  process.argv.length === 3 && process.argv[2] === "repair-settings";
if (process.argv.length !== 2 && !repair) {
  console.error(
    "This local initializer accepts only the explicit repair-settings command.",
  );
  process.exitCode = 2;
} else {
  try {
    const settings = readInitialInstallationSettings(process.env);
    const status = repair
      ? await initializeMissingInstallationSettings(database, settings)
      : await initializeLocalDatabase(
          database,
          deployPinnedPrismaMigrations,
          settings,
        );
    console.log(status);
  } catch (error) {
    // Prisma child output can contain local paths; never echo it.
    const candidate = error?.code;
    const code =
      typeof candidate === "string" && /^DATABASE_[A-Z_]{1,60}$/.test(candidate)
        ? candidate
        : "DATABASE_FIRST_RUN_FAILED";
    console.error(code);
    process.exitCode = 1;
  }
}
