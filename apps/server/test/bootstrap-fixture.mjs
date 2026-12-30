import assert from "node:assert/strict";
import { constants } from "node:fs";
import { chmod, copyFile, lstat, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createBootstrapToken } from "@arrpilot/security";
import process from "node:process";

export async function fixture(t, { initializeSettings = false } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-bootstrap-composition-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  const packaged = process.env.ARRPILOT_SMOKE_PACKAGED_OAUTH === "1";
  if (packaged) {
    // Migrate on a separate local-init volume, mount it read-only and mutate
    // only a temporary copy. No Prisma CLI or installer tools in the runtime.
    const seed = process.env.ARRPILOT_SMOKE_OAUTH_SEED;
    assert.ok(
      seed && isAbsolute(seed),
      "Missing packaged OAuth fixture database",
    );
    const stat = await lstat(seed);
    assert.ok(
      stat.isFile() && stat.nlink === 1 && stat.size <= 16 * 1024 * 1024,
    );
    await copyFile(seed, file, constants.COPYFILE_EXCL);
    await chmod(file, 0o600);
  } else {
    const { enableDatabaseWal } =
      await import("../../../packages/database/src/wal-maintenance.mjs");
    const { applyMigrations } =
      await import("../../../packages/database/test/prisma-fixture.mjs");
    if (initializeSettings) {
      const { initializeLocalDatabase } =
        await import("../../../packages/database/src/local-first-run.mjs");
      assert.equal(
        await initializeLocalDatabase(file, applyMigrations),
        "initialized",
      );
    } else {
      applyMigrations(file);
      await enableDatabaseWal(file);
    }
  }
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
    if (packaged) {
      assert.equal(
        db.prepare("SELECT count(*) AS n FROM user_accounts").get().n,
        0,
      );
      assert.equal(db.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
    }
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
