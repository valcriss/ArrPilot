import {
  seedFictionalPasswordCredential,
  recordFictionalMfaSession,
} from "../../../packages/database/test/fictional-mfa-session.mjs";
import { Buffer } from "node:buffer";
import process from "node:process";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:https";
import { DatabaseSync } from "node:sqlite";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope } from "@arrpilot/security";
import { enableDatabaseWal } from "../../../packages/database/src/wal-maintenance.mjs";
import { createActiveMovieAdditionBatch } from "../dist/application/active-movie-addition-batch.js";
import { createActiveMovieAdditionExecution } from "../dist/application/active-movie-addition-execution.js";
import { movieAdditionBatchChildId } from "../dist/application/radarr-movie-addition-batch-contract.js";
import { nativeMovieMonitoringPayload } from "../dist/application/radarr-movie-monitoring-contract.js";
import { parsePrivateArrApproval } from "../dist/infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import { createLocalVerifiedMovieAdditionChannel } from "../dist/network/local-verified-radarr-movie-addition-channel.js";
import {
  fictionalBatchMovies,
  metadataHost,
} from "./native-radarr-metadata-fixture.mjs";

const source = "arr-11111111-2222-4333-8444-555555555555";
const actor = "native-batch-owner";
const activationId = "11111111-2222-4333-8444-555555555555";
const address = "192.168.249.17";
const scope = "native-batch-proof";
const allowedRead = new Set([
  "system/status",
  "qualityprofile",
  "rootfolder",
  "tag",
]);

/**
 * TLS test adapter for the native binary on private isolated loopback.
 * No general-purpose proxy: only fixed GET paths for selected IDs, and
 * the three fictional movie POSTs. Drop exactly one response AFTER 201.
 */
export async function startNativeBatchAdapter({
  api,
  apiKey,
  key,
  cert,
  existing,
  bindAddress = address,
  monitoringTarget = null,
  monitoringTargets = [],
  monitoringUnknownId = null,
}) {
  const filmIds = fictionalBatchMovies.map((f) => f.tmdbId);
  const knownIds = [
    existing,
    ...filmIds,
    ...monitoringTargets.map((t) => t.tmdbId),
  ];
  const allowedMonitorIds = new Set([
    ...(monitoringTarget ? [monitoringTarget.nativeMovieId] : []),
    ...monitoringTargets.map((t) => t.nativeMovieId),
  ]);
  const posts = [];
  const monitorWrites = [];
  const observations = [];
  let server;
  async function handle(req, res) {
    const host = metadataHost + ":" + server.address().port;
    if (
      req.headers.host !== host ||
      req.headers["x-api-key"] !== apiKey ||
      !req.url?.startsWith("/compat/api/v3/")
    ) {
      observations.push("envelope-denied");
      res.writeHead(403).end();
      return;
    }
    const route = req.url.slice("/compat/api/v3/".length);
    if (
      req.method === "GET" &&
      (allowedRead.has(route) ||
        knownIds.some(
          (id) =>
            route === "movie?tmdbId=" + id ||
            route === "movie/lookup?term=tmdb:" + id ||
            route === "movie/lookup?term=tmdb%3A" + id,
        ))
    ) {
      observations.push("GET " + route);
      const result = await api(route);
      if (route.startsWith("movie/lookup?")) {
        const rows = Array.isArray(result) ? result : [];
        observations.push({
          count: rows.length,
          fields: rows.map((row) => ({
            tmdbId: row.tmdbId,
            id: row.id,
            year: row.year,
            imdbId: row.imdbId,
            runtime: row.runtime,
            title: typeof row.title,
            originalTitle: typeof row.originalTitle,
            genres: Array.isArray(row.genres)
              ? row.genres.length
              : typeof row.genres,
            alternateTitles: Array.isArray(row.alternateTitles)
              ? row.alternateTitles.length
              : typeof row.alternateTitles,
            excluded: row.isExcluded,
          })),
        });
      }
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify(result));
      return;
    }
    if (
      req.method === "PUT" &&
      route === "movie/editor" &&
      allowedMonitorIds.size > 0
    ) {
      const parts = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 256) {
          res.writeHead(413).end();
          return;
        }
        parts.push(chunk);
      }
      const payload = nativeMovieMonitoringPayload.safeParse(
        JSON.parse(Buffer.concat(parts).toString("utf8")),
      );
      if (
        !payload.success ||
        !allowedMonitorIds.has(payload.data.movieIds[0])
      ) {
        res.writeHead(403).end();
        return;
      }
      monitorWrites.push({
        id: payload.data.movieIds[0],
        monitored: payload.data.monitored,
      });
      const result = await api("movie/editor", "PUT", payload.data, 200);
      if (payload.data.movieIds[0] === monitoringUnknownId) {
        res.destroy();
        return;
      }
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify(result));
      return;
    }
    if (req.method !== "POST" || route !== "movie") {
      observations.push("route-denied");
      res.writeHead(404).end();
      return;
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 4096) {
        res.writeHead(413).end();
        return;
      }
      chunks.push(chunk);
    }
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!filmIds.includes(payload.tmdbId)) {
      res.writeHead(403).end();
      return;
    }
    posts.push(payload.tmdbId);
    const result = await api("movie", "POST", payload, 201);
    if (payload.tmdbId === filmIds[1]) {
      // The binary has accepted the write; only its response disappears.
      res.destroy();
      return;
    }
    res
      .writeHead(201, { "Content-Type": "application/json" })
      .end(JSON.stringify(result));
  }
  server = createServer({ key, cert, minVersion: "TLSv1.2" }, (req, res) => {
    void handle(req, res).catch(() => {
      observations.push("native-api-error");
      if (!res.headersSent && !res.destroyed) res.writeHead(502).end();
      else res.destroy();
    });
  });
  const ready = once(server, "listening");
  server.listen(0, bindAddress);
  await ready;
  return {
    baseUrl:
      "https://" + metadataHost + ":" + server.address().port + "/compat",
    port: server.address().port,
    posts: () => [...posts],
    monitorWrites: () => [...monitorWrites],
    observations: () => [...observations],
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export async function qualifyNativeRadarrBatch({
  api,
  apiKey,
  key,
  cert,
  ca,
  databaseFile,
  profileId,
  folderId,
  existing,
}) {
  const adapter = await startNativeBatchAdapter({
    api,
    apiKey,
    key,
    cert,
    existing,
  });
  const token = randomBytes(32);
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
        "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'radarr','Fixture',1)",
      ).run(source);
      db.prepare(
        "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
      ).run(
        source,
        adapter.baseUrl,
        envelope.seal(Buffer.from(apiKey), {
          purpose: "arr-api-key",
          ownerId: "arrpilot-instance",
          recordId: source,
        }),
        address,
        "7.0.3.10918",
        Date.now(),
        activationId,
      );
      db.prepare(
        "INSERT INTO user_accounts(id,email_normalized,is_active,role_key,created_at) VALUES(?,?,1,'administrator',CURRENT_TIMESTAMP)",
      ).run(actor, "fixture@example.invalid");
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
        source,
      );
    } finally {
      db.close();
    }
    lease = await acquireStartupDatabase(databaseFile);
    assert.equal(lease.status, "verified");
    const access = await lease.runArrMovieAdditionLedger(
      actor,
      "access",
      { source },
      token,
    );
    assert.equal(access.state, "access");
    const grant = await lease.runArrMovieAdditionLedger(
      actor,
      "grant",
      {
        source,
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
          draftId: source,
          baseUrl: adapter.baseUrl,
          address,
          keySha256: createHash("sha256").update(apiKey).digest("hex"),
        },
      ],
    });
    const createExecution = () =>
      createActiveMovieAdditionExecution({
        store: lease,
        approval,
        openEnvelope: envelope.open,
        connect: createLocalVerifiedArrChannel(ca),
        movieConnect: createLocalVerifiedMovieAdditionChannel(ca),
      });
    let exec = createExecution();
    let batch = createActiveMovieAdditionBatch(exec);
    const principal = { actor, scope, channel: "web" };
    const cap = {
      ...principal,
      sessionDigest: token,
      permission: {
        signal: globalThis.AbortSignal.timeout(240000),
        stillSignedIn: async () => true,
      },
    };
    const withCap = async (id, work) => (id === source ? work(cap) : null);
    const plan = {
      items: [
        { tmdbId: existing, mode: "unmonitored" },
        ...fictionalBatchMovies,
      ].map(({ tmdbId, mode }) => ({
        source,
        tmdbId,
        selection: {
          mode,
          profileId,
          folderId,
          tagIds: [],
          minimumAvailability: "released",
        },
      })),
    };
    const review = await batch.prepare(principal, plan, withCap);
    assert.equal(review.state, "batch-review");
    assert.equal(
      review.confirmable,
      true,
      JSON.stringify({
        outcomes: review.entries.map((r) => r.outcome),
        nativeReads: adapter.observations(),
      }),
    );
    assert.deepEqual(
      review.entries.map((r) => r.outcome),
      ["already-registered", "ready", "ready", "ready"],
    );
    assert.deepEqual(adapter.posts(), []);
    const query = { batchRef: review.batchRef, planDigest: review.planDigest };
    const child = movieAdditionBatchChildId(review.batchRef, plan, 1);
    assert.deepEqual(await exec.execute(cap, { source, proof: child }), {
      state: "not-submitted",
    });
    const result = await batch.execute(principal, query, withCap);
    assert.equal(result.state, "batch-result");
    assert.deepEqual(
      result.entries.map((r) => r.outcome),
      ["already-registered", "accepted", "outcome-unknown", "not-attempted"],
    );
    const [accepted, unknown, tail] = fictionalBatchMovies.map((f) => f.tmdbId);
    assert.deepEqual(adapter.posts(), [accepted, unknown]);
    assert.deepEqual(await batch.execute(principal, query, withCap), {
      state: "not-submitted",
    });
    const acceptedRows = await api("movie?tmdbId=" + accepted);
    const unknownRows = await api("movie?tmdbId=" + unknown);
    assert.equal(acceptedRows.length, 1);
    assert.equal(unknownRows.length, 1);
    assert.equal(acceptedRows[0].monitored, false);
    assert.equal(unknownRows[0].monitored, true);
    assert.equal(acceptedRows[0].qualityProfileId, profileId);
    assert.equal(unknownRows[0].qualityProfileId, profileId);
    assert.equal(acceptedRows[0].hasFile, false);
    assert.equal(unknownRows[0].hasFile, false);
    assert.deepEqual(await api("movie?tmdbId=" + tail), []);
    // Reopen the real SQLite lease and recreate both ephemeral services.
    await lease.release();
    lease = await acquireStartupDatabase(databaseFile);
    assert.equal(lease.status, "verified");
    exec = createExecution();
    batch = createActiveMovieAdditionBatch(exec);
    assert.deepEqual(await batch.execute(principal, query, withCap), {
      state: "not-submitted",
    });
    const snapshot = await batch.readReceipts(
      principal,
      { batchRef: review.batchRef, plan },
      withCap,
    );
    assert.equal(snapshot.state, "batch-receipts");
    assert.equal(snapshot.entries[1].receipt.state, "accepted");
    assert.equal(snapshot.entries[2].receipt.state, "outcome-unknown");
    assert.equal(snapshot.entries[0].state, "not-visible");
    assert.equal(snapshot.entries[3].state, "not-visible");
    assert.equal(snapshot.absence, "not-established");
    const receipt = await exec.reconcileReceipt(cap, {
      source,
      operationId: snapshot.entries[2].operationId,
    });
    assert.equal(receipt.receipt.state, "registration-observed");
    assert.equal(receipt.receipt.nativeMovieId, unknownRows[0].id);
    assert.deepEqual(adapter.posts(), [accepted, unknown]);
    assert.equal((await api("movie")).length, 6);
    assert.equal((await api("queue?page=1&pageSize=10")).totalRecords, 0);
    assert.equal((await api("history?page=1&pageSize=10")).totalRecords, 0);
    assert.equal(
      (await api("command")).filter((c) => c.name === "MoviesSearch").length,
      1,
    );
    process.stdout.write(
      "Pinned Radarr native group proof: real TLS channels and SQLite journal; duplicate, accepted film, lost native 201, untouched tail, durable recovery and no replay after restart.\n",
    );
  } finally {
    token.fill(0);
    await lease?.release();
    await adapter.close();
  }
}
