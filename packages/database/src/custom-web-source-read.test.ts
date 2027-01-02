import { Buffer } from "node:buffer";
import { createHash, createSecretKey, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, test, expect, vi } from "vitest";
import { createSecretEnvelope } from "@arrpilot/security";
import { applyMigrations } from "../test/prisma-fixture.mjs";
import { enableDatabaseWal } from "./wal-maintenance.mjs";
import {
  insertCustomRoleDefinitionWithinWriter,
  updateCustomRoleDefinitionWithinWriter,
} from "./custom-role-store.mjs";
import { insertSessionAssuranceWithinWriter } from "./mfa-policy-store.mjs";
import {
  listActiveArrSourcesUnderLease,
  readActiveArrMaterialUnderLease,
} from "./arr-active-connection.js";
import type {
  CustomSourceReadAuthorization,
  CustomMcpSourceReadAuthorization,
} from "./web-business-role-contract.mjs";
import { createProductionOAuthReadGrantStore } from "./production-oauth-read-grant.mjs";
import { readHealthHistoryUnderLease } from "./arr-health-observation.js";
import { readSourceDiagnosticEvidenceUnderLease } from "./arr-source-diagnostics.js";
import { readArrReadScopeUnderStartupLease } from "./arr-read-scope.js";
import {
  readWebBusinessRoleProofUnderLease,
  type CustomWebSourceReadAuthorization,
} from "./web-business-role.js";

// Create the real migrated, empty SQLite fixture before the business
// scenario. Prisma CLI startup/migration is separately tested by the full
// migration gate; the unchanged test deadline covers the authorization,
// durable writes, reads, and revocation assertions below.
let root: string | undefined;
let file: string;
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "arrpilot-custom-read-"));
  file = join(root, "fixture.db");
  applyMigrations(file);
  await enableDatabaseWal(file);
});
afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

test("custom active source key requires live exact session, permission, source grant and revision on each read", async () => {
  const actor = "family",
    role = "custom:family",
    source = "arr-11111111-1111-4111-8111-111111111111",
    foreign = "arr-22222222-2222-4222-8222-222222222222",
    now = Date.now(),
    url = "https://radarr.fixture.invalid/",
    address = "192.168.10.2";
  const key = Buffer.from("synthetic-fixture-key"),
    digest = createHash("sha256").update(key).digest(),
    vault = createSecretEnvelope(
      "fixture",
      new Map([["fixture", Buffer.alloc(32, 23)]]),
    ),
    sessionDigest = Buffer.alloc(32, 41);
  const dbWork = <T>(fn: (db: DatabaseSync) => T) => {
    const db = new DatabaseSync(file);
    try {
      return fn(db);
    } finally {
      db.close();
    }
  };
  try {
    dbWork((db) => {
      db.exec("BEGIN IMMEDIATE");
      insertCustomRoleDefinitionWithinWriter(
        db,
        role,
        [
          "library:read",
          "quality:read",
          "preferences:read",
          "preferences:write",
        ],
        now - 2000,
      );
      db.prepare(
        "INSERT INTO user_accounts VALUES(?,?,1,?,CURRENT_TIMESTAMP)",
      ).run(actor, "family@fixture.invalid", role);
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
          url,
          vault.seal(key, {
            purpose: "arr-api-key",
            ownerId: "arrpilot-instance",
            recordId: sourceId,
          }),
          address,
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
    const identity = readWebBusinessRoleProofUnderLease(
      file,
      actor,
      sessionDigest,
      now,
    );
    expect(identity).toMatchObject({
      kind: "custom",
      roleKey: role,
      roleRevision: 1,
      assignmentRevision: 1,
    });
    if (identity?.kind !== "custom") throw Error("fixture role proof");
    const proof: CustomWebSourceReadAuthorization = {
      sessionDigest,
      roleKey: role,
      roleRevision: 1,
      assignmentRevision: 1,
      permissions: ["library:read"],
    };
    expect(await readArrReadScopeUnderStartupLease(file, actor)).toEqual([
      source,
    ]);
    expect(listActiveArrSourcesUnderLease(file, actor)).toMatchObject([
      { id: source, state: "active-read-only" },
    ]);
    const open = vi.fn(vault.open);
    const bind = (
      authorization?: CustomSourceReadAuthorization,
      id = source,
      revision?: string,
      write = false,
    ) =>
      readActiveArrMaterialUnderLease(
        file,
        actor,
        id,
        url,
        address,
        digest,
        open,
        revision,
        write,
        undefined,
        authorization,
      );
    expect(bind()).toBeNull();
    expect(
      bind({ ...proof, permissions: ["library:read", "downloads:read"] }),
    ).toBeNull();
    expect(bind({ ...proof, sessionDigest: Buffer.alloc(32, 0) })).toBeNull();
    expect(bind(proof, foreign)).toBeNull();
    expect(bind(proof, source, undefined, true)).toBeNull();
    expect(open).not.toHaveBeenCalled();
    const bound = bind(proof);
    expect(bound).toMatchObject({ id: source, kind: "radarr" });
    if (!bound || Buffer.isBuffer(bound)) throw Error("fixture binding");
    const readKey = bind(proof, source, bound.revision);
    expect(readKey).toEqual(key);
    if (Buffer.isBuffer(readKey)) readKey.fill(0);
    const readPref = {
        ...proof,
        permissions: ["library:read", "preferences:read"] as const,
      },
      writePref = {
        ...proof,
        permissions: [
          "library:read",
          "preferences:read",
          "preferences:write",
        ] as const,
      };
    const { runPersonalMediaPreferenceUnderLease: pref } =
      await import("./arr-personal-media-preference.js");
    const { runLibraryWatchStatusUnderLease: watch } =
      await import("./library-watch-status.js");
    const { runLibraryTastePreferenceUnderLease: taste } =
      await import("./library-taste-preference.js");
    const { runLibraryPersonalListUnderLease: lists } =
      await import("./library-personal-list.js");
    const prefQuery = {
      source,
      revision: bound.revision,
      target: { kind: "film", movieId: 11, tmdbId: 31 },
    };
    const choice = {
      priority: "high",
      exclusion: "ignored",
      untilMs: null,
      reason: "fixture",
    };
    expect(pref(file, actor, "read", prefQuery)).toEqual({
      state: "not-visible",
    });
    expect(
      pref(file, actor, "read", prefQuery, undefined, undefined, proof),
    ).toEqual({ state: "not-visible" });
    expect(
      pref(file, actor, "read", prefQuery, undefined, undefined, readPref),
    ).toMatchObject({
      state: "visible",
      canEdit: true,
      preference: { version: 0 },
    });
    expect(
      pref(
        file,
        actor,
        "save",
        { ...prefQuery, expectedVersion: 0, preference: choice },
        sessionDigest,
        undefined,
        readPref,
      ),
    ).toEqual({ state: "not-visible" });
    expect(
      pref(
        file,
        actor,
        "save",
        { ...prefQuery, expectedVersion: 0, preference: choice },
        Buffer.alloc(32, 0),
        undefined,
        writePref,
      ),
    ).toEqual({ state: "not-visible" });
    expect(
      pref(
        file,
        actor,
        "save",
        { ...prefQuery, expectedVersion: 0, preference: choice },
        sessionDigest,
        undefined,
        writePref,
      ),
    ).toMatchObject({
      state: "saved",
      preference: { version: 1, exclusion: "ignored" },
    });
    const watchQuery = {
      source,
      revision: bound.revision,
      target: { kind: "film", canonicalId: 31 },
    };
    expect(
      watch(
        file,
        actor,
        "save",
        { ...watchQuery, expectedVersion: 0, status: "watched" },
        sessionDigest,
        undefined,
        writePref,
      ),
    ).toMatchObject({ state: "saved", entry: { status: "watched" } });
    expect(
      watch(file, actor, "read", watchQuery, undefined, undefined, readPref),
    ).toMatchObject({ state: "visible", entry: { status: "watched" } });
    expect(
      watch(file, actor, "read", watchQuery, undefined, undefined, proof),
    ).toEqual({ state: "not-visible" });
    const tasteQuery = { source, revision: bound.revision };
    expect(
      taste(
        file,
        actor,
        "save",
        {
          ...tasteQuery,
          expectedVersion: 0,
          preference: {
            likedGenres: [],
            excludedGenres: [],
            minimumRatingTenths: 70,
            endedSeriesOnly: false,
          },
        },
        sessionDigest,
        undefined,
        writePref,
      ),
    ).toMatchObject({
      state: "saved",
      preference: { version: 1, minimumRatingTenths: 70 },
    });
    expect(
      taste(file, actor, "read", tasteQuery, undefined, undefined, readPref),
    ).toMatchObject({ state: "visible", canEdit: true });
    const made = lists(
      file,
      actor,
      "create",
      { ...tasteQuery, name: "Fixture favorites", kind: "custom" },
      sessionDigest,
      undefined,
      writePref,
    );
    if (made.state !== "saved") throw Error("custom list not created");
    expect(
      lists(
        file,
        actor,
        "read",
        { ...tasteQuery, listId: made.list.id, page: 1 },
        undefined,
        undefined,
        readPref,
      ),
    ).toMatchObject({
      state: "visible",
      list: { name: "Fixture favorites", owned: true },
    });
    expect(
      lists(
        file,
        actor,
        "list",
        { ...tasteQuery, source: foreign, page: 1 },
        undefined,
        undefined,
        readPref,
      ),
    ).toEqual({ state: "not-visible" });
    const grants = createProductionOAuthReadGrantStore(file, {
      issuer: "https://arrpilot.example.com",
      grantKey: createSecretKey(Buffer.alloc(32, 12)),
    });
    const clientId = "aprod-abcdefghijklmnop",
      grantId = "custom-source-grant";
    expect(
      await grants.activate({
        clientId,
        grantId,
        accountId: actor,
        sessionDigest,
        sources: [source],
        revisions: { [source]: bound.revision },
        scope: "library:read",
      }),
    ).toBe(true);
    expect(
      await grants.activate({
        clientId,
        grantId: "custom-preferences",
        accountId: actor,
        sessionDigest,
        sources: [source],
        revisions: { [source]: bound.revision },
        scope: "library:read preferences:read",
      }),
    ).toBe(true);
    const preferenceGrant = await grants.read(clientId, "custom-preferences");
    if (!preferenceGrant?.customRole) throw Error("fixture preference grant");
    const mcpPreference: CustomMcpSourceReadAuthorization = {
      channel: "mcp",
      ...preferenceGrant.customRole,
      permissions: ["library:read", "preferences:read"],
      scopes: ["library:read", "preferences:read"],
    };
    expect(
      pref(file, actor, "read", prefQuery, undefined, undefined, mcpPreference),
    ).toMatchObject({
      state: "visible",
      canEdit: false,
      preference: { version: 1, exclusion: "ignored" },
    });
    expect(
      pref(
        file,
        actor,
        "save",
        { ...prefQuery, expectedVersion: 1, preference: choice },
        sessionDigest,
        undefined,
        mcpPreference,
      ),
    ).toEqual({ state: "not-visible" });
    const grant = await grants.read(clientId, grantId);
    if (!grant?.customRole) throw Error("fixture custom grant");
    const mcp: CustomMcpSourceReadAuthorization = {
      channel: "mcp",
      ...grant.customRole,
      permissions: ["library:read"],
      scopes: ["library:read"],
    };
    expect(bind(mcp)).toEqual(bound);
    open.mockClear();
    expect(
      bind({
        ...mcp,
        permissions: ["quality:read"],
        scopes: ["library:read", "quality:read"],
      }),
    ).toBeNull();
    expect(bind(mcp, foreign)).toBeNull();
    expect(bind({ ...mcp, grantDigest: "0".repeat(64) })).toBeNull();
    expect(open).not.toHaveBeenCalled();
    const mcpKey = bind(mcp, source, bound.revision);
    expect(mcpKey).toEqual(key);
    if (Buffer.isBuffer(mcpKey)) mcpKey.fill(0);
    dbWork((db) => {
      db.exec("PRAGMA foreign_keys=ON");
      db.prepare(
        "DELETE FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
      ).run(actor, source);
      db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,'read')").run(
        actor,
        source,
      );
    });
    expect(bind(proof, source, bound.revision)).toBeNull();
    expect(bind(mcp, source, bound.revision)).toBeNull();
    expect(bind(proof)).not.toEqual(bound);
    expect(
      pref(file, actor, "read", prefQuery, undefined, undefined, readPref),
    ).toEqual({ state: "not-visible" });
    const rebound = bind(proof);
    if (!rebound || Buffer.isBuffer(rebound))
      throw Error("rebound custom source");
    expect(
      pref(
        file,
        actor,
        "read",
        { ...prefQuery, revision: rebound.revision },
        undefined,
        undefined,
        readPref,
      ),
    ).toMatchObject({
      state: "visible",
      preference: { version: 1, exclusion: "ignored" },
    });
    expect(readHealthHistoryUnderLease(file, actor, source, 1)).toBeNull();
    expect(
      readSourceDiagnosticEvidenceUnderLease(file, actor, source),
    ).toBeNull();
    dbWork((db) => {
      db.exec("BEGIN IMMEDIATE");
      updateCustomRoleDefinitionWithinWriter(
        db,
        role,
        1,
        ["library:read"],
        now,
      );
      db.exec("COMMIT");
    });
    open.mockClear();
    expect(bind(proof, source, bound.revision)).toBeNull();
    expect(bind(mcp, source, bound.revision)).toBeNull();
    expect(await grants.read(clientId, grantId)).toBeNull();
    grants.close();
    expect(
      readWebBusinessRoleProofUnderLease(file, actor, sessionDigest),
    ).toBeNull();
    expect(open).not.toHaveBeenCalled();
  } finally {
    key.fill(0);
  }
});
