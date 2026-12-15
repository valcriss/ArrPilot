import { lstat, opendir } from "node:fs/promises";
import { join } from "node:path";
import {
  inspectLocalRecoveryArchive,
  localRecoveryArchiveMaxBytes,
  sameRecoveryEntry,
} from "./local-recovery-archive.mjs";

import {
  parseRecoveryArchiveName,
  parseRecoveryInstant,
  resolveRecoveryCollection,
} from "./local-recovery-collection.mjs";

import {
  localSealedRecoveryArchiveMaxBytes,
  parseSealedRecoveryArchiveName,
  verifySealedRecoveryArchiveContent,
} from "./local-recovery-sealed.mjs";

const dayMs = 86_400_000;
const defaultPolicy = Object.freeze({ daily: 7, weekly: 4, monthly: 6 });
const policyLimits = Object.freeze({ daily: 90, weekly: 52, monthly: 36 });

function retentionPolicy(policy) {
  if (policy === undefined) return { ...defaultPolicy };
  if (
    !policy ||
    typeof policy !== "object" ||
    Reflect.ownKeys(policy).length !== 3 ||
    !Object.entries(policyLimits).every(
      ([key, limit]) =>
        Object.hasOwn(policy, key) &&
        Number.isSafeInteger(policy[key]) &&
        policy[key] >= 1 &&
        policy[key] <= limit,
    )
  )
    throw fail("RECOVERY_RETENTION_POLICY");
  return {
    daily: policy.daily,
    weekly: policy.weekly,
    monthly: policy.monthly,
  };
}
const maxEntries = 256;
const maxReadBytes = 2n * 1024n ** 3n;
function fail(code) {
  return Object.assign(new Error(code), { code });
}

function localCalendar(timeZone) {
  if (
    typeof timeZone !== "string" ||
    timeZone.length > 64 ||
    !/^(?:UTC|[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)+)$/.test(timeZone)
  )
    throw fail("RECOVERY_RETENTION_TIME");
  try {
    const format = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      calendar: "gregory",
      numberingSystem: "latn",
      year: "numeric",
      month: "numeric",
      day: "numeric",
    });
    return (at) => {
      const parts = Object.fromEntries(
        format
          .formatToParts(at)
          .map(({ type, value }) => [type, Number(value)]),
      );
      // This Date represents the local calendar label, not a local instant.
      const day = Date.UTC(parts.year, parts.month - 1, parts.day) / dayMs;
      return {
        day,
        week: (day - ((day + 3) % 7)) / 7,
        month: parts.year * 12 + parts.month - 1,
      };
    };
  } catch {
    throw fail("RECOVERY_RETENTION_TIME");
  }
}

async function scanDirectory(directory, encryptedOnly) {
  const files = [];
  let unidentified = 0;
  let scanned = 0;
  const handle = await opendir(directory);
  for await (const entry of handle) {
    if (++scanned > maxEntries) throw fail("RECOVERY_INVENTORY_LIMIT");
    const encrypted = entry.name.endsWith(".arrpilot.enc");
    if (!encrypted && (encryptedOnly || !entry.name.endsWith(".arrpilot")))
      continue;
    const at = encrypted
      ? parseSealedRecoveryArchiveName(entry.name)
      : parseRecoveryArchiveName(entry.name);
    if (at === null) {
      // Do not include arbitrary filenames (which can contain sensitive data)
      // in diagnostics and do not infer a date from mtime.
      unidentified++;
      continue;
    }
    files.push({ name: entry.name, at, encrypted });
  }
  return {
    files: files.sort((a, b) => b.at - a.at || (a.name < b.name ? -1 : 1)),
    unidentified,
  };
}

function applyPolicy(entries, local, reference, policy) {
  const now = local(reference);
  const seen = { day: new Set(), week: new Set(), month: new Set() };
  let first = true;
  for (const entry of entries) {
    if (entry.status !== "verified") continue;
    const at = local(entry.at);
    const reasons = [];
    for (const [period, reason, amount] of [
      ["day", "daily", policy.daily],
      ["week", "weekly", policy.weekly],
      ["month", "monthly", policy.monthly],
    ]) {
      const age = now[period] - at[period];
      if (age >= 0 && age < amount && !seen[period].has(at[period])) {
        seen[period].add(at[period]);
        reasons.push(reason);
      }
    }
    if (first) {
      first = false;
      if (!reasons.length) reasons.push("latest-verified");
    }
    entry.status = reasons.length ? "keep" : "outside-policy";
    entry.reasons = reasons;
  }
}

/**
 * Read-only advisory inventory, not an instruction to delete. Dates come from
 * the filenames. Sealed names are authenticated when a key is supplied;
 * that binds the label to this archive, not to an independent clock.
 */
export async function previewLocalRecoveryRetention(
  directory,
  { asOf, timeZone, sealed, encryptedOnly = false, policy: requestedPolicy },
) {
  const policy = retentionPolicy(requestedPolicy);
  const reference = parseRecoveryInstant(asOf);
  if (reference === null) throw fail("RECOVERY_RETENTION_TIME");
  const local = localCalendar(timeZone);
  const { root, stats: before } = await resolveRecoveryCollection(directory);

  const { files, unidentified } = await scanDirectory(root, encryptedOnly);
  let remaining = maxReadBytes;
  const entries = [];
  let archiveKey;
  // Resolve the private key at most once, and only if a candidate needs it.
  const loadKey = () =>
    (archiveKey ??= Promise.resolve().then(() => sealed.loadKey()));
  for (const { name, at, encrypted } of files) {
    const entry = { name, at, status: "protected", reasons: [] };
    entries.push(entry);
    if (at > reference) {
      entry.reasons.push("future-date");
      continue;
    }
    if (encrypted && !sealed) {
      entry.reasons.push("encrypted-not-verified");
      continue;
    }
    const archive = join(root, name);
    try {
      const stats = await lstat(archive, { bigint: true });
      if (
        !stats.isFile() ||
        stats.nlink !== 1n ||
        (stats.mode & 0o077n) !== 0n
      ) {
        entry.reasons.push("unsafe-entry");
        continue;
      }
      const limit = encrypted
        ? localSealedRecoveryArchiveMaxBytes
        : localRecoveryArchiveMaxBytes;
      if (stats.size > limit || stats.size > remaining) {
        entry.reasons.push("verification-limit");
        continue;
      }
      remaining -= stats.size;
      if (encrypted) {
        await verifySealedRecoveryArchiveContent(
          root,
          name,
          sealed.scratch,
          loadKey,
          stats,
        );
        if (!sameRecoveryEntry(stats, await lstat(archive, { bigint: true })))
          throw fail("RECOVERY_INVENTORY_CHANGED");
        entry.restorePreview = {
          command: "preview-encrypted",
          archiveId: name,
        };
      } else {
        await inspectLocalRecoveryArchive(archive, stats);
      }
      entry.status = "verified";
    } catch (error) {
      entry.reasons.push(
        error?.code === "RECOVERY_INVENTORY_CHANGED"
          ? "changed-during-check"
          : error?.code === "RECOVERY_SEALED_KEY_UNAVAILABLE"
            ? "archive-key-unavailable"
            : error?.code === "RECOVERY_SEALED_SCRATCH"
              ? "scratch-unavailable"
              : "verification-failed",
      );
    }
  }
  if (!sameRecoveryEntry(before, await lstat(root, { bigint: true })))
    throw fail("RECOVERY_INVENTORY_CHANGED");

  applyPolicy(entries, local, reference, policy);
  return {
    mode: "preview",
    asOf,
    timeZone,
    dateSource: "filename",
    policy: { ...policy },
    protectedWithoutDate: unidentified,
    entries: entries.map(({ name, status, reasons, restorePreview }) => ({
      name,
      status,
      reasons,
      ...(restorePreview ? { restorePreview } : {}),
    })),
  };
}
