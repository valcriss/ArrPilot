import { performance } from "node:perf_hooks";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { isSupportedPassword } from "@arrpilot/security";
import { normalizeAccountEmail } from "./account-email.js";
import { createLoginAttemptGuard } from "./login-attempt-guard.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "issueWebLoginPasswordProof"
  | "cancelWebLoginPasswordProof"
  | "completeWebLoginTotp"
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
  const passwordGuard = createLoginAttemptGuard(options);
  const totpGuard = createLoginAttemptGuard(options);
  const pending = new Map<LoginChallenge, Entry>();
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
    if (!pending.delete(challenge)) return;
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
  }) {
    if (closed) return null;
    const { peerIp, email, password } = input;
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
          const session = await store.completeWebLoginTotp(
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

  async function close() {
    closed = true;
    await Promise.all([...pending.keys()].map(cancel));
  }

  return Object.freeze({ begin, complete, cancel, close });
}
