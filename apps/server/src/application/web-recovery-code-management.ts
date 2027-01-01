import { createHash } from "node:crypto";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { createLoginAttemptGuard } from "./login-attempt-guard.js";
import { isSupportedPassword } from "@arrpilot/security";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "generateOwnWebRecoveryCodes"
>;
type Open = Parameters<Store["generateOwnWebRecoveryCodes"]>[5];
type GuardOptions = NonNullable<Parameters<typeof createLoginAttemptGuard>[0]>;
export function createWebRecoveryCodeManagement(
  store: Store,
  open: Open,
  execute: <T>(operation: () => T | Promise<T>) => Promise<T | null>,
  options: GuardOptions = {},
) {
  const guard = createLoginAttemptGuard(options),
    closed = new AbortController();
  return Object.freeze({
    async generate(
      peerIp: string,
      actor: string,
      digest: Uint8Array,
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
          "@recovery-codes.invalid";
        const bounded = AbortSignal.any([
          signal,
          closed.signal,
          AbortSignal.timeout(120000),
        ]);
        const result = await guard({ peerIp, email: identity }, async () => {
          if (
            confirmed !== true ||
            !isSupportedPassword(password) ||
            typeof code !== "string" ||
            !/^\d{6}$/u.test(code) ||
            bounded.aborted
          )
            return null;
          const codes = await execute(() =>
            store.generateOwnWebRecoveryCodes(
              actor,
              digest,
              password,
              code,
              confirmed,
              open,
              bounded,
            ),
          );
          return codes ? { codes } : null;
        });
        return result?.codes ?? null;
      } catch {
        return null;
      }
    },
    close() {
      closed.abort();
    },
  });
}
