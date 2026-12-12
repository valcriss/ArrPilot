import console from "node:console";
import process from "node:process";
import {
  createLocalRecoveryArchive,
  restoreLocalRecoveryArchive,
  verifyLocalRecoveryArchive,
} from "../src/local-recovery-archive.mjs";

// A maintenance-only command for local test volumes. No inherited path,
// configuration value or network location can redirect either side.
const database = "/var/lib/arrpilot/data/arrpilot.sqlite";
const archive = "/var/lib/arrpilot-archive/data/recovery.arrpilot";
const mode = process.argv[2];

if (
  process.argv.length !== 3 ||
  (mode !== "backup" && mode !== "restore" && mode !== "verify")
) {
  console.error("Expected backup, verify or restore on local test volumes.");
  process.exitCode = 2;
} else {
  try {
    if (mode === "backup") {
      await createLocalRecoveryArchive(database, archive);
      console.log("snapshot-created");
    } else if (mode === "verify") {
      await verifyLocalRecoveryArchive(archive);
      console.log("verified");
    } else {
      await restoreLocalRecoveryArchive(archive, database);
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
