import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { reviewLocalMonitoringRule } from "../src/local-monitoring-rule-review.mjs";
import { withDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

test("reviews only the selected rule and never grants eligibility", async (t) => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "monitoring-rule-")));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.sqlite");
  applyMigrations(file);
  const db = new DatabaseSync(file);
  try {
    db.exec(`
      INSERT INTO user_accounts VALUES ('creator', 'private@example.invalid', 1, 'administrator', CURRENT_TIMESTAMP);
      INSERT INTO arr_instances VALUES ('source', 'sonarr', 'Private source', 0);
      INSERT INTO arr_instance_grants VALUES ('creator', 'source', 'read');
      INSERT INTO monitoring_rule_intents VALUES
        ('exact-rule','creator','source',123,0,1,1000,'suspended','restored'),
        ('other-rule',NULL,NULL,654,1,0,2000,'suspended','operator');
    `);
  } finally {
    db.close();
  }
  const bytes = await readFile(file);
  const reviewed = await reviewLocalMonitoringRule(file, "exact-rule");
  assert.deepEqual(reviewed, {
    status: "suspended",
    reason: "restored",
    dueAt: "1970-01-01T00:00:01.000Z",
    suspensionObservedAt: null,
    initialMonitored: false,
    desiredMonitored: true,
    creator: "active",
    source: "disabled",
    localGrant: "read-only-recorded",
    externalState: "not-checked",
    mode: "read-only",
  });
  assert.doesNotMatch(
    JSON.stringify(reviewed),
    /private@example|Private source|123|other-rule/u,
  );
  const other = await reviewLocalMonitoringRule(file, "other-rule");
  assert.equal(other.reason, "operator");
  assert.equal(other.creator, "missing");
  assert.equal(other.source, "missing");
  assert.equal(other.localGrant, "not-recorded");
  assert.deepEqual(await reviewLocalMonitoringRule(file, "absent"), {
    status: "not-found",
    mode: "read-only",
  });
  await assert.rejects(reviewLocalMonitoringRule(file, "exact-rule\n"), {
    code: "RECOVERY_MONITORING_RULE_ID",
  });
  await withDatabaseMaintenance(file, async () => {
    await assert.rejects(reviewLocalMonitoringRule(file, "exact-rule"), {
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
  });
  const alias = join(dir, "alias.sqlite");
  await symlink(file, alias);
  await assert.rejects(reviewLocalMonitoringRule(alias, "exact-rule"), {
    code: "RECOVERY_MONITORING_DATABASE_UNAVAILABLE",
  });
  assert.deepEqual(await readFile(file), bytes);
});
