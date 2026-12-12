import console from "node:console";
import process from "node:process";
import {
  backupLocalInstallation,
  restoreLocalInstallation,
} from "../src/local-recovery.mjs";

// A maintenance-only command for local test volumes. No inherited path,
// configuration value or network location can redirect either side.
const database = "/var/lib/arrpilot/data/arrpilot.sqlite";
const archive = "/var/lib/arrpilot-archive/data/recovery.sqlite";
const mode = process.argv[2];

if (process.argv.length !== 3 || (mode !== "backup" && mode !== "restore")) {
  console.error("Expected backup or restore on local test volumes.");
  process.exitCode = 2;
} else {
  try {
    if (mode === "backup") {
      await backupLocalInstallation(database, archive);
      console.log("snapshot-created");
    } else {
      await restoreLocalInstallation(archive, database);
      console.log("restored");
    }
  } catch (error) {
    const candidate = error?.code;
    const known =
      typeof candidate === "string" &&
      /^(?:RECOVERY|DATABASE)_[A-Z_]{1,60}$/.test(candidate);
    console.error(known ? candidate : "RECOVERY_FAILED");
    process.exitCode = 1;
  }
}
