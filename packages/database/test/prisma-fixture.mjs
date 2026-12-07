import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";

const prisma = createRequire(import.meta.url).resolve("prisma/build/index.js");
const packageRoot = fileURLToPath(new URL("../", import.meta.url));

export function applyMigrations(databaseFile, configPath) {
  const args = [prisma, "migrate", "deploy"];
  if (configPath) args.push("--config", configPath);
  execFileSync(process.execPath, args, {
    cwd: packageRoot,
    env: {
      ...process.env,
      ARRPILOT_MIGRATION_DATABASE_URL: pathToFileURL(databaseFile).href,
      CHECKPOINT_DISABLE: "1",
      PRISMA_HIDE_UPDATE_MESSAGE: "1",
    },
    stdio: "pipe",
    timeout: 90_000,
  });
}
