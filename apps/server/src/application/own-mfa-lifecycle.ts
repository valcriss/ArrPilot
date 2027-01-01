import { createHash } from "node:crypto";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { createLoginAttemptGuard } from "./login-attempt-guard.js";
import { isSupportedPassword } from "@arrpilot/security";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "removeOwnMfa" | "changeOwnPasswordOnly"
>;
type Open = Parameters<Store["removeOwnMfa"]>[5];
type GuardOptions = NonNullable<Parameters<typeof createLoginAttemptGuard>[0]>;
export function createOwnMfaLifecycle(
  store: Store,
  open: Open,
  execute: <T>(operation: () => T | Promise<T>) => Promise<T | null>,
  options: GuardOptions = {},
) {
  const guard = createLoginAttemptGuard(options),
    closed = new AbortController();
  const admitted = (actor: string, digest: Uint8Array, signal: AbortSignal) =>
    !closed.signal.aborted &&
    !signal.aborted &&
    typeof actor === "string" &&
    actor.length > 0 &&
    actor.length <= 128 &&
    digest instanceof Uint8Array &&
    digest.byteLength === 32;
  const identity = (actor: string) =>
    createHash("sha256").update(actor).digest("hex") + "@mfa-lifecycle.invalid";
  return Object.freeze({
    async remove(
      peer: string,
      actor: string,
      digest: Uint8Array,
      password: unknown,
      code: unknown,
      confirmed: unknown,
      signal: AbortSignal,
    ) {
      if (!admitted(actor, digest, signal)) return false;
      try {
        const bounded = AbortSignal.any([
          signal,
          closed.signal,
          AbortSignal.timeout(120000),
        ]);
        return (
          (
            await guard({ peerIp: peer, email: identity(actor) }, async () => {
              if (
                confirmed !== true ||
                !isSupportedPassword(password) ||
                typeof code !== "string" ||
                !/^\d{6}$/u.test(code) ||
                bounded.aborted
              )
                return null;
              return (await execute(() =>
                store.removeOwnMfa(
                  actor,
                  digest,
                  password,
                  code,
                  confirmed,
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
    async changePassword(
      peer: string,
      actor: string,
      digest: Uint8Array,
      current: unknown,
      next: unknown,
      repeat: unknown,
      signal: AbortSignal,
    ) {
      if (!admitted(actor, digest, signal)) return false;
      try {
        const bounded = AbortSignal.any([
          signal,
          closed.signal,
          AbortSignal.timeout(120000),
        ]);
        return (
          (
            await guard({ peerIp: peer, email: identity(actor) }, async () => {
              if (
                !isSupportedPassword(current) ||
                !isSupportedPassword(next) ||
                next !== repeat ||
                next === current ||
                bounded.aborted
              )
                return null;
              return (await execute(() =>
                store.changeOwnPasswordOnly(
                  actor,
                  digest,
                  current,
                  next,
                  repeat,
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
