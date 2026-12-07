import { Buffer } from "node:buffer";
import { argon2, randomBytes, timingSafeEqual } from "node:crypto";

const memory = 65_536;
const passes = 3;
const parallelism = 1;
const saltLength = 16;
const tagLength = 32;
const profile = "m=" + memory + ",t=" + passes + ",p=" + parallelism;
const prefix = "$argon2id$v=19$" + profile + "$";

export function isSupportedPassword(password) {
  if (
    typeof password !== "string" ||
    password.length < 12 ||
    password.length > 256 ||
    /[\uD800-\uDFFF]/u.test(password)
  ) {
    return false;
  }
  const length = Array.from(password).length;
  return length >= 12 && length <= 128;
}

function encode(bytes) {
  return bytes.toString("base64").replace(/=+$/, "");
}

function parseHash(encoded) {
  if (
    typeof encoded !== "string" ||
    encoded.length !== prefix.length + 22 + 1 + 43 ||
    !encoded.startsWith(prefix)
  ) {
    return null;
  }

  const [saltText, digestText] = encoded.slice(prefix.length).split("$");
  if (
    !saltText ||
    !digestText ||
    !/^[A-Za-z0-9+/]{22}$/.test(saltText) ||
    !/^[A-Za-z0-9+/]{43}$/.test(digestText)
  ) {
    return null;
  }
  const salt = Buffer.from(saltText, "base64");
  const digest = Buffer.from(digestText, "base64");
  if (encode(salt) !== saltText || encode(digest) !== digestText) return null;
  return { salt, digest };
}

async function derive(password, salt) {
  const message = Buffer.from(password, "utf8");
  try {
    return await new Promise((resolve, reject) => {
      argon2(
        "argon2id",
        { message, nonce: salt, memory, passes, parallelism, tagLength },
        (error, digest) => (error ? reject(error) : resolve(digest)),
      );
    });
  } catch {
    throw new Error("PASSWORD_HASH_UNAVAILABLE");
  } finally {
    message.fill(0);
  }
}

/** Hash for storage only; never log the input or resulting credential. */
export async function hashPassword(password) {
  if (!isSupportedPassword(password)) throw new Error("INVALID_PASSWORD");
  const salt = randomBytes(saltLength);
  const digest = await derive(password, salt);
  try {
    return prefix + encode(salt) + "$" + encode(digest);
  } finally {
    digest.fill(0);
  }
}

/** Compare against the supported profile only; never trust costs from storage. */
export async function verifyPassword(password, encoded) {
  if (!isSupportedPassword(password)) return false;
  const parsed = parseHash(encoded);
  if (!parsed) return false;

  const actual = await derive(password, parsed.salt);
  try {
    return timingSafeEqual(actual, parsed.digest);
  } finally {
    actual.fill(0);
    parsed.digest.fill(0);
  }
}
