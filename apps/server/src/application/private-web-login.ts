import { performance } from "node:perf_hooks";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { isSupportedPassword } from "@arrpilot/security";
import { normalizeAccountEmail } from "./account-email.js";
import { canonicalIp } from "../network/canonical-ip.js";
import { createLoginAttemptGuard } from "./login-attempt-guard.js";
import {
  createWebLoginChallengeToken,
  webLoginChallengeKey,
} from "./web-login-challenge-token.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "issueWebLoginPasswordProof"
  | "cancelWebLoginPasswordProof"
  | "completeWebLoginTotp"
> &
  Partial<
    Pick<
      Extract<
        Awaited<ReturnType<typeof acquireStartupDatabase>>,
        { status: "verified" }
      >,
      | "recordSecurityNotification"
      | "completeWebLoginRecoveryCode"
      | "beginWebLoginPasskey"
      | "completeWebLoginPasskey"
    >
  >;
type Proof = NonNullable<
  Awaited<ReturnType<Store["issueWebLoginPasswordProof"]>>
>;
type OpenEnvelope = Parameters<Store["completeWebLoginTotp"]>[3];
type GuardOptions = NonNullable<Parameters<typeof createLoginAttemptGuard>[0]>;

declare const loginChallengeBrand: unique symbol;
type LoginChallenge = Readonly<{ [loginChallengeBrand]: true }>;
type Entry = {
  identity: string | null;
  deadline: number;
  proof?: Proof;
  browserKey?: string;
  checking: boolean;
};

const maxChallenges = 256;
const challengeLifetimeMs = 120_000;

/**
 * Internal login composition. The caller must pass an address verified by its
 * own transport. Challenges are opaque object identities and not an HTTP
 * credential. Never serialize a proof or expose a reason for rejection.
 */
export function createPrivateWebLogin(
  store: Store,
  openEnvelope: OpenEnvelope,
  options: GuardOptions = {},
) {
  const { now = () => performance.now() } = options;
  const passwordGuard = createLoginAttemptGuard({
    ...options,
    onLimit: async () => {
      await store.recordSecurityNotification?.("web-password-throttled");
    },
  });
  const totpGuard = createLoginAttemptGuard({
    ...options,
    onLimit: async () => {
      await store.recordSecurityNotification?.("web-totp-throttled");
    },
  });
  const pending = new Map<LoginChallenge, Entry>();
  const browserIndex = new Map<string, LoginChallenge>();
  let highWater = 0;
  let closed = false;

  function time(): number {
    const value = now();
    if (!Number.isFinite(value) || value < 0)
      throw new RangeError("Invalid web login clock");
    highWater = Math.max(value, highWater);
    return highWater;
  }

  async function cancel(challenge: LoginChallenge) {
    const entry = pending.get(challenge);
    if (!entry || !pending.delete(challenge)) return;
    if (entry.browserKey !== undefined) browserIndex.delete(entry.browserKey);
    try {
      await store.cancelWebLoginPasswordProof(challenge);
    } catch {
      // The service can no longer resolve this object to any proof.
    }
  }

  function sweep(at: number) {
    for (const [challenge, entry] of pending)
      if (entry.deadline <= at) void cancel(challenge);
  }

  async function begin(input: {
    peerIp: string;
    email: unknown;
    password: unknown;
    prolonged?: boolean;
  }) {
    if (closed) return null;
    const { peerIp, email, password, prolonged } = input;
    if (prolonged !== undefined && typeof prolonged !== "boolean") return null;
    try {
      return await passwordGuard({ peerIp, email }, async () => {
        const at = time();
        sweep(at);
        if (!isSupportedPassword(password) || pending.size >= maxChallenges)
          return null;
        const identity = normalizeAccountEmail(email)?.key ?? null;
        const challenge = Object.freeze(Object.create(null)) as LoginChallenge;
        const entry: Entry = {
          identity,
          deadline: at + challengeLifetimeMs,
          checking: false,
        };
        pending.set(challenge, entry);
        try {
          const proof = await store.issueWebLoginPasswordProof(
            challenge,
            identity,
            password,
            ...(prolonged === undefined ? [] : ([prolonged] as const)),
          );
          if (
            !proof ||
            identity === null ||
            pending.get(challenge) !== entry ||
            time() >= entry.deadline
          )
            return null;
          entry.proof = proof;
          return challenge;
        } finally {
          if (!entry.proof) await cancel(challenge);
        }
      });
    } catch {
      return null;
    }
  }

  async function complete(
    peerIp: string,
    challenge: LoginChallenge,
    code: unknown,
    kind: "totp" | "recovery" | "passkey" = "totp",
  ) {
    if (closed) return null;
    try {
      sweep(time());
      const entry = pending.get(challenge);
      const proof = entry?.proof;
      if (!entry || !proof || entry.checking) return null;
      entry.checking = true;
      try {
        return await totpGuard({ peerIp, email: entry.identity }, async () => {
          if (pending.get(challenge) !== entry || time() >= entry.deadline)
            return null;
          const session =
            kind === "passkey"
              ? ((await store.completeWebLoginPasskey?.(
                  challenge,
                  proof,
                  code as Parameters<
                    NonNullable<Store["completeWebLoginPasskey"]>
                  >[2],
                )) ?? null)
              : kind === "recovery"
                ? ((await store.completeWebLoginRecoveryCode?.(
                    challenge,
                    proof,
                    code,
                  )) ?? null)
                : await store.completeWebLoginTotp(
                    challenge,
                    proof,
                    code,
                    openEnvelope,
                  );
          if (session === null) return null;
          // The database has committed and invalidated this proof. Consume the
          // application handle before its single successful return.
          await cancel(challenge);
          return session;
        });
      } finally {
        entry.checking = false;
      }
    } catch {
      return null;
    }
  }

  async function beginBrowser(input: Parameters<typeof begin>[0]) {
    const challenge = await begin(input);
    if (!challenge) return null;
    const entry = pending.get(challenge);
    if (entry === undefined) return null;
    try {
      const remainingSeconds = Math.floor((entry.deadline - time()) / 1_000);
      if (remainingSeconds > 0) {
        const token = createWebLoginChallengeToken();
        const key = webLoginChallengeKey(token);
        if (key !== null && !browserIndex.has(key)) {
          entry.browserKey = key;
          browserIndex.set(key, challenge);
          return { token, remainingSeconds };
        }
      }
    } catch {
      // The unbound proof is consumed below rather than exposed.
    }
    await cancel(challenge);
    return null;
  }

  function browserChallenge(token: unknown): LoginChallenge | undefined {
    const key = webLoginChallengeKey(token);
    return key === null ? undefined : browserIndex.get(key);
  }

  async function completeBrowser(
    peerIp: string,
    token: unknown,
    code: unknown,
  ) {
    const challenge = browserChallenge(token);
    return challenge === undefined ? null : complete(peerIp, challenge, code);
  }

  async function beginPasskeyBrowser(
    peerIp: string,
    token: unknown,
    rp: Parameters<NonNullable<Store["beginWebLoginPasskey"]>>[2],
  ) {
    const challenge = browserChallenge(token);
    if (!challenge || closed || canonicalIp(peerIp) === null) return null;
    try {
      sweep(time());
      const entry = pending.get(challenge),
        proof = entry?.proof;
      if (!entry || !proof || entry.checking) return null;
      entry.checking = true;
      try {
        return (
          (await store.beginWebLoginPasskey?.(challenge, proof, rp)) ?? null
        );
      } finally {
        entry.checking = false;
      }
    } catch {
      return null;
    }
  }
  async function completePasskeyBrowser(
    peerIp: string,
    token: unknown,
    response: Parameters<NonNullable<Store["completeWebLoginPasskey"]>>[2],
  ) {
    const challenge = browserChallenge(token);
    return challenge === undefined
      ? null
      : complete(peerIp, challenge, response, "passkey");
  }
  async function completeRecoveryBrowser(
    peerIp: string,
    token: unknown,
    code: unknown,
  ) {
    const challenge = browserChallenge(token);
    return challenge === undefined
      ? null
      : complete(peerIp, challenge, code, "recovery");
  }

  async function cancelBrowser(token: unknown) {
    const challenge = browserChallenge(token);
    if (challenge !== undefined) await cancel(challenge);
  }

  async function close() {
    closed = true;
    await Promise.all([...pending.keys()].map(cancel));
  }

  return Object.freeze({
    begin,
    complete,
    cancel,
    beginBrowser,
    completeBrowser,
    beginPasskeyBrowser,
    completePasskeyBrowser,
    completeRecoveryBrowser,
    cancelBrowser,
    close,
  });
}
