import { lstat, opendir, realpath } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import {
  inspectLocalRecoveryArchive,
  localRecoveryArchiveMaxBytes,
  sameRecoveryEntry,
} from "./local-recovery-archive.mjs";

const dayMs = 86_400_000;
const policy = { daily: 7, weekly: 4, monthly: 6 };
const maxEntries = 256;
const maxReadBytes = 2n * 1024n ** 3n;
const datePart = "[2-9][0-9]{3}-[0-9]{2}-[0-9]{2}";
const filename = new RegExp(
  `^(${datePart})T([0-9]{2})-([0-9]{2})-([0-9]{2})Z\\.arrpilot$`,
);

function fail(code) {
  return Object.assign(new Error(code), { code });
}

function parseInstant(value) {
  if (
    typeof value !== "string" ||
    !new RegExp(`^${datePart}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$`).test(value)
  )
    return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) &&
    new Date(ms).toISOString() === value.replace("Z", ".000Z")
    ? ms
    : null;
}

function fromName(value) {
  const match = filename.exec(value);
  return match
    ? parseInstant(`${match[1]}T${match[2]}:${match[3]}:${match[4]}Z`)
    : null;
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

async function scanDirectory(directory) {
  const files = [];
  let unidentified = 0;
  let scanned = 0;
  const handle = await opendir(directory);
  for await (const entry of handle) {
    if (++scanned > maxEntries) throw fail("RECOVERY_INVENTORY_LIMIT");
    if (!entry.name.endsWith(".arrpilot")) continue;
    const at = fromName(entry.name);
    if (at === null) {
      // Do not include arbitrary filenames (which can contain sensitive data)
      // in diagnostics and do not infer a date from mtime.
      unidentified++;
      continue;
    }
    files.push({ name: entry.name, at });
  }
  return { files: files.sort((a, b) => b.at - a.at), unidentified };
}

function applyPolicy(entries, local, reference) {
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
 * Read-only advisory inventory, not an instruction to delete. Date labels are
 * provided by the operator in filenames and are not authenticated metadata.
 */
export async function previewLocalRecoveryRetention(
  directory,
  { asOf, timeZone },
) {
  const reference = parseInstant(asOf);
  if (reference === null) throw fail("RECOVERY_RETENTION_TIME");
  const local = localCalendar(timeZone);
  if (
    typeof directory !== "string" ||
    !isAbsolute(directory) ||
    directory.includes("\0")
  )
    throw fail("RECOVERY_UNSAFE_PATH");
  const root = resolve(directory);
  if ((await realpath(root)) !== root) throw fail("RECOVERY_UNSAFE_PATH");
  const before = await lstat(root, { bigint: true });
  if (!before.isDirectory()) throw fail("RECOVERY_UNSAFE_PATH");

  const { files, unidentified } = await scanDirectory(root);
  let remaining = maxReadBytes;
  const entries = [];
  for (const { name, at } of files) {
    const entry = { name, at, status: "protected", reasons: [] };
    entries.push(entry);
    if (at > reference) {
      entry.reasons.push("future-date");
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
      if (stats.size > localRecoveryArchiveMaxBytes || stats.size > remaining) {
        entry.reasons.push("verification-limit");
        continue;
      }
      remaining -= stats.size;
      await inspectLocalRecoveryArchive(archive, stats);
      entry.status = "verified";
    } catch (error) {
      entry.reasons.push(
        error?.code === "RECOVERY_INVENTORY_CHANGED"
          ? "changed-during-check"
          : "verification-failed",
      );
    }
  }
  if (!sameRecoveryEntry(before, await lstat(root, { bigint: true })))
    throw fail("RECOVERY_INVENTORY_CHANGED");

  applyPolicy(entries, local, reference);
  return {
    mode: "preview",
    asOf,
    timeZone,
    dateSource: "filename",
    policy: { ...policy },
    protectedWithoutDate: unidentified,
    entries: entries.map(({ name, status, reasons }) => ({
      name,
      status,
      reasons,
    })),
  };
}
