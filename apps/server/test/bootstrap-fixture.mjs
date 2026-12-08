import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createBootstrapToken } from "@arrpilot/security";
import { enableDatabaseWal } from "../../../packages/database/src/wal-maintenance.mjs";
import { applyMigrations } from "../../../packages/database/test/prisma-fixture.mjs";

export async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-bootstrap-composition-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  applyMigrations(file);
  await enableDatabaseWal(file);
  const withDb = (work) => {
    const db = new DatabaseSync(file);
    try {
      return work(db);
    } finally {
      db.close();
    }
  };

  const { token, digest } = createBootstrapToken();
  const expiresAt = Date.now() + 300_000;
  withDb((db) => {
    db.prepare(
      "UPDATE bootstrap_state SET token_digest = ?, expires_at_ms = ? WHERE id = 1",
    ).run(digest, expiresAt);
  });
  const input = {
    email: "  Fixture.Admin@Exämple.invalid  ",
    password: "An explicitly fictitious passphrase",
    token,
  };
  return { file, input, digest, expiresAt, withDb };
}
