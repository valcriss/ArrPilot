import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { URL } from "node:url";
import {
  insertCustomRoleDefinitionWithinWriter,
  updateCustomRoleDefinitionWithinWriter,
} from "../src/custom-role-store.mjs";
import { readCustomSourceAuthority } from "../src/custom-role-authority.mjs";
function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  const root = new URL("../prisma/migrations/", import.meta.url);
  for (const entry of readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name)))
    db.exec(readFileSync(new URL(entry.name + "/migration.sql", root), "utf8"));
  db.exec("BEGIN IMMEDIATE");
  const permissions = [
    "library:read",
    "calendar:read",
    "media:search",
    "media:add",
  ];
  insertCustomRoleDefinitionWithinWriter(db, "custom:family", permissions, 1);
  db.exec(
    "INSERT INTO user_accounts VALUES('family','family@fixture.invalid',1,'custom:family',CURRENT_TIMESTAMP),('other','other@fixture.invalid',1,'user',CURRENT_TIMESTAMP)",
  );
  for (const [id, kind, enabled] of [
    ["arr-one", "radarr", 1],
    ["arr-two", "radarr", 1],
    ["arr-three", "sonarr", 0],
    ["arr-draft", "sonarr", 1],
  ]) {
    db.prepare("INSERT INTO arr_instances VALUES(?,?,?,?)").run(
      id,
      kind,
      id,
      enabled,
    );
    if (id !== "arr-two")
      db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,?)").run(
        "family",
        id,
        id === "arr-one" ? "read" : "write",
      );
  }
  db.prepare(
    "INSERT INTO arr_instance_grants VALUES('other','arr-two','write')",
  ).run();
  db.prepare(
    "INSERT INTO arr_instance_drafts VALUES('arr-draft',NULL,NULL)",
  ).run();
  db.exec("COMMIT");
  return db;
}

test("actual stored custom authority hides other, disabled and draft sources and binds role revision", () => {
  const db = fixture();
  try {
    const request = {
      actorId: "family",
      expectedRoleKey: "custom:family",
      expectedRoleRevision: 1,
      expectedAssignmentRevision: 1,
      sourceId: "arr-one",
      permission: "library:read",
      channel: "web",
    };
    const result = readCustomSourceAuthority(db, request);
    assert.match(result.grantRevision, /^[0-9a-f]{32}$/u);
    assert.deepEqual(result, {
      actorId: "family",
      sourceId: "arr-one",
      roleKey: "custom:family",
      roleRevision: 1,
      assignmentRevision: 1,
      instanceLevel: "read",
      grantRevision: result.grantRevision,
      kind: "radarr",
      activationId: null,
    });
    assert.equal(
      readCustomSourceAuthority(db, { ...request, permission: "calendar:read" })
        ?.roleRevision,
      1,
    );
    assert.equal(
      readCustomSourceAuthority(db, {
        ...request,
        permission: "diagnostics:read",
      }),
      null,
    );
    for (const sourceId of [
      "arr-two",
      "arr-three",
      "arr-draft",
      "not-a-source",
      null,
      "' OR 1=1 --",
    ]) {
      assert.equal(
        readCustomSourceAuthority(db, { ...request, sourceId }),
        null,
      );
    }
    assert.equal(
      readCustomSourceAuthority(db, { ...request, actorId: "other" }),
      null,
    );
    assert.equal(
      readCustomSourceAuthority(db, { ...request, permission: "media:add" }),
      null,
    );
    db.prepare(
      "UPDATE arr_instance_grants SET level='write' WHERE user_id='family' AND instance_id='arr-one'",
    ).run();
    assert.equal(
      readCustomSourceAuthority(db, { ...request, permission: "media:add" })
        ?.instanceLevel,
      "write",
    );
    const mcp = {
      ...request,
      channel: "mcp",
      scopes: ["library:read"],
      grantSourceIds: ["arr-one"],
    };
    assert.ok(readCustomSourceAuthority(db, mcp));
    assert.equal(
      readCustomSourceAuthority(db, { ...mcp, grantSourceIds: ["arr-two"] }),
      null,
    );
    assert.equal(
      readCustomSourceAuthority(db, { ...mcp, grantSourceIds: null }),
      null,
    );
    assert.equal(
      readCustomSourceAuthority(db, { ...mcp, scopes: ["calendar:read"] }),
      null,
    );
    assert.equal(
      readCustomSourceAuthority(db, { ...mcp, permission: "calendar:read" }),
      null,
    );
    assert.equal(
      readCustomSourceAuthority(db, {
        ...mcp,
        permission: "calendar:read",
        scopes: ["library:read", "calendar:read"],
      })?.roleRevision,
      1,
    );
    db.exec("BEGIN IMMEDIATE");
    updateCustomRoleDefinitionWithinWriter(
      db,
      "custom:family",
      1,
      ["library:read"],
      2,
    );
    db.exec("COMMIT");
    assert.equal(readCustomSourceAuthority(db, mcp), null);
    assert.equal(
      readCustomSourceAuthority(db, {
        ...mcp,
        expectedRoleKey: "custom:other",
      }),
      null,
    );
    assert.equal(
      readCustomSourceAuthority(db, { ...mcp, expectedRoleRevision: 2 })
        ?.roleRevision,
      2,
    );
    assert.equal(
      readCustomSourceAuthority(db, {
        ...mcp,
        expectedRoleRevision: 2,
        permission: "calendar:read",
        scopes: ["library:read", "calendar:read"],
      }),
      null,
    );
    db.exec(
      "UPDATE user_accounts SET role_key='user' WHERE id='family'; UPDATE user_accounts SET role_key='custom:family' WHERE id='family'",
    );
    assert.equal(
      readCustomSourceAuthority(db, { ...request, expectedRoleRevision: 2 }),
      null,
    );
    assert.ok(
      readCustomSourceAuthority(db, {
        ...request,
        expectedRoleRevision: 2,
        expectedAssignmentRevision: 3,
      }),
    );
    db.exec("UPDATE user_accounts SET is_active=0 WHERE id='family'");
    assert.equal(
      readCustomSourceAuthority(db, { ...request, expectedRoleRevision: 2 }),
      null,
    );
  } finally {
    db.close();
  }
});
