import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { acquireStartupDatabase } from "@arrpilot/database";
import { applyMigrations } from "../../../packages/database/test/prisma-fixture.mjs";
import { enableDatabaseWal } from "../../../packages/database/src/wal-maintenance.mjs";
import { createCommandLedgerCoordinator } from "../dist/application/command-ledger-coordinator.js";

test("verified SQLite command protocol claims once; a simulated ambiguous transport never automatically retries", async () => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-command-protocol-"));
  const file = join(dir, "fixture.db");
  let lease, db;
  try {
    applyMigrations(file);
    await enableDatabaseWal(file);
    db = new DatabaseSync(file);
    db.exec(
      "INSERT INTO user_accounts VALUES ('fixture','fixture@example.invalid',1,'user',CURRENT_TIMESTAMP); INSERT INTO arr_instances VALUES ('fixture-films','radarr','Fixture',1); INSERT INTO arr_instance_grants VALUES ('fixture','fixture-films','write')",
    );
    lease = await acquireStartupDatabase(file);
    assert.equal(lease.status, "verified");
    let calls = 0;
    const fixtureTransport = async (target) => {
      calls++;
      // The registry has already committed the intent and one-time admission.
      const row = db
        .prepare(
          "SELECT state,dispatch_admitted_at_ms FROM arr_command_intents WHERE id=?",
        )
        .get(target.operationId);
      assert.equal(row.state, "dispatching");
      assert.ok(row.dispatch_admitted_at_ms);
      if (target.target.movieId === 9)
        throw Error("Fictional ambiguous adapter response");
      return { status: "accepted", nativeCommandId: 71 };
    };
    const attempt = createCommandLedgerCoordinator(
      lease,
      async () => true,
      fixtureTransport,
    );
    const q = {
      sourceId: "fixture-films",
      operationId: randomUUID(),
      operation: "targeted-search",
      channel: "mcp",
      target: { kind: "film", movieId: 8, tmdbId: 401 },
    };
    const first = await attempt("fixture", q);
    assert.equal(first.state, "journal-result");
    assert.equal(first.result.receipt.state, "accepted");
    assert.equal(first.result.receipt.nativeCommandId, 71);
    assert.equal(first.result.receipt.transfer, "not-checked");
    assert.equal(calls, 1);
    const replay = await attempt("fixture", q);
    assert.equal(replay.result.state, "replayed");
    assert.deepEqual(replay.result.receipt, first.result.receipt);
    assert.equal(calls, 1);
    const other = {
      ...q,
      operationId: randomUUID(),
      target: { kind: "film", movieId: 9, tmdbId: 402 },
    };
    const second = await attempt("fixture", other);
    assert.equal(second.result.receipt.state, "outcome-unknown");
    assert.equal(calls, 2);
    assert.equal((await attempt("fixture", other)).result.state, "replayed");
    assert.equal(calls, 2);
    assert.equal(
      (await attempt("fixture", { ...other, operationId: randomUUID() })).result
        .state,
      "target-unresolved",
    );
    assert.equal(calls, 2);
    await lease.release();
    lease = await acquireStartupDatabase(file);
    assert.equal(lease.status, "verified");
    const afterRestart = createCommandLedgerCoordinator(
      lease,
      async () => true,
      fixtureTransport,
    );
    assert.equal(
      (await afterRestart("fixture", other)).result.receipt.state,
      "outcome-unknown",
    );
    assert.equal(calls, 2);
    const denied = createCommandLedgerCoordinator(
      lease,
      async () => false,
      fixtureTransport,
    );
    assert.deepEqual(
      await denied("fixture", { ...q, operationId: randomUUID() }),
      { state: "not-submitted" },
    );
    assert.equal(calls, 2);
  } finally {
    await lease?.release?.();
    db?.close();
    await rm(dir, { recursive: true, force: true });
  }
});
