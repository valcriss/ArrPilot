import { seedFictionalPasswordCredential } from "./fictional-mfa-session.mjs";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash, randomUUID } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { URL } from "node:url";
import { createSecretEnvelope } from "@arrpilot/security";
import { acquireStartupDatabase } from "../dist/index.mjs";
import { assertDatabaseSchema } from "../src/schema-check.mjs";
import { enableDatabaseWal } from "../src/wal-maintenance.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

const added = "20261230010000_arr_private_http_read";
const migrationRoot = new URL("../prisma/migrations/", import.meta.url);
const grants = [
  "targeted_search",
  "release_grab",
  "movie_addition",
  "series_addition",
  "episode_monitoring",
  "movie_monitoring",
  "series_policy",
  "season_policy",
];
async function previousConfig(dir) {
  const previous = join(dir, "before-private-http");
  await mkdir(previous);
  for (const entry of await readdir(migrationRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name >= added) continue;
    const target = join(previous, entry.name);
    await mkdir(target);
    await copyFile(
      new URL(entry.name + "/migration.sql", migrationRoot),
      join(target, "migration.sql"),
    );
  }
  await copyFile(
    new URL("migration_lock.toml", migrationRoot),
    join(previous, "migration_lock.toml"),
  );
  await writeFile(
    join(dir, "previous.prisma"),
    'datasource db {\n  provider = "sqlite"\n}\n',
  );
  const config = join(dir, "previous.config.mjs");
  await writeFile(
    config,
    'export default { schema: "previous.prisma", migrations: { path: "before-private-http" }, datasource: { url: process.env.ARRPILOT_MIGRATION_DATABASE_URL } };\n',
  );
  return config;
}

const sql = (file, f) => {
  const db = new DatabaseSync(file, { enableForeignKeyConstraints: true });
  try {
    return f(db);
  } finally {
    db.close();
  }
};

test("populated predecessor migration preserves HTTPS authority and grants, while plain HTTP requires explicit activation and cannot acquire write authority", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-private-http-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  applyMigrations(file, await previousConfig(dir));
  const sessionDigest = Buffer.alloc(32, 7),
    now = Date.now();
  const existing = "arr-11111111-1111-4111-8111-111111111111",
    activation = randomUUID(),
    epoch = randomUUID();
  const envelope = createSecretEnvelope(
    "fixture",
    new Map([["fixture", Buffer.alloc(32, 23)]]),
  );
  const httpsKey = envelope.seal(Buffer.from("https-fixture-key"), {
    purpose: "arr-api-key",
    ownerId: "arrpilot-instance",
    recordId: existing,
  });
  const oauthGrant = "a".repeat(64);
  const before = sql(file, (db) => {
    db.prepare(
      "INSERT INTO user_accounts (id,email_normalized,is_active,role_key,created_at) VALUES (?,?,1,?,CURRENT_TIMESTAMP)",
    ).run("admin", "admin@example.invalid", "administrator");
    seedFictionalPasswordCredential(db, "admin", now - 2000);
    const factor = envelope.seal(Buffer.alloc(20, 12), {
      purpose: "totp",
      ownerId: "admin",
      recordId: "factor",
    });
    db.prepare(
      "INSERT INTO totp_factors VALUES ('factor','admin',?,1,2,0)",
    ).run(factor);
    db.prepare(
      "INSERT INTO web_sessions VALUES ('session','admin',?,?,?,?,NULL)",
    ).run(sessionDigest, now - 1000, now - 500, now + 60000);
    db.prepare("INSERT INTO arr_instances VALUES(?,?,?,1)").run(
      existing,
      "sonarr",
      "Existing HTTPS",
    );
    db.prepare(
      "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
    ).run(
      existing,
      "https://sonarr.fixture.invalid/",
      httpsKey,
      "192.168.10.2",
      "4.0.20.3014",
      now,
      activation,
    );
    db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,'write')").run(
      "admin",
      existing,
    );
    db.prepare("INSERT INTO arr_targeted_search_grants VALUES(?,?,?,?,?)").run(
      "admin",
      existing,
      activation,
      epoch,
      now,
    );
    db.prepare(
      "INSERT INTO oauth_production_read_grants VALUES(?,?,?,'manual-client','session','admin','library:read',?,?,?,0)",
    ).run(
      oauthGrant,
      "b".repeat(64),
      "c".repeat(64),
      now,
      now,
      now + 7776000000,
    );
    db.prepare("INSERT INTO oauth_production_read_sources VALUES(?,?,?)").run(
      oauthGrant,
      "admin",
      existing,
    );
    return {
      connection: db.prepare("SELECT * FROM arr_instance_connections").get(),
      grant: db.prepare("SELECT * FROM arr_targeted_search_grants").get(),
      consent: db.prepare("SELECT * FROM oauth_production_read_sources").get(),
    };
  });
  applyMigrations(file);
  assertDatabaseSchema(file);
  await enableDatabaseWal(file);
  sql(file, (db) => {
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.deepEqual(
      db.prepare("SELECT * FROM arr_instance_connections").get(),
      before.connection,
    );
    assert.deepEqual(
      db.prepare("SELECT * FROM arr_targeted_search_grants").get(),
      before.grant,
    );
    assert.deepEqual(
      db.prepare("SELECT * FROM oauth_production_read_sources").get(),
      before.consent,
    );
  });
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  try {
    const baseUrl = "http://sonarr:8989/private/",
      apiKey = "fixture-plain-key";
    const draft = await lease.createArrDraft(
      "admin",
      { kind: "sonarr", name: "Private HTTP", baseUrl, apiKey },
      envelope,
    );
    const digest = createHash("sha256").update(apiKey).digest();
    const binding = await lease.readPrivateArrDraftBinding(
      "admin",
      draft.id,
      baseUrl,
      digest,
      envelope.open,
    );
    const input = {
      id: draft.id,
      revision: binding.revision,
      address: "192.168.10.3",
      version: "4.0.20.3014",
      testedAt: now,
    };
    assert.equal(
      await lease.activateArrConnection("admin", input, sessionDigest),
      false,
    );
    assert.equal(
      await lease.activateArrConnection(
        "admin",
        { ...input, address: "8.8.8.8", productionPlainHttpRead: true },
        sessionDigest,
      ),
      false,
    );
    assert.equal(
      await lease.activateArrConnection(
        "admin",
        { ...input, productionPlainHttpRead: true },
        sessionDigest,
      ),
      true,
    );
    sql(file, (db) => {
      const plain = db
        .prepare("SELECT * FROM arr_instance_connections WHERE instance_id=?")
        .get(draft.id);
      assert.equal(plain.base_url, baseUrl);
      assert.equal(
        db
          .prepare("SELECT level FROM arr_instance_grants WHERE instance_id=?")
          .get(draft.id).level,
        "read",
      );
      assert.throws(
        () =>
          db
            .prepare(
              "UPDATE arr_instance_grants SET level='write' WHERE instance_id=?",
            )
            .run(draft.id),
        /ARR_PRIVATE_HTTP_READ_ONLY/,
      );
      for (const grant of grants)
        assert.throws(
          () =>
            db
              .prepare(`INSERT INTO arr_${grant}_grants VALUES(?,?,?,?,?)`)
              .run("admin", draft.id, plain.activation_id, randomUUID(), now),
          /ARR_PRIVATE_HTTP_READ_ONLY/,
        );
      assert.throws(
        () =>
          db
            .prepare(
              "UPDATE arr_instance_connections SET address=? WHERE instance_id=?",
            )
            .run("192.168.10.4", draft.id),
        /ARR_PRIVATE_HTTP_REACTIVATION_REQUIRED/,
      );
      db.prepare("INSERT INTO oauth_production_read_sources VALUES(?,?,?)").run(
        oauthGrant,
        "admin",
        draft.id,
      );
    });
    assert.equal(
      await lease.disableArrConnection("admin", draft.id, sessionDigest),
      true,
    );
    sql(file, (db) => {
      assert.equal(
        db
          .prepare(
            "SELECT count(*) AS n FROM arr_instance_connections WHERE instance_id=?",
          )
          .get(draft.id).n,
        0,
      );
      assert.equal(
        db
          .prepare(
            "SELECT base_url FROM arr_instance_drafts WHERE instance_id=?",
          )
          .get(draft.id).base_url,
        baseUrl,
      );
      assert.equal(
        db
          .prepare(
            "SELECT count(*) AS n FROM oauth_production_read_sources WHERE source_id=?",
          )
          .get(draft.id).n,
        0,
      );
      assert.deepEqual(
        db
          .prepare(
            "SELECT * FROM arr_targeted_search_grants WHERE instance_id=?",
          )
          .get(existing),
        before.grant,
      );
      assert.deepEqual(
        db
          .prepare(
            "SELECT * FROM oauth_production_read_sources WHERE source_id=?",
          )
          .get(existing),
        before.consent,
      );
    });
    digest.fill(0);
  } finally {
    await lease.release();
  }
  assertDatabaseSchema(file);
});
