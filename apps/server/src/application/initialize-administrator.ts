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

type CheckBootstrapProof = (token: string) => Promise<boolean>;

type BootstrapResult =
  | { kind: "created"; id: string }
  | { kind: "rejected" }
  | { kind: "unavailable" };

/**
 * Internal only. The supplied repository must check and consume the token
 * atomically. Format validation is not authorization or admission control for
 * HTTP. Any preliminary proof check is read-only and does not replace the
 * atomic check. The write transaction starts after Argon2id has finished.
 */
export async function initializeAdministrator(
  { email, password, token }: BootstrapInput,
  commit: CommitAdministrator,
  check?: CheckBootstrapProof,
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
    if (check && !(await check(token))) return { kind: "rejected" };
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

/** One active attempt per running installation. Not an HTTP admission policy. */
export function createStartupAdministratorService(
  check: CheckBootstrapProof,
  commit: CommitAdministrator,
) {
  let active = false;
  let stopped = false;

  return {
    async initialize(input: BootstrapInput): Promise<BootstrapResult> {
      if (stopped || active) return { kind: "unavailable" };
      active = true;
      try {
        return await initializeAdministrator(
          input,
          (prepared) => {
            if (stopped) throw new Error("Bootstrap service stopped");
            return commit(prepared);
          },
          async (token) => {
            const valid = await check(token);
            if (stopped) throw new Error("Bootstrap service stopped");
            return valid;
          },
        );
      } finally {
        active = false;
      }
    },
    stop() {
      stopped = true;
    },
  };
}
