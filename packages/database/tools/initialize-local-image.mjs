import console from "node:console";
import process from "node:process";
import { initializeLocalDatabase } from "../src/local-first-run.mjs";
import { deployPinnedPrismaMigrations } from "../src/pinned-prisma-deploy.mjs";

// The local maintenance target can initialize only its dedicated data volume.
// Neither an argument nor an inherited environment value can redirect it.
const database = "/var/lib/arrpilot/data/arrpilot.sqlite";

if (process.argv.length !== 2) {
  console.error("This local initializer does not accept arguments.");
  process.exitCode = 2;
} else {
  try {
    const status = await initializeLocalDatabase(
      database,
      deployPinnedPrismaMigrations,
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
