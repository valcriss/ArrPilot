import { createHmac, randomBytes } from "node:crypto";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { isSupportedPassword } from "@arrpilot/security";
import { createLoginAttemptGuard } from "./login-attempt-guard.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "redeemWebPasswordReset"
>;
type Open = Parameters<Store["redeemWebPasswordReset"]>[3];
type GuardOptions = NonNullable<Parameters<typeof createLoginAttemptGuard>[0]>;

function bearer(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length === 48 &&
    /^apr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u.test(value)
  );
}

/** No email-based public issuance and no session promotion. Bound request
 * failures by trusted IP and a process-keyed digest of the supplied link.
 * The database separately enforces a durable target-account quota. */
export function createWebPasswordReset(
  store: Store,
  open: Open,
  execute: <T>(operation: () => T | Promise<T>) => Promise<T | null>,
  options: GuardOptions = {},
) {
  const guard = createLoginAttemptGuard({
    maxFailures: 3,
    windowMs: 3600000,
    ...options,
  });
  const identitySecret = randomBytes(32);
  const closed = new AbortController();
  return Object.freeze({
    async reset(
      peerIp: string,
      token: unknown,
      password: unknown,
      code: unknown,
      signal: AbortSignal,
    ) {
      if (closed.signal.aborted || signal.aborted) return false;
      try {
        const identity = bearer(token)
          ? createHmac("sha256", identitySecret)
              .update("arrpilot-password-reset-admission-v1\0")
              .update(token)
              .digest("hex") + "@reset.invalid"
          : undefined;
        const bounded = AbortSignal.any([
          signal,
          closed.signal,
          AbortSignal.timeout(120000),
        ]);
        return (
          (
            await guard({ peerIp, email: identity }, async () => {
              if (
                !bearer(token) ||
                !isSupportedPassword(password) ||
                typeof code !== "string" ||
                code.length !== 6 ||
                !/^\d{6}$/u.test(code) ||
                bounded.aborted
              )
                return null;
              return (await execute(() =>
                store.redeemWebPasswordReset(
                  token,
                  password,
                  code,
                  open,
                  bounded,
                ),
              ))
                ? { committed: true }
                : null;
            })
          )?.committed === true
        );
      } catch {
        return false;
      }
    },
    close() {
      closed.abort();
      identitySecret.fill(0);
    },
  });
}
