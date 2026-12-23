import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { createHash, timingSafeEqual } from "node:crypto";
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
export async function readLocalMetricsTokenFile(path: string) {
  if (
    !isAbsolute(path) ||
    path !== path.trim() ||
    path.includes("\0") ||
    path.startsWith("//")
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
      before.size < 48 ||
      before.size > 50
    )
      throw Error("Invalid private metrics token file");
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const after = await handle.stat();
    if (
      bytesRead !== before.size ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs
    )
      throw Error("Invalid private metrics token file");
    const raw = buffer
      .subarray(0, bytesRead)
      .toString("utf8")
      .replace(/\r?\n$/u, "");
    return createLocalMetricsAuthorization(raw);
  } finally {
    buffer.fill(0);
    await handle.close();
  }
}
