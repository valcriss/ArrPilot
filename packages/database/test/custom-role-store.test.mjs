import { test } from "node:test";
import { URL } from "node:url";
import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import {
  insertCustomRoleDefinitionWithinWriter,
  readCustomRoleDefinition,
  updateCustomRoleDefinitionWithinWriter,
} from "../src/custom-role-store.mjs";

function fixture(before = null) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  const root = new URL("../prisma/migrations/", import.meta.url);
  for (const entry of readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && (before === null || e.name < before))
    .sort((a, b) => a.name.localeCompare(b.name))) {
    db.exec(readFileSync(new URL(entry.name + "/migration.sql", root), "utf8"));
  }
  return db;
}
const transaction = (db, work) => {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
};
test("definitions are dormant, canonical and revision-fenced; old builtin roles remain unchanged", () => {
  const db = fixture();
  try {
    assert.equal(readCustomRoleDefinition(db, "administrator"), null);
    assert.equal(
      insertCustomRoleDefinitionWithinWriter(db, "administrator", [], 1),
      null,
    );
    const row = transaction(db, () =>
      insertCustomRoleDefinitionWithinWriter(
        db,
        "custom:family",
        ["calendar:read", "library:read"],
        1,
      ),
    );
    assert.deepEqual(row, {
      key: "custom:family",
      isBuiltin: false,
      revision: 1,
      permissions: ["library:read", "calendar:read"],
      updatedAtMs: 1,
    });
    assert.equal(
      transaction(db, () =>
        insertCustomRoleDefinitionWithinWriter(db, "custom:family", [], 2),
      ),
      null,
    );
    assert.equal(
      transaction(db, () =>
        updateCustomRoleDefinitionWithinWriter(db, "custom:family", 2, [], 2),
      ),
      null,
    );
    assert.equal(
      transaction(db, () =>
        updateCustomRoleDefinitionWithinWriter(
          db,
          "custom:family",
          1,
          ["calendar:read", "library:read"],
          2,
        ),
      ),
      null,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "UPDATE custom_role_definitions SET permissions_json='[]' WHERE role_key=?",
          )
          .run(row.key),
      /CUSTOM_ROLE_REVISION/,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "INSERT OR REPLACE INTO custom_role_definitions VALUES(?,1,'[]',2)",
          )
          .run(row.key),
      /CUSTOM_ROLE_DEFINITION/,
    );
    const edit = transaction(db, () =>
      updateCustomRoleDefinitionWithinWriter(
        db,
        row.key,
        1,
        ["library:read"],
        2,
      ),
    );
    assert.equal(edit.revision, 2);
    assert.deepEqual(edit.permissions, ["library:read"]);
    // Corruption or out-of-band unsupported definition denies rather than widens.
    db.prepare(
      "UPDATE custom_role_definitions SET revision=3,permissions_json='[\"admin:write\"]',updated_at_ms=3 WHERE role_key=?",
    ).run(row.key);
    assert.equal(readCustomRoleDefinition(db, row.key), null);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM roles WHERE is_builtin=1").get().n,
      3,
    );
  } finally {
    db.close();
  }
});

test("revision change revokes all affected sessions and durable grants only, and rollback restores state", () => {
  const db = fixture(),
    time = 1800000000000;
  try {
    transaction(db, () =>
      insertCustomRoleDefinitionWithinWriter(
        db,
        "custom:family",
        ["library:read", "calendar:read"],
        time,
      ),
    );
    for (const [id, role] of [
      ["custom", "custom:family"],
      ["ordinary", "user"],
    ]) {
      db.prepare(
        "INSERT INTO user_accounts VALUES(?,?,1,?,CURRENT_TIMESTAMP)",
      ).run(id, id + "@fixture.invalid", role);
      db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
        id,
        id,
        Buffer.alloc(32, id === "custom" ? 1 : 2),
        time,
        time,
        time + 300000,
      );
      const digest = (id === "custom" ? "a" : "b").repeat(64);
      db.prepare("INSERT INTO oauth_read_consents VALUES(?,?,?,?,?,?,?,0)").run(
        digest,
        "c".repeat(64),
        "d".repeat(64),
        id,
        id,
        time,
        time + 300000,
      );
      // The durable grant's historical approving session no longer exists.
      db.prepare(
        "INSERT INTO oauth_production_read_grants VALUES(?,?,?,?,?,?,?,?,?,?,0)",
      ).run(
        digest,
        "c".repeat(64),
        "d".repeat(64),
        "manual-client",
        id + "-historical",
        id,
        "library:read",
        time,
        time,
        time + 7776000000,
      );
    }
    const change = () =>
      updateCustomRoleDefinitionWithinWriter(
        db,
        "custom:family",
        1,
        ["library:read"],
        time + 1000,
      );
    assert.throws(
      () =>
        transaction(db, () => {
          assert.equal(change().revision, 2);
          throw Error("rollback");
        }),
      /rollback/,
    );
    assert.equal(readCustomRoleDefinition(db, "custom:family").revision, 1);
    assert.equal(
      db
        .prepare(
          "SELECT revoked_at_ms AS r FROM web_sessions WHERE id='custom'",
        )
        .get().r,
      null,
    );
    assert.equal(
      db
        .prepare(
          "SELECT revoked AS r FROM oauth_production_read_grants WHERE user_id='custom'",
        )
        .get().r,
      0,
    );
    assert.equal(transaction(db, change).revision, 2);
    assert.equal(
      db
        .prepare(
          "SELECT revoked_at_ms AS r FROM web_sessions WHERE id='custom'",
        )
        .get().r,
      time + 1000,
    );
    assert.equal(
      db
        .prepare(
          "SELECT revoked_at_ms AS r FROM web_sessions WHERE id='ordinary'",
        )
        .get().r,
      null,
    );
    for (const table of [
      "oauth_read_consents",
      "oauth_production_read_grants",
    ]) {
      assert.equal(
        db
          .prepare(
            "SELECT revoked AS r FROM " + table + " WHERE user_id='custom'",
          )
          .get().r,
        1,
      );
      assert.equal(
        db
          .prepare(
            "SELECT revoked AS r FROM " + table + " WHERE user_id='ordinary'",
          )
          .get().r,
        0,
      );
    }
    assert.throws(
      () =>
        db
          .prepare("DELETE FROM custom_role_definitions WHERE role_key=?")
          .run("custom:family"),
      /CUSTOM_ROLE_IN_USE/,
    );
    assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
  } finally {
    db.close();
  }
});

test("role assurance forward migration preserves exact old evidence and fences new custom evidence by current revision", () => {
  const name = "20270101082500_custom_role_assurance",
    db = fixture(name),
    time = 1800000000000;
  try {
    transaction(db, () =>
      insertCustomRoleDefinitionWithinWriter(
        db,
        "custom:family",
        ["library:read"],
        time,
      ),
    );
    for (const [id, role] of [
      ["admin", "administrator"],
      ["custom", "custom:family"],
    ]) {
      db.prepare(
        "INSERT INTO user_accounts VALUES(?,?,1,?,CURRENT_TIMESTAMP)",
      ).run(id, id + "@fixture.invalid", role);
      db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
        id,
        id,
        Buffer.alloc(32, id === "admin" ? 1 : 2),
        time,
        time,
        time + 300000,
      );
      db.prepare(
        "INSERT INTO oauth_production_read_grants VALUES(?,?,?,?,?,?,?,?,?,?,0)",
      ).run(
        (id === "admin" ? "a" : "b").repeat(64),
        "c".repeat(64),
        "d".repeat(64),
        "manual-client",
        id,
        id,
        "library:read",
        time,
        time,
        time + 7776000000,
      );
    }
    const before = [
      ["web_session_security_evidence", "admin"],
      ["production_oauth_security_evidence", "a".repeat(64)],
    ].map(([table, ref]) => {
      db.prepare("INSERT INTO " + table + " VALUES(?,?,?,?,?,?,?,?)").run(
        ref,
        "admin",
        "administrator",
        time,
        "mfa",
        "factor",
        time,
        1,
      );
      return { ...db.prepare("SELECT * FROM " + table).get() };
    });
    db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/" + name + "/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    for (const [index, [table, ref]] of [
      ["web_session_security_evidence", "custom"],
      ["production_oauth_security_evidence", "b".repeat(64)],
    ].entries()) {
      assert.deepEqual(
        {
          ...db
            .prepare("SELECT * FROM " + table + " WHERE user_id='admin'")
            .get(),
        },
        { ...before[index], role_revision: null },
      );
      const insert = db.prepare(
        "INSERT INTO " + table + " VALUES(?,?,?,?,?,?,?,?,?)",
      );
      assert.throws(() =>
        insert.run(
          ref,
          "custom",
          "custom:family",
          time,
          "password-only",
          null,
          null,
          1,
          null,
        ),
      );
      assert.throws(
        () =>
          insert.run(
            ref,
            "custom",
            "custom:family",
            time,
            "password-only",
            null,
            null,
            1,
            2,
          ),
        /CUSTOM_ROLE_EVIDENCE/,
      );
      insert.run(
        ref,
        "custom",
        "custom:family",
        time,
        "password-only",
        null,
        null,
        1,
        1,
      );
      assert.throws(
        () =>
          db
            .prepare(
              "UPDATE " + table + " SET role_revision=2 WHERE user_id='custom'",
            )
            .run(),
        /CUSTOM_ROLE_EVIDENCE/,
      );
    }
    assert.equal(
      transaction(db, () =>
        updateCustomRoleDefinitionWithinWriter(
          db,
          "custom:family",
          1,
          [],
          time + 100,
        ),
      ).revision,
      2,
    );
    for (const table of [
      "web_session_security_evidence",
      "production_oauth_security_evidence",
    ]) {
      assert.equal(
        db
          .prepare(
            "SELECT count(*) AS n FROM " + table + " WHERE user_id='admin'",
          )
          .get().n,
        1,
      );
      assert.equal(
        db
          .prepare(
            "SELECT count(*) AS n FROM " + table + " WHERE user_id='custom'",
          )
          .get().n,
        0,
      );
    }
    assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
  } finally {
    db.close();
  }
});

test("assignment revision forward migration backfills all accounts and cannot rewind after role or active-state changes", () => {
  const db = fixture("20270101085000_account_role_assignment_revision");
  try {
    db.exec(
      "INSERT INTO user_accounts VALUES('old','old@fixture.invalid',1,'user',CURRENT_TIMESTAMP)",
    );
    db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/20270101085000_account_role_assignment_revision/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    const revision = (id) =>
      db
        .prepare(
          "SELECT revision FROM account_role_assignment_revisions WHERE user_id=?",
        )
        .get(id)?.revision;
    assert.equal(revision("old"), 1);
    db.exec(
      "INSERT INTO user_accounts VALUES('new','new@fixture.invalid',1,'observer',CURRENT_TIMESTAMP)",
    );
    assert.equal(revision("new"), 1);
    db.exec(
      "UPDATE user_accounts SET role_key='observer' WHERE id='old'; UPDATE user_accounts SET role_key='user' WHERE id='old'",
    );
    assert.equal(revision("old"), 3);
    assert.equal(revision("new"), 1);
    db.exec(
      "UPDATE user_accounts SET is_active=0 WHERE id='old'; UPDATE user_accounts SET is_active=1 WHERE id='old'",
    );
    assert.equal(revision("old"), 5);
    db.exec("UPDATE user_accounts SET role_key='user' WHERE id='old'");
    assert.equal(revision("old"), 5);
    assert.throws(
      () =>
        db.exec(
          "UPDATE account_role_assignment_revisions SET revision=1 WHERE user_id='old'",
        ),
      /ROLE_ASSIGNMENT_REVISION/,
    );
    db.exec("DELETE FROM user_accounts WHERE id='new'");
    assert.equal(revision("new"), undefined);
    assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
  } finally {
    db.close();
  }
});

test("role-bound recovery-code migration preserves builtin codes and fences affected role changes by assignment epoch only", () => {
  const db = fixture("20270101085500_custom_role_recovery_codes");
  try {
    db.exec(
      "INSERT INTO user_accounts VALUES('one','one@fixture.invalid',1,'user',CURRENT_TIMESTAMP),('two','two@fixture.invalid',1,'observer',CURRENT_TIMESTAMP)",
    );
    for (const [id, role, digest] of [
      ["one", "user", "a".repeat(64)],
      ["two", "observer", "b".repeat(64)],
    ]) {
      db.prepare("INSERT INTO account_recovery_codes VALUES(?,?,?,?,?,?)").run(
        digest,
        id,
        role,
        "factor",
        1,
        2,
      );
    }
    db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/20270101085500_custom_role_recovery_codes/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    const one = db
      .prepare(
        "SELECT role_revision AS r,assignment_revision AS a FROM account_recovery_codes WHERE user_id='one'",
      )
      .get();
    assert.equal(one.r, null);
    assert.equal(one.a, 1);
    db.exec(
      "UPDATE user_accounts SET role_key='observer' WHERE id='one'; UPDATE user_accounts SET role_key='user' WHERE id='one'",
    );
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM account_recovery_codes c JOIN account_role_assignment_revisions ar ON ar.user_id=c.user_id AND ar.revision=c.assignment_revision WHERE c.user_id='one'",
        )
        .get().n,
      0,
    );
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM account_recovery_codes c JOIN account_role_assignment_revisions ar ON ar.user_id=c.user_id AND ar.revision=c.assignment_revision WHERE c.user_id='two'",
        )
        .get().n,
      1,
    );
    assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
  } finally {
    db.close();
  }
});
