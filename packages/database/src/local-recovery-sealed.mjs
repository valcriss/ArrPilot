import { previewRestoreImpact } from "./local-recovery-impact.mjs";
import { Buffer } from "node:buffer";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createSecretKey,
  hkdfSync,
  KeyObject,
  randomBytes,
} from "node:crypto";
import { constants } from "node:fs";
import { link, lstat, mkdtemp, open, rm, statfs } from "node:fs/promises";
import { join } from "node:path";
import { sameRecoveryEntry } from "./local-recovery-archive.mjs";
import {
  formatRecoveryArchiveName,
  parseRecoveryArchiveName,
  resolveRecoveryCollection,
  transferRecoveryCollectionFile,
} from "./local-recovery-collection.mjs";
import { checkLocalRecoveryKeys } from "./local-recovery-keys.mjs";
import {
  backupLocalInstallation,
  backupLocalInstallationUnderLease,
  restoreLocalInstallation,
} from "./local-recovery.mjs";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";

const magic = Buffer.from("ARRPILOT-SQLITE-SEALED\n", "ascii");
const version = 1;
const algorithm = "aes-256-gcm";
const tagSize = 16;
const saltSize = 32;
const nonceSize = 12;
const saltOffset = magic.length + 5;
const nonceOffset = saltOffset + saltSize;
const headerSize = nonceOffset + nonceSize;
const maxPlain = 512 * 1024 ** 2;
const block = 64 * 1024;
export const localSealedRecoveryArchiveMaxBytes = BigInt(
  headerSize + maxPlain + tagSize,
);
const tmpfsMagic = 0x01021994n;
const keyContext = Buffer.from(
  "arrpilot-sealed-recovery/aes-256-gcm/v1",
  "ascii",
);

function fail(code) {
  return Object.assign(new Error(code), { code });
}

export function parseSealedRecoveryArchiveName(name) {
  return typeof name === "string" && name.endsWith(".enc")
    ? parseRecoveryArchiveName(name.slice(0, -4))
    : null;
}

async function entry(path) {
  try {
    return await lstat(path, { bigint: true });
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

async function makeScratch(path, use) {
  const { root } = await resolveRecoveryCollection(path);
  // No fallback to a disk-backed temporary directory for plaintext.
  if ((await statfs(root, { bigint: true })).type !== tmpfsMagic)
    throw fail("RECOVERY_SEALED_SCRATCH");
  const temp = await mkdtemp(join(root, "arrpilot-sealed-"));
  try {
    if ((await statfs(temp, { bigint: true })).type !== tmpfsMagic)
      throw fail("RECOVERY_SEALED_SCRATCH");
    return await use(join(temp, "snapshot.sqlite"));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function archiveKey(loadKey) {
  try {
    const key = await loadKey?.();
    if (
      !(key instanceof KeyObject) ||
      key.type !== "secret" ||
      key.symmetricKeySize !== 32
    )
      throw fail("RECOVERY_SEALED_KEY_UNAVAILABLE");
    return key;
  } catch {
    throw fail("RECOVERY_SEALED_KEY_UNAVAILABLE");
  }
}

function deriveKey(root, header) {
  const salt = header.subarray(saltOffset, nonceOffset);
  const bytes = Buffer.from(hkdfSync("sha256", root, salt, keyContext, 32));
  try {
    return createSecretKey(bytes);
  } finally {
    bytes.fill(0);
  }
}

function additionalData(header, name) {
  return Buffer.concat([header, Buffer.from(name, "ascii")]);
}

function newHeader(size) {
  const header = Buffer.alloc(headerSize);
  magic.copy(header);
  header[magic.length] = version;
  header.writeUInt32BE(size, magic.length + 1);
  randomBytes(saltSize + nonceSize).copy(header, saltOffset);
  return header;
}

function readBoundedFile(path) {
  return open(
    path,
    constants.O_RDONLY |
      (constants.O_NOFOLLOW ?? 0) |
      (constants.O_NONBLOCK ?? 0),
  );
}

async function readExact(file, length, offset) {
  const bytes = Buffer.alloc(length);
  let progress = 0;
  try {
    while (progress < length) {
      const { bytesRead } = await file.read(
        bytes,
        progress,
        length - progress,
        offset + progress,
      );
      if (!bytesRead) throw fail("RECOVERY_SEALED_INTEGRITY");
      progress += bytesRead;
    }
    return bytes;
  } catch (error) {
    bytes.fill(0);
    throw error;
  }
}

async function encrypt(payload, output, name, key) {
  const input = await readBoundedFile(payload);
  try {
    const before = await input.stat({ bigint: true });
    if (!before.isFile() || before.nlink !== 1n)
      throw fail("RECOVERY_UNSAFE_PATH");
    if (before.size <= 0n || before.size > BigInt(maxPlain))
      throw fail("RECOVERY_SEALED_LIMIT");
    const size = Number(before.size);
    const header = newHeader(size);
    const cipher = createCipheriv(
      algorithm,
      deriveKey(key, header),
      header.subarray(nonceOffset),
      {
        authTagLength: tagSize,
      },
    );
    cipher.setAAD(additionalData(header, name));
    const target = await open(output, "wx", 0o600);
    try {
      await target.writeFile(header);
      for (let at = 0; at < size; at += block) {
        const bytes = await readExact(input, Math.min(block, size - at), at);
        try {
          await target.writeFile(cipher.update(bytes));
        } finally {
          bytes.fill(0);
        }
      }
      if (!sameRecoveryEntry(before, await input.stat({ bigint: true })))
        throw fail("RECOVERY_SEALED_INTEGRITY");
      await target.writeFile(cipher.final());
      await target.writeFile(cipher.getAuthTag());
      await target.sync();
    } finally {
      await target.close();
    }
  } finally {
    await input.close();
  }
}

async function readSealedHeader(source, fileSize) {
  const header = await readExact(source, headerSize, 0);
  if (
    !header.subarray(0, magic.length).equals(magic) ||
    header[magic.length] !== version
  )
    throw fail("RECOVERY_SEALED_FORMAT");
  const size = header.readUInt32BE(magic.length + 1);
  if (size === 0 || size > maxPlain) throw fail("RECOVERY_SEALED_LIMIT");
  if (fileSize !== headerSize + size + tagSize)
    throw fail("RECOVERY_SEALED_INTEGRITY");
  return { header, size };
}

async function authenticate(
  archive,
  name,
  key,
  consume,
  observed,
  expectedSha256,
) {
  const before = await entry(archive);
  if (!before?.isFile() || before.nlink !== 1n || (before.mode & 0o077n) !== 0n)
    throw fail("RECOVERY_ARCHIVE_UNAVAILABLE");
  if (observed && !sameRecoveryEntry(observed, before))
    throw fail("RECOVERY_INVENTORY_CHANGED");
  const source = await readBoundedFile(archive);
  try {
    if (!sameRecoveryEntry(before, await source.stat({ bigint: true })))
      throw fail("RECOVERY_SEALED_INTEGRITY");
    if (before.size > localSealedRecoveryArchiveMaxBytes)
      throw fail("RECOVERY_SEALED_LIMIT");
    const { header, size } = await readSealedHeader(
      source,
      Number(before.size),
    );

    const decipher = createDecipheriv(
      algorithm,
      deriveKey(key, header),
      header.subarray(nonceOffset),
      {
        authTagLength: tagSize,
      },
    );
    decipher.setAAD(additionalData(header, name));
    const tag = await readExact(source, tagSize, headerSize + size);
    decipher.setAuthTag(tag);
    const hash =
      expectedSha256 === undefined ? null : createHash("sha256").update(header);
    for (let at = 0; at < size; at += block) {
      const ciphertext = await readExact(
        source,
        Math.min(block, size - at),
        headerSize + at,
      );
      hash?.update(ciphertext);
      const bytes = decipher.update(ciphertext);
      try {
        if (consume) await consume(bytes);
      } finally {
        bytes.fill(0);
      }
    }
    let final;
    try {
      final = decipher.final();
    } catch {
      throw fail("RECOVERY_SEALED_INTEGRITY");
    }
    try {
      if (consume && final.length) await consume(final);
    } finally {
      final.fill(0);
    }
    if (hash && hash.update(tag).digest("hex") !== expectedSha256)
      throw fail("RECOVERY_ARCHIVE_FINGERPRINT");
    const current = await entry(archive);
    if (
      !current ||
      !sameRecoveryEntry(before, current) ||
      !sameRecoveryEntry(before, await source.stat({ bigint: true }))
    )
      throw fail("RECOVERY_SEALED_INTEGRITY");
  } finally {
    await source.close();
  }
}

async function createSealedRecoveryArchiveWithSnapshot(
  directory,
  scratch,
  at,
  loadKey,
  snapshot,
) {
  const name = formatRecoveryArchiveName(at) + ".enc";
  const { root } = await resolveRecoveryCollection(directory);
  const destination = join(root, name);
  if (await entry(destination)) throw fail("RECOVERY_TARGET_EXISTS");
  const key = await archiveKey(loadKey);
  await withDatabaseMaintenance(destination, async (locked) => {
    if (locked !== destination) throw fail("RECOVERY_UNSAFE_PATH");
    if (await entry(destination)) throw fail("RECOVERY_TARGET_EXISTS");
    await makeScratch(scratch, async (payload) => {
      // The unencrypted, standalone SQLite snapshot exists only on tmpfs.
      await snapshot(payload);
      const stage = await mkdtemp(join(root, ".arrpilot-sealed-"));
      try {
        const sealed = join(stage, "archive");
        await encrypt(payload, sealed, name, key);
        await authenticate(sealed, name, key);
        try {
          await link(sealed, destination);
        } catch (error) {
          if (error?.code === "EEXIST") throw fail("RECOVERY_TARGET_EXISTS");
          throw error;
        }
      } finally {
        await rm(stage, { recursive: true, force: true });
      }
    });
  });
  return name;
}

export function createSealedRecoveryArchive(
  database,
  directory,
  scratch,
  at,
  loadKey,
) {
  return createSealedRecoveryArchiveWithSnapshot(
    directory,
    scratch,
    at,
    loadKey,
    (payload) => backupLocalInstallation(database, payload),
  );
}

/** The startup lease holder calls this internal variant with its canonical
 * database path. No new source lease is acquired; SQLite online backup reads
 * transactionally consistent data while ordinary server operations continue. */
export function createSealedRecoveryArchiveUnderLease(
  database,
  directory,
  scratch,
  at,
  loadKey,
) {
  return createSealedRecoveryArchiveWithSnapshot(
    directory,
    scratch,
    at,
    loadKey,
    (payload) => backupLocalInstallationUnderLease(database, payload),
  );
}

function withAuthenticatedSnapshot(
  archive,
  name,
  scratch,
  key,
  use,
  observed,
  expectedSha256,
) {
  return makeScratch(scratch, async (payload) => {
    const output = await open(payload, "wx", 0o600);
    try {
      // Bytes are quarantined on private tmpfs until the entire tag passes.
      await authenticate(
        archive,
        name,
        key,
        (bytes) => output.writeFile(bytes),
        observed,
        expectedSha256,
      );
    } finally {
      await output.close();
    }
    assertDatabaseSchema(payload);
    return use(payload);
  });
}

async function withPlainRecoveryArchive(
  directory,
  name,
  scratch,
  loadKey,
  use,
  observed,
  expectedSha256,
) {
  if (parseSealedRecoveryArchiveName(name) === null)
    throw fail("RECOVERY_ARCHIVE_ID");
  const { root } = await resolveRecoveryCollection(directory);
  return withAuthenticatedSnapshot(
    join(root, name),
    name,
    scratch,
    await archiveKey(loadKey),
    use,
    observed,
    expectedSha256,
  );
}

export async function exportSealedRecoveryArchive(
  source,
  destination,
  name,
  scratch,
  loadKey,
) {
  if (parseSealedRecoveryArchiveName(name) === null)
    throw fail("RECOVERY_ARCHIVE_ID");
  const key = await archiveKey(loadKey);
  return transferRecoveryCollectionFile(source, destination, name, {
    maxBytes: localSealedRecoveryArchiveMaxBytes,
    checkHeader: readSealedHeader,
    // Authenticate the staged ciphertext; decrypted bytes are only in tmpfs.
    verify: (staged) =>
      withAuthenticatedSnapshot(staged, name, scratch, key, () => undefined),
  });
}

/** Authenticate the exact ID and validate the SQLite snapshot, not its keys. */
export function verifySealedRecoveryArchiveContent(
  directory,
  name,
  scratch,
  loadKey,
  observed,
) {
  return withPlainRecoveryArchive(
    directory,
    name,
    scratch,
    loadKey,
    () => undefined,
    observed,
  );
}

export function preflightSealedRecoveryArchive(
  directory,
  name,
  scratch,
  loadKey,
  loadInstallationVault,
  expectedSha256,
) {
  return withPlainRecoveryArchive(
    directory,
    name,
    scratch,
    loadKey,
    (payload) => checkLocalRecoveryKeys(payload, loadInstallationVault),
    undefined,
    expectedSha256,
  );
}

export function previewSealedRecoveryArchive(
  directory,
  name,
  scratch,
  loadKey,
  loadInstallationVault,
) {
  return withPlainRecoveryArchive(
    directory,
    name,
    scratch,
    loadKey,
    async (payload) =>
      previewRestoreImpact(
        payload,
        name,
        "encrypted",
        await checkLocalRecoveryKeys(payload, loadInstallationVault),
      ),
  );
}

export function restoreSealedRecoveryArchive(
  directory,
  name,
  scratch,
  database,
  loadKey,
  loadInstallationVault,
) {
  return withPlainRecoveryArchive(
    directory,
    name,
    scratch,
    loadKey,
    async (payload) => {
      await checkLocalRecoveryKeys(payload, loadInstallationVault);
      return restoreLocalInstallation(payload, database);
    },
  );
}
