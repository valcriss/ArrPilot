import { Buffer } from "node:buffer";
import { createPrivateKey, type JsonWebKey } from "node:crypto";
import type { DurableOAuthProviderState } from "@arrpilot/database";
import { generateLocalPrivateOAuthKeys } from "./local-private-oauth-state.js";

type Keys = ReturnType<typeof generateLocalPrivateOAuthKeys>;
const providerModels = new Set([
  "AccessToken",
  "AuthorizationCode",
  "Client",
  "Grant",
  "Interaction",
  "RefreshToken",
  "Session",
]);

export function parseDurableOAuthSigningKeys(value: unknown): Keys {
  const fail = () => new Error("OAuth fixture signing material unavailable");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw fail();
  const data = value as Partial<Keys>;
  const cookie = data.cookies?.keys?.[0];
  const jwk = data.jwks?.keys?.[0];
  if (
    data.cookies?.keys?.length !== 1 ||
    typeof cookie !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/u.test(cookie) ||
    Buffer.from(cookie, "base64url").toString("base64url") !== cookie ||
    data.jwks?.keys?.length !== 1 ||
    jwk?.kty !== "RSA" ||
    jwk.alg !== "RS256" ||
    jwk.use !== "sig" ||
    typeof jwk.d !== "string"
  )
    throw fail();
  try {
    const key = createPrivateKey({ key: jwk as JsonWebKey, format: "jwk" });
    if (
      key.asymmetricKeyType !== "rsa" ||
      (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048
    )
      throw fail();
    return {
      cookies: { keys: [cookie] },
      jwks: {
        keys: [{ ...key.export({ format: "jwk" }), use: "sig", alg: "RS256" }],
      },
    };
  } catch {
    throw fail();
  }
}

/** Internal fixture only. Keys are stored in the same authenticated
 * encrypted state, never exported to a public report or arbitrary origin.
 * A backup restore discards the entire state. */
export async function createDurableOAuthFixtureMaterial(
  store: DurableOAuthProviderState,
  issuer: string,
) {
  const url = new URL(issuer);
  if (
    url.protocol !== "https:" ||
    url.origin !== issuer ||
    store.issuer !== issuer ||
    !/\.(?:test|invalid)$/u.test(url.hostname)
  )
    throw new Error("Invalid durable OAuth fixture");
  const keyStore = store.adapter("ProviderKeySet");
  const id = "fixture-keyset-v1";
  let saved = await keyStore.find(id);
  if (!saved) {
    // The exclusive installation lease makes this a single admitted writer;
    // create-only also prevents replacement on concurrent initialization.
    const keys = generateLocalPrivateOAuthKeys();
    try {
      await keyStore.upsert(id, keys, 90 * 86400, true);
    } catch {
      const existing = await keyStore.find(id);
      if (!existing)
        throw new Error("OAuth fixture signing material unavailable");
    }
    saved = await keyStore.find(id);
  }
  const keys = parseDurableOAuthSigningKeys(saved);
  return Object.freeze({
    issuer,
    keys,
    adapter(model: string) {
      if (!providerModels.has(model))
        throw new Error("Unsupported OAuth fixture model");
      return store.adapter(model);
    },
    revokeRefreshFamily: (grantId: string) =>
      store.revokeRefreshFamily(grantId),
    close: () => store.close(),
  });
}
