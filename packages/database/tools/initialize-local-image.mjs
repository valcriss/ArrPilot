import console from "node:console";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { initializeLocalDatabase } from "../src/local-first-run.mjs";

// The local maintenance target can initialize only its dedicated data volume.
// Neither an argument nor an inherited environment value can redirect it.
const database = "/var/lib/arrpilot/data/arrpilot.sqlite";
const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);

if (process.argv.length !== 2) {
  console.error("This local initializer does not accept arguments.");
  process.exitCode = 2;
} else {
  try {
    const status = await initializeLocalDatabase(database, (staged) => {
      execFileSync(
        process.execPath,
        [require.resolve("prisma/build/index.js"), "migrate", "deploy"],
        {
          cwd: packageRoot,
          env: {
            PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
            HOME: "/tmp",
            TMPDIR: "/tmp",
            CHECKPOINT_DISABLE: "1",
            PRISMA_HIDE_UPDATE_MESSAGE: "1",
            ARRPILOT_MIGRATION_DATABASE_URL: pathToFileURL(staged).href,
          },
          timeout: 60_000,
          maxBuffer: 256 * 1024,
          stdio: "pipe",
        },
      );
    });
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
