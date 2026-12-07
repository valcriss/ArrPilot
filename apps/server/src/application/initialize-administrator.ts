import {
  hashPassword,
  isCanonicalBootstrapToken,
  isSupportedPassword,
} from "@arrpilot/security";
import { normalizeAccountEmail } from "./account-email.js";

export type BootstrapInput = Readonly<{
  email: unknown;
  password: unknown;
  token: unknown;
}>;

type CommitAdministrator = (
  input: Readonly<{
    emailNormalized: string;
    passwordHash: string;
    token: string;
  }>,
) => Promise<{ id: string } | null>;

type BootstrapResult =
  | { kind: "created"; id: string }
  | { kind: "rejected" }
  | { kind: "unavailable" };

/**
 * Internal only. The supplied repository must check and consume the token
 * atomically. Format validation is not authorization or admission control for
 * HTTP. No database lock is acquired until Argon2id has finished.
 */
export async function initializeAdministrator(
  { email, password, token }: BootstrapInput,
  commit: CommitAdministrator,
): Promise<BootstrapResult> {
  const identity = normalizeAccountEmail(email);
  if (
    !identity ||
    !isCanonicalBootstrapToken(token) ||
    !isSupportedPassword(password)
  ) {
    return { kind: "rejected" };
  }

  try {
    const passwordHash = await hashPassword(password);
    const account = await commit({
      emailNormalized: identity.key,
      token,
      passwordHash,
    });
    return account === null
      ? { kind: "rejected" }
      : { kind: "created", id: account.id };
  } catch {
    // Don't pass crypto or repository diagnostics containing sensitive inputs
    // to the caller. A future transport must not log inputs or hashes either.
    return { kind: "unavailable" };
  }
}
