import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { rehearseMonitoringRule } from "../src/monitoring-rule-eligibility.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), "monitoring-eligibility-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.sqlite");
  applyMigrations(file);
  const write = (sql) => {
    const db = new DatabaseSync(file);
    try {
      db.exec(sql);
    } finally {
      db.close();
    }
  };
  write(`
    INSERT INTO user_accounts VALUES ('creator', 'private@example.invalid', 1, 'user', CURRENT_TIMESTAMP);
    INSERT INTO arr_instances VALUES ('source', 'radarr', 'Private source', 1);
    INSERT INTO arr_instance_grants VALUES ('creator', 'source', 'write');
    INSERT INTO monitoring_rule_intents VALUES
      ('rule','creator','source',123,0,1,1000,'scheduled',NULL),
      ('restored','creator','source',234,0,1,1000,'suspended','restored'),
      ('draft','creator','source',345,1,0,1000,'draft',NULL),
      ('noop','creator','source',456,1,1,1000,'scheduled',NULL);
  `);
  return { file, write };
}

test("classifies both sides of the due time and keeps the fixture unchanged after reopening", async (t) => {
  const { file } = await setup(t);
  const before = await readFile(file);
  let observations = 0;
  const observe = (target) => {
    observations += 1;
    return { ...target, monitored: false };
  };
  const rehearse = (id, ms) => rehearseMonitoringRule(file, id, ms, observe);
  assert.equal((await rehearse("rule", 999)).state, "not-due");
  assert.equal((await rehearse("restored", 1000)).state, "suspended");
  assert.equal((await rehearse("draft", 1000)).state, "not-scheduled");
  assert.equal((await rehearse("absent", 1000)).state, "not-found");
  assert.equal(observations, 0);
  const reviewed = await rehearse("rule", 1000);
  assert.deepEqual(reviewed, {
    state: "matches-at-review",
    mode: "rehearsal",
    execution: "not-attempted",
  });
  assert.deepEqual(await rehearse("rule", 1000), reviewed);
  assert.equal(observations, 2);
  assert.deepEqual(await readFile(file), before);
  await assert.rejects(rehearse("rule", Infinity), TypeError);
});

test("rejects missing and crossed fixture evidence and distinguishes conflict from a no-op", async (t) => {
  const { file } = await setup(t);
  const review = (observer, id = "rule") =>
    rehearseMonitoringRule(file, id, 1000, observer);
  for (const observer of [
    () => null,
    (target) => ({ ...target, itemRef: 891, monitored: false }),
    (target) => ({ ...target, kind: "sonarr", monitored: false }),
    (target) => ({ ...target, instanceId: "other", monitored: false }),
    (target) => ({ ...target, monitored: "false" }),
    () => {
      throw new Error("private fixture failure");
    },
  ])
    assert.equal((await review(observer)).state, "observation-unverified");
  const monitored = (target) => ({ ...target, monitored: true });
  assert.equal((await review(monitored)).state, "external-conflict");
  assert.equal((await review(monitored, "noop")).state, "no-change");
});

test("rereads creator, grant, source and intent after acquiring fixture evidence", async (t) => {
  for (const [sql, expected] of [
    ["UPDATE user_accounts SET is_active = 0", "creator-unavailable"],
    [
      "UPDATE user_accounts SET role_key = 'observer'",
      "write-access-not-recorded",
    ],
    ["DELETE FROM arr_instance_grants", "write-access-not-recorded"],
    [
      "UPDATE arr_instance_grants SET level = 'read'",
      "write-access-not-recorded",
    ],
    ["UPDATE arr_instances SET is_enabled = 0", "source-unavailable"],
    [
      "UPDATE monitoring_rule_intents SET due_at_ms = 2000 WHERE id = 'rule'",
      "not-due",
    ],
    [
      "UPDATE monitoring_rule_intents SET item_ref = 333 WHERE id = 'rule'",
      "intent-changed",
    ],
    [
      "UPDATE monitoring_rule_intents SET status = 'cancelled' WHERE id = 'rule'",
      "not-scheduled",
    ],
  ]) {
    await t.test(expected, async (sub) => {
      const { file, write } = await setup(sub);
      const review = await rehearseMonitoringRule(
        file,
        "rule",
        1000,
        (target) => {
          write(sql);
          return { ...target, monitored: false };
        },
      );
      assert.equal(review.state, expected);
    });
  }
});

test("the maintenance wrapper labels assumptions and refuses an active lease", async (t) => {
  const { rehearseLocalMonitoringRule } =
    await import("../src/local-monitoring-rule-review.mjs");
  const { withDatabaseMaintenance } =
    await import("../src/maintenance-lock.mjs");
  const { file } = await setup(t);
  const review = (flag) =>
    rehearseLocalMonitoringRule(file, "rule", "1970-01-01T00:00:01Z", flag);
  assert.deepEqual(await review("unmonitored"), {
    state: "matches-at-review",
    mode: "rehearsal",
    execution: "not-attempted",
    scenarioAt: "1970-01-01T00:00:01.000Z",
    assumedState: "unmonitored",
    externalState: "not-checked",
  });
  assert.equal((await review("monitored")).state, "external-conflict");
  assert.equal((await review("unknown")).state, "observation-unverified");
  for (const invalid of [
    "2026-02-29T00:00:00Z",
    "2026-12-16T00:00:00+00:00",
    "1969-12-31T23:59:59Z",
    "1970-01-01T00:00:01Z\n",
  ]) {
    await assert.rejects(
      rehearseLocalMonitoringRule(file, "rule", invalid, "unknown"),
      { code: "RECOVERY_MONITORING_SCENARIO" },
    );
  }
  await assert.rejects(review("live"), {
    code: "RECOVERY_MONITORING_SCENARIO",
  });
  await withDatabaseMaintenance(file, () =>
    assert.rejects(review("unmonitored"), {
      code: "DATABASE_MAINTENANCE_LOCKED",
    }),
  );
});

test("uses exactly persisted Sonarr positions after reopening, with no change to the DB", async (t) => {
  const { file, write } = await setup(t);
  const { rehearseLocalMonitoringRule } =
    await import("../src/local-monitoring-rule-review.mjs");
  write(`
    UPDATE arr_instances SET kind = 'sonarr' WHERE id = 'source';
    INSERT INTO monitoring_rule_episode_conditions VALUES ('rule','profile-cutoff');
    INSERT INTO monitoring_rule_episode_positions VALUES ('rule',1,1,2), ('rule',2,1,4);
  `);
  assert.throws(() =>
    write(
      "INSERT INTO monitoring_rule_episode_positions VALUES ('rule',3,1,2)",
    ),
  );
  assert.throws(() =>
    write(
      "INSERT INTO monitoring_rule_episode_positions VALUES ('rule',21,1,8)",
    ),
  );
  const before = await readFile(file);
  const inspect = (...args) =>
    rehearseLocalMonitoringRule(
      file,
      "rule",
      "1970-01-01T00:00:01Z",
      "unmonitored",
      args,
    );
  for (const [arguments_, state] of [
    [[], "condition-unverified"],
    [["1:2=missing"], "condition-unverified"],
    [["1:2=at-cutoff", "1:3=at-cutoff"], "condition-unverified"],
    [["1:2=at-cutoff", "1:4=present"], "condition-unverified"],
    [["1:2=at-cutoff", "1:4=missing"], "waiting-for-files"],
    [["1:2=at-cutoff", "1:4=below-cutoff"], "waiting-for-quality"],
    [["1:4=at-cutoff", "1:2=at-cutoff"], "condition-matches-at-review"],
    [["1:2=at-cutoff", "1:4=at-cutoff"], "condition-matches-at-review"],
  ]) {
    const result = await inspect(...arguments_);
    assert.equal(result.state, state);
    assert.equal(result.externalState, "not-checked");
    assert.equal(result.execution, "not-attempted");
  }
  for (const invalid of [
    ["1:2=present", "1:2=missing"],
    ["1:0=present"],
    ["1:4=live"],
    ["01:2=present"],
  ]) {
    await assert.rejects(inspect(...invalid), {
      code: "RECOVERY_MONITORING_SCENARIO",
    });
  }
  assert.deepEqual(await readFile(file), before);
  write("UPDATE monitoring_rule_episode_conditions SET mode = 'files-present'");
  assert.equal(
    (await inspect("1:2=present", "1:4=present")).state,
    "condition-matches-at-review",
  );
  write("DELETE FROM monitoring_rule_episode_positions");
  assert.equal((await inspect()).state, "condition-invalid");
});

test("discards condition evidence if an exact position changes during evaluation", async (t) => {
  const { file, write } = await setup(t);
  write(`
    UPDATE arr_instances SET kind = 'sonarr';
    INSERT INTO monitoring_rule_episode_conditions VALUES ('rule','files-present');
    INSERT INTO monitoring_rule_episode_positions VALUES ('rule',1,0,2);
  `);
  const result = await rehearseMonitoringRule(file, "rule", 1000, (target) => {
    write("UPDATE monitoring_rule_episode_positions SET episode = 3");
    return {
      ...target,
      monitored: false,
      episodes: [{ season: 0, episode: 2, state: "present" }],
    };
  });
  assert.equal(result.state, "intent-changed");
  write("UPDATE arr_instances SET kind = 'radarr'");
  const notSonarr = await rehearseMonitoringRule(file, "rule", 1000, () => {
    assert.fail("non-Sonarr conditions do not obtain fixture evidence");
  });
  assert.equal(notSonarr.state, "condition-invalid");
});

test("keeps a single offline receipt after restart and masks a changed or conflicting scenario", async (t) => {
  const { file: database, write } = await setup(t);
  const sibling = await mkdtemp(join(tmpdir(), "monitoring-receipts-"));
  t.after(() => rm(sibling, { recursive: true, force: true }));
  const journal = join(sibling, "monitoring.sqlite");
  const { rehearseLocalMonitoringWithReceipt } =
    await import("../src/local-monitoring-receipts.mjs");
  const baseline = await readFile(database);
  const input = {
    database,
    journal,
    requestId: "scenario-01",
    ruleId: "rule",
    scenarioAt: "1970-01-01T00:00:01Z",
    assumedState: "unmonitored",
  };
  const receipt = await rehearseLocalMonitoringWithReceipt(input);
  assert.equal(receipt.status, "recorded");
  assert.equal(receipt.result.execution, "not-attempted");
  assert.deepEqual(await rehearseLocalMonitoringWithReceipt(input), {
    ...receipt,
    status: "recovered",
  });
  assert.deepEqual(
    await rehearseLocalMonitoringWithReceipt({
      ...input,
      assumedState: "monitored",
    }),
    {
      status: "request-conflict",
      requestId: input.requestId,
    },
  );
  assert.deepEqual(await readFile(database), baseline);
  write("DELETE FROM arr_instance_grants");
  assert.deepEqual(await rehearseLocalMonitoringWithReceipt(input), {
    status: "result-changed",
    requestId: input.requestId,
  });
  const reader = new DatabaseSync(journal, { readOnly: true });
  try {
    assert.equal(
      reader.prepare("SELECT COUNT(*) AS n FROM monitoring_receipt").get().n,
      1,
    );
    assert.equal(
      reader.prepare("SELECT state FROM monitoring_receipt").get().state,
      receipt.result.state,
    );
  } finally {
    reader.close();
  }
  const { file: copiedDatabase } = await setup(t);
  await assert.rejects(
    rehearseLocalMonitoringWithReceipt({ ...input, database: copiedDatabase }),
    {
      code: "RECOVERY_MONITORING_RECEIPT_SOURCE",
    },
  );
  await assert.rejects(
    rehearseLocalMonitoringWithReceipt({
      ...input,
      journal: database + ".receipt",
    }),
    {
      code: "RECOVERY_MONITORING_RECEIPT_PATH",
    },
  );
  const { symlink, chmod } = await import("node:fs/promises");
  const alias = join(sibling, "alias.sqlite");
  await symlink(database, alias);
  await assert.rejects(
    rehearseLocalMonitoringWithReceipt({ ...input, journal: alias }),
    {
      code: "RECOVERY_MONITORING_RECEIPT_PATH",
    },
  );
  const unrelated = join(sibling, "unrelated.sqlite");
  const other = new DatabaseSync(unrelated);
  other.exec("CREATE TABLE unrelated (id INTEGER PRIMARY KEY)");
  other.close();
  await chmod(unrelated, 0o600);
  const original = await readFile(unrelated);
  await assert.rejects(
    rehearseLocalMonitoringWithReceipt({ ...input, journal: unrelated }),
    {
      code: "RECOVERY_MONITORING_RECEIPT_FORMAT",
    },
  );
  assert.deepEqual(await readFile(unrelated), original);
});
