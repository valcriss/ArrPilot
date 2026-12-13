import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createLocalSqliteMcpOAuthGrantStore } from "../dist/infrastructure/local-sqlite-mcp-oauth-grants.js";

/** Only used by disposable integration harnesses. The original fixture file
 * survives a connection reopen, not termination of the harness. */
export function openLocalOAuthGrantsFixture(cleanup) {
  const dir = mkdtempSync(join(tmpdir(), "arrpilot-oauth-grants-"));
  const file = join(dir, "grants.sqlite");
  let db;
  let current;
  function close() {
    current = undefined;
    const previous = db;
    db = undefined;
    previous?.close();
  }
  cleanup(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });
  function reopen() {
    close();
    const next = new DatabaseSync(file);
    try {
      chmodSync(file, 0o600);
      const store = createLocalSqliteMcpOAuthGrantStore(next);
      db = next;
      current = store;
    } catch (error) {
      next.close();
      throw error;
    }
  }
  function active() {
    if (!current) throw new Error("Fixture consent storage unavailable");
    return current;
  }
  reopen();
  return {
    reopen,
    close,
    store: {
      add: (...args) => active().add(...args),
      read: (...args) => active().read(...args),
      list: (...args) => active().list(...args),
      revokeProviderGrant: (...args) => active().revokeProviderGrant(...args),
      revoke: (...args) => active().revoke(...args),
    },
  };
}
