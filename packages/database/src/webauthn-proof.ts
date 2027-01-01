import { Buffer } from "node:buffer";
import { randomBytes } from "node:crypto";
import { isIP } from "node:net";
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type RegistrationResponseJSON,
  type AuthenticationResponseJSON,
  type WebAuthnCredential,
} from "@simplewebauthn/server";
import {
  decodeAttestationObject,
  decodeClientDataJSON,
} from "@simplewebauthn/server/helpers";

// A narrow interoperable V1 suite, requested and verified identically. No
// attestation network trust lookups, no cross-origin or custom challenge.
const algorithms = [-7, -257];
const transportSet = new Set([
  "usb",
  "nfc",
  "ble",
  "internal",
  "hybrid",
  "smart-card",
]);
const secondFactorDeadline = 120000;
export type PasskeyRelyingParty = Readonly<{ origin: string; rpID: string }>;
export type StoredPasskey = Readonly<{
  id: string;
  publicKey: Uint8Array<ArrayBuffer>;
  counter: number;
  transports: readonly string[];
  deviceType: "singleDevice" | "multiDevice";
  backedUp: boolean;
}>;
export function relyingParty(origin: string): PasskeyRelyingParty {
  const url = new URL(origin);
  if (
    url.origin !== origin ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    isIP(url.hostname) ||
    url.hostname.endsWith(".")
  )
    throw Error("WEBAUTHN_ORIGIN");
  return Object.freeze({ origin, rpID: url.hostname });
}
const canonical = (raw: unknown, max: number): raw is string => {
  if (
    typeof raw !== "string" ||
    raw.length < 1 ||
    raw.length > max ||
    !/^[A-Za-z0-9_-]+$/u.test(raw)
  )
    return false;
  return Buffer.from(raw, "base64url").toString("base64url") === raw;
};
const counter = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value <= 0xffffffff;
const challengeOk = (value: unknown): value is string =>
  canonical(value, 43) &&
  value.length === 43 &&
  Buffer.from(value, "base64url").length === 32;
const handleOk = (value: unknown): value is string =>
  canonical(value, 43) &&
  value.length === 43 &&
  Buffer.from(value, "base64url").length === 32;
export const newWebAuthnChallenge = () => randomBytes(32).toString("base64url");
export const newWebAuthnUserHandle = () =>
  randomBytes(32).toString("base64url");
function transports(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (
    !Array.isArray(value) ||
    value.length > transportSet.size ||
    value.some((v) => typeof v !== "string" || !transportSet.has(v)) ||
    new Set(value).size !== value.length
  )
    return null;
  return [...value];
}
function clientDataOk(
  encoded: unknown,
  expected: string,
  rp: PasskeyRelyingParty,
  type: string,
) {
  if (!canonical(encoded, 8192) || !challengeOk(expected)) return false;
  const got = decodeClientDataJSON(encoded);
  return (
    got.type === type &&
    got.challenge === expected &&
    got.origin === rp.origin &&
    (got.crossOrigin === undefined || got.crossOrigin === false) &&
    got.topOrigin === undefined
  );
}
function validDescriptor(id: unknown) {
  return canonical(id, 1024);
}
function descriptors(
  items: readonly Pick<StoredPasskey, "id" | "transports">[],
) {
  if (
    items.length > 16 ||
    new Set(items.map((item) => item.id)).size !== items.length
  )
    throw Error("WEBAUTHN_CREDENTIALS");
  return items.map((item) => {
    const t = transports(item.transports);
    if (!validDescriptor(item.id) || !t) throw Error("WEBAUTHN_CREDENTIALS");
    return { id: item.id, transports: t };
  });
}
export async function makePasskeyRegistration(
  rp: PasskeyRelyingParty,
  handle: string,
  email: string,
  challenge: string,
  existing: readonly Pick<StoredPasskey, "id" | "transports">[],
) {
  if (
    !handleOk(handle) ||
    !challengeOk(challenge) ||
    typeof email !== "string" ||
    email.length < 3 ||
    email.length > 254 ||
    /\p{C}/u.test(email)
  )
    throw Error("WEBAUTHN_REGISTRATION_INPUT");
  return generateRegistrationOptions({
    rpName: "ArrPilot",
    rpID: rp.rpID,
    userID: new Uint8Array(Buffer.from(handle, "base64url")),
    userName: email,
    userDisplayName: email,
    challenge: new Uint8Array(Buffer.from(challenge, "base64url")),
    timeout: secondFactorDeadline,
    attestationType: "none",
    excludeCredentials: descriptors(existing),
    authenticatorSelection: {
      residentKey: "preferred",
      userVerification: "required",
    },
    supportedAlgorithmIDs: [...algorithms],
  });
}
export async function makePasskeyAuthentication(
  rp: PasskeyRelyingParty,
  challenge: string,
  allowed: readonly Pick<StoredPasskey, "id" | "transports">[],
) {
  if (!challengeOk(challenge) || allowed.length === 0)
    throw Error("WEBAUTHN_AUTH_INPUT");
  return generateAuthenticationOptions({
    rpID: rp.rpID,
    challenge: new Uint8Array(Buffer.from(challenge, "base64url")),
    timeout: secondFactorDeadline,
    userVerification: "required",
    allowCredentials: descriptors(allowed),
  });
}
export async function verifyPasskeyRegistration(
  rp: PasskeyRelyingParty,
  challenge: string,
  response: RegistrationResponseJSON,
): Promise<StoredPasskey | null> {
  try {
    if (
      response.type !== "public-key" ||
      !validDescriptor(response.id) ||
      response.rawId !== response.id ||
      !clientDataOk(
        response.response.clientDataJSON,
        challenge,
        rp,
        "webauthn.create",
      ) ||
      !canonical(response.response.attestationObject, 48_000)
    )
      return null;
    // Refuse certificate-bearing attestation before the verifier can process
    // any X.509 or perform metadata/CRL requests. Library decodes CBOR; we do
    // not implement an attestation parser ourselves.
    const attestation = decodeAttestationObject(
      new Uint8Array(
        Buffer.from(response.response.attestationObject, "base64url"),
      ),
    );
    if (
      attestation.get("fmt") !== "none" ||
      attestation.get("attStmt").size !== 0
    )
      return null;
    const transport = transports(response.response.transports);
    if (!transport) return null;
    const result = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      expectedType: "webauthn.create",
      requireUserPresence: true,
      requireUserVerification: true,
      supportedAlgorithmIDs: [...algorithms],
    });
    if (!result.verified) return null;
    const info = result.registrationInfo,
      c = info.credential;
    if (
      info.fmt !== "none" ||
      info.userVerified !== true ||
      info.origin !== rp.origin ||
      info.rpID !== rp.rpID ||
      c.id !== response.id ||
      !counter(c.counter) ||
      c.publicKey.length < 16 ||
      c.publicKey.length > 4096 ||
      (info.credentialDeviceType !== "singleDevice" &&
        info.credentialDeviceType !== "multiDevice") ||
      typeof info.credentialBackedUp !== "boolean" ||
      (info.credentialDeviceType === "singleDevice" && info.credentialBackedUp)
    )
      return null;
    return {
      id: c.id,
      publicKey: new Uint8Array(c.publicKey),
      counter: c.counter,
      transports: transport,
      deviceType: info.credentialDeviceType,
      backedUp: info.credentialBackedUp,
    };
  } catch {
    return null;
  }
}
export async function verifyPasskeyAuthentication(
  rp: PasskeyRelyingParty,
  challenge: string,
  handle: string,
  stored: StoredPasskey,
  response: AuthenticationResponseJSON,
): Promise<{ counter: number; backedUp: boolean } | null> {
  try {
    if (
      !handleOk(handle) ||
      response.type !== "public-key" ||
      response.id !== stored.id ||
      response.rawId !== stored.id ||
      !validDescriptor(stored.id) ||
      !counter(stored.counter) ||
      stored.publicKey.length < 16 ||
      stored.publicKey.length > 4096 ||
      !clientDataOk(
        response.response.clientDataJSON,
        challenge,
        rp,
        "webauthn.get",
      ) ||
      !canonical(response.response.authenticatorData, 8192) ||
      !canonical(response.response.signature, 8192) ||
      (response.response.userHandle !== undefined &&
        response.response.userHandle !== handle)
    )
      return null;
    const transport = transports(stored.transports);
    if (!transport) return null;
    const credential: WebAuthnCredential = {
      id: stored.id,
      publicKey: stored.publicKey,
      counter: stored.counter,
      transports: transport,
    };
    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      expectedType: "webauthn.get",
      requireUserVerification: true,
      credential,
    });
    if (!result.verified) return null;
    const info = result.authenticationInfo,
      next = info.newCounter;
    if (
      info.credentialID !== stored.id ||
      info.origin !== rp.origin ||
      info.rpID !== rp.rpID ||
      info.userVerified !== true ||
      !counter(next) ||
      ((next !== 0 || stored.counter !== 0) && next <= stored.counter) ||
      info.credentialDeviceType !== stored.deviceType ||
      typeof info.credentialBackedUp !== "boolean" ||
      (stored.deviceType === "singleDevice" && info.credentialBackedUp)
    )
      return null;
    return { counter: next, backedUp: info.credentialBackedUp };
  } catch {
    return null;
  }
}
