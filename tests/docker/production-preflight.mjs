import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";

// Executed inside the final read-only runtime container on both architectures.
// Keys are disposable test inputs, not production credentials.
const dir = await mkdtemp("/tmp/arrpilot-production-preflight-");
try {
  const data = join(dir, "data"),
    backup = join(dir, "backup");
  const key = join(dir, "key"),
    session = join(dir, "session");
  await mkdir(data, { mode: 0o700 });
  await mkdir(backup, { mode: 0o700 });
  await writeFile(key, "ab".repeat(32), { mode: 0o600 });
  await writeFile(session, "cd".repeat(32) + "\n", { mode: 0o600 });
  const env = {
    ARRPILOT_DATA_PATH: data,
    ARRPILOT_BACKUP_PATH: backup,
    ARRPILOT_ENCRYPTION_KEY_FILE: key,
    ARRPILOT_SESSION_SECRET_FILE: session,
    ARRPILOT_PUBLIC_URL: "https://arrpilot.fixture.invalid",
    ARRPILOT_TRUST_PROXY: "192.0.2.1",
  };
  function preflight(extra, expected) {
    const result = spawnSync(
      process.execPath,
      [process.argv[2], "preflight-production"],
      {
        env: { ...process.env, ...env, ...extra },
        encoding: "utf8",
        timeout: 5000,
      },
    );
    assert.equal(result.status, expected, "Unexpected preflight exit");
    assert.equal(result.stderr, "", "Unexpected preflight stderr");
    for (const value of [
      ...Object.values(env),
      "ab".repeat(32),
      "cd".repeat(32),
    ])
      assert.ok(
        !result.stdout.includes(value),
        "Private fixture material leaked",
      );
    const report = JSON.parse(result.stdout);
    assert.equal(report.readiness, "not-assessed");
    assert.equal(report.verified.runtime, false);
    assert.equal(report.verified.proxyTraffic, false);
    assert.equal(report.verified.database, false);
    return report;
  }
  assert.equal(preflight({}, 0).checks.secretSeparation, "distinct-material");
  assert.equal(
    preflight({ ARRPILOT_TRUST_PROXY: "true" }, 3).checks.edge,
    "invalid-or-missing",
  );
  await writeFile(session, "ab".repeat(32));
  assert.equal(preflight({}, 3).checks.secretSeparation, "same-material");
  assert.deepEqual(await readdir(data), []);
  assert.deepEqual(await readdir(backup), []);
  // The actual final image runs non-root with a private tmpfs. This checks
  // optional production backup admission on both native architectures,
  // using only disposable paths and independent fictional secrets.
  await writeFile(session, "cd".repeat(32));
  const archives = join(backup, "daily"),
    journalDir = join(backup, "journal"),
    scratch = join(dir, "scratch"),
    archiveKey = join(dir, "archive-key"),
    metricsToken = join(dir, "metrics");
  await Promise.all(
    [archives, journalDir, scratch].map((path) => mkdir(path, { mode: 0o700 })),
  );
  await writeFile(archiveKey, "71".repeat(32), { mode: 0o600 });
  const daily = {
    ARRPILOT_PRODUCTION_LIVE_BACKUP: "1",
    ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR: archives,
    ARRPILOT_LIVE_BACKUP_JOURNAL_FILE: join(journalDir, "daily.sqlite"),
    ARRPILOT_LIVE_BACKUP_SCRATCH_DIR: scratch,
    ARRPILOT_LIVE_BACKUP_KEY_FILE: archiveKey,
  };
  const admitted = preflight(daily, 0);
  assert.equal(
    admitted.checks.liveBackup,
    "private-storage-and-distinct-key-validated",
  );
  assert.ok(!JSON.stringify(admitted).includes(dir));
  assert.ok(!JSON.stringify(admitted).includes("71".repeat(32)));
  await writeFile(
    metricsToken,
    "mtr1_" + Buffer.alloc(32, 0x71).toString("base64url"),
    { mode: 0o600 },
  );
  const withMetrics = {
    ...daily,
    ARRPILOT_METRICS_ENABLED: "true",
    ARRPILOT_METRICS_TOKEN_FILE: metricsToken,
  };
  assert.equal(
    preflight(withMetrics, 3).checks.metricsToken,
    "invalid-or-inaccessible",
  );
  await writeFile(
    metricsToken,
    "mtr1_" + Buffer.alloc(32, 0x72).toString("base64url"),
  );
  assert.equal(
    preflight(withMetrics, 0).checks.metricsToken,
    "private-distinct-file-validated",
  );
  await writeFile(archiveKey, "ab".repeat(32));
  assert.equal(
    preflight(daily, 3).checks.liveBackup,
    "invalid-or-inaccessible",
  );
  assert.deepEqual(await readdir(archives), []);
  assert.deepEqual(await readdir(journalDir), []);
  assert.deepEqual(await readdir(scratch), []);
  assert.deepEqual(await readdir(data), []);
} finally {
  await rm(dir, { recursive: true, force: true });
}
