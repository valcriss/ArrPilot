import { Buffer } from "node:buffer";
import { expect, test } from "vitest";
import { fixtureAuthenticator } from "../test/webauthn-test-fixture.mjs";
import {
  relyingParty,
  newWebAuthnChallenge,
  newWebAuthnUserHandle,
  makePasskeyRegistration,
  makePasskeyAuthentication,
  verifyPasskeyRegistration,
  verifyPasskeyAuthentication,
} from "./webauthn-proof.js";
const rp = relyingParty("https://arrpilot.example.com"),
  handle = newWebAuthnUserHandle(),
  challenge = newWebAuthnChallenge();
const email = "owner@fixture.invalid";
test("RP identity and options are exact and use the explicit algorithm suite", async () => {
  for (const origin of [
    "http://arrpilot.example.com",
    "https://arrpilot.example.com/",
    "https://arrpilot.example.com/path",
    "https://127.0.0.1",
    "https://arrpilot.example.com.",
    "https://name:pw@arrpilot.example.com",
  ])
    expect(() => relyingParty(origin)).toThrow();
  const options = await makePasskeyRegistration(
    rp,
    handle,
    email,
    challenge,
    [],
  );
  expect(options.challenge).toBe(challenge);
  expect(options.rp.id).toBe(rp.rpID);
  expect(options.user.id).toBe(handle);
  expect(options.attestation).toBe("none");
  expect(options.authenticatorSelection?.userVerification).toBe("required");
  expect(options.pubKeyCredParams.map((x) => x.alg)).toEqual([-7, -257]);
  const id = Buffer.alloc(32, 61).toString("base64url");
  const auth = await makePasskeyAuthentication(rp, challenge, [
    { id, transports: ["usb"] },
  ]);
  expect(auth.challenge).toBe(challenge);
  expect(auth.userVerification).toBe("required");
  expect(auth.allowCredentials?.map((x) => x.id)).toEqual([id]);
  for (const invalid of [
    [],
    [{ id: "invalid!", transports: [] }],
    [{ id, transports: ["invented"] }],
    [
      { id, transports: [] },
      { id, transports: [] },
    ],
    Array.from({ length: 17 }, () => ({ id, transports: [] })),
  ])
    await expect(
      makePasskeyAuthentication(rp, challenge, invalid),
    ).rejects.toThrow();
  await expect(
    makePasskeyRegistration(rp, "invalid", email, challenge, []),
  ).rejects.toThrow();
  await expect(
    makePasskeyRegistration(rp, handle, "bad\0email", challenge, []),
  ).rejects.toThrow();
  await expect(
    makePasskeyRegistration(rp, handle, email, "invalid", []),
  ).rejects.toThrow();
});
test("real synthetic attestation must be none with exact origin/challenge and UV", async () => {
  const f = fixtureAuthenticator(rp.origin, rp.rpID),
    good = f.registration(challenge);
  const key = await verifyPasskeyRegistration(rp, challenge, good);
  expect(key?.id).toBe(f.id);
  for (const config of [
    { fmt: "packed" },
    { flags: 0x41 },
    { client: { origin: "https://wrong.invalid" } },
    { client: { crossOrigin: true } },
    { client: { topOrigin: "https://wrong.invalid" } },
    { client: { challenge: newWebAuthnChallenge() } },
  ])
    expect(
      await verifyPasskeyRegistration(
        rp,
        challenge,
        f.registration(challenge, config),
      ),
    ).toBeNull();
  expect(
    await verifyPasskeyRegistration(rp, challenge, { ...good, rawId: "other" }),
  ).toBeNull();
  expect(
    await verifyPasskeyRegistration(rp, challenge, {
      ...good,
      response: { ...good.response, attestationObject: "YQ" },
    }),
  ).toBeNull();
  expect(
    await verifyPasskeyRegistration(rp, challenge, {
      ...good,
      response: { ...good.response, transports: ["unknown"] },
    }),
  ).toBeNull();
});
test("real assertion signature, handle, RP, UV and monotonic counter are all enforced", async () => {
  const f = fixtureAuthenticator(rp.origin, rp.rpID),
    key = await verifyPasskeyRegistration(
      rp,
      challenge,
      f.registration(challenge),
    );
  if (!key) throw Error("fixture");
  const login = newWebAuthnChallenge(),
    response = f.assertion(login, 1, { handle });
  expect(
    await verifyPasskeyAuthentication(rp, login, handle, key, response),
  ).toEqual({ counter: 1, backedUp: false });
  expect(
    await verifyPasskeyAuthentication(
      rp,
      login,
      handle,
      { ...key, counter: 1 },
      response,
    ),
  ).toBeNull();
  expect(
    await verifyPasskeyAuthentication(
      rp,
      login,
      newWebAuthnUserHandle(),
      key,
      response,
    ),
  ).toBeNull();
  expect(
    await verifyPasskeyAuthentication(
      rp,
      newWebAuthnChallenge(),
      handle,
      key,
      response,
    ),
  ).toBeNull();
  expect(
    await verifyPasskeyAuthentication(
      rp,
      login,
      handle,
      key,
      f.assertion(login, 1, { flags: 1, handle }),
    ),
  ).toBeNull();
  expect(
    await verifyPasskeyAuthentication(
      rp,
      login,
      handle,
      key,
      f.assertion(login, 1, {
        client: { origin: "https://wrong.invalid" },
        handle,
      }),
    ),
  ).toBeNull();
  expect(
    await verifyPasskeyAuthentication(rp, login, handle, key, {
      ...response,
      response: {
        ...response.response,
        signature: Buffer.alloc(64).toString("base64url"),
      },
    }),
  ).toBeNull();
  expect(
    await verifyPasskeyAuthentication(
      rp,
      login,
      handle,
      { ...key, publicKey: new Uint8Array(2) },
      response,
    ),
  ).toBeNull();
  expect(
    await verifyPasskeyAuthentication(rp, login, handle, key, {
      ...response,
      rawId: "bad",
    }),
  ).toBeNull();
});

test("synced passkeys with a zero signature counter remain usable without accepting a forged backup state", async () => {
  const f = fixtureAuthenticator(rp.origin, rp.rpID);
  const key = await verifyPasskeyRegistration(
    rp,
    challenge,
    f.registration(challenge, { flags: 0x5d, counter: 0 }),
  );
  if (!key) throw Error("fixture multi-device key");
  expect(key).toMatchObject({
    counter: 0,
    deviceType: "multiDevice",
    backedUp: true,
  });
  const fresh = newWebAuthnChallenge();
  expect(
    await verifyPasskeyAuthentication(
      rp,
      fresh,
      handle,
      key,
      f.assertion(fresh, 0, { flags: 0x1d }),
    ),
  ).toEqual({ counter: 0, backedUp: true });
  expect(
    await verifyPasskeyAuthentication(
      rp,
      fresh,
      handle,
      key,
      f.assertion(fresh, 0, { flags: 0x0d }),
    ),
  ).toEqual({ counter: 0, backedUp: false });
  expect(
    await verifyPasskeyAuthentication(
      rp,
      fresh,
      handle,
      key,
      f.assertion(fresh, 0, { flags: 0x05 }),
    ),
  ).toBeNull();
});
test("malformed registration descriptors, missing user presence and invalid input cannot establish credential", async () => {
  const f = fixtureAuthenticator(rp.origin, rp.rpID),
    reg = f.registration(challenge);
  expect(
    await verifyPasskeyRegistration(rp, challenge, { ...reg, id: "!" }),
  ).toBeNull();
  expect(
    await verifyPasskeyRegistration(rp, challenge, {
      ...reg,
      response: { ...reg.response, clientDataJSON: "YQ" },
    }),
  ).toBeNull();
  expect(
    await verifyPasskeyRegistration(rp, challenge, {
      ...reg,
      response: { ...reg.response, transports: ["usb", "usb"] },
    }),
  ).toBeNull();
  expect(
    await verifyPasskeyRegistration(
      rp,
      challenge,
      f.registration(challenge, { flags: 0x44 }),
    ),
  ).toBeNull();
  await expect(
    makePasskeyRegistration(rp, handle, "a", challenge, []),
  ).rejects.toThrow();
  await expect(
    makePasskeyRegistration(rp, handle, "a".repeat(255), challenge, []),
  ).rejects.toThrow();
  await expect(
    makePasskeyAuthentication(rp, "bad", [{ id: f.id, transports: [] }]),
  ).rejects.toThrow();
});
