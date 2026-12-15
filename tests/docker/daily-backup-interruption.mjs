// CI-only interruption immediately after publishing encrypted fixture bytes.
import process from "node:process";
import { rehearseDailyBackup } from "/workspace/packages/database/src/local-daily-backup-rehearsal.mjs";
import {
  loadExternalSecretEnvelope,
  loadPrivateRecoveryKeyFile,
} from "/workspace/apps/server/dist/infrastructure/external-encryption-key.js";

await rehearseDailyBackup({
  now: Date.parse("2026-03-29T01:00:00Z"),
  timeZone: "Europe/Paris",
  database: "/var/lib/arrpilot/data/arrpilot.sqlite",
  archives: "/var/lib/arrpilot-archive/data",
  journal: "/var/lib/arrpilot-backup-journal/data/journal.sqlite",
  scratch: "/tmp",
  loadArchiveKey: () =>
    loadPrivateRecoveryKeyFile("/run/arrpilot-archive-key/data/encryption_key"),
  loadVault: () =>
    loadExternalSecretEnvelope(
      {
        ARRPILOT_ENCRYPTION_KEY_FILE:
          "/run/arrpilot-recovery/data/encryption_key",
      },
      "installation-v1",
      { privateFile: true },
    ),
  afterPublish: () => process.exit(86),
});
throw new Error("The rehearsal did not reach encrypted publication");
