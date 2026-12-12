import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { link, lstat, mkdtemp, open, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import {
  backupLocalInstallation,
  restoreLocalInstallation,
} from "./local-recovery.mjs";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";

// A fixed header and one payload. No archive member paths or decompression.
const magic = Buffer.from("ARRPILOT-SQLITE-ARCHIVE\n", "ascii");
const prefixSize = magic.length + 4;
const format = "arrpilot-local-sqlite";
const maxManifest = 512;
const maxPayload = 512 * 1024 * 1024;
const block = 64 * 1024;
export const localRecoveryArchiveMaxBytes = BigInt(
  prefixSize + maxManifest + maxPayload,
);

function fail(code) {
  return Object.assign(new Error(code), { code });
}

async function archivePath(file) {
  if (typeof file !== "string" || !isAbsolute(file) || file.includes("\0"))
    throw fail("RECOVERY_UNSAFE_PATH");
  const path = resolve(file);
  return join(await realpath(dirname(path)), basename(path));
}

async function entry(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

async function prepareDirectory(archive, use) {
  const temp = await mkdtemp(join(dirname(archive), ".arrpilot-archive-"));
  try {
    return await use(temp);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function describe(payload) {
  const info = await lstat(payload);
  if (!info.isFile() || info.nlink !== 1) throw fail("RECOVERY_ARCHIVE_FORMAT");
  if (info.size > maxPayload) throw fail("RECOVERY_ARCHIVE_LIMIT");

  const digest = createHash("sha256");
  let payloadBytes = 0;
  for await (const chunk of createReadStream(payload, {
    highWaterMark: block,
  })) {
    payloadBytes += chunk.length;
    if (payloadBytes > maxPayload) throw fail("RECOVERY_ARCHIVE_LIMIT");
    digest.update(chunk);
  }
  if (payloadBytes === 0) throw fail("RECOVERY_ARCHIVE_FORMAT");
  return { format, version: 1, payloadBytes, sha256: digest.digest("hex") };
}

async function pack(payload, output) {
  const manifest = await describe(payload);
  const metadata = Buffer.from(JSON.stringify(manifest), "ascii");
  const header = Buffer.alloc(prefixSize);
  magic.copy(header);
  header.writeUInt32BE(metadata.length, magic.length);
  const target = await open(output, "wx", 0o600);
  try {
    await target.writeFile(header);
    await target.writeFile(metadata);
    const digest = createHash("sha256");
    let bytes = 0;
    for await (const chunk of createReadStream(payload, {
      highWaterMark: block,
    })) {
      bytes += chunk.length;
      if (bytes > manifest.payloadBytes)
        throw fail("RECOVERY_ARCHIVE_INTEGRITY");
      digest.update(chunk);
      await target.writeFile(chunk);
    }
    if (
      bytes !== manifest.payloadBytes ||
      digest.digest("hex") !== manifest.sha256
    )
      throw fail("RECOVERY_ARCHIVE_INTEGRITY");
    await target.sync();
  } finally {
    await target.close();
  }
}

async function readExact(file, length, offset) {
  const bytes = Buffer.alloc(length);
  let progress = 0;
  while (progress < length) {
    const { bytesRead } = await file.read(
      bytes,
      progress,
      length - progress,
      offset + progress,
    );
    if (!bytesRead) throw fail("RECOVERY_ARCHIVE_FORMAT");
    progress += bytesRead;
  }
  return bytes;
}

async function readManifest(file, size) {
  const header = await readExact(file, prefixSize, 0);
  if (!header.subarray(0, magic.length).equals(magic))
    throw fail("RECOVERY_ARCHIVE_FORMAT");

  const length = header.readUInt32BE(magic.length);
  if (length === 0 || length > maxManifest)
    throw fail("RECOVERY_ARCHIVE_FORMAT");

  const metadata = await readExact(file, length, prefixSize);
  let value;
  try {
    value = JSON.parse(metadata.toString("utf8"));
  } catch {
    throw fail("RECOVERY_ARCHIVE_FORMAT");
  }
  if (
    value === null ||
    typeof value !== "object" ||
    value.format !== format ||
    value.version !== 1 ||
    !Number.isSafeInteger(value.payloadBytes) ||
    value.payloadBytes < 1 ||
    value.payloadBytes > maxPayload ||
    typeof value.sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(value.sha256)
  )
    throw fail("RECOVERY_ARCHIVE_FORMAT");
  const { payloadBytes, sha256 } = value;
  // Reject ambiguous JSON (including duplicate keys and hidden extra data).
  const canonical = Buffer.from(
    JSON.stringify({ format, version: 1, payloadBytes, sha256 }),
    "ascii",
  );
  if (!metadata.equals(canonical)) throw fail("RECOVERY_ARCHIVE_FORMAT");

  const offset = prefixSize + length;
  if (size - offset !== payloadBytes) throw fail("RECOVERY_ARCHIVE_INTEGRITY");
  return { offset, payloadBytes, sha256 };
}

// atime can change on a read, so it is intentionally not part of this check.
export function sameRecoveryEntry(before, after) {
  return (
    before.dev === after.dev &&
    before.ino === after.ino &&
    before.mode === after.mode &&
    before.nlink === after.nlink &&
    before.size === after.size &&
    before.mtimeNs === after.mtimeNs &&
    before.ctimeNs === after.ctimeNs
  );
}

function openRecoveryArchive(input) {
  return open(
    input,
    constants.O_RDONLY |
      (constants.O_NOFOLLOW ?? 0) |
      (constants.O_NONBLOCK ?? 0),
  );
}

async function unpack(input, payload, expected) {
  const archive = await openRecoveryArchive(input);
  try {
    const info = await archive.stat({ bigint: true });
    if (!info.isFile() || info.nlink !== 1n) throw fail("RECOVERY_UNSAFE_PATH");
    if (expected && !sameRecoveryEntry(expected, info))
      throw fail("RECOVERY_INVENTORY_CHANGED");
    if (info.size > localRecoveryArchiveMaxBytes)
      throw fail("RECOVERY_ARCHIVE_LIMIT");
    const { offset, payloadBytes, sha256 } = await readManifest(
      archive,
      Number(info.size),
    );
    const target = await open(payload, "wx", 0o600);
    const hash = createHash("sha256");
    try {
      // Verify the exact bytes extracted from this descriptor. The verified
      // private file, rather than a second read of the archive, is restored.
      for (let at = 0; at < payloadBytes; at += block) {
        const bytes = await readExact(
          archive,
          Math.min(block, payloadBytes - at),
          offset + at,
        );
        hash.update(bytes);
        await target.writeFile(bytes);
      }
      if (
        hash.digest("hex") !== sha256 ||
        !sameRecoveryEntry(info, await archive.stat({ bigint: true }))
      )
        throw fail("RECOVERY_ARCHIVE_INTEGRITY");
      await target.sync();
    } finally {
      await target.close();
    }
  } finally {
    await archive.close();
  }
}

async function publishNewArchive(staged, output) {
  try {
    await link(staged, output);
  } catch (error) {
    if (error?.code === "EEXIST") throw fail("RECOVERY_TARGET_EXISTS");
    throw error;
  }
}

export async function createLocalRecoveryArchive(database, output) {
  const archive = await archivePath(output);
  if (await entry(archive)) throw fail("RECOVERY_TARGET_EXISTS");
  return withDatabaseMaintenance(archive, async (locked) => {
    if (locked !== archive) throw fail("RECOVERY_UNSAFE_PATH");
    if (await entry(archive)) throw fail("RECOVERY_TARGET_EXISTS");
    await prepareDirectory(archive, async (temp) => {
      const payload = join(temp, "snapshot.sqlite");
      const packed = join(temp, "archive");
      await backupLocalInstallation(database, payload);
      await pack(payload, packed);
      await publishNewArchive(packed, archive);
    });
  });
}

async function withVerifiedPayload(input, operation) {
  const archive = await archivePath(input);
  const info = await entry(archive);
  if (!info?.isFile() || info.nlink !== 1)
    throw fail("RECOVERY_ARCHIVE_UNAVAILABLE");
  return withDatabaseMaintenance(archive, async (locked) => {
    if (locked !== archive) throw fail("RECOVERY_UNSAFE_PATH");
    return prepareDirectory(archive, async (temp) => {
      const payload = join(temp, "snapshot.sqlite");
      await unpack(archive, payload);
      assertDatabaseSchema(payload);
      return operation(payload);
    });
  });
}

export function verifyLocalRecoveryArchive(archive, inspect = () => undefined) {
  return withVerifiedPayload(archive, inspect);
}

export function restoreLocalRecoveryArchive(
  archive,
  destination,
  preflight = () => undefined,
) {
  return withVerifiedPayload(archive, async (payload) => {
    // Preflight examines the exact private, verified file we will restore.
    await preflight(payload);
    return restoreLocalInstallation(payload, destination);
  });
}

/**
 * Point-in-time inspection for a read-only archive mount. SQLite is inspected
 * on a private scratch copy, never against the source volume. No lockfile or
 * temporary file is created next to the archive.
 */
export async function inspectLocalRecoveryArchive(
  archive,
  expected,
  inspect = () => undefined,
) {
  const temp = await mkdtemp(join(tmpdir(), "arrpilot-inventory-"));
  try {
    const payload = join(temp, "snapshot.sqlite");
    await unpack(archive, payload, expected);
    assertDatabaseSchema(payload);
    const result = await inspect(payload);
    if (!sameRecoveryEntry(expected, await lstat(archive, { bigint: true })))
      throw fail("RECOVERY_INVENTORY_CHANGED");
    return result;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function copyStableArchive(source, expected, staged, format) {
  const read = await openRecoveryArchive(source);
  try {
    if (!sameRecoveryEntry(expected, await read.stat({ bigint: true })))
      throw fail("RECOVERY_TRANSFER_SOURCE_CHANGED");
    const { size } = expected;
    if (size > format.maxBytes) throw fail("RECOVERY_ARCHIVE_LIMIT");
    // Reject malformed envelopes before allocating room for the full copy.
    await format.checkHeader(read, Number(size));
    const write = await open(staged, "wx", 0o600);
    try {
      for (let at = 0; at < Number(size); at += block) {
        await write.writeFile(
          await readExact(read, Math.min(block, Number(size) - at), at),
        );
      }
      if (!sameRecoveryEntry(expected, await read.stat({ bigint: true })))
        throw fail("RECOVERY_TRANSFER_SOURCE_CHANGED");
      await write.sync();
    } finally {
      await write.close();
    }
  } finally {
    await read.close();
  }
}

const plainArchiveTransfer = {
  maxBytes: localRecoveryArchiveMaxBytes,
  checkHeader: readManifest,
  async verify(staged, stageDirectory) {
    const payload = join(stageDirectory, "snapshot.sqlite");
    await unpack(staged, payload);
    assertDatabaseSchema(payload);
  },
};

/**
 * Copy a completed private archive from a read-only source. The target is
 * linked only after validating the exact staged bytes, never by reopening the
 * source after verifying it. The caller supplies the format-specific check.
 */
export async function transferLocalRecoveryArchive(
  source,
  output,
  guard,
  format = plainArchiveTransfer,
) {
  const initial = await lstat(source, { bigint: true }).catch((error) => {
    if (error?.code === "ENOENT") throw fail("RECOVERY_ARCHIVE_UNAVAILABLE");
    throw error;
  });
  if (
    !initial.isFile() ||
    initial.nlink !== 1n ||
    (initial.mode & 0o077n) !== 0n
  )
    throw fail("RECOVERY_ARCHIVE_UNAVAILABLE");
  if (await entry(output)) throw fail("RECOVERY_TARGET_EXISTS");
  return withDatabaseMaintenance(output, async (locked) => {
    if (locked !== output) throw fail("RECOVERY_UNSAFE_PATH");
    if (await entry(output)) throw fail("RECOVERY_TARGET_EXISTS");
    await prepareDirectory(output, async (temp) => {
      const staged = join(temp, "archive");
      await copyStableArchive(source, initial, staged, format);
      await format.verify(staged, temp);
      const current = await lstat(source, { bigint: true }).catch(() => null);
      if (!current || !sameRecoveryEntry(initial, current))
        throw fail("RECOVERY_TRANSFER_SOURCE_CHANGED");
      await guard();
      await publishNewArchive(staged, output);
    });
  });
}
