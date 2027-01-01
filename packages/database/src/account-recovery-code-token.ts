import { Buffer } from "node:buffer";
import { createHash, randomBytes } from "node:crypto";
const prefix = "arc1_";
const count = 10;
export function recoveryCodeDigest(code: unknown): string | null {
  if (
    typeof code !== "string" ||
    code.length !== 27 ||
    !/^arc1_[A-Za-z0-9_-]{21}[AQgw]$/u.test(code)
  )
    return null;
  const bytes = Buffer.from(code.slice(prefix.length), "base64url");
  try {
    if (bytes.length !== 16 || prefix + bytes.toString("base64url") !== code)
      return null;
    return createHash("sha256")
      .update("arrpilot-account-recovery-code-v1\0")
      .update(bytes)
      .digest("hex");
  } finally {
    bytes.fill(0);
  }
}
export function generateRecoveryCodeSet() {
  const rows: { code: string; digest: string }[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = randomBytes(16);
    try {
      const code = prefix + bytes.toString("base64url"),
        digest = recoveryCodeDigest(code);
      if (!digest || rows.some((row) => row.digest === digest))
        throw Error("RECOVERY_CODE_ENTROPY");
      rows.push({ code, digest });
    } finally {
      bytes.fill(0);
    }
  }
  return rows;
}
