import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);

// Only local offline commands supply the staged path. This runner does not
// read an inherited database URL, migration directory, or arbitrary options.
export function deployPinnedPrismaMigrations(staged) {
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
}
