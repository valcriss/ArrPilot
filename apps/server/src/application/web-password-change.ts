import { createHash } from "node:crypto";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { createLoginAttemptGuard } from "./login-attempt-guard.js";
import { isSupportedPassword } from "@arrpilot/security";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "changeOwnWebPassword"
>;
type Open = Parameters<Store["changeOwnWebPassword"]>[5];
type GuardOptions = NonNullable<Parameters<typeof createLoginAttemptGuard>[0]>;
/** Authenticated own-account security mutation; route supplies trusted IP,
 * resolved owner and exact cookie digest, never an identity from the body. */
export function createWebPasswordChange(
  store: Store,
  open: Open,
  execute: <T>(operation: () => T | Promise<T>) => Promise<T | null>,
  options: GuardOptions = {},
) {
  const guard = createLoginAttemptGuard(options),
    closed = new AbortController();
  return Object.freeze({
    async change(
      peerIp: string,
      actor: string,
      digest: Uint8Array,
      current: unknown,
      next: unknown,
      repeat: unknown,
      code: unknown,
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
        return false;
      try {
        const identity =
          createHash("sha256").update(actor).digest("hex") +
          "@password-change.invalid";
        const bounded = AbortSignal.any([
          signal,
          closed.signal,
          AbortSignal.timeout(120000),
        ]);
        return (
          (
            await guard({ peerIp, email: identity }, async () => {
              if (
                !isSupportedPassword(current) ||
                !isSupportedPassword(next) ||
                next !== repeat ||
                current === next ||
                typeof code !== "string" ||
                code.length !== 6 ||
                !/^\d{6}$/u.test(code) ||
                bounded.aborted
              )
                return null;
              return (await execute(() =>
                store.changeOwnWebPassword(
                  actor,
                  digest,
                  current,
                  next,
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
    },
  });
}
