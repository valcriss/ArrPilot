import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import {
  insertCustomRoleDefinitionWithinWriter,
  updateCustomRoleDefinitionWithinWriter,
} from "./custom-role-store.mjs";
import { insertSessionAssuranceWithinWriter } from "./mfa-policy-store.mjs";
import { readSourceDiagnosticEvidenceUnderLease } from "./arr-source-diagnostics.js";
import { readSourceIncidentsUnderLease } from "./arr-incident-centre.js";
import type { CustomWebSourceReadAuthorization } from "./web-business-role-contract.mjs";

test("stored diagnostics and incidents use exact Web proof inside the same source snapshot", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arrpilot-observation-proof-")),
    file = join(dir, "fixture.db"),
    actor = "reader",
    role = "custom:diagnostics",
    source = "arr-" + randomUUID(),
    foreign = "arr-" + randomUUID(),
    sessionDigest = Buffer.alloc(32, 8),
    now = Date.now();
  const permissions = [
    "library:read",
    "health:read",
    "downloads:read",
    "history:read",
    "diagnostics:read",
  ] as const;
  const work = <T>(fn: (db: DatabaseSync) => T) => {
    const db = new DatabaseSync(file);
    try {
      return fn(db);
    } finally {
      db.close();
    }
  };
  try {
    work((db) => {
      db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
      const root = new URL("../prisma/migrations/", import.meta.url);
      for (const name of readdirSync(root, { withFileTypes: true })
        .filter((x) => x.isDirectory())
        .map((x) => x.name)
        .sort())
        db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
    });
    work((db) => {
      db.exec("BEGIN IMMEDIATE");
      expect(
        insertCustomRoleDefinitionWithinWriter(
          db,
          role,
          [...permissions],
          now - 2000,
        ),
      ).toMatchObject({ key: role, revision: 1 });
      db.prepare(
        "INSERT INTO user_accounts VALUES(?,?,1,?,CURRENT_TIMESTAMP)",
      ).run(actor, "reader@fixture.invalid", role);
      db.prepare("INSERT INTO account_password_credentials VALUES(?,?,?)").run(
        actor,
        "$argon2id$v=19$m=65536,t=3,p=1$qHm7yN+uN+qc3kf1Nm4KPg$v7lC79NHhD8EVbXXcza4c78peoBWfC0/Hot51B0DbH0",
        now - 3000,
      );
      const id = randomUUID();
      db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
        id,
        actor,
        sessionDigest,
        now - 1000,
        now - 1000,
        now + 60000,
      );
      expect(
        insertSessionAssuranceWithinWriter(db, id, actor, "password-only", 1),
      ).toBe(true);
      for (const sourceId of [source, foreign]) {
        db.prepare("INSERT INTO arr_instances VALUES(?,?,?,1)").run(
          sourceId,
          "radarr",
          sourceId,
        );
        db.prepare(
          "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
        ).run(
          sourceId,
          "https://fixture.invalid/",
          "fixture-envelope",
          "192.168.10.2",
          "7.0.3.10918",
          now - 5000,
          randomUUID(),
        );
      }
      db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,'read')").run(
        actor,
        source,
      );
      db.exec("COMMIT");
    });
    const proof: CustomWebSourceReadAuthorization = {
      sessionDigest,
      roleKey: role,
      roleRevision: 1,
      assignmentRevision: 1,
      permissions: [...permissions],
    };
    expect(
      readSourceDiagnosticEvidenceUnderLease(file, actor, source, proof),
    ).toMatchObject({ health: { source }, downloads: { source } });
    expect(
      readSourceIncidentsUnderLease(file, actor, source, 30, undefined, proof),
    ).toMatchObject({ source, total: 0, incidents: [] });
    for (const denied of [
      { ...proof, sessionDigest: Buffer.alloc(32, 9) },
      { ...proof, permissions: ["library:read", "health:read"] as const },
      { ...proof, roleRevision: 2 },
    ]) {
      expect(
        readSourceDiagnosticEvidenceUnderLease(file, actor, source, denied),
      ).toBeNull();
      expect(
        readSourceIncidentsUnderLease(
          file,
          actor,
          source,
          30,
          undefined,
          denied,
        ),
      ).toBeNull();
    }
    expect(
      readSourceDiagnosticEvidenceUnderLease(file, actor, foreign, proof),
    ).toBeNull();
    expect(
      readSourceIncidentsUnderLease(file, actor, foreign, 30, undefined, proof),
    ).toBeNull();
    work((db) => {
      db.exec("BEGIN IMMEDIATE");
      updateCustomRoleDefinitionWithinWriter(
        db,
        role,
        1,
        ["library:read"],
        Date.now(),
      );
      db.exec("COMMIT");
    });
    expect(
      readSourceDiagnosticEvidenceUnderLease(file, actor, source, proof),
    ).toBeNull();
    expect(
      readSourceIncidentsUnderLease(file, actor, source, 30, undefined, proof),
    ).toBeNull();
  } finally {
    sessionDigest.fill(0);
    rmSync(dir, { recursive: true, force: true });
  }
});
