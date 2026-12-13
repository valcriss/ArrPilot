import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { createLocalSqliteMcpOAuthGrantStore } from "./local-sqlite-mcp-oauth-grants.js";

test("reopening a disposable consent store preserves selective revocation and no raw provider ID", () => {
  const directory = mkdtempSync(join(tmpdir(), "arrpilot-fixture-consent-"));
  const file = join(directory, "consent.sqlite");
  const fixture = {
    publicId: "a".repeat(32),
    client: "Client Atlas",
    consent: {
      id: "fixture-grant-a",
      accountId: "owner-a",
      clientId: "client-a",
      sources: ["sonarr-demo"],
      renew: true as const,
    },
  };
  const sibling = {
    ...fixture,
    publicId: "b".repeat(32),
    consent: {
      ...fixture.consent,
      id: "fixture-grant-b",
      accountId: "owner-b",
    },
  };
  try {
    let db = new DatabaseSync(file);
    try {
      const first = createLocalSqliteMcpOAuthGrantStore(db);
      first.add(fixture);
      first.add(sibling);
      expect(first.read(fixture.consent.id)).toEqual(fixture.consent);
      expect(first.revoke("owner-b", fixture.publicId)).toBe(false);
      expect(first.revoke("owner-a", fixture.publicId)).toBe(true);
      expect(
        JSON.stringify(
          db.prepare("SELECT * FROM fixture_mcp_consent_v1").all(),
        ),
      ).not.toContain(fixture.consent.id);
    } finally {
      db.close();
    }
    db = new DatabaseSync(file);
    try {
      const reopened = createLocalSqliteMcpOAuthGrantStore(db);
      expect(reopened.read(fixture.consent.id)).toBeNull();
      expect(reopened.list("owner-a")).toEqual([]);
      expect(reopened.list("owner-b")).toEqual([
        {
          publicId: sibling.publicId,
          client: sibling.client,
          sources: sibling.consent.sources,
        },
      ]);
      expect(reopened.read(sibling.consent.id)).toEqual(sibling.consent);
      expect(() => reopened.add(fixture)).toThrow();
      expect(reopened.revokeProviderGrant(fixture.consent.id)).toBe(false);
      expect(reopened.revokeProviderGrant(sibling.consent.id)).toBe(true);
      expect(reopened.list("owner-b")).toEqual([]);
    } finally {
      db.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a malformed stored source list is not treated as an empty or unrestricted grant", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const store = createLocalSqliteMcpOAuthGrantStore(db);
    const consent = {
      id: "fixture-grant",
      accountId: "owner",
      clientId: "client",
      sources: ["sonarr-demo"],
    };
    store.add({ publicId: "c".repeat(32), client: "Client Atlas", consent });
    db.prepare("UPDATE fixture_mcp_consent_v1 SET sources = ?").run(
      '["bad id"]',
    );
    expect(() => store.list("owner")).toThrow("Invalid fixture grant sources");
    expect(() => store.read(consent.id)).toThrow(
      "Invalid fixture grant sources",
    );
    expect(store.list("other")).toEqual([]);
  } finally {
    db.close();
  }
});
