import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import {
  readPasskeysForPasswordProof,
  commitPasskeyWebSession,
  type PasswordBinding,
} from "./local-passkey-store.js";
import {
  makePasskeyAuthentication,
  newWebAuthnChallenge,
  verifyPasskeyAuthentication,
  type PasskeyRelyingParty,
} from "./webauthn-proof.js";
type RunScope = <T>(operation: () => Promise<T>) => Promise<T>;
/** Internal, single-use alternative second factor bound to the registry's
 * exact live password proof; it cannot establish a password proof itself. */
export async function beginPasskeyLoginUnderLease(
  file: string,
  run: RunScope,
  binding: PasswordBinding,
  rp: PasskeyRelyingParty,
  prolonged: boolean,
  isLive: () => boolean,
  clock = Date.now,
) {
  if (!isLive() || typeof prolonged !== "boolean") return null;
  try {
    const snapshot = await run(async () =>
      isLive() ? readPasskeysForPasswordProof(file, binding) : null,
    );
    if (!snapshot || !isLive()) return null;
    const challenge = newWebAuthnChallenge();
    const options = await makePasskeyAuthentication(
      rp,
      challenge,
      snapshot.items,
    );
    if (!isLive()) return null;
    let used = false;
    return Object.freeze({
      options,
      async complete(response: AuthenticationResponseJSON) {
        if (used || !isLive()) return null;
        used = true;
        try {
          const credential = snapshot.items.find((k) => k.id === response?.id);
          if (!credential) return null;
          const verified = await verifyPasskeyAuthentication(
            rp,
            challenge,
            snapshot.handle,
            credential,
            response,
          );
          if (!verified || !isLive()) return null;
          return await run(async () =>
            isLive()
              ? commitPasskeyWebSession(
                  file,
                  binding,
                  snapshot.account,
                  snapshot.handle,
                  credential,
                  verified,
                  clock(),
                  prolonged,
                  isLive,
                )
              : null,
          );
        } catch {
          return null;
        }
      },
    });
  } catch {
    return null;
  }
}
