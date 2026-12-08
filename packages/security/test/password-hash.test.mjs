import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hashPassword,
  verifyPassword,
  verifyWebLoginPassword,
} from "../src/password-hash.mjs";

test("round-trips an Argon2id credential with a unique random salt", async () => {
  const password = "  une phrase fictive avec espaces  ";
  const first = await hashPassword(password);
  const second = await hashPassword(password);
  assert.match(
    first,
    /^\$argon2id\$v=19\$m=65536,t=3,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/,
  );
  assert.notEqual(first.split("$")[4], second.split("$")[4]);
  assert.ok(!first.includes(password));
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword(password.trim(), first), false);
  assert.equal(await verifyPassword("une autre phrase de test", first), false);
});

test("supports the required bounds in Unicode characters without transforming them", async () => {
  for (const password of ["É".repeat(12), "😀".repeat(128)]) {
    const encoded = await hashPassword(password);
    assert.equal(await verifyPassword(password, encoded), true);
  }
  for (const invalid of [
    "a".repeat(11),
    "😀".repeat(129),
    "é".repeat(129),
    "abc\ud800defghijklmn",
    null,
  ]) {
    await assert.rejects(hashPassword(invalid), {
      message: "INVALID_PASSWORD",
    });
    assert.equal(await verifyPassword(invalid, ""), false);
  }
});

test("rejects malformed or out-of-profile credentials without deriving a password", async () => {
  const password = "a fictitious test password";
  const valid = await hashPassword(password);
  const [, algorithm, version, cost, salt, digest] = valid.split("$");
  const values = [
    null,
    "x".repeat(300),
    valid.replace("argon2id", "argon2i"),
    valid.replace("v=19", "v=16"),
    valid.replace("m=65536", "m=99999"),
    valid.replace("t=3", "t=4"),
    valid.replace("p=1", "p=2"),
    valid + "\n",
    ["", algorithm, version, cost, salt.slice(0, -1) + "_", digest].join("$"),
    ["", algorithm, version, cost, salt.slice(0, -1) + "$", digest].join("$"),
    ["", algorithm, version, cost, salt.slice(0, -1) + "B", digest].join("$"),
    ["", algorithm, version, cost, salt, digest.slice(0, -1) + "="].join("$"),
  ];
  for (const value of values) {
    assert.equal(await verifyPassword(password, value), false);
  }
});

test("web password verification compares the accepted profile without granting fallback matches", async () => {
  const phrase = "Fictitious password used only to test the dummy path";
  // This public envelope is intentionally not an account credential.
  const fallback =
    "$argon2id$v=19$m=65536,t=3,p=1$qHm7yN+uN+qc3kf1Nm4KPg$v7lC79NHhD8EVbXXcza4c78peoBWfC0/Hot51B0DbH0";
  assert.equal(await verifyPassword(phrase, fallback), true);
  assert.equal(await verifyWebLoginPassword(phrase, fallback), false);
  const valid = await hashPassword(phrase);
  assert.equal(await verifyWebLoginPassword(phrase, valid), true);
  assert.equal(
    await verifyWebLoginPassword("A different fictitious password", valid),
    false,
  );
  assert.equal(await verifyWebLoginPassword(phrase, null), false);
  assert.equal(await verifyWebLoginPassword(phrase, "invalid"), false);
  assert.equal(await verifyWebLoginPassword("short", valid), false);
});
