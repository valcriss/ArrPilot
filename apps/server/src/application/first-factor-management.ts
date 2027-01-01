import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { acquireStartupDatabase } from "@arrpilot/database";
import {
  isSupportedPassword,
  type createSecretEnvelope,
} from "@arrpilot/security";
import { createLoginAttemptGuard } from "./login-attempt-guard.js";
import { prepareTotpEnrollmentMaterial } from "./totp-enrollment-material.js";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "beginOwnFirstFactorEnrollment"
>;
type Ceremony = NonNullable<
  Awaited<ReturnType<Store["beginOwnFirstFactorEnrollment"]>>
>;
type Vault = Pick<ReturnType<typeof createSecretEnvelope>, "open" | "seal">;
type GuardOptions = NonNullable<Parameters<typeof createLoginAttemptGuard>[0]>;
const ttl = 120000,
  maxPending = 64;
function ownerOk(actor: unknown, digest: unknown): digest is Uint8Array {
  return (
    typeof actor === "string" &&
    actor.length > 0 &&
    actor.length <= 128 &&
    digest instanceof Uint8Array &&
    digest.byteLength === 32
  );
}
function tokenKey(value: unknown) {
  return typeof value === "string" &&
    /^tf1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u.test(value)
    ? createHash("sha256")
        .update("arrpilot-first-factor-v1\0")
        .update(value)
        .digest("hex")
    : null;
}
const identity = (actor: string) =>
  createHash("sha256").update(actor).digest("hex") + "@first-factor.invalid";
/** First-factor ceremony for qualified password-only sessions. Reuses
 * generated enrollment material but never persists pending material; only
 * verified confirmation writes the factor and revokes existing access. */
export function createFirstFactorManagement(
  store: Store,
  vault: Vault,
  execute: <T>(operation: () => T | Promise<T>) => Promise<T | null>,
  options: GuardOptions = {},
) {
  const guard = createLoginAttemptGuard(options),
    closed = new AbortController();
  const now = options.now ?? (() => performance.now());
  let highWater = 0,
    creating = 0;
  type Entry = {
    actor: string;
    digest: Uint8Array;
    ceremony: Ceremony;
    abort: AbortController;
    deadline: number;
    timer: ReturnType<typeof setTimeout>;
  };
  const pending = new Map<string, Entry>();
  function time() {
    const at = now();
    if (!Number.isFinite(at) || at < 0) throw Error("FIRST_FACTOR_CLOCK");
    highWater = Math.max(at, highWater);
    return highWater;
  }
  function release(key: string, entry: Entry) {
    if (pending.get(key) === entry) pending.delete(key);
    clearTimeout(entry.timer);
    entry.abort.abort();
    entry.ceremony.close();
    entry.digest.fill(0);
  }
  function sweep(at: number) {
    for (const [key, entry] of pending)
      if (entry.deadline <= at) release(key, entry);
  }
  function matches(entry: Entry, actor: string, digest: Uint8Array) {
    return entry.actor === actor && timingSafeEqual(entry.digest, digest);
  }
  return Object.freeze({
    async begin(
      peer: string,
      actor: string,
      digest: Uint8Array,
      password: unknown,
      signal: AbortSignal,
    ) {
      if (closed.signal.aborted || signal.aborted || !ownerOk(actor, digest))
        return null;
      try {
        return await guard(
          { peerIp: peer, email: identity(actor) },
          async () => {
            const start = time();
            sweep(start);
            if (
              !isSupportedPassword(password) ||
              pending.size + creating >= maxPending
            )
              return null;
            creating++;
            const abort = new AbortController(),
              key = new Uint8Array(digest);
            let ceremony: Ceremony | null = null,
              handed = false;
            try {
              const bounded = AbortSignal.any([
                abort.signal,
                closed.signal,
                AbortSignal.timeout(ttl),
              ]);
              ceremony = await execute(() =>
                store.beginOwnFirstFactorEnrollment(
                  actor,
                  key,
                  password,
                  bounded,
                ),
              );
              if (
                !ceremony ||
                ceremony.ownerId !== actor ||
                signal.aborted ||
                bounded.aborted ||
                time() - start >= ttl
              )
                return null;
              const material = prepareTotpEnrollmentMaterial(
                actor,
                ceremony.email,
                vault.seal,
              );
              if (!material) return null;
              let uri: string | null = null;
              try {
                if (
                  !(await execute(() =>
                    ceremony!.stage(
                      {
                        ownerId: actor,
                        factorId: material.factorId,
                        secretEnvelope: material.secretEnvelope,
                      },
                      vault.open,
                    ),
                  )) ||
                  signal.aborted ||
                  bounded.aborted ||
                  time() - start >= ttl
                )
                  return null;
                uri = material.takeSetupUri();
              } finally {
                material.discard();
              }
              const token = "tf1_" + randomBytes(32).toString("base64url"),
                id = tokenKey(token);
              if (!uri || !id || pending.has(id)) return null;
              const remaining = Math.floor(ttl - (time() - start));
              if (remaining < 1) return null;
              const entry: Entry = {
                actor,
                digest: key,
                ceremony,
                abort,
                deadline: start + ttl,
                timer: setTimeout(() => {
                  const e = pending.get(id);
                  if (e) release(id, e);
                }, remaining),
              };
              entry.timer.unref?.();
              pending.set(id, entry);
              handed = true;
              return { token, setupUri: uri };
            } finally {
              creating--;
              if (!handed) {
                abort.abort();
                ceremony?.close();
                key.fill(0);
              }
            }
          },
        );
      } catch {
        return null;
      }
    },
    async confirm(
      peer: string,
      actor: string,
      digest: Uint8Array,
      raw: unknown,
      code: unknown,
      signal: AbortSignal,
    ) {
      if (closed.signal.aborted || signal.aborted || !ownerOk(actor, digest))
        return false;
      try {
        return (
          (
            await guard({ peerIp: peer, email: identity(actor) }, async () => {
              const at = time();
              sweep(at);
              const id = tokenKey(raw),
                entry = id ? pending.get(id) : undefined;
              if (!id || !entry || !matches(entry, actor, digest)) return null;
              pending.delete(id);
              clearTimeout(entry.timer);
              const stop = () => entry.abort.abort();
              signal.addEventListener("abort", stop, { once: true });
              if (signal.aborted) stop();
              try {
                if (typeof code !== "string" || !/^\d{6}$/u.test(code))
                  return null;
                return (await execute(() =>
                  entry.ceremony.confirm(code, vault.open),
                ))
                  ? { committed: true }
                  : null;
              } finally {
                signal.removeEventListener("abort", stop);
                release(id, entry);
              }
            })
          )?.committed === true
        );
      } catch {
        return false;
      }
    },
    cancel(actor: string, digest: Uint8Array, raw: unknown) {
      if (!ownerOk(actor, digest)) return;
      const id = tokenKey(raw),
        entry = id ? pending.get(id) : undefined;
      if (id && entry && matches(entry, actor, digest)) release(id, entry);
    },
    close() {
      closed.abort();
      for (const [id, entry] of pending) release(id, entry);
    },
  });
}
