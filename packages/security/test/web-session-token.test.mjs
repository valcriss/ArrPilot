import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { test } from "node:test";
import {
  createBootstrapToken,
  isCanonicalBootstrapToken,
  matchesBootstrapToken,
} from "../src/bootstrap-token.mjs";
import {
  createWebSessionToken,
  readWebSessionDigest,
} from "../src/web-session-token.mjs";

test("generates versioned opaque tokens and only a fixed-size binary digest for storage", () => {
  const issued = Array.from({ length: 16 }, () => createWebSessionToken());
  assert.equal(new Set(issued.map(({ token }) => token)).size, issued.length);
  for (const { token, digest } of issued) {
    assert.match(token, /^ws1_[A-Za-z0-9_-]{43}$/u);
    const secret = Buffer.from(token.slice(4), "base64url");
    assert.equal(secret.length, 32);
    assert.equal(digest.length, 32);
    assert.notDeepEqual(digest, secret);
    assert.deepEqual(readWebSessionDigest(token), digest);
    assert.equal(isCanonicalBootstrapToken(token), false);
    assert.equal(
      matchesBootstrapToken(token.slice(4), digest.toString("hex")),
      false,
    );
  }
});

test("rejects other credential types, alternate encodings and malformed values", () => {
  const fixed = "ws1_" + "A".repeat(43);
  const nonCanonical = fixed.slice(0, -1) + "B";
  assert.deepEqual(
    Buffer.from(fixed.slice(4), "base64url"),
    Buffer.from(nonCanonical.slice(4), "base64url"),
  );
  for (const invalid of [
    null,
    undefined,
    {},
    new Uint8Array(32),
    createBootstrapToken().token,
    "ws0_" + "A".repeat(43),
    "ws1_" + "A".repeat(1_000),
    fixed + "=",
    " " + fixed,
    fixed + "\n",
    fixed.slice(0, -1) + "/",
    nonCanonical,
  ]) {
    assert.equal(readWebSessionDigest(invalid), null);
  }
  assert.equal(readWebSessionDigest(fixed).length, 32);
});
