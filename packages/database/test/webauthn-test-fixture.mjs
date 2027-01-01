// Fictitious authenticator for tests only. Real verification is delegated to
// SimpleWebAuthn. This is not a production client or cryptographic verifier.
import { Buffer } from "node:buffer";
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
} from "node:crypto";
import { isoCBOR } from "@simplewebauthn/server/helpers";
export function fixtureAuthenticator(origin, rpID) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const jwk = publicKey.export({ format: "jwk" }),
    idBytes = randomBytes(32),
    id = idBytes.toString("base64url");
  const cose = isoCBOR.encode(
    new Map([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, new Uint8Array(Buffer.from(jwk.x, "base64url"))],
      [-3, new Uint8Array(Buffer.from(jwk.y, "base64url"))],
    ]),
  );
  function authHeader(flags, value) {
    const count = Buffer.alloc(4);
    count.writeUInt32BE(value);
    return Buffer.concat([
      createHash("sha256").update(rpID).digest(),
      Buffer.from([flags]),
      count,
    ]);
  }
  function client(kind, challenge, overrides = {}) {
    return Buffer.from(
      JSON.stringify({
        type: kind,
        challenge,
        origin,
        crossOrigin: false,
        ...overrides,
      }),
    );
  }
  return {
    id,
    registration(challenge, config = {}) {
      const clientData = client("webauthn.create", challenge, config.client),
        length = Buffer.alloc(2);
      length.writeUInt16BE(idBytes.length);
      const authData = Buffer.concat([
        authHeader(config.flags ?? 0x45, config.counter ?? 0),
        Buffer.alloc(16),
        length,
        idBytes,
        cose,
      ]);
      const attestation = isoCBOR.encode(
        new Map([
          ["fmt", config.fmt ?? "none"],
          ["attStmt", new Map()],
          ["authData", new Uint8Array(authData)],
        ]),
      );
      return {
        id,
        rawId: id,
        type: "public-key",
        response: {
          clientDataJSON: clientData.toString("base64url"),
          attestationObject: Buffer.from(attestation).toString("base64url"),
          transports: ["usb"],
        },
        clientExtensionResults: {},
      };
    },
    assertion(challenge, value, config = {}) {
      const clientData = client("webauthn.get", challenge, config.client),
        authData = authHeader(config.flags ?? 0x05, value);
      const signature = sign(
        "sha256",
        Buffer.concat([
          authData,
          createHash("sha256").update(clientData).digest(),
        ]),
        privateKey,
      );
      return {
        id,
        rawId: id,
        type: "public-key",
        response: {
          clientDataJSON: clientData.toString("base64url"),
          authenticatorData: authData.toString("base64url"),
          signature: signature.toString("base64url"),
          ...(config.handle ? { userHandle: config.handle } : {}),
        },
        clientExtensionResults: {},
      };
    },
  };
}
