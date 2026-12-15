import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { expectedMigrations } from "./schema-check.mjs";
import { resolveRecoveryCollection } from "./local-recovery-collection.mjs";
import {
  parseSealedRecoveryArchiveName,
  preflightSealedRecoveryArchive,
} from "./local-recovery-sealed.mjs";

const freshForMs = 36 * 3_600_000;

const known = new Map([
  ["RECOVERY_SEALED_KEY_UNAVAILABLE", "archive-key-unavailable"],
  ["RECOVERY_SEALED_FORMAT", "invalid-format"],
  ["RECOVERY_SEALED_LIMIT", "verification-limit"],
  ["RECOVERY_SEALED_INTEGRITY", "archive-authentication-failed"],
  ["RECOVERY_ARCHIVE_FINGERPRINT", "source-fingerprint-mismatch"],
  ["RECOVERY_ARCHIVE_UNAVAILABLE", "archive-unavailable"],
  ["RECOVERY_KEY_UNAVAILABLE", "installation-key-unavailable"],
  ["RECOVERY_KEY_INCOMPATIBLE", "installation-key-incompatible"],
  ["RECOVERY_SEALED_SCRATCH", "private-scratch-unavailable"],
]);

const mismatches = new Map([
  ["DATABASE_SCHEMA_MIGRATION_MISSING", "kit-migrations-missing-from-archive"],
  ["DATABASE_SCHEMA_MIGRATION_UNKNOWN", "archive-migration-not-known-to-kit"],
  ["DATABASE_SCHEMA_MIGRATION_CHECKSUM", "migration-history-unverified"],
  ["DATABASE_SCHEMA_MIGRATION_UNFINISHED", "migration-history-unverified"],
  ["DATABASE_SCHEMA_MIGRATION_DUPLICATE", "migration-history-unverified"],
  ["DATABASE_SCHEMA_LEDGER_MISSING", "migration-history-unverified"],
]);

/** Report only identifiers from packaged migrations, never from the archive. */
export function describeRecoverySchemaMismatch(code) {
  let kitMigration = null;
  try {
    kitMigration = Array.from(expectedMigrations().keys()).at(-1) ?? null;
  } catch {
    // Don't infer compatibility without a readable reference.
  }
  const finding =
    mismatches.get(code) ??
    (code === "DATABASE_SCHEMA_MANIFEST_INVALID"
      ? "kit-reference-unavailable"
      : "archive-schema-unverified");
  return {
    finding,
    kitMigration,
    nextStep:
      finding === "kit-migrations-missing-from-archive" ||
      finding === "archive-migration-not-known-to-kit"
        ? "verify-compatible-kit-before-rehearsal"
        : "preserve-archive-and-investigate",
  };
}

/** Report only what can be checked without starting or restoring anything. */
export async function inspectSealedRecoveryHealth({
  directory,
  archive,
  scratch,
  now,
  loadArchiveKey,
  loadVault,
  expectedSha256,
}) {
  const claimed = parseSealedRecoveryArchiveName(archive);
  if (claimed === null)
    throw Object.assign(new Error("Invalid archive ID"), {
      code: "RECOVERY_ARCHIVE_ID",
    });
  if (!Number.isSafeInteger(now) || !Number.isFinite(new Date(now).getTime()))
    throw Object.assign(new Error("Invalid check time"), {
      code: "RECOVERY_DOCTOR_TIME",
    });
  if (
    expectedSha256 !== undefined &&
    (typeof expectedSha256 !== "string" ||
      !/^[a-f0-9]{64}$/u.test(expectedSha256))
  )
    throw Object.assign(new Error("Invalid source fingerprint"), {
      code: "RECOVERY_ARCHIVE_FINGERPRINT",
    });
  const ageMs = now - claimed;
  const freshness =
    ageMs < 0 ? "future" : ageMs > freshForMs ? "stale" : "fresh";
  const report = {
    archive,
    freshness,
    timeSource: "declared-archive-id",
    freshForHours: 36,
  };
  const blocked = (reason, schema = "not-verified") => ({
    ...report,
    status: "blocked",
    schema,
    reason,
  });
  let root;
  try {
    root = (await resolveRecoveryCollection(directory)).root;
  } catch {
    return blocked("collection-unavailable");
  }
  try {
    const entry = await lstat(join(root, archive), { bigint: true });
    if (!entry.isFile() || entry.nlink !== 1n || (entry.mode & 0o077n) !== 0n)
      return blocked("archive-unavailable");
  } catch (error) {
    return blocked(
      error?.code === "ENOENT" ? "archive-missing" : "archive-unavailable",
    );
  }
  try {
    const installationKey = await preflightSealedRecoveryArchive(
      root,
      archive,
      scratch,
      loadArchiveKey,
      loadVault,
      expectedSha256,
    );
    return {
      ...report,
      status: "verified",
      schema: "compatible",
      installationKey,
      ...(expectedSha256 === undefined ? {} : { sourceFingerprint: "matched" }),
    };
  } catch (error) {
    const code = error?.code;
    if (typeof code === "string" && code.startsWith("DATABASE_SCHEMA_"))
      return {
        ...blocked("schema-unverified", "unverified"),
        schemaDetails: describeRecoverySchemaMismatch(code),
      };
    const reason = known.get(code) ?? "verification-failed";
    return blocked(
      reason,
      reason.startsWith("installation-key-") ? "compatible" : "not-verified",
    );
  }
}
