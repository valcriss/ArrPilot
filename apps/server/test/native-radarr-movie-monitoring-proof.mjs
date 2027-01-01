import {
  seedFictionalPasswordCredential,
  recordFictionalMfaSession,
} from "../../../packages/database/test/fictional-mfa-session.mjs";
import { createActiveMonitoringRuleReview } from "../dist/application/active-monitoring-rule-review.js";
import { createMonitoringAutomationWorker } from "../dist/application/monitoring-automation-worker.js";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import process from "node:process";
import { createVerifiedRadarrMovieMonitoringEvidenceReader } from "../dist/application/verified-arr-status.js";
import { collectionFutureOnlyMonitoringCapability } from "../dist/application/radarr-movie-monitoring-contract.js";
import { createActiveMovieMonitoringBatch } from "../dist/application/active-movie-monitoring-batch.js";
import { movieMonitoringBatchChildId } from "../dist/application/radarr-movie-monitoring-batch-contract.js";
import { createActiveMovieMonitoringExecution } from "../dist/application/active-movie-monitoring-execution.js";
import { DatabaseSync } from "node:sqlite";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope } from "@arrpilot/security";
import { enableDatabaseWal } from "../../../packages/database/src/wal-maintenance.mjs";
import { parsePrivateArrApproval } from "../dist/infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import { createLocalVerifiedMovieMonitoringChannel } from "../dist/network/local-verified-radarr-movie-monitoring-channel.js";
import { startNativeBatchAdapter } from "./native-radarr-batch-proof.mjs";

const sourceId = "arr-11111111-2222-4333-8444-555555555555";
const address = "192.168.249.17";

/** Native binary proof only. The caller has already enforced a loopback-only
 * isolated namespace and selected an invented movie. No production admission,
 * no personal source. Durable grants and receipts exist only in the isolated
 * migrated fixture database, never in the installation. */
export async function qualifyNativeRadarrMovieMonitoring({
  api,
  apiKey,
  databaseFile,
  key,
  cert,
  ca,
  target,
  unrelatedTmdbId,
}) {
  const adapter = await startNativeBatchAdapter({
    api,
    apiKey,
    key,
    cert,
    existing: target.tmdbId,
    monitoringTarget: target,
  });
  const actor = "native-monitoring-owner",
    token = randomBytes(32),
    activationId = randomUUID();
  const envelope = createSecretEnvelope(
    "fixture",
    new Map([["fixture", randomBytes(32)]]),
  );
  let lease;
  try {
    await enableDatabaseWal(databaseFile);
    const db = new DatabaseSync(databaseFile);
    try {
      db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON");
      db.prepare(
        "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'radarr','Fixture monitor',1)",
      ).run(sourceId);
      db.prepare(
        "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
      ).run(
        sourceId,
        adapter.baseUrl,
        envelope.seal(Buffer.from(apiKey), {
          purpose: "arr-api-key",
          ownerId: "arrpilot-instance",
          recordId: sourceId,
        }),
        address,
        "7.0.3.10918",
        Date.now(),
        activationId,
      );
      db.prepare(
        "INSERT INTO user_accounts(id,email_normalized,is_active,role_key,created_at) VALUES(?,?,1,'administrator',CURRENT_TIMESTAMP)",
      ).run(actor, "monitor@example.invalid");
      db.prepare("INSERT INTO totp_factors VALUES(?,?,?,1,2,0)").run(
        actor + "-factor",
        actor,
        envelope.seal(randomBytes(20), {
          purpose: "totp",
          ownerId: actor,
          recordId: actor + "-factor",
        }),
      );
      const now = Date.now();
      seedFictionalPasswordCredential(db, actor, now - 3000);
      db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
        actor + "-session",
        actor,
        token,
        now - 2000,
        now - 1000,
        now + 600000,
      );
      recordFictionalMfaSession(db, actor, actor + "-session");
      db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,'read')").run(
        actor,
        sourceId,
      );
    } finally {
      db.close();
    }
    lease = await acquireStartupDatabase(databaseFile);
    assert.equal(lease.status, "verified");
    const access = await lease.runArrMovieMonitoringLedger(
      actor,
      "access",
      { source: sourceId },
      token,
    );
    assert.equal(access.state, "access");
    const grant = await lease.runArrMovieMonitoringLedger(
      actor,
      "grant",
      {
        source: sourceId,
        activationId: access.activationId,
        revision: access.revision,
        expectedEpoch: access.writeEpoch,
      },
      token,
    );
    assert.equal(grant.state, "granted");
    const approval = parsePrivateArrApproval({
      version: 1,
      sources: [
        {
          draftId: sourceId,
          baseUrl: adapter.baseUrl,
          address,
          keySha256: createHash("sha256").update(apiKey).digest("hex"),
        },
      ],
    });
    const native = {
      kind: "Radarr",
      instanceId: sourceId,
      storedBaseUrl: adapter.baseUrl,
      addresses: [address],
    };
    const exact = { ...target, source: sourceId };
    const readKey = async (id) =>
      id === sourceId ? Buffer.from(apiKey, "ascii") : null;
    const permission = {
      signal: globalThis.AbortSignal.timeout(90000),
      canContinue: async () => true,
    };
    const reader = createVerifiedRadarrMovieMonitoringEvidenceReader({
      admit: approval.admit,
      connect: createLocalVerifiedArrChannel(ca),
      readKey,
    });
    const original = await reader(native, permission, exact);
    assert.ok(original, "Native exact movie monitoring evidence must project");
    assert.equal(original.monitored, false);
    assert.equal(original.hasFile, false);
    assert.equal(
      await reader(native, permission, {
        ...exact,
        nativeMovieId: target.nativeMovieId + 999,
      }),
      null,
    );
    const unrelatedBefore = await api("movie?tmdbId=" + unrelatedTmdbId);
    const makeExecution = () =>
      createActiveMovieMonitoringExecution({
        store: lease,
        approval,
        openEnvelope: envelope.open,
        connect: createLocalVerifiedArrChannel(ca),
        monitorConnect: createLocalVerifiedMovieMonitoringChannel(ca),
        nativeQualified: () => true,
      });
    let exec = makeExecution();
    const cap = {
      actor,
      scope: "native-movie-monitoring-proof",
      channel: "web",
      sessionDigest: token,
      permission: {
        signal: globalThis.AbortSignal.timeout(240000),
        stillSignedIn: async () => true,
      },
    };
    const review = await exec.prepare(cap, { ...exact, monitored: true });
    assert.equal(review.state, "movie-monitoring-review");
    assert.deepEqual(adapter.monitorWrites(), []);
    const written = await exec.execute(cap, {
      source: sourceId,
      proof: review.proof,
    });
    assert.equal(written.result.receipt.state, "change-observed");
    const after = await reader(native, permission, exact);
    assert.equal(after.monitored, true);
    assert.equal(after.configurationDigest, original.configurationDigest);
    assert.equal(after.hasFile, false);
    await lease.release();
    lease = await acquireStartupDatabase(databaseFile);
    assert.equal(lease.status, "verified");
    exec = makeExecution();
    const hQuery = { source: sourceId, limit: 10, before: null };
    const history = await exec.history(cap, hQuery);
    assert.equal(history.state, "movie-monitoring-history");
    assert.deepEqual(
      history.entries.map((e) => [
        e.receipt.operationId,
        e.receipt.state,
        e.undoOf,
      ]),
      [[review.proof, "change-observed", null]],
    );
    const inverse = await exec.prepareUndo(cap, {
      source: sourceId,
      operationId: review.proof,
    });
    assert.equal(inverse.state, "movie-monitoring-undo-review");
    assert.equal(inverse.before, true);
    assert.equal(inverse.after, false);
    assert.equal(inverse.downloadCancellation, false);
    assert.equal(adapter.monitorWrites().length, 1);
    const reversed = await exec.execute(cap, {
      source: sourceId,
      proof: inverse.proof,
    });
    assert.equal(reversed.result.receipt.state, "change-observed");
    const final = await reader(native, permission, exact);
    assert.equal(final.monitored, false);
    assert.equal(final.configurationDigest, original.configurationDigest);
    assert.equal(final.hasFile, false);
    assert.deepEqual(
      await exec.execute(cap, { source: sourceId, proof: inverse.proof }),
      { state: "not-submitted" },
    );
    assert.deepEqual(
      await exec.prepareUndo(cap, {
        source: sourceId,
        operationId: review.proof,
      }),
      { state: "not-submitted" },
    );
    const verified = await exec.history(cap, hQuery);
    assert.deepEqual(
      verified.entries.map((e) => [e.receipt.operationId, e.undoOf]),
      [
        [inverse.proof, review.proof],
        [review.proof, null],
      ],
    );
    assert.ok(
      verified.entries.every(
        (e) => e.events.at(-1)?.state === "change-observed",
      ),
    );
    const unrelatedAfter = await api("movie?tmdbId=" + unrelatedTmdbId);
    const fields = (rows) =>
      rows.map(
        ({
          id,
          tmdbId,
          monitored,
          path,
          rootFolderPath,
          qualityProfileId,
          minimumAvailability,
          tags,
          hasFile,
        }) => ({
          id,
          tmdbId,
          monitored,
          path,
          rootFolderPath,
          qualityProfileId,
          minimumAvailability,
          tags,
          hasFile,
        }),
      );
    assert.deepEqual(fields(unrelatedAfter), fields(unrelatedBefore));
    assert.deepEqual(adapter.monitorWrites(), [
      { id: target.nativeMovieId, monitored: true },
      { id: target.nativeMovieId, monitored: false },
    ]);
    assert.deepEqual(adapter.posts(), []);
    assert.equal(
      (await api("command")).filter((c) => c.name === "MoviesSearch").length,
      1,
    );
    assert.equal((await api("queue?page=1&pageSize=10")).totalRecords, 0);
    assert.equal((await api("history?page=1&pageSize=10")).totalRecords, 0);
    assert.equal(
      collectionFutureOnlyMonitoringCapability("7.0.3.10918").state,
      "unsupported",
    );
    const options = () => ({
      store: lease,
      approval,
      openEnvelope: envelope.open,
      connect: createLocalVerifiedArrChannel(ca),
      nativeQualified: () => true,
    });
    const rules = createActiveMonitoringRuleReview(options());
    const ruleReview = await rules.prepare(cap, {
      source: sourceId,
      target: { kind: "radarr-movie", ...target },
      startAtMs: Date.now() + 1000,
      desiredMonitored: true,
      finalPolicy: { kind: "duration", durationMs: 60000 },
    });
    assert.equal(ruleReview.state, "monitoring-rule-preview");
    const saved = await rules.confirm(cap, {
      source: sourceId,
      proof: ruleReview.proof,
      confirmedByUser: true,
    });
    assert.equal(saved.state, "rule-recorded");
    const readRule = () => {
      const db = new DatabaseSync(databaseFile, { readOnly: true });
      try {
        return db
          .prepare(
            "SELECT status,next_check_ms FROM arr_monitoring_automation_rules WHERE id=?",
          )
          .get(saved.ruleId);
      } finally {
        db.close();
      }
    };
    const dbSession = new DatabaseSync(databaseFile);
    try {
      dbSession.prepare("DELETE FROM web_sessions WHERE user_id=?").run(actor);
    } finally {
      dbSession.close();
    }
    const worker = () =>
      createMonitoringAutomationWorker({
        ...options(),
        movieConnect: createLocalVerifiedMovieMonitoringChannel(ca),
      });
    const realClock = Date.now;
    let clock = Math.max(realClock(), readRule().next_check_ms);
    Date.now = () => clock;
    try {
      assert.equal((await worker().cycle()).state, "observed");
      assert.equal((await reader(native, permission, exact)).monitored, true);
      assert.equal((await worker().cycle()).state, "idle");
      await lease.release();
      lease = await acquireStartupDatabase(databaseFile);
      assert.equal(lease.status, "verified");
      clock = readRule().next_check_ms;
      assert.equal((await worker().cycle()).state, "observed");
      assert.equal(readRule().status, "completed");
      assert.equal((await worker().cycle()).state, "idle");
      assert.deepEqual(await reader(native, permission, exact), original);
    } finally {
      Date.now = realClock;
    }
    assert.deepEqual(adapter.monitorWrites().slice(2), [
      { id: target.nativeMovieId, monitored: true },
      { id: target.nativeMovieId, monitored: false },
    ]);
    assert.deepEqual(
      fields(await api("movie?tmdbId=" + unrelatedTmdbId)),
      fields(unrelatedBefore),
    );
    assert.equal(
      (await api("command")).filter((c) => c.name === "MoviesSearch").length,
      1,
    );
    assert.equal((await api("queue?page=1&pageSize=10")).totalRecords, 0);
    process.stdout.write(
      "Persistent Radarr rule: exact pinned native start/restore, no web session, durable SQLite reopen, independent observation, previous configuration restored, no replay or search.\n",
    );
    process.stdout.write(
      "Pinned Radarr exact movie monitoring proof: real TLS editor PUT enable and explicitly reviewed inverse after SQLite reopening; linked audit and no replay, exact observed identity, no profile/folder/tag/other movie change or additional search/transfer.\n",
    );
  } finally {
    token.fill(0);
    await lease?.release();
    await adapter.close();
  }
}

/** A group uses the actual native binary for each admitted singleton. The
 * second response is intentionally lost after native 200, not before PUT. */
export async function qualifyNativeRadarrMovieMonitoringBatch({
  api,
  apiKey,
  databaseFile,
  key,
  cert,
  ca,
  targets,
}) {
  assert.equal(targets.length, 4);
  const adapter = await startNativeBatchAdapter({
    api,
    apiKey,
    key,
    cert,
    existing: targets[0].tmdbId,
    monitoringTargets: targets,
    monitoringUnknownId: targets[2].nativeMovieId,
  });
  const actor = "native-monitoring-group-owner",
    token = randomBytes(32),
    activationId = randomUUID();
  const envelope = createSecretEnvelope(
    "fixture",
    new Map([["fixture", randomBytes(32)]]),
  );
  let lease;
  try {
    await enableDatabaseWal(databaseFile);
    const db = new DatabaseSync(databaseFile);
    try {
      db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON");
      db.prepare(
        "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'radarr','Fixture monitor',1)",
      ).run(sourceId);
      db.prepare(
        "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
      ).run(
        sourceId,
        adapter.baseUrl,
        envelope.seal(Buffer.from(apiKey), {
          purpose: "arr-api-key",
          ownerId: "arrpilot-instance",
          recordId: sourceId,
        }),
        address,
        "7.0.3.10918",
        Date.now(),
        activationId,
      );
      db.prepare(
        "INSERT INTO user_accounts(id,email_normalized,is_active,role_key,created_at) VALUES(?,?,1,'administrator',CURRENT_TIMESTAMP)",
      ).run(actor, "monitor-group@example.invalid");
      db.prepare("INSERT INTO totp_factors VALUES(?,?,?,1,2,0)").run(
        actor + "-factor",
        actor,
        envelope.seal(randomBytes(20), {
          purpose: "totp",
          ownerId: actor,
          recordId: actor + "-factor",
        }),
      );
      const now = Date.now();
      seedFictionalPasswordCredential(db, actor, now - 3000);
      db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
        actor + "-session",
        actor,
        token,
        now - 2000,
        now - 1000,
        now + 600000,
      );
      recordFictionalMfaSession(db, actor, actor + "-session");
      db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,'read')").run(
        actor,
        sourceId,
      );
    } finally {
      db.close();
    }
    lease = await acquireStartupDatabase(databaseFile);
    assert.equal(lease.status, "verified");
    const access = await lease.runArrMovieMonitoringLedger(
      actor,
      "access",
      { source: sourceId },
      token,
    );
    assert.equal(access.state, "access");
    const grant = await lease.runArrMovieMonitoringLedger(
      actor,
      "grant",
      {
        source: sourceId,
        activationId: access.activationId,
        revision: access.revision,
        expectedEpoch: access.writeEpoch,
      },
      token,
    );
    assert.equal(grant.state, "granted");
    const approval = parsePrivateArrApproval({
      version: 1,
      sources: [
        {
          draftId: sourceId,
          baseUrl: adapter.baseUrl,
          address,
          keySha256: createHash("sha256").update(apiKey).digest("hex"),
        },
      ],
    });

    const makeExecution = () =>
      createActiveMovieMonitoringExecution({
        store: lease,
        approval,
        openEnvelope: envelope.open,
        connect: createLocalVerifiedArrChannel(ca),
        monitorConnect: createLocalVerifiedMovieMonitoringChannel(ca),
        nativeQualified: () => true,
      });
    let exec = makeExecution(),
      batch = createActiveMovieMonitoringBatch(exec);
    const principal = {
      actor,
      scope: "native-movie-monitoring-group-proof",
      channel: "web",
    };
    const cap = {
      ...principal,
      sessionDigest: token,
      permission: {
        signal: globalThis.AbortSignal.timeout(240000),
        stillSignedIn: async () => true,
      },
    };
    const withCap = async (id, work) => (id === sourceId ? work(cap) : null);
    const before = [];
    for (const t of targets) {
      const rows = await api("movie?tmdbId=" + t.tmdbId);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].id, t.nativeMovieId);
      before.push(rows[0]);
    }
    const plan = {
      items: [1, 0, 2, 3].map((i, index) => ({
        source: sourceId,
        ...targets[i],
        monitored: index === 0 ? before[i].monitored : !before[i].monitored,
      })),
    };
    const review = await batch.prepare(principal, plan, withCap);
    assert.equal(review.state, "batch-review");
    assert.deepEqual(
      review.entries.map((e) => e.outcome),
      ["already-configured", "ready", "ready", "ready"],
    );
    assert.deepEqual(adapter.monitorWrites(), []);
    const query = { batchRef: review.batchRef, planDigest: review.planDigest };
    const child = movieMonitoringBatchChildId(review.batchRef, plan, 1);
    assert.deepEqual(
      await exec.execute(cap, { source: sourceId, proof: child }),
      { state: "not-submitted" },
    );
    const result = await batch.execute(principal, query, withCap);
    assert.equal(result.state, "batch-result");
    assert.deepEqual(
      result.entries.map((e) => e.outcome),
      [
        "already-configured",
        "change-observed",
        "outcome-unknown",
        "not-attempted",
      ],
    );
    assert.deepEqual(adapter.monitorWrites(), [
      { id: targets[0].nativeMovieId, monitored: !before[0].monitored },
      { id: targets[2].nativeMovieId, monitored: !before[2].monitored },
    ]);
    assert.deepEqual(await batch.execute(principal, query, withCap), {
      state: "not-submitted",
    });
    await lease.release();
    lease = await acquireStartupDatabase(databaseFile);
    assert.equal(lease.status, "verified");
    exec = makeExecution();
    batch = createActiveMovieMonitoringBatch(exec);
    assert.deepEqual(await batch.execute(principal, query, withCap), {
      state: "not-submitted",
    });
    const snapshot = await batch.readReceipts(
      principal,
      { batchRef: review.batchRef, plan },
      withCap,
    );
    assert.equal(snapshot.state, "batch-receipts");
    assert.deepEqual(
      snapshot.entries.map((e) => e.state),
      ["not-visible", "visible", "visible", "not-visible"],
    );
    assert.equal(snapshot.entries[1].receipt.state, "change-observed");
    assert.equal(snapshot.entries[2].receipt.state, "outcome-unknown");
    const observed = await exec.reconcileReceipt(cap, {
      source: sourceId,
      operationId: snapshot.entries[2].operationId,
    });
    assert.equal(observed.receipt.state, "change-observed");
    assert.equal(adapter.monitorWrites().length, 2);
    for (const [i, t] of targets.entries()) {
      const after = (await api("movie?tmdbId=" + t.tmdbId))[0],
        old = before[i];
      for (const field of [
        "id",
        "tmdbId",
        "qualityProfileId",
        "minimumAvailability",
        "path",
        "rootFolderPath",
        "tags",
        "hasFile",
      ])
        assert.deepEqual(after[field], old[field]);
      assert.equal(
        after.monitored,
        [0, 2].includes(i) ? !old.monitored : old.monitored,
      );
    }
    assert.deepEqual(adapter.posts(), []);
    assert.equal(
      (await api("command")).filter((c) => c.name === "MoviesSearch").length,
      1,
    );
    assert.equal((await api("queue?page=1&pageSize=10")).totalRecords, 0);
    assert.equal((await api("history?page=1&pageSize=10")).totalRecords, 0);
    process.stdout.write(
      "Pinned Radarr native monitoring group proof: real TLS exact PUT and SQLite child receipts; already configured, observed, lost native 200, untouched tail and GET-only recovery after reopening. No search or transfer.\n",
    );
  } finally {
    token.fill(0);
    await lease?.release();
    await adapter.close();
  }
}
