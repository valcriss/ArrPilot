import { Buffer } from "node:buffer";
import {
  createCipheriv,
  createDecipheriv,
  createSecretKey,
  randomBytes,
} from "node:crypto";

const version = "v1";
const algorithm = "aes-256-gcm";
const ivBytes = 12;
const tagBytes = 16;
const maxSecretBytes = 4096;
const maxKeyIdChars = 32;
const maxKeyCount = 16;
const maxEnvelopeChars =
  version.length +
  4 +
  maxKeyIdChars +
  Math.ceil((ivBytes * 4) / 3) +
  Math.ceil((tagBytes * 4) / 3) +
  Math.ceil((maxSecretBytes * 4) / 3);
const encoding = "base64url";
const outsideToken = /[^A-Za-z0-9_-]/u;

function isToken(value, min, max) {
  return (
    typeof value === "string" &&
    value.length >= min &&
    value.length <= max &&
    !outsideToken.test(value)
  );
}

function decode(value, min, max) {
  if (!isToken(value, 1, Math.ceil((max * 4) / 3))) return null;
  const bytes = Buffer.from(value, encoding);
  if (
    bytes.length < min ||
    bytes.length > max ||
    bytes.toString(encoding) !== value
  ) {
    return null;
  }
  return bytes;
}

function contextBytes(keyId, context) {
  const { purpose, ownerId, recordId } = context ?? {};
  if (
    !isToken(purpose, 1, 32) ||
    !isToken(ownerId, 1, 128) ||
    !isToken(recordId, 1, 128)
  ) {
    return null;
  }
  return Buffer.from(
    JSON.stringify([
      "arrpilot-secret",
      version,
      keyId,
      purpose,
      ownerId,
      recordId,
    ]),
  );
}

/**
 * In-memory key ring; key material comes from an external provider, never a
 * record or the envelope. New writes use the active key. Retained keys only
 * open envelopes with their own ID. Rotate well before the NIST SP 800-38D
 * limit for randomly generated IVs, accounting for all writers under a key.
 * This module performs no file I/O, persistence or key lifecycle changes.
 */
export function createSecretEnvelope(activeKeyId, suppliedKeys) {
  const invalid = () =>
    new TypeError("Invalid secret encryption key configuration");
  if (
    !(suppliedKeys instanceof Map) ||
    suppliedKeys.size === 0 ||
    suppliedKeys.size > maxKeyCount
  ) {
    throw invalid();
  }
  const keys = new Map();
  for (const [id, raw] of suppliedKeys) {
    if (
      !isToken(id, 1, maxKeyIdChars) ||
      !Buffer.isBuffer(raw) ||
      raw.length !== 32
    ) {
      throw invalid();
    }
    keys.set(id, createSecretKey(raw));
  }
  const activeKey = keys.get(activeKeyId);
  if (!activeKey) throw invalid();

  function seal(secret, context) {
    if (
      !Buffer.isBuffer(secret) ||
      secret.length < 1 ||
      secret.length > maxSecretBytes
    ) {
      return null;
    }
    const aad = contextBytes(activeKeyId, context);
    if (!aad) return null;
    const iv = randomBytes(ivBytes);
    const cipher = createCipheriv(algorithm, activeKey, iv, {
      authTagLength: tagBytes,
    });
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(secret), cipher.final()]);
    return [
      version,
      activeKeyId,
      iv.toString(encoding),
      cipher.getAuthTag().toString(encoding),
      ciphertext.toString(encoding),
    ].join(".");
  }

  function open(envelope, context) {
    if (typeof envelope !== "string" || envelope.length > maxEnvelopeChars)
      return null;
    const parts = envelope.split(".");
    const [format, keyId, ivText, tagText, ciphertextText] = parts;
    if (
      parts.length !== 5 ||
      format !== version ||
      !isToken(keyId, 1, maxKeyIdChars)
    )
      return null;
    const key = keys.get(keyId);
    if (!key) return null;
    const aad = contextBytes(keyId, context);
    const iv = decode(ivText, ivBytes, ivBytes);
    const tag = decode(tagText, tagBytes, tagBytes);
    const ciphertext = decode(ciphertextText, 1, maxSecretBytes);
    if (!aad || !iv || !tag || !ciphertext) return null;

    let pending;
    let tail;
    try {
      const decipher = createDecipheriv(algorithm, key, iv, {
        authTagLength: tagBytes,
      });
      decipher.setAAD(aad);
      decipher.setAuthTag(tag);
      pending = decipher.update(ciphertext);
      tail = decipher.final(); // Do not release any bytes until authentication succeeds.
      return Buffer.concat([pending, tail]);
    } catch {
      return null;
    } finally {
      pending?.fill(0);
      tail?.fill(0);
    }
  }

  return Object.freeze({ seal, open });
}
