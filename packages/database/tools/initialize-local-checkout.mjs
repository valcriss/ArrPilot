import console from "node:console";
import { lstat, realpath } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import process from "node:process";
import { initializeLocalDatabase } from "../src/local-first-run.mjs";
import { deployPinnedPrismaMigrations } from "../src/pinned-prisma-deploy.mjs";
import {
  initializeMissingInstallationSettings,
  readInitialInstallationSettings,
} from "../src/local-installation-settings.mjs";

const file = process.env.ARRPILOT_DATABASE_FILE;
const uid = process.getuid?.();
const repair =
  process.argv.length === 3 && process.argv[2] === "repair-settings";

async function privateTarget(path) {
  const parent = dirname(path);
  const info = await lstat(parent);
  if (
    !info.isDirectory() ||
    info.uid !== uid ||
    (info.mode & 0o777) !== 0o700 ||
    (await realpath(parent)) !== parent
  )
    return false;

  try {
    const target = await lstat(path);
    return (
      target.isFile() &&
      target.nlink === 1 &&
      target.uid === uid &&
      (target.mode & 0o777) === 0o600
    );
  } catch (error) {
    if (error?.code === "ENOENT") return true;
    throw error;
  }
}

if (
  (process.argv.length !== 2 && !repair) ||
  uid === undefined ||
  uid === 0 ||
  !file ||
  !isAbsolute(file) ||
  resolve(file) !== file
) {
  console.error(
    "Use a non-root POSIX account and set ARRPILOT_DATABASE_FILE to an absolute, canonical file path. Only the explicit repair-settings command is accepted.",
  );
  process.exitCode = 2;
} else {
  try {
    if (!(await privateTarget(file))) {
      console.error("Use a private local directory (0700) that you own.");
      process.exitCode = 2;
    } else {
      const settings = readInitialInstallationSettings(process.env);
      console.log(
        repair
          ? await initializeMissingInstallationSettings(file, settings)
          : await initializeLocalDatabase(
              file,
              deployPinnedPrismaMigrations,
              settings,
            ),
      );
    }
  } catch (error) {
    // The operator does not need raw migration output, paths or secret values.
    console.error(
      error?.code === "DATABASE_MIGRATION_TIMEOUT" ||
        /^DATABASE_INSTALLATION_SETTINGS_[A-Z_]{1,32}$/.test(error?.code ?? "")
        ? error.code
        : "Could not initialize the private local database.",
    );
    process.exitCode = 1;
  }
}
