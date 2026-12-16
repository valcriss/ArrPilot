import console from "node:console";
import process from "node:process";
import {
  createLocalRecoveryArchive,
  restoreLocalRecoveryArchive,
  verifyLocalRecoveryArchive,
} from "../src/local-recovery-archive.mjs";
import {
  createDatedRecoveryArchive,
  parseRecoveryInstant,
  exportDatedRecoveryArchive,
  preflightDatedRecoveryArchive,
  previewDatedRecoveryArchive,
  restoreDatedRecoveryArchive,
  verifyDatedRecoveryArchive,
} from "../src/local-recovery-collection.mjs";
import { rehearseDailyBackup } from "../src/local-daily-backup-rehearsal.mjs";
import {
  rehearseLocalMonitoringRule,
  reviewLocalMonitoringRule,
} from "../src/local-monitoring-rule-review.mjs";
import { rehearseLocalMonitoringWithReceipt } from "../src/local-monitoring-receipts.mjs";
import { inspectLocalRecoveryPlan } from "../src/local-recovery-plan.mjs";
import { inspectLocalRecoveryTarget } from "../src/local-recovery-target.mjs";
import { inspectLocalRecoveryCoverage } from "../src/local-recovery-coverage.mjs";
import { inspectSealedRecoveryHealth } from "../src/local-recovery-doctor.mjs";
import { previewLocalRecoveryRetention } from "../src/local-recovery-retention.mjs";
import {
  createSealedRecoveryArchive,
  exportSealedRecoveryArchive,
  preflightSealedRecoveryArchive,
  previewSealedRecoveryArchive,
  restoreSealedRecoveryArchive,
} from "../src/local-recovery-sealed.mjs";

import { inspectLocalUpgradeReadiness } from "../src/local-upgrade-readiness.mjs";
import {
  planLocalUpgradeSpace,
  rehearseLocalUpgrade,
  verifyLocalUpgradeSnapshot,
} from "../src/local-upgrade-rehearsal.mjs";
import { deployPinnedPrismaMigrations } from "../src/pinned-prisma-deploy.mjs";

// A maintenance-only command for local test volumes. No inherited path,
// configuration value or network location can redirect either side.
const database = "/var/lib/arrpilot/data/arrpilot.sqlite";
const monitoringJournal =
  "/var/lib/arrpilot-monitoring-receipts/data/monitoring.sqlite";
const archiveDirectory = "/var/lib/arrpilot-archive/data";
const archive = archiveDirectory + "/recovery.arrpilot";
const upgradeSnapshot = archiveDirectory + "/pre-upgrade.sqlite";
const transferDirectory = "/var/lib/arrpilot-transfer/data";
const recoveryKey = "/run/arrpilot-recovery/data/encryption_key";
const sealedArchiveKey = "/run/arrpilot-archive-key/data/encryption_key";
const sealedScratch = "/tmp";
const command = process.argv.slice(2);
const kitMode = command[0]?.startsWith("--kit-") ? command.shift() : undefined;
const kitCommands = new Map([
  ["--kit-backup", "backup-encrypted"],
  ["--kit-preview", "preview-encrypted"],
  ["--kit-doctor", "doctor-encrypted"],
  ["--kit-coverage", "backup-coverage"],
  ["--kit-retention", "retention-preview"],
  ["--kit-daily-rehearsal", "daily-backup-rehearsal"],
  ["--kit-target-check", "check-recovery-target"],
  ["--kit-recovery-plan", "plan-recovery"],
  ["--kit-restore", "restore-encrypted"],
]);
const [mode, ...args] = command;
const retentionArgs = mode === "retention-preview" ? args.splice(2) : [];
const verifyEncrypted = retentionArgs[0] === "--verify-encrypted";
if (verifyEncrypted) retentionArgs.shift();

function requestedRetentionPolicy() {
  if (retentionArgs.length === 0) return undefined;
  const match =
    retentionArgs.length === 2 && retentionArgs[0] === "--keep"
      ? /^([1-9][0-9]?)\/([1-9][0-9]?)\/([1-9][0-9]?)$/u.exec(retentionArgs[1])
      : null;
  if (!match)
    throw Object.assign(new Error("Invalid retention policy"), {
      code: "RECOVERY_RETENTION_POLICY",
    });
  const [daily, weekly, monthly] = match.slice(1).map(Number);
  return { daily, weekly, monthly };
}
const verifyRollback =
  mode === "rehearse-upgrade" &&
  args.length === 2 &&
  args[0] === "--verify-rollback" &&
  /^\d{14}_[a-z0-9_]{1,80}$/.test(args[1]);
const acceptsEpisodeHypotheses =
  (mode === "rehearse-monitoring-rule" &&
    args.length >= 3 &&
    args.length <= 23) ||
  (mode === "rehearse-monitoring-receipt" &&
    args.length >= 4 &&
    args.length <= 24);
const arity = new Map([
  ["upgrade-readiness", 0],
  ["review-monitoring-rule", 1],
  ["rehearse-monitoring-rule", 3],
  ["plan-upgrade-space", 0],
  ["rehearse-upgrade", 0],
  ["verify-upgrade-snapshot", 0],
  ["backup", 0],
  ["verify", 0],
  ["restore", 0],
  ["backup-dated", 0],
  ["backup-encrypted", 0],
  ["export-encrypted", 1],
  ["preflight-encrypted", 1],
  ["preview-encrypted", 1],
  ["doctor-encrypted", 1],
  ["backup-coverage", 2],
  ["check-recovery-target", 0],
  ["plan-recovery", 2],
  ["restore-encrypted", 1],
  ["verify-dated", 1],
  ["export-dated", 1],
  ["preflight-dated", 1],
  ["preview-dated", 1],
  ["restore-dated", 1],
  ["retention-preview", 2],
  ["daily-backup-rehearsal", 2],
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
    case "review-monitoring-rule": {
      const report = await reviewLocalMonitoringRule(database, args[0]);
      if (report.status === "not-found") process.exitCode = 4;
      return JSON.stringify(report);
    }

    case "rehearse-monitoring-rule": {
      const report = await rehearseLocalMonitoringRule(
        database,
        args[0],
        args[1],
        args[2],
        args.slice(3),
      );
      if (report.state === "not-found") process.exitCode = 4;
      return JSON.stringify(report);
    }

    case "rehearse-monitoring-receipt": {
      const report = await rehearseLocalMonitoringWithReceipt({
        database,
        journal: monitoringJournal,
        requestId: args[0],
        ruleId: args[1],
        scenarioAt: args[2],
        assumedState: args[3],
        assumedEpisodes: args.slice(4),
      });
      if (!["recorded", "recovered"].includes(report.status))
        process.exitCode = 4;
      return JSON.stringify(report);
    }

    case "plan-upgrade-space": {
      const report = await planLocalUpgradeSpace({
        database,
        snapshot: upgradeSnapshot,
      });
      if (report.status !== "enough-space") process.exitCode = 4;
      return JSON.stringify(report);
    }

    case "rehearse-upgrade":
      return JSON.stringify(
        await rehearseLocalUpgrade({
          database,
          snapshot: upgradeSnapshot,
          migrate: deployPinnedPrismaMigrations,
          ...(verifyRollback ? { rollbackTo: args[1] } : {}),
        }),
      );
    case "verify-upgrade-snapshot":
      return JSON.stringify(await verifyLocalUpgradeSnapshot(upgradeSnapshot));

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
    case "preview-encrypted":
      return JSON.stringify(
        await previewSealedRecoveryArchive(
          archiveDirectory,
          args[0],
          sealedScratch,
          loadArchiveKey,
          loadRecoveryVault,
        ),
      );
    case "check-recovery-target": {
      const report = await inspectLocalRecoveryTarget("/var/lib/arrpilot");
      if (report.status !== "observed-empty") process.exitCode = 1;
      return JSON.stringify(report);
    }
    case "backup-coverage": {
      const report = await inspectLocalRecoveryCoverage(archiveDirectory, {
        asOf: args[0],
        timeZone: args[1],
        sealed: { scratch: sealedScratch, loadKey: loadArchiveKey },
      });
      if (report.status === "blocked") process.exitCode = 1;
      else if (report.status === "attention") process.exitCode = 4;
      return JSON.stringify(report);
    }
    case "plan-recovery": {
      const report = await inspectLocalRecoveryPlan({
        target: "/var/lib/arrpilot",
        directory: archiveDirectory,
        archive: args[0],
        expectedSha256: args[1],
        scratch: sealedScratch,
        now: Date.now(),
        loadArchiveKey,
        loadVault: loadRecoveryVault,
      });
      if (report.status === "blocked") process.exitCode = 1;
      else if (report.status === "attention") process.exitCode = 4;
      return JSON.stringify(report);
    }
    case "doctor-encrypted": {
      const report = await inspectSealedRecoveryHealth({
        directory: archiveDirectory,
        archive: args[0],
        scratch: sealedScratch,
        now: Date.now(),
        loadArchiveKey,
        loadVault: loadRecoveryVault,
      });
      if (report.status !== "verified") process.exitCode = 1;
      else if (report.freshness !== "fresh") process.exitCode = 4;
      return JSON.stringify(report);
    }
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
    case "preview-dated":
      return JSON.stringify(
        await previewDatedRecoveryArchive(
          archiveDirectory,
          args[0],
          loadRecoveryVault,
        ),
      );
    case "restore-dated":
      await restoreDatedRecoveryArchive(
        archiveDirectory,
        args[0],
        database,
        loadRecoveryVault,
      );
      return "restored";
    case "daily-backup-rehearsal": {
      if (kitMode !== "--kit-daily-rehearsal")
        throw Object.assign(new Error("Dedicated fixture service required"), {
          code: "RECOVERY_DAILY_REHEARSAL_SERVICE",
        });
      const now = parseRecoveryInstant(args[0]);
      const timeZone = args[1];
      if (
        now === null ||
        timeZone.length > 64 ||
        !/^(?:UTC|[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)+)$/u.test(
          timeZone,
        )
      )
        throw Object.assign(new Error("Invalid rehearsal clock"), {
          code: "RECOVERY_DAILY_REHEARSAL_CLOCK",
        });
      const report = await rehearseDailyBackup({
        now,
        timeZone,
        database,
        archives: archiveDirectory,
        journal: "/var/lib/arrpilot-backup-journal/data/journal.sqlite",
        scratch: sealedScratch,
        loadArchiveKey,
        loadVault: loadRecoveryVault,
      }).catch((error) => {
        if (error instanceof RangeError)
          throw Object.assign(new Error("Invalid rehearsal clock"), {
            code: "RECOVERY_DAILY_REHEARSAL_CLOCK",
          });
        throw error;
      });
      if (!["not-due", "verified", "already-verified"].includes(report.status))
        process.exitCode = 4;
      return JSON.stringify(report);
    }
    case "retention-preview":
      return JSON.stringify(
        await previewLocalRecoveryRetention(archiveDirectory, {
          asOf: args[0],
          timeZone: args[1],
          policy: requestedRetentionPolicy(),
          encryptedOnly: kitMode === "--kit-retention",
          ...(verifyEncrypted || kitMode === "--kit-retention"
            ? { sealed: { scratch: sealedScratch, loadKey: loadArchiveKey } }
            : {}),
        }),
      );
    default:
      throw new Error("Unsupported recovery action");
  }
}

if (
  kitMode !== undefined &&
  (!kitCommands.has(kitMode) || kitCommands.get(kitMode) !== mode)
) {
  const permitted = kitCommands.get(kitMode);
  console.error(
    permitted
      ? "RECOVERY_EXPLICIT_COMMAND_REQUIRED: " + permitted
      : "RECOVERY_UNSUPPORTED_KIT_COMMAND",
  );
  process.exitCode = 2;
} else if (
  arity.get(mode) !== args.length &&
  !verifyRollback &&
  !acceptsEpisodeHypotheses
) {
  console.error(
    "Expected review-monitoring-rule <rule ID>, rehearse-monitoring-rule <rule ID> <UTC instant> <monitored|unmonitored|unknown> [<season>:<episode>=<hypothesis> ...], rehearse-monitoring-receipt <request ID> <rule ID> <UTC instant> <monitored|unmonitored|unknown> [<season>:<episode>=<hypothesis> ...], upgrade-readiness, plan-upgrade-space, rehearse-upgrade [--verify-rollback <last migration>], verify-upgrade-snapshot, backup, verify, restore, backup-dated, verify-dated <archive ID>, export-dated <archive ID>, preflight-dated <archive ID>, preview-dated <archive ID>, restore-dated <archive ID>, backup-encrypted, export-encrypted <archive ID>, preflight-encrypted <archive ID>, preview-encrypted <archive ID>, doctor-encrypted <archive ID>, backup-coverage <UTC instant> <IANA timezone>, check-recovery-target, plan-recovery <archive ID> <trusted SHA-256>, restore-encrypted <archive ID>, daily-backup-rehearsal <UTC instant> <IANA timezone>, or retention-preview <UTC instant> <IANA timezone> [--verify-encrypted] [--keep daily/weekly/monthly] on local test volumes.",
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
