import { readOwnedCommandJournalUnderLease } from "./arr-command-ledger.mjs";
import { readScopedSourceNotificationsUnderLease } from "./local-notifications.js";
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
    "supervision:read",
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
      const activation = String(
        db
          .prepare(
            "SELECT activation_id FROM arr_instance_connections WHERE instance_id=?",
          )
          .get(source)!.activation_id,
      );
      const epoch = randomUUID();
      db.prepare("INSERT INTO arr_release_grab_grants VALUES(?,?,?,?,?)").run(
        actor,
        source,
        activation,
        epoch,
        now - 4000,
      );
      // Persisted synthetic intents only. Distinct targets, no dispatch or transport.
      for (let i = 1; i <= 22; i++) {
        const id = randomUUID(),
          at = now - 3000 + i;
        db.prepare(
          "INSERT INTO arr_command_intents(id,creator_id,instance_id,operation,channel,target_kind,media_id,item_id,tmdb_id,state,reason,created_at_ms,updated_at_ms,source_activation_id,release_grab_write_epoch) VALUES(?,?,?,'release-grab',?,'film',?,?,?,'reserved','confirmed-intent',?,?,?,?)",
        ).run(
          id,
          actor,
          source,
          i % 2 ? "web" : "mcp",
          i,
          i,
          i + 100,
          at,
          at,
          activation,
          epoch,
        );
        db.prepare(
          "INSERT INTO arr_command_events(command_id,observed_at_ms,state,reason,origin) VALUES(?,?,'reserved','confirmed-intent','actor')",
        ).run(id, at);
      }
      db.prepare(
        "DELETE FROM arr_release_grab_grants WHERE user_id=? AND instance_id=?",
      ).run(actor, source);
      const legacyId = randomUUID();
      db.prepare(
        "INSERT INTO arr_command_intents(id,creator_id,instance_id,operation,channel,target_kind,media_id,item_id,tmdb_id,state,reason,created_at_ms,updated_at_ms) VALUES(?,?,?,'release-grab','mcp','film',99,99,199,'reserved','confirmed-intent',?,?)",
      ).run(legacyId, actor, source, now - 3000, now - 3000);
      db.prepare(
        "INSERT INTO arr_command_events(command_id,observed_at_ms,state,reason,origin) VALUES(?,?,'reserved','confirmed-intent','actor')",
      ).run(legacyId, now - 3000);

      db.prepare(
        "INSERT INTO arr_notification_preferences VALUES(?,?,'health','individual')",
      ).run(actor, source);
      for (let i = 0; i < 31; i++) {
        const id = randomUUID();
        db.prepare(
          "INSERT INTO arr_notification_events VALUES(?,?,?,?,?,?,?,?,?,?)",
        ).run(
          id,
          "fixture-health-" + i,
          source,
          activation,
          "health",
          "native-health-warning",
          "opened",
          "warning",
          now - 1000 + i,
          null,
        );
        if (i === 0)
          db.prepare("INSERT INTO arr_notification_reads VALUES(?,?,?)").run(
            actor,
            id,
            now,
          );
      }
      db.prepare(
        "INSERT INTO arr_notification_events VALUES(?,?,?,?,?,?,?,?,?,?)",
      ).run(
        randomUUID(),
        "fixture-version",
        source,
        activation,
        "version",
        "version-update",
        "available",
        "info",
        now - 500,
        "7.0.4.1000",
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
    const journal = await readOwnedCommandJournalUnderLease(
      file,
      actor,
      { sourceId: source, summaryDays: 30 },
      sessionDigest,
      proof,
    );
    expect(journal).toMatchObject({
      state: "listed",
      summary: {
        total: 22,
        sourceBindings: { "current-activation": 22, changed: 0, unknown: 0 },
      },
    });
    expect(journal.receipts).toHaveLength(20);
    expect(journal.receipts.map((r: { channel: string }) => r.channel)).toEqual(
      expect.arrayContaining(["web", "mcp"]),
    );
    expect(
      await readOwnedCommandJournalUnderLease(
        file,
        actor,
        { sourceId: source, after: journal.next },
        sessionDigest,
        proof,
      ),
    ).toMatchObject({
      state: "listed",
      next: null,
      receipts: expect.arrayContaining([
        expect.objectContaining({
          state: "reserved",
          transfer: "not-checked",
          file: "not-checked",
        }),
      ]),
    });
    expect(
      await readOwnedCommandJournalUnderLease(
        file,
        actor,
        {
          sourceId: source,
          after: { createdAtMs: now, operationId: randomUUID() },
        },
        sessionDigest,
        proof,
      ),
    ).toEqual({ state: "not-visible" });
    expect(
      await readOwnedCommandJournalUnderLease(
        file,
        actor,
        { sourceId: foreign },
        sessionDigest,
        proof,
      ),
    ).toEqual({ state: "not-visible" });
    expect(
      await readOwnedCommandJournalUnderLease(
        file,
        actor,
        { sourceId: source },
        sessionDigest,
        { ...proof, permissions: ["library:read", "history:read"] },
      ),
    ).toEqual({ state: "not-visible" });
    const inbox = readScopedSourceNotificationsUnderLease(
      file,
      actor,
      source,
      "health",
      7,
      1,
      sessionDigest,
      proof,
    );
    expect(inbox).toMatchObject({
      source,
      category: "health",
      unread: 30,
      page: 1,
      nextPage: 2,
    });
    expect(inbox?.items).toHaveLength(30);
    expect(inbox?.items.every((n) => n.category === "health")).toBe(true);
    expect(
      readScopedSourceNotificationsUnderLease(
        file,
        actor,
        source,
        "health",
        7,
        2,
        sessionDigest,
        proof,
      ),
    ).toMatchObject({
      page: 2,
      nextPage: null,
      unread: 30,
      items: [{ category: "health", readAtMs: now }],
    });
    expect(
      readScopedSourceNotificationsUnderLease(
        file,
        actor,
        source,
        "calendar",
        7,
        1,
        sessionDigest,
        proof,
      ),
    ).toBeNull();
    expect(
      readScopedSourceNotificationsUnderLease(
        file,
        actor,
        foreign,
        "health",
        7,
        1,
        sessionDigest,
        proof,
      ),
    ).toBeNull();
    expect(
      readScopedSourceNotificationsUnderLease(
        file,
        actor,
        source,
        "health",
        7,
        1,
        sessionDigest,
        { ...proof, sessionDigest: Buffer.alloc(32, 9) },
      ),
    ).toBeNull();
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
      await readOwnedCommandJournalUnderLease(
        file,
        actor,
        { sourceId: source },
        sessionDigest,
        proof,
      ),
    ).toEqual({ state: "not-visible" });
    expect(
      readScopedSourceNotificationsUnderLease(
        file,
        actor,
        source,
        "health",
        7,
        1,
        sessionDigest,
        proof,
      ),
    ).toBeNull();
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
