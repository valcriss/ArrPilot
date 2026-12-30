import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmod,
  lstat,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath, URL } from "node:url";

const script = fileURLToPath(
  new URL("../tools/initialize-local-checkout.mjs", import.meta.url),
);

test(
  "checkout initializer explicitly creates a private database once",
  {
    skip: process.getuid?.() === undefined || process.getuid() === 0,
  },
  async (t) => {
    const dir = await mkdtemp(
      join(await realpath(tmpdir()), "arrpilot-checkout-"),
    );
    t.after(() => rm(dir, { force: true, recursive: true }));
    await chmod(dir, 0o700);
    const db = join(dir, "test.sqlite");
    const ignored = join(dir, "must-not-be-created.sqlite");
    const run = (file, args = [], preferences = {}) =>
      spawnSync(process.execPath, [script, ...args], {
        env: {
          ...process.env,
          ARRPILOT_DATABASE_FILE: file,
          ARRPILOT_MIGRATION_DATABASE_URL: "file:" + ignored,
          ARRPILOT_DEFAULT_LANGUAGE: "en",
          TZ: "UTC",
          ...preferences,
        },
        encoding: "utf8",
        timeout: 305_000,
      });
    assert.equal(run("relative.sqlite").status, 2);
    assert.equal(
      run(db, ["never-echo-this-value"]).stderr.includes(
        "never-echo-this-value",
      ),
      false,
    );
    await chmod(dir, 0o755);
    assert.equal(run(db).status, 2);
    await chmod(dir, 0o700);
    const link = join(dir, "link.sqlite");
    await symlink(db, link);
    assert.equal(run(link).status, 2);
    await assert.rejects(lstat(db), { code: "ENOENT" });
    const result = run(db);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "initialized");
    assert.equal((await lstat(db)).mode & 0o777, 0o600);
    const initial = await readFile(db);
    assert.equal(run(db).stdout.trim(), "already-initialized");
    assert.deepEqual(await readFile(db), initial);
    await assert.rejects(lstat(ignored), { code: "ENOENT" });

    const preferences = { ARRPILOT_DEFAULT_LANGUAGE: "fr", TZ: "Europe/Paris" };
    assert.equal(
      run(db, ["repair-settings"], preferences).stdout.trim(),
      "settings-already-present",
    );
    const legacy = new DatabaseSync(db);
    try {
      assert.deepEqual(
        {
          ...legacy
            .prepare(
              "SELECT locale,timeZone FROM installation_settings WHERE id=1",
            )
            .get(),
        },
        { locale: "en", timeZone: "UTC" },
      );
      // Synthetic legacy state only: the repair command must fill the gap.
      legacy.exec("DELETE FROM installation_settings WHERE id=1");
    } finally {
      legacy.close();
    }
    assert.equal(
      run(db, ["repair-settings"], preferences).stdout.trim(),
      "settings-created",
    );
    const repaired = new DatabaseSync(db, { readOnly: true });
    try {
      assert.deepEqual(
        {
          ...repaired
            .prepare(
              "SELECT locale,timeZone FROM installation_settings WHERE id=1",
            )
            .get(),
        },
        { locale: "fr", timeZone: "Europe/Paris" },
      );
    } finally {
      repaired.close();
    }
    assert.equal(
      run(db, ["repair-settings"]).stdout.trim(),
      "settings-already-present",
    );

    const other = join(dir, "not-a-database");
    await writeFile(other, "keep", { mode: 0o600, flag: "wx" });
    const refused = run(other);
    assert.equal(refused.status, 1);
    assert.equal(refused.stderr.includes(other), false);
    assert.equal(await readFile(other, "utf8"), "keep");
  },
);
