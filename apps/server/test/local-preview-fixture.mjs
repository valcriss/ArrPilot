import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createSecretEnvelope, readWebSessionDigest } from "@arrpilot/security";
import { initializeOfflineAdministrator } from "../dist/infrastructure/offline-bootstrap.js";
import { fixture } from "./bootstrap-fixture.mjs";
import { insertSessionAssuranceWithinWriter } from "../../../packages/database/dist/mfa-policy-store.mjs";

const keyId = "installation-v1";
const stepMs = 30_000;

export function localPreviewFixtureCode(
  step = Math.floor(Date.now() / stepMs),
) {
  const block = Buffer.alloc(8);
  block.writeBigUInt64BE(BigInt(step));
  const seed = Buffer.alloc(20, 42);
  const digest = createHmac("sha1", seed).update(block).digest();
  seed.fill(0);
  try {
    const offset = digest[digest.length - 1] & 15;
    return String(
      (digest.readUInt32BE(offset) & 0x7fff_ffff) % 1_000_000,
    ).padStart(6, "0");
  } finally {
    digest.fill(0);
  }
}

export async function localPreviewFixture(
  t,
  {
    previousSessionLifetimeMs = 60_000,
    initializeSettings = false,
    previousSessionId = "prior-preview-session",
    factorAgeMs = 1000,
  } = {},
) {
  assert.ok(
    Number.isSafeInteger(previousSessionLifetimeMs) &&
      previousSessionLifetimeMs > 0 &&
      previousSessionLifetimeMs <= 300_000,
  );
  const { file, input, withDb } = await fixture(t, { initializeSettings });
  const admin = await initializeOfflineAdministrator(file, input);
  assert.equal(admin.kind, "created");
  const key = Buffer.alloc(32, 54);
  const keyFile = join(dirname(file), "preview-test-installation-key");
  await writeFile(keyFile, key.toString("hex"), { mode: 0o600, flag: "wx" });
  const vault = createSecretEnvelope(keyId, new Map([[keyId, key]]));
  key.fill(0);
  const seed = Buffer.alloc(20, 42);
  const previous = "ws1_" + Buffer.alloc(32, 9).toString("base64url");
  const sessionDigest = readWebSessionDigest(previous);
  try {
    withDb((db) => {
      const now = Date.now();
      // For the policy journey an intentionally older fictional credential
      // permits one recovery-code issuance in the previous TOTP time step.
      // This is before any staged session/factor evidence is inserted.
      if (factorAgeMs > 1000)
        db.prepare(
          "UPDATE account_password_credentials SET updated_at_ms=? WHERE user_id=?",
        ).run(now - factorAgeMs, admin.id);
      const recordId = "fixture-preview-factor";
      db.prepare("INSERT INTO totp_factors VALUES (?, ?, ?, ?, ?, 0)").run(
        recordId,
        admin.id,
        vault.seal(seed, { purpose: "totp", recordId, ownerId: admin.id }),
        now - factorAgeMs,
        now - factorAgeMs,
      );
      db.prepare(
        "INSERT INTO web_sessions VALUES (?, ?, ?, ?, ?, ?, NULL)",
      ).run(
        previousSessionId,
        admin.id,
        sessionDigest,
        now,
        now,
        now + previousSessionLifetimeMs,
      );
      assert.equal(
        insertSessionAssuranceWithinWriter(
          db,
          previousSessionId,
          admin.id,
          "mfa",
        ),
        true,
      );
    });
  } finally {
    seed.fill(0);
    sessionDigest.fill(0);
  }
  return {
    file,
    withDb,
    adminId: admin.id,
    email: input.email.trim(),
    password: input.password,
    previous,
    env: {
      ARRPILOT_DATABASE_FILE: file,
      ARRPILOT_ENCRYPTION_KEY_FILE: keyFile,
    },
  };
}
