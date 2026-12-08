import { createLoginAttemptGuard } from "./login-attempt-guard.js";
import { verifyWebPasswordFactor } from "./verify-web-password-factor.js";

type CredentialCheck = Parameters<typeof verifyWebPasswordFactor>[1];
type GuardOptions = NonNullable<Parameters<typeof createLoginAttemptGuard>[0]>;

type Attempt = Readonly<{
  peerIp: string;
  email: unknown;
  password: unknown;
}>;

/**
 * Construct once for the lifetime of the server, not per request. Pass the
 * peer address from a trusted transport. A successful result proves only the
 * password factor; it does not grant application access or create a session.
 */
export function createGuardedWebPasswordCheck(
  check: CredentialCheck,
  options?: GuardOptions,
): (attempt: Attempt) => ReturnType<typeof verifyWebPasswordFactor> {
  const run = createLoginAttemptGuard(options);

  return (attempt) => {
    const { email, peerIp } = attempt;
    return run({ peerIp, email }, () =>
      verifyWebPasswordFactor({ email, password: attempt.password }, check),
    );
  };
}
