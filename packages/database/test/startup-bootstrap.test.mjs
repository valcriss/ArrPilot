import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createBootstrapToken, hashPassword } from "@arrpilot/security";
import { acquireStartupDatabase } from "../dist/index.mjs";
import { issueOfflineBootstrapToken } from "../dist/issue-bootstrap-token.js";
import { createStartupLeaseScope } from "../dist/startup-lease-scope.mjs";
import { acquireDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import { enableDatabaseWal } from "../src/wal-maintenance.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-startup-bootstrap-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  applyMigrations(file);
  await enableDatabaseWal(file);
  const input = {
    emailNormalized: "fixture@example.invalid",
    passwordHash: await hashPassword("Fictitious first admin password"),
  };
  return { file, input };
}

test("startup capability consumes proof under its own lease and is unavailable after release", async (t) => {
  const { file, input } = await fixture(t);
  const proof = await issueOfflineBootstrapToken(file);
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  let id;
  try {
    await assert.rejects(acquireDatabaseMaintenance(file), {
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
    const first = lease.commitFirstAdministrator({
      ...input,
      token: proof.token,
    });
    await assert.rejects(
      lease.commitFirstAdministrator({ ...input, token: proof.token }),
      { code: "DATABASE_STARTUP_OPERATION_BUSY" },
    );
    id = (await first)?.id;
    assert.ok(id);
    assert.equal(
      await lease.commitFirstAdministrator({ ...input, token: proof.token }),
      null,
    );
  } finally {
    await lease.release();
  }
  await assert.rejects(
    lease.commitFirstAdministrator({ ...input, token: proof.token }),
    { code: "DATABASE_STARTUP_LEASE_CLOSED" },
  );
  const maintenance = await acquireDatabaseMaintenance(file);
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const row = db
        .prepare("SELECT id, role_key AS role FROM user_accounts")
        .get();
      assert.equal(row.id, id);
      assert.equal(row.role, "administrator");
    } finally {
      db.close();
    }
  } finally {
    await maintenance.release();
  }
});

test("expiry stays fail-closed and shutdown drains a registered SQLite transaction", async (t) => {
  const { file, input } = await fixture(t);
  const expired = await issueOfflineBootstrapToken(file, () => 1);
  const firstStartup = await acquireStartupDatabase(file);
  assert.equal(firstStartup.status, "verified");
  try {
    assert.equal(await firstStartup.readPendingBootstrapDeadline(), null);
    assert.equal(
      await firstStartup.hasPendingBootstrapProof(expired.token),
      false,
    );
    assert.equal(
      await firstStartup.commitFirstAdministrator({
        ...input,
        token: expired.token,
      }),
      null,
    );
  } finally {
    await firstStartup.release();
  }

  const proof = await issueOfflineBootstrapToken(file);
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  const pending = lease.commitFirstAdministrator({
    ...input,
    token: proof.token,
  });
  const drained = lease.release();
  assert.equal(drained, lease.release());
  await assert.rejects(
    lease.commitFirstAdministrator({ ...input, token: proof.token }),
    { code: "DATABASE_STARTUP_LEASE_CLOSED" },
  );
  assert.ok(await pending);
  await drained;
  const maintenance = await acquireDatabaseMaintenance(file);
  await maintenance.release();
});

test("shutdown drains failures before releasing the real lock", async (t) => {
  const { file } = await fixture(t);
  const maintenance = await acquireDatabaseMaintenance(file);
  const scope = createStartupLeaseScope(maintenance.release);
  const deferred = Promise.withResolvers();
  const active = scope.run(() => deferred.promise);
  const closing = scope.release();
  assert.equal(closing, scope.release());
  try {
    await assert.rejects(acquireDatabaseMaintenance(file), {
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
    await assert.rejects(
      scope.run(() => assert.fail("ran after close")),
      {
        code: "DATABASE_STARTUP_LEASE_CLOSED",
      },
    );
  } finally {
    deferred.reject(new Error("fixture operation failed"));
    await assert.rejects(active, /fixture operation failed/);
    await closing;
  }
  const available = await acquireDatabaseMaintenance(file);
  await available.release();
});

test("admission checks only pending proof, never consume it, and reject after closure", async (t) => {
  const { file, input } = await fixture(t);
  const proof = await issueOfflineBootstrapToken(file);
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  try {
    const deadline = lease.readPendingBootstrapDeadline();
    await assert.rejects(lease.readPendingBootstrapDeadline(), {
      code: "DATABASE_STARTUP_OPERATION_BUSY",
    });
    assert.equal(await deadline, proof.expiresAtMs);
    assert.equal(await lease.readPendingBootstrapDeadline(), proof.expiresAtMs);
    assert.equal(await lease.hasPendingBootstrapProof(null), false);
    assert.equal(
      await lease.hasPendingBootstrapProof(createBootstrapToken().token),
      false,
    );
    assert.equal(await lease.hasPendingBootstrapProof(proof.token), true);
    assert.equal(await lease.hasPendingBootstrapProof(proof.token), true);
    assert.ok(
      await lease.commitFirstAdministrator({ ...input, token: proof.token }),
    );
    assert.equal(await lease.hasPendingBootstrapProof(proof.token), false);
    assert.equal(await lease.readPendingBootstrapDeadline(), null);
  } finally {
    await lease.release();
  }
  await assert.rejects(lease.hasPendingBootstrapProof(proof.token), {
    code: "DATABASE_STARTUP_LEASE_CLOSED",
  });
});

test("local startup does not see a deadline without a token or with a pre-existing account", async (t) => {
  const { file } = await fixture(t);
  const empty = await acquireStartupDatabase(file);
  assert.equal(empty.status, "verified");
  try {
    assert.equal(await empty.readPendingBootstrapDeadline(), null);
  } finally {
    await empty.release();
  }
  await assert.rejects(empty.readPendingBootstrapDeadline(), {
    code: "DATABASE_STARTUP_LEASE_CLOSED",
  });

  assert.ok(await issueOfflineBootstrapToken(file));
  const db = new DatabaseSync(file);
  try {
    db.prepare(
      `
      INSERT INTO user_accounts (id, email_normalized, is_active, role_key, created_at)
      VALUES ('fixture-existing', 'existing@example.invalid', 1, 'user', CURRENT_TIMESTAMP)
    `,
    ).run();
  } finally {
    db.close();
  }
  const occupied = await acquireStartupDatabase(file);
  assert.equal(occupied.status, "verified");
  try {
    assert.equal(await occupied.readPendingBootstrapDeadline(), null);
  } finally {
    await occupied.release();
  }
});

test("an unrepresentable expiration does not open a local setup window", async (t) => {
  const { file } = await fixture(t);
  assert.ok(await issueOfflineBootstrapToken(file));
  const db = new DatabaseSync(file);
  try {
    db.prepare("UPDATE bootstrap_state SET expires_at_ms = ? WHERE id = 1").run(
      BigInt(Number.MAX_SAFE_INTEGER) + 1n,
    );
  } finally {
    db.close();
  }
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  try {
    assert.equal(await lease.readPendingBootstrapDeadline(), null);
  } finally {
    await lease.release();
  }
});

test("leases redacted evidence to the exact active owner with a current grant", async (t) => {
  const dir = await realpath(
    await mkdtemp(join(tmpdir(), "monitoring-owner-")),
  );
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.sqlite");
  applyMigrations(file);
  await enableDatabaseWal(file);
  const fixture = new DatabaseSync(file);
  t.after(() => fixture.close());
  fixture.exec(`
    INSERT INTO user_accounts VALUES
      ('owner', 'owner@example.invalid', 1, 'user', CURRENT_TIMESTAMP),
      ('outsider', 'outsider@example.invalid', 1, 'administrator', CURRENT_TIMESTAMP);
    INSERT INTO arr_instances VALUES ('private-source', 'sonarr', 'Private label', 0);
    INSERT INTO arr_instance_grants VALUES
      ('owner', 'private-source', 'read'),
      ('outsider', 'private-source', 'write');
    INSERT INTO monitoring_rule_intents VALUES
      ('selected', 'owner', 'private-source', 123, 0, 1, 2000, 'suspended', 'restored'),
      ('planned', 'owner', 'private-source', 456, 0, 1, 3000, 'scheduled', NULL);
  `);
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified", JSON.stringify(lease));
  t.after(() => lease.release());
  const insert = fixture.prepare(
    "INSERT INTO monitoring_rule_intents VALUES (?, 'owner', 'private-source', ?, 0, 1, 2000, 'suspended', 'operator')",
  );
  for (let i = 1; i <= 20; i++)
    insert.run(`tie-${String(i).padStart(2, "0")}`, 500 + i);
  const list = (owner = "owner", source = "private-source") =>
    lease.listPrivateMonitoringRules(owner, source);
  const page = await list();
  assert.equal(page.state, "listed");
  assert.deepEqual(page.next, { dueMs: 2000, ruleId: "tie-19" });
  assert.equal(page.rules.length, 20);
  assert.deepEqual(
    page.rules.map((entry) => entry.ruleId),
    [
      "selected",
      ...Array.from(
        { length: 19 },
        (_, i) => `tie-${String(i + 1).padStart(2, "0")}`,
      ),
    ],
  );
  assert.equal(page.rules[0].suspensionObservedAt, null);
  assert.equal("itemId" in page.rules[0], false);
  const following = await lease.listPrivateMonitoringRules(
    "owner",
    "private-source",
    page.next,
  );
  assert.deepEqual(
    following.rules.map((entry) => entry.ruleId),
    ["tie-20"],
  );
  assert.equal(following.next, null);
  const empty = { state: "listed", next: null, rules: [] };
  assert.deepEqual(
    await lease.listPrivateMonitoringRules("owner", "private-source", {
      dueMs: NaN,
      ruleId: "selected",
    }),
    { state: "not-visible" },
  );
  assert.deepEqual(await list("outsider"), empty);
  assert.deepEqual(await list("owner", "different-source"), empty);
  assert.deepEqual(await list("owner", "bad source"), { state: "not-visible" });
  const untouched = fixture
    .prepare("SELECT * FROM monitoring_rule_intents ORDER BY id")
    .all();
  const unavailable = { state: "not-visible" };
  assert.deepEqual(
    await lease.readPrivateMonitoringRule(
      "owner",
      "selected",
      "different-source",
    ),
    unavailable,
  );
  assert.equal(
    (
      await lease.readPrivateMonitoringRule(
        "owner",
        "selected",
        "private-source",
      )
    ).state,
    "suspended",
  );

  assert.deepEqual(
    await lease.readPrivateMonitoringRule("outsider", "selected"),
    unavailable,
  );
  assert.deepEqual(
    await lease.readPrivateMonitoringRule("owner", "missing"),
    unavailable,
  );
  assert.deepEqual(
    await lease.readPrivateMonitoringRule("owner", "planned"),
    unavailable,
  );
  assert.deepEqual(
    await lease.readPrivateMonitoringRule("owner", "selected\n"),
    unavailable,
  );
  assert.deepEqual(await lease.readPrivateMonitoringRule("owner", "selected"), {
    state: "suspended",
    reason: "restored",
    dueAt: "1970-01-01T00:00:02.000Z",
    suspensionObservedAt: null,
    initialMonitored: false,
    desiredMonitored: true,
    source: "disabled",
    access: "read-only-recorded",
    externalState: "not-checked",
  });
  fixture.exec(
    "INSERT INTO monitoring_rule_suspension_events (rule_id, observed_at_ms, reason) VALUES ('selected', 10000, 'restored')",
  );
  const dated = await lease.readPrivateMonitoringRule("owner", "selected");
  assert.equal(dated.state, "suspended");
  assert.equal(dated.suspensionObservedAt, "1970-01-01T00:00:10.000Z");
  assert.notEqual(dated.suspensionObservedAt, dated.dueAt);
  assert.deepEqual((await list()).rules[0], { ruleId: "selected", ...dated });
  fixture.exec(`
    INSERT INTO monitoring_rule_episode_conditions VALUES ('selected','profile-cutoff');
    INSERT INTO monitoring_rule_episode_positions VALUES ('selected',1,0,2), ('selected',2,1,7);
  `);
  assert.deepEqual(await lease.readPrivateMonitoringRule("owner", "selected"), {
    ...dated,
    condition: {
      state: "recorded",
      mode: "profile-cutoff",
      positions: [
        { season: 0, episode: 2 },
        { season: 1, episode: 7 },
      ],
    },
  });
  assert.deepEqual((await list()).rules[0], { ruleId: "selected", ...dated });
  assert.deepEqual(
    await lease.readPrivateMonitoringRule("outsider", "selected"),
    unavailable,
  );
  assert.deepEqual(
    await lease.readPrivateMonitoringRule(
      "owner",
      "selected",
      "different-source",
    ),
    unavailable,
  );
  fixture.exec(
    "DELETE FROM monitoring_rule_episode_positions WHERE rule_id = 'selected'",
  );
  assert.deepEqual(await lease.readPrivateMonitoringRule("owner", "selected"), {
    ...dated,
    condition: { state: "unavailable" },
  });

  fixture.exec("UPDATE user_accounts SET is_active = 0 WHERE id = 'owner'");
  assert.deepEqual(await list(), empty);
  assert.deepEqual(
    await lease.readPrivateMonitoringRule("owner", "selected"),
    unavailable,
  );
  fixture.exec(`
    UPDATE user_accounts SET is_active = 1 WHERE id = 'owner';
    DELETE FROM arr_instance_grants WHERE user_id = 'owner';
  `);
  assert.deepEqual(await list(), empty);
  assert.deepEqual(
    await lease.readPrivateMonitoringRule("owner", "selected"),
    unavailable,
  );
  assert.deepEqual(
    fixture.prepare("SELECT * FROM monitoring_rule_intents ORDER BY id").all(),
    untouched,
  );
  await lease.release();
  assert.deepEqual(await list(), { state: "unavailable" });
  assert.deepEqual(await lease.readPrivateMonitoringRule("owner", "selected"), {
    state: "unavailable",
  });
});

test("the dedicated online backup lane does not block ordinary operations and drains with the startup lease", async () => {
  let releaseCount = 0,
    finish;
  const gate = new Promise((resolve) => {
    finish = resolve;
  });
  const scope = createStartupLeaseScope(async () => {
    releaseCount++;
  });
  const backup = scope.runBackup(() => gate);
  await assert.rejects(
    scope.runBackup(async () => {}),
    { code: "DATABASE_STARTUP_BACKUP_BUSY" },
  );
  assert.equal(await scope.run(async () => 37), 37);
  const closed = scope.release();
  await assert.rejects(
    scope.run(async () => {}),
    { code: "DATABASE_STARTUP_LEASE_CLOSED" },
  );
  await assert.rejects(
    scope.runBackup(async () => {}),
    { code: "DATABASE_STARTUP_LEASE_CLOSED" },
  );
  assert.equal(releaseCount, 0);
  finish();
  await backup;
  await closed;
  assert.equal(releaseCount, 1);
});
