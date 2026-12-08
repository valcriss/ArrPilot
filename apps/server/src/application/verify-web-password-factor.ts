import {
  isSupportedPassword,
  verifyWebLoginPassword,
} from "@arrpilot/security";
import { normalizeAccountEmail } from "./account-email.js";

type PasswordSnapshot = Readonly<{
  userId: string;
  isActive: boolean;
  passwordHash: string;
}>;

type ReadCredential = (emailKey: string) => Promise<PasswordSnapshot | null>;

/** Internal password check only. No session or authenticated context. */
export async function verifyWebPasswordFactor(
  input: Readonly<{ email: unknown; password: unknown }>,
  read: ReadCredential,
): Promise<Readonly<{ kind: "password_verified"; userId: string }> | null> {
  const { email, password } = input;
  if (!isSupportedPassword(password)) return null;

  const normalized = normalizeAccountEmail(email);
  let snapshot: PasswordSnapshot | null = null;
  if (normalized !== null) {
    try {
      snapshot = await read(normalized.key);
    } catch {
      // Continue through the synthetic check, without revealing DB details.
    }
  }

  const active = snapshot?.isActive === true ? snapshot : null;
  try {
    const matches = await verifyWebLoginPassword(
      password,
      active?.passwordHash,
    );
    return active !== null && matches
      ? Object.freeze({ kind: "password_verified", userId: active.userId })
      : null;
  } catch {
    return null;
  }
}
