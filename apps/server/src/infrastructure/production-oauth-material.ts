import type { DurableOAuthProviderState } from "@arrpilot/database";
import { readProductionOrigin } from "../network/production-origin.js";
import { generateLocalPrivateOAuthKeys } from "./local-private-oauth-state.js";
import { parseDurableOAuthSigningKeys } from "./durable-oauth-fixture-material.js";
const lifetime = 90 * 86400;
const models = new Set([
  "AccessToken",
  "AuthorizationCode",
  "Client",
  "Grant",
  "Interaction",
  "RefreshToken",
  "Session",
]);
const keyId = "production-keyset-v1";
const unavailable = () =>
  new Error("Production OAuth signing material unavailable");
/** Production-only material, in a distinct exact issuer/mode encrypted
 * namespace. A caller must retain and periodically refresh the same keyset;
 * no silently replaced active signing keys or fixture adapter are accepted. */
export async function createProductionOAuthMaterial(
  store: DurableOAuthProviderState,
  issuer: string,
) {
  const origin = readProductionOrigin(issuer);
  if (
    !origin ||
    !store.renewProductionRegistration ||
    /\.(?:test|invalid)$/u.test(origin.hostname) ||
    store.issuer !== issuer ||
    store.mode !== "production"
  )
    throw unavailable();
  const keyStore = store.adapter("ProviderKeySet");
  let saved = await keyStore.find(keyId);
  if (!saved) {
    try {
      await keyStore.upsert(
        keyId,
        generateLocalPrivateOAuthKeys(),
        lifetime,
        true,
      );
    } catch {
      if (!(await keyStore.find(keyId))) throw unavailable();
    }
    saved = await keyStore.find(keyId);
  }
  let keys: ReturnType<typeof generateLocalPrivateOAuthKeys>;
  try {
    keys = parseDurableOAuthSigningKeys(saved);
  } catch {
    throw unavailable();
  }
  const expected = JSON.stringify(keys);
  async function renewSameKeys() {
    let current;
    try {
      current = parseDurableOAuthSigningKeys(await keyStore.find(keyId));
    } catch {
      throw unavailable();
    }
    if (JSON.stringify(current) !== expected) throw unavailable();
    await keyStore.upsert(keyId, keys, lifetime);
  }
  await renewSameKeys();
  return Object.freeze({
    issuer,
    keys,
    renewSameKeys,
    adapter(model: string) {
      if (!models.has(model)) throw unavailable();
      return store.adapter(model);
    },
    revokeRefreshFamily: (id: string) => store.revokeRefreshFamily(id),
    renewRegistration: (id: string) => store.renewProductionRegistration!(id),
    close: () => store.close(),
  });
}
