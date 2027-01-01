import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { acquireStartupDatabase } from "@arrpilot/database";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { createLoginAttemptGuard } from "./login-attempt-guard.js";
import { isSupportedPassword } from "@arrpilot/security";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "prepareOwnWebPasskeyEnrollment" | "revokeOwnWebPasskey"
>;
type Open = Parameters<Store["prepareOwnWebPasskeyEnrollment"]>[4];
type Rp = Parameters<Store["prepareOwnWebPasskeyEnrollment"]>[5];
type Ceremony = NonNullable<
  Awaited<ReturnType<Store["prepareOwnWebPasskeyEnrollment"]>>
>;
type GuardOptions = NonNullable<Parameters<typeof createLoginAttemptGuard>[0]>;
const ttl = 120000,
  maxPending = 64;
const identity = (actor: string) =>
  createHash("sha256").update(actor).digest("hex") +
  "@passkey-management.invalid";
const tokenKey = (raw: unknown) =>
  typeof raw === "string" &&
  raw.length === 47 &&
  /^pk1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u.test(raw)
    ? createHash("sha256")
        .update("arrpilot-passkey-registration-token-v1\0")
        .update(raw)
        .digest("hex")
    : null;
function validOwner(actor: unknown, digest: unknown): digest is Uint8Array {
  return (
    typeof actor === "string" &&
    actor.length > 0 &&
    actor.length <= 128 &&
    digest instanceof Uint8Array &&
    digest.byteLength === 32
  );
}
function validProof(password: unknown, code: unknown) {
  return (
    isSupportedPassword(password) &&
    typeof code === "string" &&
    code.length === 6 &&
    /^\d{6}$/u.test(code)
  );
}
/** Registration options are ephemeral and bound to the exact current session
 * plus recent password/TOTP. Neither account identity nor RP is client supplied. */
export function createWebPasskeyManagement(
  store: Store,
  open: Open,
  rp: Rp,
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
    if (!Number.isFinite(at) || at < 0) throw Error("PASSKEY_CLOCK");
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
      code: unknown,
      signal: AbortSignal,
    ) {
      if (closed.signal.aborted || signal.aborted || !validOwner(actor, digest))
        return null;
      try {
        return await guard(
          { peerIp: peer, email: identity(actor) },
          async () => {
            const started = time();
            sweep(started);
            if (
              !validProof(password, code) ||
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
                store.prepareOwnWebPasskeyEnrollment(
                  actor,
                  key,
                  password,
                  code,
                  open,
                  rp,
                  bounded,
                ),
              );
              if (
                !ceremony ||
                signal.aborted ||
                bounded.aborted ||
                time() - started >= ttl
              )
                return null;
              const token = "pk1_" + randomBytes(32).toString("base64url"),
                id = tokenKey(token);
              if (!id || pending.has(id)) return null;
              const remaining = Math.floor(ttl - (time() - started));
              if (remaining < 1) return null;
              const entry: Entry = {
                actor,
                digest: key,
                ceremony,
                abort,
                deadline: started + ttl,
                timer: setTimeout(() => {
                  const e = pending.get(id);
                  if (e) release(id, e);
                }, remaining),
              };
              entry.timer.unref?.();
              pending.set(id, entry);
              handed = true;
              return { token, options: ceremony.options };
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
    async complete(
      peer: string,
      actor: string,
      digest: Uint8Array,
      raw: unknown,
      response: RegistrationResponseJSON,
      signal: AbortSignal,
    ) {
      if (closed.signal.aborted || signal.aborted || !validOwner(actor, digest))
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
                return (await execute(() => entry.ceremony.complete(response)))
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
      if (!validOwner(actor, digest)) return;
      const id = tokenKey(raw),
        entry = id ? pending.get(id) : undefined;
      if (id && entry && matches(entry, actor, digest)) release(id, entry);
    },
    async revoke(
      peer: string,
      actor: string,
      digest: Uint8Array,
      recordId: string,
      password: unknown,
      code: unknown,
      signal: AbortSignal,
    ) {
      if (closed.signal.aborted || signal.aborted || !validOwner(actor, digest))
        return false;
      try {
        return (
          (
            await guard({ peerIp: peer, email: identity(actor) }, async () => {
              if (!validProof(password, code)) return null;
              const bounded = AbortSignal.any([
                closed.signal,
                signal,
                AbortSignal.timeout(ttl),
              ]);
              return (await execute(() =>
                store.revokeOwnWebPasskey(
                  actor,
                  digest,
                  recordId,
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
      for (const [id, entry] of pending) release(id, entry);
    },
  });
}
