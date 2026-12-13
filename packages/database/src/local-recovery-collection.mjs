import { previewRestoreImpact } from "./local-recovery-impact.mjs";
import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import {
  createLocalRecoveryArchive,
  inspectLocalRecoveryArchive,
  restoreLocalRecoveryArchive,
  transferLocalRecoveryArchive,
  verifyLocalRecoveryArchive,
} from "./local-recovery-archive.mjs";

import { checkLocalRecoveryKeys } from "./local-recovery-keys.mjs";

const date = "[2-9][0-9]{3}-[0-9]{2}-[0-9]{2}";
const instant = new RegExp(`^${date}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$`);
const archiveName = new RegExp(
  `^(${date})T([0-9]{2})-([0-9]{2})-([0-9]{2})Z\\.arrpilot$`,
);

function fail(code) {
  return Object.assign(new Error(code), { code });
}

export function parseRecoveryInstant(value) {
  if (typeof value !== "string" || !instant.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) &&
    new Date(ms).toISOString() === value.replace("Z", ".000Z")
    ? ms
    : null;
}

export function parseRecoveryArchiveName(value) {
  if (typeof value !== "string") return null;
  const match = archiveName.exec(value);
  return match && match[0] === value
    ? parseRecoveryInstant(`${match[1]}T${match[2]}:${match[3]}:${match[4]}Z`)
    : null;
}

export async function resolveRecoveryCollection(directory) {
  if (
    typeof directory !== "string" ||
    !isAbsolute(directory) ||
    directory.includes("\0")
  )
    throw fail("RECOVERY_UNSAFE_PATH");
  const root = resolve(directory);
  if ((await realpath(root)) !== root) throw fail("RECOVERY_UNSAFE_PATH");
  const stats = await lstat(root, { bigint: true });
  if (!stats.isDirectory()) throw fail("RECOVERY_UNSAFE_PATH");
  return { root, stats };
}

async function archivePath(directory, name) {
  if (parseRecoveryArchiveName(name) === null)
    throw fail("RECOVERY_ARCHIVE_ID");
  const { root } = await resolveRecoveryCollection(directory);
  return join(root, name);
}

// The name labels the start of the operation to whole UTC seconds. No
// timestamp is accepted from the CLI, and equal timestamps never overwrite.
export function formatRecoveryArchiveName(at) {
  if (!Number.isSafeInteger(at)) throw fail("RECOVERY_ARCHIVE_ID");
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) throw fail("RECOVERY_ARCHIVE_ID");
  const name =
    date
      .toISOString()
      .replace(/\.[0-9]{3}Z$/, "Z")
      .replaceAll(":", "-") + ".arrpilot";
  if (parseRecoveryArchiveName(name) === null)
    throw fail("RECOVERY_ARCHIVE_ID");
  return name;
}

export async function createDatedRecoveryArchive(database, directory, at) {
  const name = formatRecoveryArchiveName(at);
  const archive = await archivePath(directory, name);
  await createLocalRecoveryArchive(database, archive);
  return name;
}

export async function verifyDatedRecoveryArchive(directory, name) {
  return verifyLocalRecoveryArchive(await archivePath(directory, name));
}

async function inspectDatedArchive(directory, name, inspect) {
  const archive = await archivePath(directory, name);
  let stats;
  try {
    stats = await lstat(archive, { bigint: true });
  } catch {
    throw fail("RECOVERY_ARCHIVE_UNAVAILABLE");
  }
  if (!stats.isFile() || stats.nlink !== 1n || (stats.mode & 0o077n) !== 0n)
    throw fail("RECOVERY_ARCHIVE_UNAVAILABLE");
  return inspectLocalRecoveryArchive(archive, stats, inspect);
}

export function preflightDatedRecoveryArchive(directory, name, loadVault) {
  return inspectDatedArchive(directory, name, (payload) =>
    checkLocalRecoveryKeys(payload, loadVault),
  );
}

export function previewDatedRecoveryArchive(directory, name, loadVault) {
  return inspectDatedArchive(directory, name, async (payload) =>
    previewRestoreImpact(
      payload,
      name,
      "plain",
      await checkLocalRecoveryKeys(payload, loadVault),
    ),
  );
}

export async function restoreDatedRecoveryArchive(
  directory,
  name,
  database,
  loadVault,
) {
  return restoreLocalRecoveryArchive(
    await archivePath(directory, name),
    database,
    (payload) => checkLocalRecoveryKeys(payload, loadVault),
  );
}

function sameCollection(before, after) {
  return before.dev === after.dev && before.ino === after.ino;
}

export async function exportDatedRecoveryArchive(source, destination, name) {
  if (parseRecoveryArchiveName(name) === null)
    throw fail("RECOVERY_ARCHIVE_ID");
  return transferRecoveryCollectionFile(source, destination, name);
}

export async function transferRecoveryCollectionFile(
  source,
  destination,
  name,
  format,
) {
  const ordinaryName =
    typeof name === "string" && name.endsWith(".enc")
      ? name.slice(0, -4)
      : name;
  if (parseRecoveryArchiveName(ordinaryName) === null)
    throw fail("RECOVERY_ARCHIVE_ID");
  const from = await resolveRecoveryCollection(source);
  const to = await resolveRecoveryCollection(destination);
  if (sameCollection(from.stats, to.stats))
    throw fail("RECOVERY_TRANSFER_SAME_COLLECTION");
  await transferLocalRecoveryArchive(
    join(from.root, name),
    join(to.root, name),
    async () => {
      // The write staging itself changes the directory's ctime, so compare
      // volume identities and canonical paths rather than full metadata.
      const currentSource = await resolveRecoveryCollection(from.root);
      const currentTarget = await resolveRecoveryCollection(to.root);
      if (
        !sameCollection(from.stats, currentSource.stats) ||
        !sameCollection(to.stats, currentTarget.stats)
      )
        throw fail("RECOVERY_TRANSFER_COLLECTION_CHANGED");
    },
    format,
  );
}
