import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { test } from "node:test";
import { matchTotpStep, totpSecretBytes } from "../src/index.mjs";

// A public interoperability vector, never an enrolled account secret.
const seed = Buffer.from("12345678901234567890", "ascii");

test("matches the six-digit projection of RFC 6238 Appendix B, including a leading zero", () => {
  assert.equal(totpSecretBytes, seed.length);
  for (const [seconds, code] of [
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
    [20000000000, "353130"],
  ]) {
    assert.equal(
      matchTotpStep(seed, code, seconds * 1000, null),
      BigInt(seconds) / 30n,
    );
  }
  assert.equal(matchTotpStep(seed, "94287082", 59_000, null), null);
  assert.deepEqual(seed, Buffer.from("12345678901234567890", "ascii"));
});

test("accepts only current and one past step, including the exact period boundary", () => {
  assert.equal(matchTotpStep(seed, "755224", 0, null), 0n);
  assert.equal(matchTotpStep(seed, "287082", 29_999, null), null);
  assert.equal(matchTotpStep(seed, "287082", 30_000, null), 1n);
  assert.equal(matchTotpStep(seed, "755224", 59_999, null), 0n);
  assert.equal(matchTotpStep(seed, "755224", 60_000, null), null);
  assert.equal(matchTotpStep(seed, "359152", 59_999, null), null);
  assert.equal(matchTotpStep(seed, "359152", 60_000, null), 2n);
});

test("never returns a step at or below the stored watermark", () => {
  assert.equal(matchTotpStep(seed, "755224", 30_000, 0n), null);
  assert.equal(matchTotpStep(seed, "287082", 59_000, 1n), null);
  assert.equal(matchTotpStep(seed, "287082", 59_000, 3n), null);
  assert.equal(matchTotpStep(seed, "359152", 60_000, 1n), 2n);
});

test("rejects malformed, mismatching and out-of-range candidates", () => {
  for (const code of [
    287082,
    "28708",
    "28708\n",
    "２８７０８２",
    "287082 ",
    "000000",
    "",
  ]) {
    assert.equal(matchTotpStep(seed, code, 59_000, null), null);
  }
  for (const time of [
    undefined,
    "59000",
    59_000.1,
    -1,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    assert.equal(matchTotpStep(seed, "287082", time, null), null);
  }
  for (const step of [0, -1n, undefined, "1", 9_007_199_254_740_992n]) {
    assert.equal(matchTotpStep(seed, "287082", 59_000, step), null);
  }
  for (const secret of [
    Buffer.alloc(19),
    Buffer.alloc(21),
    Buffer.alloc(20, 2),
    seed.toString("ascii"),
  ]) {
    assert.equal(matchTotpStep(secret, "287082", 59_000, null), null);
  }
});
