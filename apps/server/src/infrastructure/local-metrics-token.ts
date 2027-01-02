import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { isAbsolute } from "node:path";
import process from "node:process";
import {
  createHash,
  timingSafeEqual,
  createSecretKey,
  type KeyObject,
} from "node:crypto";
const pattern = /^mtr1_[A-Za-z0-9_-]{43}$/u;
function digest(token: string) {
  if (!pattern.test(token)) return null;
  const bytes = Buffer.from(token.slice(5), "base64url");
  try {
    return bytes.length === 32 && bytes.toString("base64url") === token.slice(5)
      ? createHash("sha256")
          .update("arrpilot:local-metrics:v1:")
          .update(bytes)
          .digest()
      : null;
  } finally {
    bytes.fill(0);
  }
}
export function createLocalMetricsAuthorization(configured: string) {
  const expected = digest(configured);
  if (!expected) throw Error("Invalid private metrics token");
  return (rawHeaders: readonly string[]) => {
    if (rawHeaders.length % 2 !== 0) return false;
    const values = rawHeaders.flatMap((v, i) =>
      i % 2 === 0 && v.toLowerCase() === "authorization"
        ? [rawHeaders[i + 1]!]
        : [],
    );
    if (values.length !== 1 || !values[0]!.startsWith("Bearer ")) return false;
    const actual = digest(values[0]!.slice(7));
    if (!actual) return false;
    try {
      return timingSafeEqual(expected, actual);
    } finally {
      actual.fill(0);
    }
  };
}
/** An operator must explicitly mount a private regular token file. No
 * token is returned/logged; a symlink, public permissions or oversized file
 * fails closed. */
async function readMetricsTokenFile(
  path: string,
  productionKeys?: readonly KeyObject[],
) {
  if (
    !isAbsolute(path) ||
    path !== path.trim() ||
    path.includes("\0") ||
    path.startsWith("//") ||
    (productionKeys !== undefined &&
      (process.platform !== "linux" ||
        (process.geteuid?.() ?? 0) === 0 ||
        (await realpath(path)) !== path))
  )
    throw Error("Invalid private metrics token path");
  const handle = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  const buffer = Buffer.alloc(64);
  try {
    const before = await handle.stat();
    if (
      !before.isFile() ||
      (before.mode & 0o077) !== 0 ||
      before.nlink !== 1 ||
      (productionKeys !== undefined && before.uid !== process.geteuid?.()) ||
      before.size < 48 ||
      before.size > 50
    )
      throw Error("Invalid private metrics token file");
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const after = await handle.stat();
    const current =
      productionKeys !== undefined ? await lstat(path) : undefined;
    if (
      bytesRead !== before.size ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs ||
      after.ctimeMs !== before.ctimeMs ||
      after.nlink !== 1 ||
      after.mode !== before.mode ||
      after.uid !== before.uid ||
      (current !== undefined &&
        (!current.isFile() ||
          current.dev !== after.dev ||
          current.ino !== after.ino ||
          current.mode !== after.mode ||
          current.uid !== after.uid ||
          current.nlink !== after.nlink ||
          current.ctimeMs !== after.ctimeMs ||
          (await realpath(path)) !== path))
    )
      throw Error("Invalid private metrics token file");
    const raw = buffer
      .subarray(0, bytesRead)
      .toString("utf8")
      .replace(/\r?\n$/u, "");
    if (productionKeys !== undefined) {
      // Separate material even if someone re-encodes the installation key
      // using the token's base64url format. Nothing is retained except the
      // independent bearer digest in the returned closure.
      if (!pattern.test(raw)) throw Error("Invalid private metrics token");
      const bytes = Buffer.from(raw.slice(5), "base64url");
      try {
        if (bytes.length !== 32 || bytes.toString("base64url") !== raw.slice(5))
          throw Error("Invalid private metrics token");
        const material = createSecretKey(bytes);
        if (productionKeys.some((key) => key.equals(material)))
          throw Error("Private metrics token must be independent");
      } finally {
        bytes.fill(0);
      }
    }
    return createLocalMetricsAuthorization(raw);
  } finally {
    buffer.fill(0);
    await handle.close();
  }
}

export async function readLocalMetricsTokenFile(path: string) {
  return readMetricsTokenFile(path);
}
export async function readProductionMetricsTokenFile(
  path: string,
  keys: readonly [KeyObject, KeyObject, ...KeyObject[]],
) {
  return readMetricsTokenFile(path, keys);
}
