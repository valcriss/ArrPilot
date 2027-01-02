import {
  seedFictionalPasswordCredential,
  recordFictionalMfaSession,
} from "../../../packages/database/test/fictional-mfa-session.mjs";
import { Buffer } from "node:buffer";
import process from "node:process";
import assert from "node:assert/strict";
import { createHash, createSecretKey, randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { lookup } from "node:dns/promises";
import { createServer } from "node:https";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope } from "@arrpilot/security";
import { enableDatabaseWal } from "../../../packages/database/src/wal-maintenance.mjs";
import { createActiveSeriesAdditionBatch } from "../dist/application/active-series-addition-batch.js";
import { createActiveSeriesAdditionExecution } from "../dist/application/active-series-addition-execution.js";
import { seriesAdditionBatchChildId } from "../dist/application/sonarr-series-addition-batch-contract.js";
import { nativeSeriesAdditionPayload } from "../dist/application/sonarr-addition-contract.js";
import { parsePrivateArrApproval } from "../dist/infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import { createLocalVerifiedSeriesAdditionChannel } from "../dist/network/local-verified-sonarr-series-addition-channel.js";
import {
  additionBatchFictionalTvdbIds,
  metadataHost,
} from "./native-sonarr-metadata-fixture.mjs";

const source = "arr-11111111-2222-4333-8444-555555555555";
const actor = "native-sonarr-batch-owner";
const activationId = "11111111-2222-4333-8444-555555555555";
const address = "192.168.249.17";
const scope = "native-sonarr-batch-proof";
const allowedRead = new Set([
  "system/status",
  "qualityprofile",
  "rootfolder",
  "tag",
]);

/** No generic native relay: only the exact synthetic TVDB paths, pinned
 * fixture settings and unmonitored addition command. Runs in the already
 * loopback-only native namespace, never against a user's Sonarr. */
export async function startNativeSonarrBatchAdapter({
  api,
  apiKey,
  key,
  cert,
  existing,
  profileId,
  root,
  bindAddress = address,
}) {
  assert.ok([address, "127.0.0.1"].includes(bindAddress));
  const knownIds = [existing, ...additionBatchFictionalTvdbIds];
  const posts = [],
    observations = [];
  let server;
  async function handle(req, res) {
    if (
      req.headers.host !== metadataHost + ":" + server.address().port ||
      req.headers["x-api-key"] !== apiKey ||
      !req.url?.startsWith("/compat/api/v3/")
    ) {
      res.writeHead(403).end();
      return;
    }
    const route = req.url.slice("/compat/api/v3/".length);
    if (
      req.method === "GET" &&
      (allowedRead.has(route) ||
        knownIds.some(
          (id) =>
            route === "series?tvdbId=" + id ||
            route === "series/lookup?term=tvdb:" + id ||
            route === "series/lookup?term=tvdb%3A" + id,
        ))
    ) {
      observations.push("GET " + route);
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify(await api(route)));
      return;
    }
    if (req.method !== "POST" || route !== "series") {
      res.writeHead(404).end();
      return;
    }
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > 16384) {
        res.writeHead(413).end();
        return;
      }
      chunks.push(chunk);
    }
    let input;
    try {
      input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      res.writeHead(400).end();
      return;
    }
    const parsed = nativeSeriesAdditionPayload.safeParse(input);
    if (
      !parsed.success ||
      !additionBatchFictionalTvdbIds.includes(parsed.data.tvdbId) ||
      parsed.data.qualityProfileId !== profileId ||
      parsed.data.rootFolderPath !== root ||
      parsed.data.title !== "Fixture series " + parsed.data.tvdbId ||
      parsed.data.seriesType !== "standard" ||
      !parsed.data.seasonFolder ||
      parsed.data.tags.length !== 0 ||
      JSON.stringify(parsed.data.seasons.map((s) => s.seasonNumber)) !==
        "[0,1,2]"
    ) {
      res.writeHead(403).end();
      return;
    }
    posts.push(parsed.data.tvdbId);
    const result = await api("series", "POST", parsed.data, 201);
    // Lose exactly the second synthetic response AFTER native acceptance.
    if (parsed.data.tvdbId === additionBatchFictionalTvdbIds[1]) {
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
    observations: () => [...observations],
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export async function qualifyNativeSonarrBatch({
  api,
  apiKey,
  key,
  cert,
  ca,
  databaseFile,
  profileId,
  folderId,
  root,
  existing,
}) {
  // This guard is repeated here so the native proof cannot be reused in a
  // normal network namespace. The unit test calls only the fixture adapter.
  const links = (await readFile("/proc/net/dev", "utf8"))
    .split("\n")
    .slice(2)
    .map((line) => line.split(":")[0].trim())
    .filter(Boolean);
  assert.deepEqual(links, ["lo"]);
  assert.doesNotMatch(
    await readFile("/proc/net/route", "utf8"),
    /^\S+\s+00000000\s/m,
  );
  assert.ok(process.getuid() > 0);
  const metadataAddresses = await lookup(metadataHost, { all: true });
  assert.ok(
    metadataAddresses.length > 0 &&
      metadataAddresses.every((a) => a.address === "127.0.0.1"),
  );
  const adapter = await startNativeSonarrBatchAdapter({
    api,
    apiKey,
    key,
    cert,
    existing,
    profileId,
    root,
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
        "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'sonarr','Fixture',1)",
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
        "4.0.20.3014",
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
    const access = await lease.runArrSeriesAdditionLedger(
      actor,
      "access",
      { source },
      token,
    );
    assert.equal(access.state, "access");
    assert.equal(
      (
        await lease.runArrSeriesAdditionLedger(
          actor,
          "grant",
          {
            source,
            activationId: access.activationId,
            revision: access.revision,
            expectedEpoch: access.writeEpoch,
          },
          token,
        )
      ).state,
      "granted",
    );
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
      createActiveSeriesAdditionExecution({
        store: lease,
        approval,
        openEnvelope: envelope.open,
        connect: createLocalVerifiedArrChannel(ca),
        seriesConnect: createLocalVerifiedSeriesAdditionChannel(ca),
        nativeQualified: () => true,
      });
    let execution = createExecution(),
      batch = createActiveSeriesAdditionBatch(execution);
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
    const selection = {
      profileId,
      folderId,
      tagIds: [],
      seriesType: "standard",
      seasonFolder: true,
      mode: "unmonitored",
      seasonSelection: { kind: "none" },
      includeSpecials: false,
      futureSeasons: false,
    };
    const plan = {
      items: [existing, ...additionBatchFictionalTvdbIds].map((tvdbId) => ({
        source,
        tvdbId,
        selection,
      })),
    };
    const existingBefore = await api("series?tvdbId=" + existing);
    assert.equal(existingBefore.length, 1);
    for (const id of additionBatchFictionalTvdbIds)
      assert.deepEqual(await api("series?tvdbId=" + id), []);
    const review = await batch.prepare(principal, plan, withCap);
    assert.equal(
      review.state,
      "batch-review",
      JSON.stringify({ reads: adapter.observations() }),
    );
    assert.equal(
      review.confirmable,
      true,
      JSON.stringify({
        outcomes: review.entries.map((e) => e.outcome),
        reads: adapter.observations(),
      }),
    );
    assert.deepEqual(
      review.entries.map((e) => e.outcome),
      ["already-registered", "ready", "ready", "ready"],
    );
    assert.deepEqual(adapter.posts(), []);
    const q = { batchRef: review.batchRef, planDigest: review.planDigest };
    assert.deepEqual(
      await execution.execute(cap, {
        source,
        proof: seriesAdditionBatchChildId(review.batchRef, plan, 1),
      }),
      { state: "not-submitted" },
    );
    const result = await batch.execute(principal, q, withCap);
    assert.equal(result.state, "batch-result");
    assert.deepEqual(
      result.entries.map((e) => e.outcome),
      ["already-registered", "accepted", "outcome-unknown", "not-attempted"],
    );
    const [accepted, unknown, tail] = additionBatchFictionalTvdbIds;
    assert.deepEqual(adapter.posts(), [accepted, unknown]);
    assert.deepEqual(await batch.execute(principal, q, withCap), {
      state: "not-submitted",
    });
    const beforeCount = existingBefore[0];
    const existingAfter = await api("series?tvdbId=" + existing);
    assert.equal(existingAfter.length, 1);
    assert.equal(existingAfter[0].id, beforeCount.id);
    assert.equal(existingAfter[0].monitored, beforeCount.monitored);
    assert.equal(existingAfter[0].monitorNewItems, beforeCount.monitorNewItems);
    const flags = (row) =>
      row.seasons
        .map((s) => ({ seasonNumber: s.seasonNumber, monitored: s.monitored }))
        .sort((a, b) => a.seasonNumber - b.seasonNumber);
    assert.deepEqual(flags(existingAfter[0]), flags(beforeCount));
    const native = [];
    for (const id of [accepted, unknown]) {
      const rows = await api("series?tvdbId=" + id);
      assert.equal(rows.length, 1);
      const row = rows[0];
      native.push(row);
      assert.equal(row.monitored, false);
      assert.equal(row.monitorNewItems, "none");
      assert.equal(row.qualityProfileId, profileId);
      assert.ok(
        row.seasons.length === 3 &&
          row.seasons.every((s) => s.monitored === false),
      );
      const end = Date.now() + 30000;
      let complete = false;
      do {
        const episodes = await api("episode?seriesId=" + row.id);
        complete =
          episodes.length === 3 &&
          episodes.every(
            (e) =>
              e.seriesId === row.id &&
              e.monitored === false &&
              e.hasFile === false,
          );
        if (!complete) await delay(250);
      } while (!complete && Date.now() < end);
      assert.ok(
        complete,
        "Exact synthetic episodes remain unmonitored and fileless",
      );
    }
    assert.deepEqual(await api("series?tvdbId=" + tail), []);
    await lease.release();
    lease = await acquireStartupDatabase(databaseFile);
    assert.equal(lease.status, "verified");
    execution = createExecution();
    batch = createActiveSeriesAdditionBatch(execution);
    assert.deepEqual(await batch.execute(principal, q, withCap), {
      state: "not-submitted",
    });
    const snapshot = await batch.readReceipts(
      principal,
      { batchRef: review.batchRef, plan },
      withCap,
    );
    assert.equal(snapshot.state, "batch-receipts");
    assert.equal(snapshot.absence, "not-established");
    assert.equal(snapshot.entries[0].state, "not-visible");
    assert.equal(snapshot.entries[1].receipt.state, "accepted");
    assert.equal(snapshot.entries[2].receipt.state, "outcome-unknown");
    assert.equal(snapshot.entries[3].state, "not-visible");
    const reconciled = await execution.reconcileReceipt(cap, {
      source,
      operationId: snapshot.entries[2].operationId,
    });
    assert.equal(reconciled.receipt.state, "registration-observed");
    assert.equal(reconciled.receipt.nativeSeriesId, native[1].id);
    assert.deepEqual(adapter.posts(), [accepted, unknown]);
    // The untouched tail is only registered after a *new*, independent
    // singleton native OAuth review and explicit confirmation in this fixture.
    // This is not a replay of the prior group or its child proof.
    const grants = await lease.openProductionOAuthReadGrants({
      issuer: "https://arrpilot.example.com",
      grantKey: createSecretKey(randomBytes(32)),
      enableAdditionWrite: true,
    });
    try {
      const client = "https://chatgpt.com/oauth/client.json",
        otherClient = "arrpilot-manual-fixture123";
      const revision = await grants.additionConsentRevision(
        actor,
        source,
        "series-addition",
        token,
      );
      assert.ok(revision);
      const scope = "library:read media:search series:add";
      for (const [clientId, grantId] of [
        [client, "series-native"],
        [otherClient, "series-foreign"],
      ]) {
        assert.equal(
          await grants.activate({
            clientId,
            grantId,
            accountId: actor,
            sessionDigest: token,
            sources: [source],
            revisions: { [source]: access.revision },
            additionRevisions: { [source]: revision },
            scope,
          }),
          true,
        );
      }
      const signal = globalThis.AbortSignal.timeout(240000);
      const nativeCap = async (clientId, grantId) => {
        const authority = await grants.nativeAdditionAuthority(
          clientId,
          grantId,
          actor,
          source,
          "series-addition",
          Math.floor(Date.now() / 1000) + 240,
          signal,
        );
        assert.ok(authority);
        return {
          actor,
          scope,
          channel: "mcp",
          productionAuthority: authority,
          permission: {
            signal,
            stillSignedIn: async () => !!(await grants.read(clientId, grantId)),
          },
        };
      };
      const native = await nativeCap(client, "series-native"),
        foreignCap = await nativeCap(otherClient, "series-foreign");
      const exact = { source, tvdbId: tail, selection };
      const review = await execution.prepare(native, exact);
      assert.equal(
        review.state,
        "series-addition-review",
        JSON.stringify({ review, reads: adapter.observations() }),
      );
      assert.equal(review.settings.searchRequested, false);
      assert.deepEqual(adapter.posts(), [accepted, unknown]);
      const confirmation = { source, proof: review.proof };
      assert.deepEqual(await execution.execute(foreignCap, confirmation), {
        state: "not-submitted",
      });
      assert.deepEqual(await execution.execute(cap, confirmation), {
        state: "not-submitted",
      });
      const result = await execution.execute(native, confirmation);
      assert.equal(
        result.result.receipt.state,
        "accepted",
        JSON.stringify(result),
      );
      assert.deepEqual(adapter.posts(), [accepted, unknown, tail]);
      assert.deepEqual(await execution.execute(native, confirmation), {
        state: "not-submitted",
      });
      const observed = await api("series?tvdbId=" + tail);
      assert.equal(observed.length, 1);
      assert.equal(observed[0].monitored, false);
      assert.equal(observed[0].monitorNewItems, "none");
      assert.ok(observed[0].seasons.every((x) => x.monitored === false));
      const receiptQuery = { source, operationId: review.proof };
      assert.equal(
        (await execution.readReceipt(native, receiptQuery)).receipt.state,
        "accepted",
      );
      assert.deepEqual(await execution.readReceipt(foreignCap, receiptQuery), {
        state: "not-submitted",
      });
      assert.equal(
        await grants.revokeGrant(client, "series-native", actor),
        true,
      );
      assert.deepEqual(await execution.readReceipt(native, receiptQuery), {
        state: "not-submitted",
      });
      assert.equal(
        (await execution.readReceipt(cap, receiptQuery)).receipt.state,
        "accepted",
      );
      assert.deepEqual(adapter.posts(), [accepted, unknown, tail]);
      process.stdout.write(
        "Pinned Sonarr native singleton addition: exact OAuth grant, real TLS, cross-client/Web proof denial, unmonitored registration and revocation without replay.\n",
      );
    } finally {
      grants.close();
    }
    assert.equal((await api("queue?page=1&pageSize=10")).totalRecords, 0);
    assert.equal((await api("history?page=1&pageSize=10")).totalRecords, 0);
    assert.ok(
      !(await api("command")).some((c) =>
        /search/i.test(c.name ?? c.commandName ?? ""),
      ),
    );
    process.stdout.write(
      "Pinned Sonarr native group proof: real TLS channels and SQLite journal; duplicate, accepted series, lost native 201, untouched tail, durable recovery, no replay, no monitoring or search.\n",
    );
  } finally {
    token.fill(0);
    await lease?.release();
    await adapter.close();
  }
}
