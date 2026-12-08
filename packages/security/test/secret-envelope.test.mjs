import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { test } from "node:test";
import { createSecretEnvelope } from "../src/index.mjs";

const primary = Buffer.alloc(32, 0x4a); // synthetic keys only
const secondary = Buffer.alloc(32, 0x26);
const context = {
  purpose: "totp",
  ownerId: "test-account",
  recordId: "test-factor",
};
const fixture = Buffer.from("synthetic-secret");

function replaceSegment(envelope, index, replace) {
  const parts = envelope.split(".");
  parts[index] = replace(parts[index]);
  return parts.join(".");
}

function corruptSegment(encoded) {
  const bytes = Buffer.from(encoded, "base64url");
  bytes[0] ^= 1;
  return bytes.toString("base64url");
}

test("encryption uses a fresh 96-bit nonce for each write and a 128-bit tag", () => {
  const vault = createSecretEnvelope("key1", new Map([["key1", primary]]));
  const outcomes = Array.from({ length: 16 }, () =>
    vault.seal(fixture, context),
  );
  const nonces = new Set();
  for (const envelope of outcomes) {
    assert.equal(envelope.includes(fixture.toString("base64url")), false);
    assert.deepEqual(vault.open(envelope, context), fixture);
    const [version, kid, iv, tag] = envelope.split(".");
    assert.equal(version, "v1");
    assert.equal(kid, "key1");
    assert.equal(Buffer.from(iv, "base64url").length, 12);
    assert.equal(Buffer.from(tag, "base64url").length, 16);
    nonces.add(iv);
  }
  assert.equal(nonces.size, outcomes.length);
});

test("envelopes authenticate purpose, owner, record, key identity and data", () => {
  const vault = createSecretEnvelope(
    "first",
    new Map([
      ["first", primary],
      ["alias", primary],
    ]),
  );
  const envelope = vault.seal(fixture, context);
  for (const changed of [
    { purpose: "smtp" },
    { ownerId: "different-account" },
    { recordId: "other-factor" },
  ]) {
    assert.equal(vault.open(envelope, { ...context, ...changed }), null);
  }
  assert.equal(
    vault.open(
      replaceSegment(envelope, 1, () => "alias"),
      context,
    ),
    null,
  );
  assert.equal(
    vault.open(
      replaceSegment(envelope, 1, () => "unknown"),
      context,
    ),
    null,
  );
  for (const index of [2, 3, 4]) {
    assert.equal(
      vault.open(replaceSegment(envelope, index, corruptSegment), context),
      null,
    );
  }
  const wrongMaterial = createSecretEnvelope(
    "first",
    new Map([["first", secondary]]),
  );
  assert.equal(wrongMaterial.open(envelope, context), null);
});

test("the active key encrypts while retained keys can decrypt their existing envelopes", () => {
  const original = createSecretEnvelope("old", new Map([["old", primary]]));
  const replacement = createSecretEnvelope(
    "new",
    new Map([
      ["old", primary],
      ["new", secondary],
    ]),
  );
  const retired = createSecretEnvelope("new", new Map([["new", secondary]]));
  const previous = original.seal(fixture, context);
  assert.deepEqual(replacement.open(previous, context), fixture);
  const latest = replacement.seal(fixture, context);
  assert.equal(latest.split(".")[1], "new");
  assert.deepEqual(retired.open(latest, context), fixture);
  assert.equal(retired.open(previous, context), null);
  assert.equal(original.open(latest, context), null);
});

test("unsupported versions, noncanonical data and oversized envelopes are rejected", () => {
  const vault = createSecretEnvelope("key1", new Map([["key1", primary]]));
  const singleByte = Buffer.from([0]);
  const envelope = vault.seal(singleByte, context);
  const encoded = envelope.split(".")[4];
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const noncanonical = encoded[0] + alphabet[alphabet.indexOf(encoded[1]) + 1];
  assert.deepEqual(
    Buffer.from(noncanonical, "base64url"),
    Buffer.from(encoded, "base64url"),
  );
  assert.deepEqual(vault.open(envelope, context), singleByte);
  for (const malformed of [
    null,
    "",
    "x".repeat(6000),
    envelope + ".",
    " " + envelope,
    replaceSegment(envelope, 0, () => "v2"),
    replaceSegment(envelope, 1, () => "../key1"),
    replaceSegment(envelope, 2, () => "AA"),
    replaceSegment(envelope, 3, () => "A".repeat(12)),
    replaceSegment(envelope, 4, () => noncanonical),
    replaceSegment(envelope, 4, (x) => x + "="),
    replaceSegment(envelope, 4, () => ""),
  ]) {
    assert.equal(vault.open(malformed, context), null);
  }
  const upper = Buffer.alloc(4096, 2);
  assert.deepEqual(vault.open(vault.seal(upper, context), context), upper);
  assert.equal(vault.seal(Buffer.alloc(4097), context), null);
  assert.equal(vault.seal(Buffer.alloc(0), context), null);
  assert.equal(vault.seal("not binary", context), null);
  for (const invalid of [
    null,
    { ...context, purpose: "" },
    { ...context, ownerId: " " },
    { ...context, recordId: "x".repeat(129) },
  ]) {
    assert.equal(vault.seal(fixture, invalid), null);
    assert.equal(vault.open(envelope, invalid), null);
  }
});

test("missing and invalid external material fail closed without quoting inputs", () => {
  for (const [active, keys] of [
    ["key1", new Map()],
    ["missing", new Map([["key1", primary]])],
    ["bad/id", new Map([["bad/id", primary]])],
    ["tail\n", new Map([["tail\n", primary]])],
    ["key1", new Map([["key1", Buffer.alloc(31)]])],
    ["key1", new Map([["key1", "fixture string"]])],
    [
      "key1",
      new Map(
        Array.from({ length: 17 }, (_, index) => ["key" + index, primary]),
      ),
    ],
    ["key1", null],
  ]) {
    assert.throws(() => createSecretEnvelope(active, keys), {
      name: "TypeError",
      message: "Invalid secret encryption key configuration",
    });
  }
});
