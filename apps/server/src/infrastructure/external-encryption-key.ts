import {
  createTransferIncidentFingerprints,
  type TransferIncidentFingerprints,
} from "../application/private-transfer-incident-fingerprints.js";
import {
  createReleaseEvidenceFingerprints,
  type ReleaseEvidenceFingerprints,
} from "../application/private-release-evidence-fingerprint.js";
import { Buffer } from "node:buffer";
import { createSecretKey, type KeyObject } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { isAbsolute } from "node:path";
import process from "node:process";
import { createSecretEnvelope } from "@arrpilot/security";

const encodedSize = 64;
const maxFileSize = encodedSize + 2;
const valueName = "ARRPILOT_ENCRYPTION_KEY";
const fileName = "ARRPILOT_ENCRYPTION_KEY_FILE";

function nibble(byte: number): number {
  if (byte >= 48 && byte <= 57) return byte - 48;
  if (byte >= 97 && byte <= 102) return byte - 87;
  return -1;
}

function readCanonicalHex(bytes: Buffer): Buffer {
  const invalid = () =>
    new Error("Encryption key must contain 64 lowercase hexadecimal digits");
  if (bytes.length !== encodedSize) throw invalid();

  const key = Buffer.alloc(encodedSize / 2);
  for (let index = 0; index < key.length; index += 1) {
    const high = nibble(bytes[index * 2]!);
    const low = nibble(bytes[index * 2 + 1]!);
    if (high < 0 || low < 0) {
      key.fill(0);
      throw invalid();
    }
    key[index] = (high << 4) | low;
  }
  return key;
}

async function readKeyFile(
  path: string,
  privateFile: boolean,
  requireServiceOwner = false,
): Promise<Buffer> {
  const badPath =
    !isAbsolute(path) ||
    path !== path.trim() ||
    path.includes("\0") ||
    (process.platform === "win32"
      ? !/^[a-z]:[\\/]/i.test(path)
      : path.startsWith("//"));
  if (badPath) throw new Error(fileName + " must be an absolute local path");

  // Read only from the opened descriptor. The extra byte detects growth after stat.
  const bytes = Buffer.alloc(maxFileSize + 1);
  try {
    let count = 0;
    try {
      const file = await open(
        path,
        constants.O_RDONLY |
          (constants.O_NONBLOCK ?? 0) |
          (privateFile ? (constants.O_NOFOLLOW ?? 0) : 0),
      );
      try {
        const info = await file.stat();
        if (
          !info.isFile() ||
          (privateFile && (info.nlink !== 1 || (info.mode & 0o077) !== 0)) ||
          (requireServiceOwner &&
            (process.platform !== "linux" ||
              info.uid !== process.geteuid?.() ||
              info.uid === 0)) ||
          info.size < encodedSize ||
          info.size > maxFileSize
        ) {
          throw new Error("Invalid encryption key file");
        }
        while (count < bytes.length) {
          const { bytesRead } = await file.read(
            bytes,
            count,
            bytes.length - count,
            count,
          );
          if (bytesRead === 0) break;
          count += bytesRead;
        }
        if (count > maxFileSize) throw new Error("Invalid encryption key file");
      } finally {
        await file.close();
      }
    } catch {
      // Do not attach the filesystem exception: it may contain a private path.
      throw new Error(
        fileName + " must refer to a readable regular file of bounded size",
      );
    }

    if (
      count === maxFileSize &&
      bytes[count - 2] === 13 &&
      bytes[count - 1] === 10
    ) {
      count -= 2;
    } else if (count === encodedSize + 1 && bytes[count - 1] === 10) {
      count -= 1;
    }
    return readCanonicalHex(bytes.subarray(0, count));
  } finally {
    bytes.fill(0);
  }
}

/** Offline archive key only. It never uses an inherited environment value. */
export async function loadPrivateRecoveryKeyFile(
  path: string,
): Promise<KeyObject> {
  const key = await readKeyFile(path, true);
  try {
    return createSecretKey(key);
  } finally {
    key.fill(0);
  }
}

/** Production preparation reads from the opened descriptor, including the
 * service identity check. A path precheck alone is not authoritative. */
export async function loadPrivateInstallationKeyFile(
  path: string,
): Promise<KeyObject> {
  const key = await readKeyFile(path, true, true);
  try {
    return createSecretKey(key);
  } finally {
    key.fill(0);
  }
}

function envelopeForKey(activeKeyId: string, key: Buffer) {
  const vault = {
    ...createSecretEnvelope(activeKeyId, new Map([[activeKeyId, key]])),
  };
  Object.defineProperty(vault, "releaseEvidenceFingerprints", {
    value: createReleaseEvidenceFingerprints(key),
    enumerable: false,
    writable: false,
    configurable: false,
  });
  Object.defineProperty(vault, "transferIncidentFingerprints", {
    value: createTransferIncidentFingerprints(key),
    enumerable: false,
    writable: false,
    configurable: false,
  });
  return Object.freeze(vault) as ReturnType<typeof createSecretEnvelope> & {
    releaseEvidenceFingerprints: ReleaseEvidenceFingerprints;
    transferIncidentFingerprints: TransferIncidentFingerprints;
  };
}

/** Use the already-admitted secret, never reopen/re-read its source. */
export function externalSecretEnvelopeFromKey(
  activeKeyId: string,
  material: KeyObject,
) {
  if (material.type !== "secret" || material.symmetricKeySize !== 32)
    throw new Error("Invalid installation key");
  const key = material.export();
  if (!Buffer.isBuffer(key)) throw new Error("Invalid installation key");
  try {
    return envelopeForKey(activeKeyId, key);
  } finally {
    key.fill(0);
  }
}

/** Internal startup building block. Takes only the explicit configuration
 * supplied by its caller and does not add raw key material to server config. */
export async function loadExternalSecretEnvelope(
  env: Readonly<Record<string, string | undefined>>,
  activeKeyId: string,
  { privateFile = false }: Readonly<{ privateFile?: boolean }> = {},
): Promise<
  ReturnType<typeof createSecretEnvelope> & {
    releaseEvidenceFingerprints: ReleaseEvidenceFingerprints;
    transferIncidentFingerprints: TransferIncidentFingerprints;
  }
> {
  const value = env[valueName] || undefined;
  const path = env[fileName] || undefined;
  if (value !== undefined && path !== undefined) {
    throw new Error("Configure only one encryption key source");
  }
  if (
    (privateFile && path === undefined) ||
    (value === undefined && path === undefined)
  ) {
    throw new Error("An external encryption key is required");
  }

  let key: Buffer;
  if (path !== undefined) {
    key = await readKeyFile(path, privateFile);
  } else {
    if (value?.length !== encodedSize) {
      throw new Error(
        "Encryption key must contain 64 lowercase hexadecimal digits",
      );
    }
    const bytes = Buffer.from(value, "utf8");
    try {
      key = readCanonicalHex(bytes);
    } finally {
      bytes.fill(0);
    }
  }

  try {
    return envelopeForKey(activeKeyId, key);
  } finally {
    key.fill(0);
  }
}
