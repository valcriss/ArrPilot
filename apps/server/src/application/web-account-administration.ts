import { createHash } from "node:crypto";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { createLoginAttemptGuard } from "./login-attempt-guard.js";
import { isSupportedPassword } from "@arrpilot/security";
import { normalizeAccountEmail } from "./account-email.js";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "administerWebAccount"
>;
type Open = Parameters<Store["administerWebAccount"]>[6];
type GuardOptions = NonNullable<Parameters<typeof createLoginAttemptGuard>[0]>;
export function createWebAccountAdministration(
  store: Store,
  open: Open,
  execute: <T>(operation: () => T | Promise<T>) => Promise<T | null>,
  options: GuardOptions = {},
) {
  const guard = createLoginAttemptGuard(options),
    closed = new AbortController();
  return Object.freeze({
    async mutate(
      peerIp: string,
      actor: string,
      digest: Uint8Array,
      command: unknown,
      password: unknown,
      code: unknown,
      confirmed: unknown,
      signal: AbortSignal,
    ) {
      if (
        closed.signal.aborted ||
        signal.aborted ||
        typeof actor !== "string" ||
        actor.length < 1 ||
        actor.length > 128 ||
        !(digest instanceof Uint8Array) ||
        digest.byteLength !== 32
      )
        return null;
      try {
        const identity =
          createHash("sha256").update(actor).digest("hex") +
          "@account-admin.invalid";
        const bounded = AbortSignal.any([
          signal,
          closed.signal,
          AbortSignal.timeout(120000),
        ]);
        return await guard({ peerIp, email: identity }, async () => {
          if (
            confirmed !== true ||
            !isSupportedPassword(password) ||
            typeof code !== "string" ||
            !/^\d{6}$/u.test(code) ||
            bounded.aborted ||
            !command ||
            typeof command !== "object" ||
            Array.isArray(command)
          )
            return null;
          const input = command as Record<string, unknown>,
            email = normalizeAccountEmail(input.email);
          if (!email) return null;
          return await execute(() =>
            store.administerWebAccount(
              actor,
              digest,
              { ...input, email: email.key },
              password,
              code,
              confirmed,
              open,
              bounded,
            ),
          );
        });
      } catch {
        return null;
      }
    },
    close() {
      closed.abort();
    },
  });
}
