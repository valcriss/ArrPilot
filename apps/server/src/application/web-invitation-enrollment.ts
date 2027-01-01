import { createHmac, randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { isSupportedPassword } from "@arrpilot/security";
import { canonicalIp } from "../network/canonical-ip.js";
import { createLoginAttemptGuard } from "./login-attempt-guard.js";
import { prepareTotpEnrollmentMaterial } from "./totp-enrollment-material.js";
import {
  createWebInvitationChallengeToken,
  webInvitationChallengeKey,
} from "./web-invitation-challenge-token.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "createWebInvitationRedemption"
>;
type Ceremony = NonNullable<
  Awaited<ReturnType<Store["createWebInvitationRedemption"]>>
>;
type Recipient = NonNullable<Awaited<ReturnType<Ceremony["begin"]>>>;
type Open = Parameters<Ceremony["begin"]>[1];
type Seal = Parameters<typeof prepareTotpEnrollmentMaterial>[2];
type Entry = {
  identity: string;
  peer: string;
  deadline: number;
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
  ceremony: Ceremony | null;
  recipient: Recipient | null;
  phase: "admitting" | "password" | "staging" | "confirm" | "committing";
};

const ttl = 120_000;
const maxPending = 128;
function bearer(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length === 48 &&
    /^ari1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u.test(value)
  );
}

/** Private recipient enrollment, separate from normal browser login. A bearer
 * is exchanged once for an opaque, IP-bound browser challenge; the DB remains
 * authoritative for the invitation, issuer and atomic MFA/account creation.
 * The caller must enforce trusted transport and exact same-origin mutations. */
export function createWebInvitationEnrollment(
  store: Store,
  vault: Readonly<{ open: Open; seal: Seal }>,
  execute: <T>(operation: () => T | Promise<T>) => Promise<T | null>,
  options: NonNullable<Parameters<typeof createLoginAttemptGuard>[0]> = {},
) {
  const now = options.now ?? (() => performance.now());
  const guard = createLoginAttemptGuard(options);
  const identitySecret = randomBytes(32);
  const pending = new Map<string, Entry>();
  const byIdentity = new Map<string, string>();
  let highWater = 0;
  let closed = false;

  function time() {
    const t = now();
    if (!Number.isFinite(t) || t < 0) throw Error("Invalid invitation clock");
    highWater = Math.max(highWater, t);
    return highWater;
  }
  function pseudonym(token: string) {
    return (
      createHmac("sha256", identitySecret)
        .update("arrpilot-web-invitation-admission/v1\0")
        .update(token)
        .digest("hex") + "@invitation.invalid"
    );
  }
  async function remove(key: string) {
    const entry = pending.get(key);
    if (!entry || !pending.delete(key)) return;
    if (byIdentity.get(entry.identity) === key)
      byIdentity.delete(entry.identity);
    clearTimeout(entry.timer);
    entry.controller.abort();
    entry.recipient = null;
    const ceremony = entry.ceremony;
    entry.ceremony = null;
    try {
      await ceremony?.close();
    } catch {
      // Admission is already revoked. Never disclose database/secret errors.
    }
  }
  function fresh(key: string, entry: Entry) {
    return (
      !closed &&
      !entry.controller.signal.aborted &&
      pending.get(key) === entry &&
      time() < entry.deadline
    );
  }
  function sweep() {
    const at = time();
    for (const [key, entry] of pending)
      if (at >= entry.deadline) void remove(key);
  }
  function lookup(peerIp: string, challenge: unknown) {
    const key = webInvitationChallengeKey(challenge);
    if (!key || closed) return null;
    sweep();
    const entry = pending.get(key);
    const peer = canonicalIp(peerIp);
    return entry && peer !== null && entry.peer === peer && fresh(key, entry)
      ? { key, entry }
      : null;
  }

  async function begin(peerIp: string, token: unknown) {
    if (closed) return null;
    try {
      const identity = bearer(token) ? pseudonym(token) : undefined;
      return await guard({ peerIp, email: identity }, async () => {
        sweep();
        const peer = canonicalIp(peerIp);
        if (
          !peer ||
          !identity ||
          !bearer(token) ||
          pending.size >= maxPending ||
          byIdentity.has(identity) ||
          closed
        )
          return null;
        const challenge = createWebInvitationChallengeToken();
        const key = webInvitationChallengeKey(challenge);
        if (!key || pending.has(key)) return null;
        const controller = new AbortController();
        const timer = setTimeout(() => {
          void remove(key);
        }, ttl);
        timer.unref();
        const entry: Entry = {
          identity,
          peer,
          deadline: time() + ttl,
          controller,
          timer,
          ceremony: null,
          recipient: null,
          phase: "admitting",
        };
        pending.set(key, entry);
        byIdentity.set(identity, key);
        try {
          const ceremony = await execute(() =>
            store.createWebInvitationRedemption(controller.signal),
          );
          if (!ceremony) return null;
          if (!fresh(key, entry)) {
            await ceremony.close();
            return null;
          }
          entry.ceremony = ceremony;
          const recipient = await execute(() =>
            ceremony.begin(token, vault.open),
          );
          if (!recipient || !fresh(key, entry)) return null;
          entry.recipient = recipient;
          const canSkipFactor = ceremony.canSkipFactor
            ? await execute(() => ceremony.canSkipFactor!())
            : false;
          if (!fresh(key, entry)) return null;
          entry.phase = "password";
          return {
            challenge,
            email: recipient.email,
            role: recipient.role,
            ...(canSkipFactor ? { canSkipFactor: true as const } : {}),
          };
        } finally {
          if (entry.phase !== "password") await remove(key);
        }
      });
    } catch {
      return null;
    }
  }

  async function stage(
    peerIp: string,
    challenge: unknown,
    password: unknown,
    withoutMfa: unknown = false,
  ) {
    try {
      const found = lookup(peerIp, challenge);
      return await guard({ peerIp, email: found?.entry.identity }, async () => {
        if (!found) return null;
        const { key, entry } = found;
        if (
          !fresh(key, entry) ||
          entry.phase !== "password" ||
          !entry.ceremony ||
          !entry.recipient
        )
          return null;
        // Reserve synchronously before any expensive proof; no duplicate stage.
        entry.phase = "staging";
        const ceremony = entry.ceremony,
          recipient = entry.recipient;
        try {
          if (
            !isSupportedPassword(password) ||
            !(await execute(() => ceremony.preparePassword(password))) ||
            !fresh(key, entry)
          )
            return null;
          if (withoutMfa === true) {
            const committed = ceremony.completeWithoutMfa
              ? await execute(() =>
                  ceremony.completeWithoutMfa!(true, vault.open),
                )
              : false;
            return committed ? { completed: true as const } : null;
          }
          if (withoutMfa !== false) return null;
          const material = prepareTotpEnrollmentMaterial(
            recipient.userId,
            recipient.email,
            vault.seal,
          );
          if (!material) return null;
          try {
            if (
              !(await execute(() =>
                ceremony.stageAccount(
                  {
                    ownerId: recipient.userId,
                    factorId: material.factorId,
                    secretEnvelope: material.secretEnvelope,
                  },
                  vault.open,
                ),
              )) ||
              !fresh(key, entry)
            )
              return null;
            const setupUri = material.takeSetupUri();
            if (!setupUri || !fresh(key, entry)) return null;
            entry.phase = "confirm";
            return { setupUri };
          } finally {
            material.discard();
          }
        } finally {
          if (entry.phase !== "confirm") await remove(key);
        }
      });
    } catch {
      return null;
    }
  }

  async function confirm(peerIp: string, challenge: unknown, code: unknown) {
    try {
      const found = lookup(peerIp, challenge);
      return (
        (
          await guard({ peerIp, email: found?.entry.identity }, async () => {
            if (!found) return null;
            const { key, entry } = found;
            if (
              !fresh(key, entry) ||
              entry.phase !== "confirm" ||
              !entry.ceremony
            )
              return null;
            entry.phase = "committing";
            const ceremony = entry.ceremony;
            try {
              if (
                typeof code !== "string" ||
                code.length !== 6 ||
                !/^[0-9]{6}$/u.test(code)
              )
                return null;
              return (await execute(() =>
                ceremony.confirmAccount(code, vault.open),
              ))
                ? { committed: true }
                : null;
            } finally {
              await remove(key);
            }
          })
        )?.committed === true
      );
    } catch {
      return false;
    }
  }

  return Object.freeze({
    begin,
    stage,
    confirm,
    async cancel(peerIp: string, challenge: unknown) {
      try {
        const found = lookup(peerIp, challenge);
        if (found) await remove(found.key);
      } catch {
        // Clock failure or invalid admission never changes a DB record.
      }
    },
    async close() {
      closed = true;
      identitySecret.fill(0);
      await Promise.all([...pending.keys()].map(remove));
    },
  });
}
