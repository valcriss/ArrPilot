import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import test from "node:test";

import {
  createBootstrapToken,
  matchesBootstrapToken,
} from "../src/bootstrap-token.mjs";

test("pairs an opaque 256-bit token with a purpose-bound digest", () => {
  const first = createBootstrapToken();
  const next = createBootstrapToken();
  const bytes = Buffer.from(first.token, "base64url");
  assert.equal(bytes.length, 32);
  assert.match(first.digest, /^[0-9a-f]{64}$/u);
  assert.notEqual(
    first.digest,
    createHash("sha256").update(bytes).digest("hex"),
  );
  assert.equal(
    first.digest,
    createHash("sha256")
      .update("arrpilot:bootstrap-token:v1:")
      .update(bytes)
      .digest("hex"),
  );
  assert.notEqual(first.token, next.token);
  assert.notEqual(first.digest, next.digest);
  assert.equal(matchesBootstrapToken(first.token, first.digest), true);
  assert.equal(matchesBootstrapToken(first.token, next.digest), false);
});

test("rejects malformed or noncanonical text", () => {
  const { token, digest } = createBootstrapToken();
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const noncanonical =
    token.slice(0, -1) + alphabet[alphabet.indexOf(token.at(-1)) + 1];
  assert.deepEqual(
    Buffer.from(noncanonical, "base64url"),
    Buffer.from(token, "base64url"),
  );

  for (const invalid of [
    null,
    123,
    "[" + token.slice(1),
    token + "=",
    token + "\n",
    token.slice(1),
    noncanonical,
  ]) {
    assert.equal(matchesBootstrapToken(invalid, digest), false);
  }
  for (const invalid of [
    null,
    123,
    "g" + digest.slice(1),
    digest + "\n",
    digest.slice(1),
  ]) {
    assert.equal(matchesBootstrapToken(token, invalid), false);
  }
});
