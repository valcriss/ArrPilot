import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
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
  } finally {
    await lease.release();
  }
  await assert.rejects(lease.hasPendingBootstrapProof(proof.token), {
    code: "DATABASE_STARTUP_LEASE_CLOSED",
  });
});
