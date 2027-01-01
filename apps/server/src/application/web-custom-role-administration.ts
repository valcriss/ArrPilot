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
  "administerWebCustomRole"
>;
type Open = Parameters<Store["administerWebCustomRole"]>[6];
export function createWebCustomRoleAdministration(
  store: Store,
  open: Open,
  execute: <T>(operation: () => T | Promise<T>) => Promise<T | null>,
) {
  const guard = createLoginAttemptGuard(),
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
        const bounded = AbortSignal.any([
          signal,
          closed.signal,
          AbortSignal.timeout(120000),
        ]);
        const identity =
          createHash("sha256").update(actor).digest("hex") +
          "@role-admin.invalid";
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
          const input = command as Record<string, unknown>;
          const email = Object.hasOwn(input, "email")
            ? normalizeAccountEmail(input.email)
            : null;
          if (Object.hasOwn(input, "email") && !email) return null;
          return execute(() =>
            store.administerWebCustomRole(
              actor,
              digest,
              email ? { ...input, email: email.key } : input,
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
