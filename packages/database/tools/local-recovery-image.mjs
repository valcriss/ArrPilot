import console from "node:console";
import process from "node:process";
import {
  createLocalRecoveryArchive,
  restoreLocalRecoveryArchive,
  verifyLocalRecoveryArchive,
} from "../src/local-recovery-archive.mjs";
import { previewLocalRecoveryRetention } from "../src/local-recovery-retention.mjs";

// A maintenance-only command for local test volumes. No inherited path,
// configuration value or network location can redirect either side.
const database = "/var/lib/arrpilot/data/arrpilot.sqlite";
const archiveDirectory = "/var/lib/arrpilot-archive/data";
const archive = archiveDirectory + "/recovery.arrpilot";
const mode = process.argv[2];

const retention = mode === "retention-preview";
if (
  retention
    ? process.argv.length !== 5
    : process.argv.length !== 3 ||
      (mode !== "backup" && mode !== "restore" && mode !== "verify")
) {
  console.error(
    "Expected backup, verify, restore, or retention-preview <UTC instant> <IANA timezone> on local test volumes.",
  );
  process.exitCode = 2;
} else {
  try {
    if (retention) {
      const preview = await previewLocalRecoveryRetention(archiveDirectory, {
        asOf: process.argv[3],
        timeZone: process.argv[4],
      });
      console.log(JSON.stringify(preview));
    } else if (mode === "backup") {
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
