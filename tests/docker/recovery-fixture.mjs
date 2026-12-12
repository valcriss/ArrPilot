import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { writeFile } from "node:fs/promises";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import {
  createSecretEnvelope,
  hashPassword,
  readWebSessionDigest,
} from "@arrpilot/security";
import { acquireStartupDatabase } from "@arrpilot/database";
import { resolveWebSession } from "./dist/application/resolve-web-session.js";

const phase = process.env.ARRPILOT_SMOKE_RECOVERY_PHASE;
const database = "/var/lib/arrpilot/data/arrpilot.sqlite";
const admin = "fixture-recovery-admin";
const keyId = "installation-v1";
const fixtureKey = (wrong = false) => Buffer.alloc(32, wrong ? 11 : 42);
const fixtureCookie = "ws1_" + Buffer.alloc(32, 29).toString("base64url");
const digest = readWebSessionDigest(fixtureCookie);

async function seedRecovery() {
  const db = new DatabaseSync(database, { allowExtension: false });
  try {
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM user_accounts").get().n,
      0,
    );
    db.prepare(
      `INSERT INTO user_accounts VALUES (?, ?, 1, 'administrator', CURRENT_TIMESTAMP)`,
    ).run(admin, "recovery-fixture@example.invalid");
    const password = await hashPassword("Fictitious Docker recovery fixture");
    db.prepare("INSERT INTO account_password_credentials VALUES (?, ?, 1)").run(
      admin,
      password,
    );
    const key = fixtureKey();
    const vault = createSecretEnvelope(keyId, new Map([[keyId, key]]));
    key.fill(0);
    const envelope = vault.seal(Buffer.alloc(20, 2), {
      purpose: "totp",
      ownerId: admin,
      recordId: "fixture-factor",
    });
    db.prepare("INSERT INTO totp_factors VALUES (?, ?, ?, 1, 2, 0)").run(
      "fixture-factor",
      admin,
      envelope,
    );
    const now = Date.now();
    db.prepare("INSERT INTO web_sessions VALUES (?, ?, ?, ?, ?, ?, NULL)").run(
      "fixture-old-session",
      admin,
      digest,
      now,
      now,
      now + 15 * 60_000,
    );
    db.prepare(
      "INSERT INTO arr_instances VALUES ('fixture-sonarr', 'sonarr', 'Fictitious Sonarr', 1)",
    ).run();
    db.prepare(
      "INSERT INTO arr_instance_grants VALUES (?, 'fixture-sonarr', 'write')",
    ).run(admin);
    db.prepare(
      "INSERT INTO arr_instances VALUES ('fixture-draft', 'radarr', 'Fictitious Radarr draft', 0)",
    ).run();
    const apiToken = Buffer.from("fictitious-recovery-credential");
    try {
      db.prepare(
        "INSERT INTO arr_instance_drafts VALUES ('fixture-draft', NULL, ?)",
      ).run(
        vault.seal(apiToken, {
          purpose: "arr-api-key",
          ownerId: "arrpilot-instance",
          recordId: "fixture-draft",
        }),
      );
    } finally {
      apiToken.fill(0);
    }
  } finally {
    db.close();
  }
}

async function verifyRecovery() {
  const db = new DatabaseSync(database, {
    readOnly: true,
    allowExtension: false,
  });
  const retained = phase === "source";
  try {
    assert.equal(
      db
        .prepare("SELECT timeZone FROM installation_settings WHERE id = 1")
        .get().timeZone,
      "Europe/Paris",
    );
    assert.equal(
      db.prepare("SELECT role_key FROM user_accounts WHERE id = ?").get(admin)
        .role_key,
      "administrator",
    );
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM account_password_credentials WHERE user_id = ?",
        )
        .get(admin).n,
      1,
    );
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM totp_factors WHERE user_id = ? AND confirmed_at_ms IS NOT NULL",
        )
        .get(admin).n,
      1,
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM web_sessions").get().n,
      retained ? 1 : 0,
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM arr_instance_grants").get().n,
      retained ? 1 : 0,
    );
    assert.equal(
      db
        .prepare(
          "SELECT is_enabled FROM arr_instances WHERE id = 'fixture-sonarr'",
        )
        .get().is_enabled,
      retained ? 1 : 0,
    );
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM arr_instance_drafts WHERE api_key_envelope IS NOT NULL",
        )
        .get().n,
      1,
    );
    assert.equal(db.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
  } finally {
    db.close();
  }
  const lease = await acquireStartupDatabase(database);
  assert.equal(lease.status, "verified");
  try {
    const session = await resolveWebSession(
      fixtureCookie,
      lease.readWebSession,
    );
    assert.equal(session?.userId ?? null, retained ? admin : null);
    const scope = await lease.readArrReadScope(admin);
    assert.equal(scope?.includes("fixture-sonarr"), retained);
  } finally {
    await lease.release();
  }
}

async function writeSyntheticKey() {
  const key =
    phase === "archive-key"
      ? Buffer.alloc(32, 63)
      : phase === "wrong-archive-key"
        ? Buffer.alloc(32, 37)
        : fixtureKey(phase === "wrong-key");
  try {
    await writeFile(
      "/var/lib/arrpilot/data/encryption_key",
      key.toString("hex"),
      {
        mode: 0o600,
        flag: "wx",
      },
    );
  } finally {
    key.fill(0);
  }
}

if (["key", "wrong-key", "archive-key", "wrong-archive-key"].includes(phase)) {
  await writeSyntheticKey();
} else if (phase === "seed") {
  await seedRecovery();
} else if (phase === "source" || phase === "restored") {
  await verifyRecovery();
} else {
  throw new Error("Unknown recovery fixture phase");
}
digest.fill(0);
