import console from "node:console";
import process from "node:process";
import {
  createLocalRecoveryArchive,
  restoreLocalRecoveryArchive,
  verifyLocalRecoveryArchive,
} from "../src/local-recovery-archive.mjs";
import {
  createDatedRecoveryArchive,
  exportDatedRecoveryArchive,
  preflightDatedRecoveryArchive,
  restoreDatedRecoveryArchive,
  verifyDatedRecoveryArchive,
} from "../src/local-recovery-collection.mjs";
import { previewLocalRecoveryRetention } from "../src/local-recovery-retention.mjs";
import {
  createSealedRecoveryArchive,
  exportSealedRecoveryArchive,
  preflightSealedRecoveryArchive,
  restoreSealedRecoveryArchive,
} from "../src/local-recovery-sealed.mjs";

import { inspectLocalUpgradeReadiness } from "../src/local-upgrade-readiness.mjs";

// A maintenance-only command for local test volumes. No inherited path,
// configuration value or network location can redirect either side.
const database = "/var/lib/arrpilot/data/arrpilot.sqlite";
const archiveDirectory = "/var/lib/arrpilot-archive/data";
const archive = archiveDirectory + "/recovery.arrpilot";
const transferDirectory = "/var/lib/arrpilot-transfer/data";
const recoveryKey = "/run/arrpilot-recovery/data/encryption_key";
const sealedArchiveKey = "/run/arrpilot-archive-key/data/encryption_key";
const sealedScratch = "/tmp";
const [mode, ...args] = process.argv.slice(2);
const arity = new Map([
  ["upgrade-readiness", 0],
  ["backup", 0],
  ["verify", 0],
  ["restore", 0],
  ["backup-dated", 0],
  ["backup-encrypted", 0],
  ["export-encrypted", 1],
  ["preflight-encrypted", 1],
  ["restore-encrypted", 1],
  ["verify-dated", 1],
  ["export-dated", 1],
  ["preflight-dated", 1],
  ["restore-dated", 1],
  ["retention-preview", 2],
]);

async function loadRecoveryVault() {
  const { loadExternalSecretEnvelope } =
    await import("../../../apps/server/dist/infrastructure/external-encryption-key.js");
  return loadExternalSecretEnvelope(
    { ARRPILOT_ENCRYPTION_KEY_FILE: recoveryKey },
    "installation-v1",
    { privateFile: true },
  );
}

async function loadArchiveKey() {
  const { loadPrivateRecoveryKeyFile } =
    await import("../../../apps/server/dist/infrastructure/external-encryption-key.js");
  return loadPrivateRecoveryKeyFile(sealedArchiveKey);
}

async function run() {
  switch (mode) {
    case "upgrade-readiness": {
      const report = await inspectLocalUpgradeReadiness(database);
      if (report.status === "migration-required") process.exitCode = 3;
      return JSON.stringify(report);
    }
    case "backup":
      await createLocalRecoveryArchive(database, archive);
      return "snapshot-created";
    case "verify":
      await verifyLocalRecoveryArchive(archive);
      return "verified";
    case "restore":
      await restoreLocalRecoveryArchive(archive, database);
      return "restored";
    case "backup-dated":
      return createDatedRecoveryArchive(database, archiveDirectory, Date.now());
    case "backup-encrypted":
      return createSealedRecoveryArchive(
        database,
        archiveDirectory,
        sealedScratch,
        Date.now(),
        loadArchiveKey,
      );
    case "export-encrypted":
      await exportSealedRecoveryArchive(
        archiveDirectory,
        transferDirectory,
        args[0],
        sealedScratch,
        loadArchiveKey,
      );
      return "exported";
    case "preflight-encrypted":
      return preflightSealedRecoveryArchive(
        archiveDirectory,
        args[0],
        sealedScratch,
        loadArchiveKey,
        loadRecoveryVault,
      );
    case "restore-encrypted":
      await restoreSealedRecoveryArchive(
        archiveDirectory,
        args[0],
        sealedScratch,
        database,
        loadArchiveKey,
        loadRecoveryVault,
      );
      return "restored";
    case "verify-dated":
      await verifyDatedRecoveryArchive(archiveDirectory, args[0]);
      return "verified";
    case "export-dated":
      await exportDatedRecoveryArchive(
        archiveDirectory,
        transferDirectory,
        args[0],
      );
      return "exported";
    case "preflight-dated":
      return preflightDatedRecoveryArchive(
        archiveDirectory,
        args[0],
        loadRecoveryVault,
      );
    case "restore-dated":
      await restoreDatedRecoveryArchive(
        archiveDirectory,
        args[0],
        database,
        loadRecoveryVault,
      );
      return "restored";
    case "retention-preview":
      return JSON.stringify(
        await previewLocalRecoveryRetention(archiveDirectory, {
          asOf: args[0],
          timeZone: args[1],
        }),
      );
    default:
      throw new Error("Unsupported recovery action");
  }
}

if (arity.get(mode) !== args.length) {
  console.error(
    "Expected upgrade-readiness, backup, verify, restore, backup-dated, verify-dated <archive ID>, export-dated <archive ID>, preflight-dated <archive ID>, restore-dated <archive ID>, backup-encrypted, export-encrypted <archive ID>, preflight-encrypted <archive ID>, restore-encrypted <archive ID>, or retention-preview <UTC instant> <IANA timezone> on local test volumes.",
  );
  process.exitCode = 2;
} else {
  try {
    console.log(await run());
  } catch (error) {
    const candidate = error?.code;
    const known =
      typeof candidate === "string" &&
      /^(?:RECOVERY|DATABASE)_[A-Z_]{1,60}$/.test(candidate);
    console.error(known ? candidate : "RECOVERY_FAILED");
    process.exitCode = 1;
  }
}
