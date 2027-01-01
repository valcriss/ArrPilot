import { withArrConnectionRead } from "./arr-active-connection.js";
import { authenticatingWebSessionId } from "./local-web-session-management.js";
import {
  readAccountMfaState,
  readLiveSessionAssurance,
} from "./mfa-policy-store.mjs";
import { readOwnMfaRemovalEligibilityUnderLease } from "./remove-own-mfa.js";
export function readOwnMfaViewUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  now = Date.now(),
) {
  if (
    typeof actor !== "string" ||
    actor.length < 1 ||
    actor.length > 128 ||
    !(digest instanceof Uint8Array) ||
    digest.byteLength !== 32 ||
    !Number.isSafeInteger(now) ||
    now < 1
  )
    return null;
  try {
    const view = withArrConnectionRead(file, (db) => {
      const session = authenticatingWebSessionId(db, actor, digest, now, false);
      if (!session) return null;
      const assurance = readLiveSessionAssurance(db, session, actor, now),
        account = readAccountMfaState(db, actor);
      if (!assurance || !account) return null;
      return {
        factor: account.factor,
        assurance,
        policy: account.policy,
        canEnroll:
          assurance === "password-only" && account.factor === "missing",
      };
    });
    if (!view) return null;
    // This is a UI hint only, no authority. The removal writer rechecks
    // policy, administrator invariant, identity and fresh proof atomically.
    return {
      ...view,
      canRemove:
        view.assurance === "mfa" &&
        readOwnMfaRemovalEligibilityUnderLease(file, actor, digest, now),
    };
  } catch {
    return null;
  }
}
