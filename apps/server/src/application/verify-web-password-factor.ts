import { isSupportedPassword } from "@arrpilot/security";
import { normalizeAccountEmail } from "./account-email.js";

type CheckCredential = (
  normalizedEmail: string | null,
  password: string,
) => Promise<Readonly<{ userId: string }> | null>;

/** Internal password check only. No session or authenticated context. */
export async function verifyWebPasswordFactor(
  input: Readonly<{ email: unknown; password: unknown }>,
  check: CheckCredential,
): Promise<Readonly<{ kind: "password_verified"; userId: string }> | null> {
  const { email, password } = input;
  if (!isSupportedPassword(password)) return null;

  const normalized = normalizeAccountEmail(email);
  try {
    const matched = await check(normalized?.key ?? null, password);
    return normalized !== null && matched !== null
      ? Object.freeze({ kind: "password_verified", userId: matched.userId })
      : null;
  } catch {
    return null;
  }
}
