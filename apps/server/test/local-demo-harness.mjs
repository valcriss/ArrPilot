import { readDemoFilmFollowup } from "../dist/application/demo-film-followup.js";
import { demoHistoryWindow } from "../dist/application/demo-episode-history.js";
import { createIsolatedReleasePages } from "../dist/application/isolated-arr-release-pages.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { createDemoReadAdmission } from "../dist/application/demo-read-admission.js";
import { createDemoSharedConsultation } from "../dist/application/demo-shared-consultation.js";
import { createDemoFilmReceipts } from "../dist/application/demo-film-receipts.js";
import { createDemoEpisodeBatchReceipts } from "../dist/application/demo-episode-batch-receipts.js";
import { reviewDemoEpisodeBatch } from "../dist/application/demo-episode-release-batch.js";
import { performance } from "node:perf_hooks";
import {
  classifyDemoEpisodeReviewQueue,
  createDemoEpisodeReleasePages,
  observeDemoEpisodeReleaseFile,
  projectDemoEpisodeReleaseSnapshot,
} from "../dist/application/demo-episode-release-pages.js";
import { runLocalMcpConnectionProbe } from "./local-mcp-connection-probe.mjs";
import { openLocalOAuthGrantsFixture } from "./local-oauth-grants-storage.mjs";
import { createLocalFixtureConsentRequests } from "../dist/application/local-mcp-oauth-consent-requests.js";
import { createLocalFixtureOAuthGrants } from "../dist/application/local-mcp-oauth-grants.js";
import { createDemoMonitoringSimulationJournal } from "../dist/application/demo-monitoring-simulation-journal.js";
import { createSqliteDemoMonitoringSimulationStore } from "../dist/infrastructure/demo-monitoring-simulation-sqlite.js";
import { demoMonitoringHistoryFixture } from "../dist/application/demo-monitoring-history-fixture.js";
import { Buffer } from "node:buffer";
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { once } from "node:events";
import { readFile, readdir } from "node:fs/promises";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { URL } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  projectDemoCalendar,
  annotateDemoCalendarChanges,
  recordDemoHealthChange,
  summarizeDemoMissingFilms,
  summarizeDemoMissingEpisodes,
  projectDemoEpisodeCandidateScope,
} from "@arrpilot/core";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope, hashPassword } from "@arrpilot/security";
import { initializeOfflineAdministrator } from "../dist/infrastructure/offline-bootstrap.js";
import { createPrivateWebLogin } from "../dist/application/private-web-login.js";
import { resolveWebSession } from "../dist/application/resolve-web-session.js";
import { createSqliteDemoCalendarFeedStore } from "../dist/infrastructure/demo-calendar-feed-sqlite.js";
import { createDemoPrivateCalendarFeeds } from "../dist/application/demo-private-calendar-feed.js";
import { createDemoDigestPreferences } from "../dist/application/demo-digest-preferences.js";
import { createSqliteDemoDigestOccurrenceStore } from "../dist/infrastructure/demo-digest-occurrence-sqlite.js";
import { createSqliteDemoObservationFlagStore } from "../dist/infrastructure/demo-observation-flags-sqlite.js";
import { createSqliteDemoComparisonHistoryStore } from "../dist/infrastructure/demo-comparison-history-sqlite.js";
import { createDemoComparisonHistory } from "../dist/application/demo-comparison-history.js";
import { createDemoObservationReadState } from "../dist/application/demo-observation-read-state.js";
import { createDemoReleasePages } from "../dist/application/demo-release-pages.js";
import { createDemoLibraryAccess } from "../dist/application/demo-library-access.js";
import { projectDemoMovieRegistration } from "../dist/application/demo-movie-registration.js";
import { createDemoSeriesSettings } from "../dist/application/demo-series-settings.js";
import { createDemoMoviePreview } from "../dist/application/demo-movie-preview.js";
import { createDemoSeriesMcpHandler } from "../dist/http/demo-series-mcp.js";
import { createLocalWebLoginRoutes } from "../dist/http/local-web-login-routes.js";
import { fixture } from "./bootstrap-fixture.mjs";
import { startLocalArrStatusFixture } from "./arr-tls-fixture.mjs";
import {
  readDemoFixtureQueue,
  readDemoFixtureFilmHistory,
  readDemoFixtureEpisodeHistory,
  readDemoFixtureEpisodeFollowup,
  readDemoFixtureSnapshot,
} from "./arr-http-fixtures.mjs";

import { startDualArrHttpFixture } from "./dual-arr-http-fixture.mjs";
import { createLocalDualArrLibrary } from "../dist/application/local-dual-arr-library.js";
import { createLocalDualArrReaders } from "../dist/infrastructure/local-dual-arr-readers.js";

import {
  createBoundLocalArrFixturePreview,
  createLocalArrDraftPreview,
} from "../dist/infrastructure/local-arr-draft-preview.js";
import { startArrHttpsDraftFixture } from "./arr-https-draft-fixture.mjs";

import { createIsolatedArrPublicationGroup } from "../dist/application/isolated-arr-publication-group.js";
import { createFixtureAdditionBatchPreview } from "../dist/application/fixture-addition-batch.js";
import { createFixtureAdditionPreview } from "../dist/application/fixture-addition-preview.js";
import { createFixtureDestinationPreview } from "../dist/application/fixture-destination-preview.js";
import { createIsolatedArrPublication } from "../dist/application/isolated-arr-publication.js";
import { openIsolatedArrPublicationStore } from "./isolated-arr-publication-store.mjs";

function createFixturePublicationDatabase(cleanup, ids) {
  const directory = mkdtempSync(join(tmpdir(), "arrpilot-publication-"));
  const file = join(directory, "fixture.db");
  const scope = createHash("sha256").update(JSON.stringify(ids)).digest("hex");
  let database;
  let store;
  cleanup.push(() => {
    database?.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const reopen = () => {
    store = undefined;
    database?.close();
    database = undefined;
    database = new DatabaseSync(file);
    store = openIsolatedArrPublicationStore(database, scope);
  };
  reopen();
  return {
    reopen,
    store: {
      read() {
        if (!store) throw new Error("Fixture publication unavailable");
        return store.read();
      },
      replace(expected, next) {
        if (!store) throw new Error("Fixture publication unavailable");
        return store.replace(expected, next);
      },
    },
  };
}

const seed = Buffer.from("12345678901234567890", "ascii"); // RFC 4226 public test vector only

function fixtureCode() {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac("sha1", seed).update(counter).digest();
  return String(
    (digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1_000_000,
  ).padStart(6, "0");
}

const output = new URL("../../web/dist/", import.meta.url);

function openMonitoringSimulationFixture(cleanup) {
  const directory = mkdtempSync(join(tmpdir(), "arrpilot-monitoring-journal-"));
  const file = join(directory, "fixture.sqlite");
  let database;
  let active;
  function reopen() {
    active = undefined;
    database?.close();
    database = undefined;
    database = new DatabaseSync(file);
    active = createSqliteDemoMonitoringSimulationStore(database);
  }
  cleanup.push(() => {
    try {
      database?.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
  reopen();
  return {
    reopen,
    store: {
      read: (owner) => active?.read(owner) ?? null,
      append: (owner, events) => active?.append(owner, events) ?? false,
      recordOnce: (owner, retry, events) =>
        active?.recordOnce(owner, retry, events) ?? null,
    },
  };
}

async function assetsForFixture(calendar, oauth, dualArr, monitoringJournal) {
  const index = await readFile(new URL("index.html", output), "utf8");
  if (!index.includes('<div id="root"></div>'))
    throw new Error("Missing demo root");
  const names = await readdir(new URL("assets/", output));
  const assets = new Map();
  for (const name of names) {
    if (!/^[\w-]+\.(?:js|css)$/.test(name)) continue;
    assets.set("/assets/" + name, {
      body: await readFile(new URL("assets/" + name, output)),
      contentType: name.endsWith(".js")
        ? "text/javascript; charset=utf-8"
        : "text/css; charset=utf-8",
    });
  }
  return {
    html: index.replace(
      '<div id="root"></div>',
      '<div id="root" data-sonarr-fixture data-radarr-fixture data-library-fixture data-health-fixture data-missing-films-fixture data-missing-episodes-fixture data-instance-draft-fixture' +
        (calendar ? " data-calendar-fixture" : "") +
        (oauth ? " data-oauth-grants-fixture" : "") +
        (monitoringJournal ? " data-monitoring-simulation-fixture" : "") +
        (dualArr
          ? " data-arr-source-diagnostics-fixture data-isolated-release-comparison-fixture"
          : "") +
        "></div>",
    ),
    assets,
  };
}

function openCalendarStorageFixture(cleanup) {
  // Always generated per invocation: no caller-supplied path, no reuse of
  // the separate fixture account database or of an installation database.
  const directory = mkdtempSync(join(tmpdir(), "arrpilot-calendar-profile-"));
  const file = join(directory, "feeds.sqlite");
  let database;
  let activeStore;
  let activeReceipts;
  let activeFlags;
  let activeHistory;
  let historyPaused = false;
  function close() {
    activeStore = undefined;
    activeReceipts = undefined;
    activeFlags = undefined;
    activeHistory = undefined;
    database?.close();
    database = undefined;
  }
  cleanup.push(() => {
    try {
      close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
  function reopen() {
    close();
    database = new DatabaseSync(file);
    activeStore = createSqliteDemoCalendarFeedStore(database);
    activeReceipts = createSqliteDemoDigestOccurrenceStore(database);
    activeFlags = createSqliteDemoObservationFlagStore(database);
    activeHistory = createSqliteDemoComparisonHistoryStore(database);
  }
  reopen();
  return {
    reopen,
    pauseHistory(paused) {
      historyPaused = paused;
    },
    history: {
      record(entry) {
        return !historyPaused && (activeHistory?.record(entry) ?? false);
      },
      read() {
        return historyPaused ? null : (activeHistory?.read() ?? null);
      },
    },
    flags: {
      load(owner) {
        return activeFlags === undefined ? null : activeFlags.load(owner);
      },
      mark(owner, generation, ids) {
        return activeFlags?.mark(owner, generation, ids) ?? false;
      },
    },
    receipts: {
      claim(owner, at) {
        return activeReceipts?.claim(owner, at) ?? "unavailable";
      },
    },
    store: {
      transact(raw, operation) {
        if (activeStore === undefined)
          throw new Error("Fixture calendar unavailable");
        return activeStore.transact(raw, operation);
      },
    },
  };
}

async function serveFixture({
  includeObserver,
  calendar,
  calendarStorage,
  monitoringJournal,
  oauth,
  oauthStorage,
  compareCopies,
  expiredCandidates,
  episodeCandidates,
  dualArr,
  draftPreview,
  draftPublication,
  draftHttpsPublication,
  dualHttpsPublication,
}) {
  const cleanup = [];
  let oauthPersistence;
  let release;
  let login;
  const handlers = new Map();
  let routes;
  let origin;
  const token = randomBytes(32).toString("base64url");
  const limitedToken = randomBytes(32).toString("base64url");
  const expected = Buffer.from("Bearer " + token);
  const expectedLimited = Buffer.from("Bearer " + limitedToken);
  const observer = {
    id: "fixture-observer",
    email: "fixture.observer@example.invalid",
    password: randomBytes(20).toString("base64url"),
  };
  const server = createServer((request, response) => {
    if (request.url === "/mcp") {
      void serveMcp(request, response);
      return;
    }
    void routes(request, response);
  });
  const mcpDisconnect = new AsyncLocalStorage();
  async function serveMcp(request, response) {
    const reply = (code) => {
      if (!response.destroyed && !response.headersSent)
        response
          .writeHead(code, { "Cache-Control": "no-store", Connection: "close" })
          .end();
    };
    try {
      const sock = request.socket;
      const auth = Buffer.from(request.headers.authorization ?? "");
      const allowedKeys = [
        "accept",
        "content-type",
        "mcp-protocol-version",
        "mcp-session-id",
      ];
      const headers = new globalThis.Headers();
      let host;
      let browserOrigin;
      let sawAuth = false;
      for (let i = 0; i < request.rawHeaders.length; i += 2) {
        const name = request.rawHeaders[i].toLowerCase();
        const value = request.rawHeaders[i + 1];
        if (name === "authorization") {
          if (sawAuth) return reply(400);
          sawAuth = true;
        } else if (name === "host") {
          if (host !== undefined) return reply(400);
          host = value;
        } else if (name === "origin") {
          if (browserOrigin !== undefined) return reply(400);
          browserOrigin = value;
        } else if (allowedKeys.includes(name)) {
          if (headers.has(name)) return reply(400);
          headers.set(name, value);
        } else if (
          name === "forwarded" ||
          name === "via" ||
          name === "x-real-ip" ||
          name.startsWith("x-forwarded-")
        ) {
          return reply(403);
        }
      }
      if (
        request.method !== "POST" ||
        sock.localAddress !== "127.0.0.1" ||
        sock.remoteAddress !== "127.0.0.1" ||
        host !== new URL(origin).host ||
        (browserOrigin !== undefined && browserOrigin !== origin)
      )
        return reply(403);
      if (auth.length !== expected.length) return reply(401);
      const adminMatch = timingSafeEqual(auth, expected);
      const observerMatch = timingSafeEqual(auth, expectedLimited);
      const mcp = handlers.get(
        adminMatch ? "administrator" : observerMatch ? "observer" : "",
      );
      if (mcp === undefined) return reply(401);
      const declared = request.headers["content-length"];
      if (
        !declared ||
        !/^[1-9][0-9]{0,3}$/.test(declared) ||
        Number(declared) > 8192
      )
        return reply(413);
      const parts = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > Number(declared)) return reply(413);
        parts.push(chunk);
      }
      if (size !== Number(declared)) return reply(400);
      const stop = new globalThis.AbortController();
      const abort = () => stop.abort();
      if (response.destroyed) return;
      response.once("close", abort);
      try {
        const result = await mcpDisconnect.run(stop.signal, () =>
          mcp.fetch(
            new globalThis.Request(origin + "/mcp", {
              method: "POST",
              headers,
              body: Buffer.concat(parts, size),
              signal: stop.signal,
            }),
          ),
        );
        if (response.destroyed) return;
        response.writeHead(result.status, {
          ...Object.fromEntries(result.headers),
          "Cache-Control": "no-store",
          Connection: "close",
        });
        if (result.body === null) response.end();
        else await pipeline(Readable.fromWeb(result.body), response);
      } finally {
        response.off("close", abort);
      }
    } catch {
      reply(503);
    }
  }

  try {
    const page = await assetsForFixture(
      calendar,
      oauth,
      dualArr,
      monitoringJournal,
    );
    if (oauthStorage)
      oauthPersistence = openLocalOAuthGrantsFixture((dispose) =>
        cleanup.push(dispose),
      );
    const statusFixture = await startLocalArrStatusFixture();
    cleanup.push(statusFixture.close);
    let snapshot = await readDemoFixtureSnapshot({
      compareCopies,
      episodeCandidates,
      calendarMilestones: calendar,
    });
    let previousCalendarSnapshot;
    let calendarGeneration = 0;
    const calendarPersistence = calendarStorage
      ? openCalendarStorageFixture(cleanup)
      : undefined;
    const comparisonHistory = createDemoComparisonHistory(
      calendarPersistence?.history,
    );
    const observerHistorySince = new Map();
    let observerAccessRevision = 0;
    let episodeSnapshotRevision = 0;
    let demoSnapshotRevision = 0;
    let calendarShifted = false;
    let filesAppeared = false;
    let healthScenario;
    const { sources } = snapshot;
    for (const id of ["sonarr-main", "radarr-main"])
      if (
        !sources.some(
          (source) => source.id === id && source.status === "available",
        )
      )
        throw new Error("Missing required demo library");
    const { file, input, withDb } = await fixture({
      after: (dispose) => cleanup.push(dispose),
    });
    const admin = await initializeOfflineAdministrator(file, input);
    if (admin.kind !== "created")
      throw new Error("Cannot seed demo administrator");
    const vault = createSecretEnvelope(
      "fixture-key",
      new Map([["fixture-key", randomBytes(32)]]),
    );
    const enrolled = Date.now() - 90_000;
    const observerHash = await hashPassword(observer.password);
    withDb((db) => {
      db.prepare(
        "INSERT INTO user_accounts (id,email_normalized,is_active,role_key,created_at) VALUES (?,?,1,'observer',?)",
      ).run(observer.id, observer.email, new Date(enrolled).toISOString());
      db.prepare(
        "INSERT INTO account_password_credentials (user_id,password_hash,updated_at_ms) VALUES (?,?,?)",
      ).run(observer.id, observerHash, enrolled);
      const insert = db.prepare(
        "INSERT INTO totp_factors (id,user_id,secret_envelope,created_at_ms,confirmed_at_ms,last_accepted_step) VALUES (?,?,?,?,?,?)",
      );
      for (const [userId, recordId] of [
        [admin.id, "fixture-demo-factor"],
        [observer.id, "fixture-observer-factor"],
      ]) {
        const secret = vault.seal(seed, {
          purpose: "totp",
          ownerId: userId,
          recordId,
        });
        insert.run(
          recordId,
          userId,
          secret,
          enrolled,
          enrolled,
          Math.floor(enrolled / 30_000),
        );
      }
    });
    withDb((db) => {
      db.exec("BEGIN IMMEDIATE");
      try {
        const insertSource = db.prepare(
          "INSERT INTO arr_instances (id,kind,name,is_enabled) VALUES (?,?,?,1)",
        );
        const insertGrant = db.prepare(
          "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES (?,?,'read')",
        );
        for (const { id, kind } of sources) {
          insertSource.run(id, kind, id);
          insertGrant.run(admin.id, id);
        }
        insertGrant.run(observer.id, "sonarr-east");
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    });
    const lease = await acquireStartupDatabase(file);
    if (lease.status !== "verified")
      throw new Error("Demo database unavailable");
    // The startup lease permits one DB operation at a time. Queue only short
    // fixture permission/session reads, never a held consultation.
    let fixtureReadTail = Promise.resolve();
    let fixtureReads = 0;
    function serializeFixtureRead(read) {
      if (fixtureReads >= 32) return Promise.resolve(null);
      fixtureReads++;
      const pending = fixtureReadTail.then(read);
      fixtureReadTail = pending
        .finally(() => {
          fixtureReads--;
        })
        .catch(() => null);
      return pending;
    }
    const readFixtureScope = (userId) =>
      serializeFixtureRead(() => lease.readArrReadScope(userId));
    release = lease.release;
    const dualFixture =
      dualArr || (draftPreview && !draftHttpsPublication)
        ? await startDualArrHttpFixture({
            populated: true,
            expandedReleases: dualArr,
          })
        : undefined;
    if (dualFixture) cleanup.push(dualFixture.close);
    const httpsFixture = draftHttpsPublication
      ? await startArrHttpsDraftFixture()
      : undefined;
    if (httpsFixture) cleanup.push(httpsFixture.close);
    const draftFixture = draftPreview && dualFixture?.sonarr.config;
    const draftSettings = httpsFixture
      ? { baseUrl: httpsFixture.baseUrl, apiKey: httpsFixture.apiKey }
      : draftFixture
        ? {
            baseUrl:
              "http://127.0.0.1:" + draftFixture.port + draftFixture.basePath,
            apiKey: draftFixture.key,
          }
        : undefined;
    const previewDraft = draftSettings
      ? await lease.createArrDraft(
          admin.id,
          { kind: "sonarr", name: "Sonarr de test isolé", ...draftSettings },
          vault,
        )
      : undefined;
    if (draftPreview && !previewDraft)
      throw new Error("Cannot seed isolated fixture draft");
    const sharedPreviewBinding = previewDraft && {
      kind: "sonarr",
      sourceId: "sonarr-draft-fixture",
      draftId: previewDraft.id,
      readBinding: (actor, id, url, keyDigest) =>
        lease.readPrivateArrDraftBinding(actor, id, url, keyDigest, vault.open),
    };
    const localPreview =
      sharedPreviewBinding &&
      (httpsFixture
        ? createBoundLocalArrFixturePreview({
            ...sharedPreviewBinding,
            ...httpsFixture.bind(previewDraft.id),
          })
        : draftFixture
          ? createLocalArrDraftPreview({
              ...sharedPreviewBinding,
              connection: draftFixture,
              pinnedVersion: draftFixture.pinnedVersion,
            })
          : undefined);
    const activeBuiltin = (db, id, role) =>
      db
        .prepare(
          `SELECT 1 FROM user_accounts AS account
        JOIN roles AS role ON role.key = account.role_key
        WHERE account.id = ? AND account.is_active = 1 AND role.is_builtin = 1 AND role.key = ?`,
        )
        .get(id, role) !== undefined;
    const fixtureEpochs = new Map();
    function createPublicationMember(draftId, kind, preview, fixture) {
      const sourceId = kind + "-draft-fixture";
      const database = createFixturePublicationDatabase(cleanup, [
        kind,
        sourceId,
        draftId,
        admin.id,
        observer.id,
      ]);
      fixtureEpochs.set(draftId, 0);
      const exactFixture = fixture?.bind(draftId);
      const generation = () =>
        [
          database.store.read().generation,
          fixtureEpochs.get(draftId),
          fixture?.revision() ?? 0,
        ].join(":");
      const publication = createIsolatedArrPublication({
        owner: admin.id,
        viewer: observer.id,
        sourceId,
        kind,
        store: database.store,
        canAdminister: async (actor) =>
          withDb((db) => activeBuiltin(db, actor, "administrator")),
        canObserve: async (actor) =>
          withDb((db) => activeBuiltin(db, actor, "observer")),
        readBinding: () => preview.publication.readBinding(admin.id),
        readValidatedBinding: () =>
          preview.publication.readValidatedBinding(admin.id),
        readFixture: preview.publication.readFixture,
        readFixtureReferences: exactFixture?.readReferences,
        readFixtureRegistration: exactFixture?.readRegistration,
      });
      const readReferences = async (subject) => {
        try {
          const before = generation();
          const report = await publication.readReferences(subject);
          return before === generation() ? report : null;
        } catch {
          return null;
        }
      };
      const previewDestination = createFixtureDestinationPreview(
        (subject, source) =>
          source === sourceId ? readReferences(subject) : Promise.resolve(null),
      );
      const previewAddition = createFixtureAdditionPreview(
        async (subject, source) => {
          if (source !== sourceId) return null;
          const before = generation();
          const report = await publication.readAdditionEvidence(subject);
          return before === generation() ? report : null;
        },
      );
      return {
        draftId,
        sourceId,
        kind,
        database,
        publication,
        generation,
        ...(exactFixture && dualHttpsPublication
          ? {
              readReferences,
              previewAddition: (subject, choice) =>
                choice.kind === kind
                  ? previewAddition(subject, choice)
                  : Promise.resolve(null),
              previewDestination: (subject, choice) =>
                choice.kind === kind
                  ? previewDestination(subject, choice)
                  : Promise.resolve(null),
            }
          : {}),
        validate: (actor) => preview.validate(actor, draftId),
        read: (actor) => preview.read(actor, draftId),
      };
    }
    const sonarrMember =
      draftPublication && localPreview && previewDraft
        ? createPublicationMember(
            previewDraft.id,
            "sonarr",
            localPreview,
            httpsFixture,
          )
        : undefined;
    const radarrFixture = dualHttpsPublication
      ? await startArrHttpsDraftFixture("radarr")
      : undefined;
    if (radarrFixture) cleanup.push(radarrFixture.close);
    let radarrMember;
    if (radarrFixture) {
      const radarrDraft = await lease.createArrDraft(
        admin.id,
        {
          kind: "radarr",
          name: "Radarr de test isolé",
          baseUrl: radarrFixture.baseUrl,
          apiKey: radarrFixture.apiKey,
        },
        vault,
      );
      if (!radarrDraft || !sonarrMember)
        throw new Error("Cannot seed dual fixture draft");
      const radarrPreview = createBoundLocalArrFixturePreview({
        kind: "radarr",
        sourceId: "radarr-draft-fixture",
        draftId: radarrDraft.id,
        readBinding: (actor, id, url, keyDigest) =>
          lease.readPrivateArrDraftBinding(
            actor,
            id,
            url,
            keyDigest,
            vault.open,
          ),
        ...radarrFixture.bind(radarrDraft.id),
      });
      radarrMember = createPublicationMember(
        radarrDraft.id,
        "radarr",
        radarrPreview,
        radarrFixture,
      );
    }
    const members = [sonarrMember, radarrMember].filter(Boolean);
    const previewFixtureAdditionBatch = dualHttpsPublication
      ? createFixtureAdditionBatchPreview(
          async (subject, choice) => {
            const member = members.find(
              ({ sourceId, kind }) =>
                sourceId === choice.source && kind === choice.kind,
            );
            if (!member?.previewAddition) return null;
            const before = member.generation();
            const report = await member.previewAddition(subject, choice);
            return report && before === member.generation()
              ? () => (before === member.generation() ? report : null)
              : null;
          },
          async (subject, choice) => {
            const member = members.find(
              ({ sourceId, kind }) =>
                sourceId === choice.source && kind === choice.kind,
            );
            return member
              ? member.publication.canReadAdditionEvidence(subject)
              : false;
          },
        )
      : undefined;

    const group = members.length
      ? createIsolatedArrPublicationGroup(members)
      : undefined;
    const publicationDb = sonarrMember?.database;
    const fixturePublication = sonarrMember?.publication;
    async function updateFixtureDraft(userId, input, edit) {
      if (!fixtureEpochs.has(input.draftId)) return edit(userId, input);
      const bump = () =>
        fixtureEpochs.set(input.draftId, fixtureEpochs.get(input.draftId) + 1);
      bump();
      try {
        return await edit(userId, input);
      } finally {
        bump();
      }
    }
    const dualReaders =
      dualArr && dualFixture
        ? createLocalDualArrReaders({
            sonarr: { ...dualFixture.sonarr.config, id: "sonarr-main" },
            radarr: { ...dualFixture.radarr.config, id: "radarr-main" },
          })
        : undefined;
    const readDual =
      dualReaders &&
      createLocalDualArrLibrary({
        ...dualReaders,
        asOf: "2026-12-10",
        getScope: async (userId) => {
          const ids = await readFixtureScope(userId);
          return ids === null ? null : new Set(ids);
        },
      });
    const access = createDemoLibraryAccess({
      monitoringAsOf: "2026-12-09",
      monitoringHistory: demoMonitoringHistoryFixture,
      getScope: async (userId) => {
        const ids = await readFixtureScope(userId);
        return ids === null ? null : new Set(ids);
      },
      readSources: (scope) =>
        snapshot.sources.filter(({ id }) => scope.has(id)),
      readEvidence: (scope) =>
        snapshot.copies.filter(({ source }) => scope.has(source)),
      readQueues: (scope) =>
        new Map([...snapshot.queues].filter(([source]) => scope.has(source))),
      readCollections: (scope) =>
        new Map(
          [...snapshot.collections].filter(([source]) => scope.has(source)),
        ),
    });
    const journalFixture = monitoringJournal
      ? openMonitoringSimulationFixture(cleanup)
      : undefined;
    const monitoringSimulations = journalFixture
      ? createDemoMonitoringSimulationJournal({
          observationFor: access.observationFor,
          store: journalFixture.store,
        })
      : undefined;
    const readBaseLibrary = readDual
      ? async (userId) => (await readDual(userId))?.library ?? null
      : access.libraryFor;
    const readLibrary = group
      ? async (userId) => {
          const base = await readBaseLibrary(userId);
          if (base === null) return null;
          const projectPublished = await group.read(userId);
          const scope = await readFixtureScope(userId);
          if (scope === null) return null;
          const permitted = withDb((db) =>
            activeBuiltin(
              db,
              userId,
              userId === admin.id ? "administrator" : "observer",
            ),
          );
          return {
            sources: [
              ...base.sources.filter(({ id }) => scope.includes(id)),
              ...(permitted ? projectPublished().sources : []),
            ],
          };
        }
      : readBaseLibrary;
    const readCatalogue = async (userId, kind) =>
      (await readLibrary(userId))?.sources.find(
        (source) => source.kind === kind && source.status === "available",
      )?.library ?? null;
    const readSeries = readDual
      ? (userId) => readCatalogue(userId, "sonarr")
      : access.seriesFor;
    const readMovies = readDual
      ? (userId) => readCatalogue(userId, "radarr")
      : access.moviesFor;
    async function readMovieRegistration(userId, movieId, source) {
      const scope = await readFixtureScope(userId);
      if (scope === null || !scope.includes(source)) return null;
      const current = snapshot;
      const library = current.sources.find(
        (row) => row.id === source && row.kind === "radarr",
      );
      return library === undefined
        ? null
        : projectDemoMovieRegistration(movieId, library, current.copies);
    }
    async function readMovieTags(userId, source) {
      const scope = await readFixtureScope(userId);
      if (scope === null || !scope.includes(source)) return null;
      const row = snapshot.sources.find(
        ({ id, kind }) => id === source && kind === "radarr",
      );
      if (row === undefined) return null;
      const options =
        row.status === "unavailable"
          ? null
          : source === "radarr-main"
            ? [
                { id: 81, label: "Découverte" },
                { id: 82, label: "À revoir" },
              ]
            : [];
      return { source, options };
    }
    const healthHistory = new Map();
    function recordHealth(observation) {
      for (const row of observation.sources) {
        healthHistory.set(
          row.id,
          recordDemoHealthChange(
            healthHistory.get(row.id) ?? [],
            row.status,
            observation.checkedAt,
          ),
        );
      }
    }
    recordHealth(snapshot);
    // Explicit demo policy, independent of any upstream profile or file data.
    const filmTargets = new Map([
      ["radarr-main:31", 2160],
      ["radarr-west:71", 2160],
      ["radarr-main:38", 2160],
      ["radarr-west:78", 2160],
    ]);
    function genresFrom(copies) {
      const byCopy = new Map(
        copies.map(({ source, media, genres }) => [
          source + ":" + media.id,
          genres,
        ]),
      );
      return (source, id) => byCopy.get(source + ":" + id);
    }
    function compareCalendar(currentSnapshot, previousSnapshot, scope) {
      const project = (observed) =>
        projectDemoCalendar(
          { sources: observed.sources.filter(({ id }) => scope.has(id)) },
          observed.copies.filter(({ source }) => scope.has(source)),
          "2026-12-09",
        );
      const current = project(currentSnapshot);
      if (previousSnapshot === undefined) return current;
      const previous = project(previousSnapshot);
      const comparable = new Set(
        previous.sources
          .filter(({ status }) => status === "available")
          .map(({ id }) => id),
      );
      const comparisonSources = current.sources
        .filter(
          ({ id, status }) => status === "available" && comparable.has(id),
        )
        .map(({ id }) => id);
      return {
        ...annotateDemoCalendarChanges(previous, current),
        ...(comparisonSources.length === 0 ? {} : { comparisonSources }),
      };
    }
    async function readCalendarPair(userId) {
      const grant = await readFixtureScope(userId);
      if (grant === null) return null;
      return {
        generation: calendarGeneration,
        calendar: compareCalendar(
          snapshot,
          previousCalendarSnapshot,
          new Set(grant),
        ),
      };
    }
    async function readCalendar(userId) {
      return (await readCalendarPair(userId))?.calendar ?? null;
    }
    async function readComparisonHistory(userId) {
      const revision = observerAccessRevision;
      const grant = await readFixtureScope(userId);
      if (grant === null) return null;
      if (userId === observer.id && revision !== observerAccessRevision)
        return null;
      if (grant.length === 0) return [];
      return (
        comparisonHistory.read(
          new Set(grant),
          userId === observer.id ? observerHistorySince : new Map(),
        ) ?? "unavailable"
      );
    }

    async function readMissingFilms(userId) {
      if (readDual) return (await readDual(userId))?.missingFilms ?? null;
      const observation = await access.observationFor(userId);
      if (observation === null) return null;
      const films = observation.copies.filter(({ kind }) => kind === "radarr");
      const resolutions = new Map(
        films.map(({ source, media, declaredResolution }) => [
          source + ":" + media.id,
          declaredResolution,
        ]),
      );
      const nativeEvidence = new Map(
        films.map(
          ({
            source,
            media,
            nativeProfile,
            nativeQuality,
            declaredFormatScore,
            matchedFormats,
            mediaInfo,
            fileSizeBytes,
          }) => [
            source + ":" + media.id,
            {
              nativeProfile,
              nativeQuality,
              declaredFormatScore,
              matchedFormats,
              mediaInfo,
              ...(fileSizeBytes === undefined ? {} : { fileSizeBytes }),
            },
          ],
        ),
      );
      const evidence = new Map(
        films.map(({ source, media, releaseEvidence }) => [
          source + ":" + media.id,
          releaseEvidence,
        ]),
      );
      return summarizeDemoMissingFilms(
        observation.library,
        "2026-12-09",
        (source, id) => {
          const key = source + ":" + id;
          const release = evidence.get(key);
          return observation.queues.get(source)?.has(String(id))
            ? { ...release, inProgress: true }
            : release;
        },
        (source) => observation.collections.get(source) ?? null,
        (source, id) => {
          const key = source + ":" + id;
          const target = filmTargets.get(key);
          return target === undefined
            ? undefined
            : {
                target,
                observed: resolutions.get(key),
                ...nativeEvidence.get(key),
              };
        },
        genresFrom(films),
        (source) =>
          observation.queues.has(source) ? "observed" : "unavailable",
        films,
        compareCopies
          ? {
              sourceIds: ["radarr-main", "radarr-west"],
              capturedAt: "2026-12-09T12:00:00.000Z",
              checkedAt: expiredCandidates
                ? "2026-12-09T12:15:00.000Z"
                : "2026-12-09T12:05:00.000Z",
              candidatesFor: (source, id) => {
                if (source === "radarr-main" && id === 38)
                  return [
                    {
                      id: "candidate-1",
                      size: 8 * 1024 ** 3,
                      advertisedAudioLanguages: null,
                      resolution: 2160,
                      customFormatScore: -40,
                      decision: "rejected",
                      reasons: ["minimum-score"],
                    },
                    {
                      id: "candidate-2",
                      size: 3 * 1024 ** 3,
                      advertisedAudioLanguages: [],
                      resolution: 1080,
                      customFormatScore: 25,
                      decision: "approved",
                      reasons: [],
                    },
                  ];
                if (source === "radarr-west" && id === 78)
                  return [
                    {
                      id: "candidate-1",
                      size: 5 * 1024 ** 3,
                      advertisedAudioLanguages: ["FRA", "eng"],
                      resolution: null,
                      customFormatScore: null,
                      decision: "unknown",
                      reasons: null,
                    },
                  ];
                return undefined;
              },
            }
          : undefined,
      );
    }
    const lifecycles = new Map([
      ["sonarr-east:21", "continuing"],
      ["sonarr-east:44", "ended"],
      ["sonarr-main:23", "ended"],
    ]);
    async function readMissingEpisodes(userId) {
      if (readDual) return (await readDual(userId))?.missingEpisodes ?? null;
      return (await observeMissingEpisodes(userId))?.report ?? null;
    }
    async function observeMissingEpisodes(userId) {
      const observation = await access.observationFor(userId);
      if (observation === null) return null;
      const evidence = new Map(
        observation.copies
          .filter(({ kind }) => kind === "sonarr")
          .map(({ source, media, episodeEvidence }) => [
            source + ":" + media.id,
            episodeEvidence?.map(({ nativeId, ...episode }) => ({
              ...episode,
              inProgress:
                observation.queues
                  .get(source)
                  ?.has(media.id + ":" + nativeId) === true,
            })),
          ]),
      );
      const report = summarizeDemoMissingEpisodes(
        observation.library,
        "2026-12-09",
        (source, id) => evidence.get(source + ":" + id),
        (source, id) => lifecycles.get(source + ":" + id),
        genresFrom(observation.copies.filter(({ kind }) => kind === "sonarr")),
        (source) =>
          observation.queues.has(source) ? "observed" : "unavailable",
        observation.copies,
        episodeCandidates
          ? ({ source, seriesId, season, episode }) =>
              source === "sonarr-main" &&
              seriesId === 23 &&
              season === 1 &&
              episode === 2
                ? [
                    {
                      id: "candidate-1",
                      fullSeason: false,
                      seasonNumber: 1,
                      episodeNumbers: [2],
                    },
                    {
                      id: "candidate-2",
                      fullSeason: false,
                      seasonNumber: 1,
                      episodeNumbers: [2, 3],
                    },
                    {
                      id: "candidate-3",
                      fullSeason: true,
                      seasonNumber: 1,
                      episodeNumbers: [1, 2, 3],
                    },
                    {
                      id: "candidate-4",
                      fullSeason: true,
                      seasonNumber: 1,
                      episodeNumbers: [],
                    },
                  ]
                : undefined
          : undefined,
      );
      return { report, copies: observation.copies };
    }
    const episodeQuality = [
      {
        id: "candidate-1",
        resolution: 1080,
        customFormatScore: 15,
        decision: "approved",
        reasons: [],
      },
      {
        id: "candidate-2",
        resolution: 2160,
        customFormatScore: -10,
        decision: "rejected",
        reasons: ["minimum-score"],
      },
      {
        id: "candidate-3",
        resolution: 1080,
        customFormatScore: 25,
        decision: "approved",
        reasons: [],
      },
      {
        id: "candidate-4",
        resolution: null,
        customFormatScore: null,
        decision: "unknown",
        reasons: null,
      },
    ];
    const presentEpisodeQuality = [
      {
        id: "candidate-1",
        resolution: 2160,
        advertisedSizeBytes: 4 * 1024 ** 3,
        customFormatScore: 5,
        decision: "rejected",
        reasons: ["minimum-score"],
      },
      {
        id: "candidate-2",
        resolution: 1080,
        advertisedSizeBytes: 3 * 1024 ** 3,
        customFormatScore: 30,
        decision: "approved",
        reasons: [],
      },
      {
        id: "candidate-3",
        resolution: 1080,
        advertisedSizeBytes: 10 * 1024 ** 3,
        customFormatScore: 25,
        decision: "approved",
        reasons: [],
      },
      {
        id: "candidate-4",
        resolution: null,
        advertisedSizeBytes: null,
        customFormatScore: null,
        decision: "unknown",
        reasons: null,
      },
    ];
    const readAdmission = createDemoReadAdmission();
    let heldConsultationSource = null;
    const heldConsultations = new Set();
    function holdConsultation(source, signal) {
      if (source !== heldConsultationSource || signal.aborted)
        return Promise.resolve();
      return new Promise((resolve) => {
        function release() {
          signal.removeEventListener("abort", release);
          heldConsultations.delete(release);
          resolve();
        }
        heldConsultations.add(release);
        signal.addEventListener("abort", release, { once: true });
        process.send("fixture-consultation-held");
      });
    }
    const admitted = (read, version) => {
      const share = createDemoSharedConsultation(() => {
        if (heldConsultationSource !== null && process.send)
          process.send("fixture-consultation-joined");
      });
      return (userId, input, context) => {
        const { signal, stillSignedIn = async () => true } = context;
        const observerRevision = observerAccessRevision;
        const currentSnapshot = snapshot;
        const currentVersion = version?.();
        const authorized = async () => {
          const sources = await readFixtureScope(userId);
          return (
            !!sources?.includes(input.source) &&
            (userId !== observer.id ||
              observerRevision === observerAccessRevision) &&
            (!version ||
              (snapshot === currentSnapshot && version() === currentVersion))
          );
        };
        const callerAllowed = async () =>
          (await stillSignedIn()) &&
          (await authorized()) &&
          (await stillSignedIn());
        const run = (outerSignal, authorize, current) =>
          readAdmission(
            userId,
            input.source,
            outerSignal,
            authorize,
            async (activeSignal) => {
              await holdConsultation(input.source, activeSignal);
              activeSignal.throwIfAborted();
              return read(
                userId,
                input,
                async () =>
                  !activeSignal.aborted &&
                  (await current()) &&
                  !activeSignal.aborted,
                activeSignal,
                context,
              );
            },
          );
        if (!version) return run(signal, callerAllowed, stillSignedIn);
        // All opted-in request schemas are strict, flat, and parsed before
        // admission. Sorting preserves identity across Web/MCP field order.
        const exact = JSON.stringify([
          userId === observer.id ? observerRevision : 0,
          demoSnapshotRevision,
          currentVersion,
          Object.entries(input).sort(([a], [b]) => a.localeCompare(b)),
        ]);
        return share(userId, exact, signal, callerAllowed, (sharedSignal) =>
          run(sharedSignal, authorized, authorized),
        );
      };
    };
    const readIsolatedReleaseComparison = dualReaders
      ? admitted(async (_userId, input, canContinue, signal) => {
          const expected =
            input.target.kind === "episode" ? "sonarr-main" : "radarr-main";
          if (input.source !== expected) return { status: "unavailable" };
          try {
            return await dualReaders.readReleases(input.target, {
              canContinue,
              signal,
            });
          } catch {
            return { status: "unavailable" };
          }
        })
      : undefined;
    const releasePages = createIsolatedReleasePages();
    const readIsolatedReleasePage = dualReaders
      ? admitted((userId, input, canContinue, signal, { credential }) => {
          const permit = { canContinue, signal };
          return releasePages(
            input,
            {
              userId,
              credential,
              scopeRevision:
                userId === observer.id ? observerAccessRevision : 0,
              allowed: canContinue,
            },
            {
              resolve: (target) =>
                dualReaders.resolveReleaseTarget(target, permit),
              observe: (exact) => dualReaders.readReleases(exact, permit),
            },
          );
        })
      : undefined;
    const mcpReadContext = (signal) => {
      const disconnect = mcpDisconnect.getStore();
      return {
        signal: disconnect
          ? globalThis.AbortSignal.any([signal, disconnect])
          : signal,
      };
    };
    let filmReviewMode = "normal";
    let filmFollowupScenario = "accepted";
    let filmFollowupRevision = 0;
    let filmReviewRevision = 0;
    let filmFixtureFileReplaced = false;
    let episodeFileReplacement = false;
    let episodeReviewQueueMode = "normal";
    let episodeReviewQueueRevision = 0;
    let episodeReviewHistoryMode = "normal";
    let episodeReviewHistoryRevision = 0;
    let episodeFollowupScenario = null;
    let batchFollowupScenario = null;
    let episodeReleaseClockOffset = 0;
    const episodeReleasePages = createDemoEpisodeReleasePages(
      () => performance.now() + episodeReleaseClockOffset,
    );
    async function observeEpisodeRelease(userId, input) {
      const current = snapshot;
      const observerRevision =
        userId === observer.id ? observerAccessRevision : 0;
      const capturedRevision = episodeSnapshotRevision;
      const replaced = episodeFileReplacement;
      const observed = await observeMissingEpisodes(userId);
      const hasScope = async () =>
        (await readFixtureScope(userId))?.includes(input.source) === true;
      const { source, seriesId, season, episode } = input;
      const matches = (entry) =>
        entry.source === source &&
        entry.seriesId === seriesId &&
        entry.season === season &&
        entry.episode === episode;
      const missingScope = observed?.report?.candidateScopes?.find(matches);
      const copies = observed?.copies.filter(
        (entry) =>
          entry.kind === "sonarr" &&
          entry.source === source &&
          entry.media.id === seriesId,
      );
      const [copy] = copies ?? [];
      const position = copy?.episodeEvidence?.find(
        (row) => row.season === season && row.episode === episode,
      );
      const present =
        source === "sonarr-east" &&
        seriesId === 21 &&
        season === 1 &&
        (episode === 6 || episode === 9) &&
        copy?.kind === "sonarr" &&
        copy.canonicalId === 900092 &&
        position
          ? observeDemoEpisodeReleaseFile(
              replaced
                ? {
                    ...copy,
                    episodeReleaseFiles: copy.episodeReleaseFiles?.map((row) =>
                      row.episodeId === position.nativeId
                        ? { ...row, fileId: row.fileId + 100 }
                        : row,
                    ),
                  }
                : copy,
              position,
            )
          : null;
      const scope = present
        ? projectDemoEpisodeCandidateScope(
            { source, seriesId, season, episode },
            [
              {
                id: "candidate-1",
                fullSeason: false,
                seasonNumber: season,
                episodeNumbers: [episode],
              },
              {
                id: "candidate-2",
                fullSeason: false,
                seasonNumber: season,
                episodeNumbers: [episode],
              },
              {
                id: "candidate-3",
                fullSeason: true,
                seasonNumber: season,
                episodeNumbers: [episode, episode + 1],
              },
              {
                id: "candidate-4",
                fullSeason: false,
                seasonNumber: null,
                episodeNumbers: null,
              },
            ],
          )
        : missingScope;
      const stillCurrent = async () =>
        (await hasScope()) &&
        current === snapshot &&
        replaced === episodeFileReplacement &&
        capturedRevision === episodeSnapshotRevision &&
        (userId !== observer.id || observerRevision === observerAccessRevision);
      const report =
        scope &&
        copies?.length === 1 &&
        copy?.canonicalId === (present ? 900092 : 900023) &&
        position &&
        position.hasFile === (present !== null) &&
        (await stillCurrent())
          ? projectDemoEpisodeReleaseSnapshot(
              scope,
              copy.canonicalId,
              position.nativeId,
              present ? presentEpisodeQuality : episodeQuality,
              capturedRevision + ":" + observerRevision,
              present ?? undefined,
            )
          : null;
      return { report, stillCurrent };
    }
    const episodeVersion = () =>
      JSON.stringify([
        episodeSnapshotRevision,
        episodeReviewQueueRevision,
        episodeReviewHistoryRevision,
        episodeFileReplacement,
        healthScenario,
        episodeReleaseClockOffset,
      ]);
    const filmVersion = () =>
      JSON.stringify([filmReviewRevision, healthScenario]);
    const readEpisodeReleasePage = admitted(
      async (userId, input, stillSignedIn) => {
        const observed = await observeEpisodeRelease(userId, input);
        return (await stillSignedIn()) && (await observed.stillCurrent())
          ? episodeReleasePages(userId, input, observed.report)
          : { status: "unavailable" };
      },
      episodeVersion,
    );
    const fixtureReadinessReader =
      (observed, stillSignedIn = async () => true, signal) =>
      async (target) => {
        if (!(await observed.stillCurrent()) || !(await stillSignedIn()))
          return null;
        const mode = episodeReviewQueueMode;
        const queueRevision = episodeReviewQueueRevision;
        const historyRevision = episodeReviewHistoryRevision;
        const health = healthScenario;
        const activeSource =
          mode === "active-main"
            ? "sonarr-main"
            : mode === "active-east"
              ? "sonarr-east"
              : null;
        const transfer =
          target.source === activeSource
            ? activeSource === "sonarr-main"
              ? { seriesId: 23, episodeId: 2300102 }
              : { seriesId: 21, episodeId: 2100106 }
            : undefined;
        const queue = await readDemoFixtureQueue(
          { id: target.source, kind: "sonarr" },
          {
            unavailable:
              mode === "unavailable" ||
              (healthScenario === "failure" && target.source === "sonarr-east"),
            incomplete: mode === "incomplete",
            activeEpisode: transfer,
          },
          signal,
        );
        if (!(await observed.stillCurrent()) || !(await stillSignedIn()))
          return null;
        // Don't accept a response from an earlier queue revision.
        if (queueRevision !== episodeReviewQueueRevision) return "unavailable";
        const queueState = classifyDemoEpisodeReviewQueue(
          queue,
          target.seriesId,
          target.nativeEpisodeId,
        );
        if (queueState !== "observed-clear") return queueState;
        if (historyRevision !== episodeReviewHistoryRevision)
          return "history-unavailable";
        const historyMode = episodeReviewHistoryMode;
        const event =
          target.source === "sonarr-main" &&
          ["requested", "imported", "failed"].includes(historyMode)
            ? historyMode
            : undefined;
        const history = await readDemoFixtureEpisodeHistory(
          target,
          {
            unavailable:
              historyMode === "unavailable" ||
              (historyMode === "unavailable-main" &&
                target.source === "sonarr-main"),
            incomplete: historyMode === "incomplete",
            event,
          },
          signal,
        );
        if (
          !(await observed.stillCurrent()) ||
          !(await stillSignedIn()) ||
          health !== healthScenario
        )
          return null;
        if (queueRevision !== episodeReviewQueueRevision) return "unavailable";
        if (historyRevision !== episodeReviewHistoryRevision)
          return "history-unavailable";
        return history ?? "history-unavailable";
      };
    const reviewEpisodeRelease = admitted(
      async (userId, input, stillSignedIn, signal) => {
        const observed = await observeEpisodeRelease(userId, input);
        return episodeReleasePages.review(
          userId,
          input,
          observed.report,
          fixtureReadinessReader(observed, stillSignedIn, signal),
        );
      },
      episodeVersion,
    );
    const reviewEpisodeReleaseBatch = async (
      userId,
      input,
      stillSignedIn = async () => true,
      recordProof = () => {},
      consultation,
    ) => {
      const current = snapshot;
      const snapshotRevision = episodeSnapshotRevision;
      const observerRevision = observerAccessRevision;
      const queueRevision = episodeReviewQueueRevision;
      const historyRevision = episodeReviewHistoryRevision;
      const replaced = episodeFileReplacement;
      const health = healthScenario;
      const inspect = async (owner, choice, signedIn, signal) => {
        if (!(await signedIn())) return { status: "unavailable" };
        const observed = await observeEpisodeRelease(owner, choice);
        const result = await episodeReleasePages.review(
          owner,
          choice,
          observed.report,
          fixtureReadinessReader(observed, signedIn, signal),
        );
        if (result.status === "review" && observed.report)
          recordProof({
            proof: [
              observed.report,
              result.fixtureQueue,
              result.fixtureHistory,
            ],
            member: {
              ...observed.report.identity,
              tvdbId: observed.report.tvdbId,
              nativeEpisodeId: observed.report.nativeEpisodeId,
              candidateId: result.candidateId,
            },
          });
        return {
          result,
          referenceState: () =>
            episodeReleasePages.referenceState(owner, choice, observed.report),
        };
      };
      const inspectAdmitted = admitted(inspect);
      return reviewDemoEpisodeBatch(
        input,
        consultation
          ? (choice) => inspectAdmitted(userId, choice, consultation)
          : (choice) => inspect(userId, choice, stillSignedIn),
        async () => {
          if (!(await stillSignedIn())) return null;
          const grant = await readFixtureScope(userId);
          if (
            grant === null ||
            current !== snapshot ||
            snapshotRevision !== episodeSnapshotRevision ||
            (userId === observer.id &&
              observerRevision !== observerAccessRevision) ||
            queueRevision !== episodeReviewQueueRevision ||
            historyRevision !== episodeReviewHistoryRevision ||
            replaced !== episodeFileReplacement ||
            health !== healthScenario
          )
            return null;
          return new Set(grant);
        },
        consultation,
      );
    };
    const consultEpisodeReleaseBatch = (userId, input, context) =>
      reviewEpisodeReleaseBatch(
        userId,
        input,
        context.stillSignedIn,
        undefined,
        context,
      );
    const episodeBatchReceipts = createDemoEpisodeBatchReceipts(
      () => performance.now() + episodeReleaseClockOffset,
    );
    const batchProof = (userId, stillSignedIn) => async (request) => {
      const proofs = [];
      const review = await reviewEpisodeReleaseBatch(
        userId,
        request,
        stillSignedIn,
        (proof) => proofs.push(proof),
      );
      return review.status === "batch" &&
        review.allReady &&
        proofs.length === request.choices.length
        ? {
            fingerprint: createHash("sha256")
              .update(JSON.stringify(proofs.map(({ proof }) => proof)))
              .digest("hex"),
            members: proofs.map(({ member }) => member),
          }
        : null;
    };
    const mayReadBatchReceipt = (userId, stillSignedIn) => async (sources) => {
      const revision = observerAccessRevision;
      if (!(await stillSignedIn())) return false;
      const scope = await readFixtureScope(userId);
      return (
        scope !== null &&
        (userId !== observer.id || revision === observerAccessRevision) &&
        sources.every((source) => scope.includes(source))
      );
    };
    const readBatchFollowup = (
      userId,
      input,
      stillSignedIn = async () => true,
    ) => {
      const currentSnapshot = snapshot;
      const currentEpisodeVersion = episodeVersion();
      const accessRevision = observerAccessRevision;
      const scenario = batchFollowupScenario;
      const current = async () =>
        (await stillSignedIn()) &&
        currentSnapshot === snapshot &&
        currentEpisodeVersion === episodeVersion() &&
        scenario === batchFollowupScenario &&
        (userId !== observer.id || accessRevision === observerAccessRevision);
      return episodeBatchReceipts.followup(
        userId,
        input,
        mayReadBatchReceipt(userId, current),
        async ({ season, episode, ...exact }, index) => {
          const observed = await observeEpisodeRelease(userId, {
            ...exact,
            season,
            episode,
          });
          if (
            observed.report?.tvdbId !== exact.tvdbId ||
            observed.report?.nativeEpisodeId !== exact.nativeEpisodeId ||
            !observed.report.candidates.some(
              ({ id }) => id === exact.candidateId,
            ) ||
            !(await observed.stillCurrent()) ||
            !(await current())
          )
            return null;
          const mode =
            scenario?.receiptId === exact.receiptId
              ? scenario.modes[index]
              : undefined;
          if (!mode) return null;
          const evidence = await readDemoFixtureEpisodeFollowup(exact, {
            batch: true,
            receiptId: exact.receiptId,
            mode,
          });
          return (await observed.stillCurrent()) && (await current())
            ? evidence
            : null;
        },
      );
    };
    const batchSimulationFixture = {
      followup: readBatchFollowup,
      prepare: (userId, input, stillSignedIn) =>
        episodeBatchReceipts.prepare(
          userId,
          input,
          batchProof(userId, stillSignedIn),
        ),
      confirm: (userId, input, stillSignedIn) =>
        episodeBatchReceipts.confirm(
          userId,
          input,
          batchProof(userId, stillSignedIn),
          mayReadBatchReceipt(userId, stillSignedIn),
        ),
      read: (userId, input, stillSignedIn = async () => true) =>
        episodeBatchReceipts.read(
          userId,
          input,
          mayReadBatchReceipt(userId, stillSignedIn),
        ),
    };
    const simulateEpisodeRelease = async (userId, input, stillSignedIn) => {
      const observed = await observeEpisodeRelease(userId, input);
      if (!(await stillSignedIn())) return { status: "unavailable" };
      return episodeReleasePages.simulate(
        userId,
        input,
        observed.report,
        fixtureReadinessReader(observed, stillSignedIn),
      );
    };
    const readEpisodeReleaseReceipt = async (userId, input) => {
      const observed = await observeEpisodeRelease(userId, input);
      return episodeReleasePages.readReceipt(userId, input, observed.report);
    };
    const readEpisodeReleaseFollowup = async (
      userId,
      input,
      stillSignedIn = async () => true,
    ) => {
      const observed = await observeEpisodeRelease(userId, input);
      return episodeReleasePages.readFollowup(
        userId,
        input,
        observed.report,
        async (binding) => {
          if (!(await observed.stillCurrent()) || !(await stillSignedIn()))
            return null;
          const scenario = episodeFollowupScenario;
          const evidence = await readDemoFixtureEpisodeFollowup(
            binding,
            scenario,
          );
          if (
            !(await observed.stillCurrent()) ||
            !(await stillSignedIn()) ||
            scenario !== episodeFollowupScenario
          )
            return null;
          return evidence;
        },
      );
    };
    let refreshing = false;
    const fixtureHealth = {
      async read(userId) {
        const grant = await readFixtureScope(userId);
        if (grant === null) return null;
        const scope = new Set(grant);
        const current = snapshot;
        return {
          sources: current.sources
            .filter(({ id }) => scope.has(id))
            .map((row) => ({
              id: row.id,
              kind: row.kind,
              state: row.status,
              checkedAt: current.checkedAt,
              changes: healthHistory.get(row.id) ?? [],
              diagnostic:
                row.status === "available"
                  ? (current.diagnostics.get(row.id) ?? "unobserved")
                  : null,
              itemCount:
                row.status !== "available"
                  ? null
                  : row.kind === "sonarr"
                    ? row.library.series.length
                    : row.library.movies.length,
            })),
        };
      },
      async refresh(scenario) {
        if (refreshing) return false;
        const shifted =
          calendarShifted ||
          scenario === "calendar-shift" ||
          scenario === "calendar-inbox";
        const appeared =
          filesAppeared ||
          scenario === "file-appearance" ||
          scenario === "calendar-inbox";
        const nextHealth =
          scenario === "restore" || scenario === "failure"
            ? scenario
            : healthScenario;
        refreshing = true;
        try {
          const next = await readDemoFixtureSnapshot({
            recover: nextHealth === "restore",
            loseWest: nextHealth === "failure",
            calendarShifted: shifted,
            filesAppeared: appeared,
            calendarMilestones: calendar,
            compareCopies,
            episodeCandidates,
            clock: () => Math.max(Date.now(), Date.parse(snapshot.checkedAt)),
          });
          recordHealth(next);
          if (calendar) {
            previousCalendarSnapshot = snapshot;
            calendarGeneration++;
            comparisonHistory.record(
              calendarGeneration,
              next.checkedAt,
              compareCalendar(
                next,
                snapshot,
                new Set(next.sources.map(({ id }) => id)),
              ),
            );
          }
          calendarShifted = shifted;
          filesAppeared = appeared;
          healthScenario = nextHealth;
          snapshot = next;
          demoSnapshotRevision++;
          episodeSnapshotRevision++;
          return true;
        } finally {
          refreshing = false;
        }
      },
    };
    const managedSources = new Map([
      ["sonarr-east", "Sonarr Est"],
      ["radarr-main", "Radarr principal"],
    ]);
    if (episodeCandidates)
      managedSources.set("sonarr-main", "Sonarr principal");
    if (
      ![...managedSources.keys()].every((id) =>
        sources.some((source) => source.id === id),
      )
    )
      throw new Error("Missing observer demo source");
    const mayManage = (db, actor) =>
      actor === admin.id &&
      activeBuiltin(db, actor, "administrator") &&
      activeBuiltin(db, observer.id, "observer");
    const sourceExists = (db, id) =>
      db
        .prepare(
          `SELECT 1 FROM arr_instances AS source WHERE source.id = ?
        AND source.is_enabled = 1 AND NOT EXISTS
        (SELECT 1 FROM arr_instance_drafts WHERE instance_id = source.id)`,
        )
        .get(id) !== undefined;
    const readGrant = (db, id) =>
      db
        .prepare(
          "SELECT level FROM arr_instance_grants WHERE user_id = ? AND instance_id = ?",
        )
        .get(observer.id, id)?.level;
    const fixtureObserverAccess = {
      list: (actor) =>
        withDb((db) => {
          if (!mayManage(db, actor)) return null;
          return [...managedSources].flatMap(([id, label]) => {
            if (!sourceExists(db, id)) return [];
            const level = readGrant(db, id);
            if (level !== undefined && level !== "read") return [];
            return [{ id, label, allowed: level === "read" }];
          });
        }),
      change: (actor, { sourceId, expected, allow }) =>
        withDb((db) => {
          db.exec("PRAGMA busy_timeout = 500; BEGIN IMMEDIATE");
          try {
            if (!mayManage(db, actor)) return "forbidden";
            if (!managedSources.has(sourceId) || !sourceExists(db, sourceId))
              return "conflict";
            const level = readGrant(db, sourceId);
            if (
              (level !== undefined && level !== "read") ||
              (level === "read") !== expected
            )
              return "conflict";
            if (allow)
              db.prepare(
                "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES (?,?,'read')",
              ).run(observer.id, sourceId);
            else
              db.prepare(
                "DELETE FROM arr_instance_grants WHERE user_id = ? AND instance_id = ? AND level = 'read'",
              ).run(observer.id, sourceId);
            db.exec("COMMIT");
            observerAccessRevision++;
            if (allow)
              observerHistorySince.set(sourceId, calendarGeneration + 2);
            return "changed";
          } finally {
            if (db.isTransaction) db.exec("ROLLBACK");
          }
        }),
    };
    let installationDiagnosticsPaused = false;
    let restorePublicationVendor;
    if (typeof process.send === "function") {
      process.on("message", (message) => {
        if (message === "reopen-fixture-oauth-store" && oauthPersistence) {
          try {
            oauthPersistence.reopen();
            process.send("fixture-oauth-store-reopened");
          } catch {
            process.send("fixture-oauth-store-unavailable");
          }
        }
        if (message === "reopen-fixture-publication" && publicationDb) {
          try {
            publicationDb.reopen();
            process.send("fixture-publication-reopened");
          } catch {
            process.send("fixture-publication-unavailable");
          }
        }
        if (publicationDb && message === "change-publication-vendor") {
          restorePublicationVendor = httpsFixture
            ? httpsFixture.changeVersion()
            : dualFixture?.changeSonarrIdentity("version");
          process.send("fixture-publication-vendor-changed");
        }
        if (httpsFixture && message === "distrust-fixture-certificate") {
          httpsFixture.setTrust(false);
          process.send("fixture-certificate-distrusted");
        }
        if (httpsFixture && message === "trust-fixture-certificate") {
          httpsFixture.setTrust(true);
          process.send("fixture-certificate-trusted");
        }
        if (httpsFixture && message === "count-fixture-https-reads") {
          process.send(httpsFixture.countReads());
        }
        for (const scenario of [
          "normal",
          "roots-empty",
          "profile-renamed",
          "registration-conflict",
          "registration-incomplete",
          "registration-refused",
          "profiles-refused",
          "roots-refused",
        ]) {
          if (
            radarrFixture &&
            message === "fixture-radarr-references-" + scenario
          ) {
            radarrFixture.setReferenceScenario(scenario);
            process.send("fixture-radarr-references-ready");
          }
        }
        if (radarrFixture && message === "distrust-fixture-radarr") {
          radarrFixture.setTrust(false);
          process.send("fixture-radarr-distrusted");
        }
        if (radarrFixture && message === "trust-fixture-radarr") {
          radarrFixture.setTrust(true);
          process.send("fixture-radarr-trusted");
        }
        if (radarrMember && message === "reopen-fixture-radarr-publication") {
          try {
            radarrMember.database.reopen();
            process.send("fixture-radarr-publication-reopened");
          } catch {
            process.send("fixture-radarr-publication-unavailable");
          }
        }
        if (publicationDb && message === "restore-publication-vendor") {
          restorePublicationVendor?.();
          restorePublicationVendor = undefined;
          process.send("fixture-publication-vendor-restored");
        }
        if (message === "omit-fixture-sonarr-hd-profile") {
          statusFixture.omitSonarrHdProfile();
          process.send("fixture-sonarr-hd-profile-omitted");
        }
        if (message === "omit-fixture-radarr-family-folder") {
          statusFixture.omitRadarrFamilyFolder();
          process.send("fixture-radarr-family-folder-omitted");
        }
        if (
          message === "pause-fixture-sonarr-profiles" ||
          message === "resume-fixture-sonarr-profiles"
        ) {
          statusFixture.pauseSonarrProfiles(
            message === "pause-fixture-sonarr-profiles",
          );
          process.send("fixture-sonarr-profiles-mode-changed");
        }
        if (message === "reopen-fixture-monitoring-store" && journalFixture) {
          try {
            journalFixture.reopen();
            process.send("fixture-monitoring-store-reopened");
          } catch {
            process.send("fixture-monitoring-store-unavailable");
          }
        }
        if (
          message === "reopen-fixture-calendar-store" &&
          calendarPersistence
        ) {
          try {
            calendarPersistence.reopen();
            process.send("fixture-calendar-store-reopened");
          } catch {
            process.send("fixture-calendar-store-unavailable");
          }
        }
        if (
          calendarPersistence &&
          (message === "pause-fixture-history" ||
            message === "resume-fixture-history")
        ) {
          calendarPersistence.pauseHistory(message === "pause-fixture-history");
          process.send("fixture-history-mode-changed");
        }
        if (
          message === "pause-installation-diagnostics" ||
          message === "resume-installation-diagnostics"
        ) {
          installationDiagnosticsPaused =
            message === "pause-installation-diagnostics";
          process.send("fixture-installation-diagnostics-changed");
        }
        if (message === "demote-fixture-administrator") {
          withDb((db) =>
            db
              .prepare(
                "UPDATE user_accounts SET role_key = 'observer' WHERE id = ?",
              )
              .run(admin.id),
          );
          process.send("fixture-administrator-demoted");
        }
        if (
          episodeCandidates &&
          typeof message === "string" &&
          message.startsWith("fixture-episode-review-queue-")
        ) {
          const mode = message.slice("fixture-episode-review-queue-".length);
          if (
            [
              "normal",
              "active-main",
              "active-east",
              "unavailable",
              "incomplete",
            ].includes(mode)
          ) {
            episodeReviewQueueMode = mode;
            episodeReviewQueueRevision++;
            process.send("fixture-episode-review-queue-changed");
          }
        }
        if (
          episodeCandidates &&
          typeof message === "string" &&
          message.startsWith("fixture-episode-review-history-")
        ) {
          const mode = message.slice("fixture-episode-review-history-".length);
          if (
            [
              "normal",
              "requested",
              "imported",
              "failed",
              "unavailable",
              "incomplete",
              "unavailable-main",
            ].includes(mode)
          ) {
            episodeReviewHistoryMode = mode;
            episodeReviewHistoryRevision++;
            process.send("fixture-episode-review-history-changed");
          }
        }
        if (
          episodeCandidates &&
          message &&
          typeof message === "object" &&
          message.type === "fixture-episode-followup" &&
          /^[0-9a-f-]{36}$/u.test(message.receiptId) &&
          [
            "none",
            "accepted",
            "queued",
            "transferring",
            "transfer-completed",
            "imported",
            "file",
            "file-only",
            "failed",
            "partial",
            "conflict",
            "unavailable",
            "other-result",
          ].includes(message.mode)
        ) {
          episodeFollowupScenario = {
            receiptId: message.receiptId,
            mode: message.mode,
          };
          process.send("fixture-episode-followup-changed");
        }
        if (
          episodeCandidates &&
          message?.type === "fixture-episode-batch-followup" &&
          /^[0-9a-f-]{36}$/u.test(message.receiptId) &&
          Array.isArray(message.modes) &&
          message.modes.length <= 8 &&
          message.modes.every((mode) =>
            [
              "queued",
              "imported",
              "file",
              "conflict",
              "unavailable",
              "other-result",
              "partial-queue",
            ].includes(mode),
          )
        ) {
          batchFollowupScenario = {
            receiptId: message.receiptId,
            modes: message.modes,
          };
          process.send("fixture-episode-batch-followup-changed");
        }
        if (
          (episodeCandidates || compareCopies) &&
          message?.type === "fixture-consultation-hold" &&
          [null, "radarr-main", "sonarr-main"].includes(message.source)
        ) {
          for (const release of heldConsultations) release();
          heldConsultationSource = message.source;
          process.send("fixture-consultation-hold-changed");
        }
        if (
          compareCopies &&
          message?.type === "fixture-film-review" &&
          [
            "normal",
            "active-main",
            "active-west",
            "queue-unavailable",
            "queue-incomplete",
            "history-unavailable",
            "history-incomplete",
            "requested",
            "imported",
            "failed",
            "replace-file",
          ].includes(message.mode)
        ) {
          if (message.mode === "replace-file") filmFixtureFileReplaced = true;
          else filmReviewMode = message.mode;
          filmReviewRevision++;
          process.send("fixture-film-review-changed");
        }
        if (
          compareCopies &&
          message?.type === "fixture-film-followup" &&
          [
            "accepted",
            "queued",
            "imported",
            "verified",
            "conflict",
            "other-queue",
            "partial-queue",
            "unavailable",
          ].includes(message.mode)
        ) {
          filmFollowupScenario = message.mode;
          filmFollowupRevision++;
          process.send("fixture-film-followup-changed");
        }
        if (message === "replace-fixture-episode-file" && episodeCandidates) {
          episodeFileReplacement = true;
          process.send("fixture-episode-file-replaced");
        }
        if (
          message === "expire-fixture-episode-releases" &&
          episodeCandidates
        ) {
          episodeReleaseClockOffset += 15 * 60_000;
          process.send("fixture-episode-releases-expired");
        }
        if (message === "disable-fixture-observer") {
          withDb((db) =>
            db
              .prepare("UPDATE user_accounts SET is_active = 0 WHERE id = ?")
              .run(observer.id),
          );
          process.send("fixture-observer-disabled");
        }
      });
    }
    const readReleasePageSnapshot = createDemoReleasePages();
    async function observeFilmRelease(userId, { source, filmId }) {
      const current = snapshot;
      const revision = observerAccessRevision;
      const fixtureRevision = filmReviewRevision;
      const report = await readMissingFilms(userId);
      const observation = await access.observationFor(userId);
      if (
        current !== snapshot ||
        fixtureRevision !== filmReviewRevision ||
        (userId === observer.id && revision !== observerAccessRevision)
      )
        return { report: null, copy: null };
      const candidates = observation?.copies.filter(
        (row) =>
          row.kind === "radarr" &&
          row.source === source &&
          row.media.id === filmId,
      );
      const copies = report?.quality.filter(
        (row) => row.source === source && row.film.id === filmId,
      );
      const target = candidates?.[0];
      const quality = copies?.[0];
      const copy =
        candidates?.length === 1 &&
        copies?.length === 1 &&
        target.media.hasFile &&
        Number.isSafeInteger(target.canonicalId) &&
        target.canonicalId > 0 &&
        Number.isSafeInteger(target.fixtureFileId) &&
        target.fixtureFileId > 0 &&
        quality?.film.hasFile
          ? {
              tmdbId: target.canonicalId,
              grantRevision: userId === observer.id ? revision : 0,
              fileId:
                target.fixtureFileId +
                (filmFixtureFileReplaced && source === "radarr-main" ? 1 : 0),
              quality,
            }
          : null;
      return { report, copy };
    }
    const readReleasePage = admitted(async (userId, input, stillSignedIn) => {
      const { report, copy } = await observeFilmRelease(userId, input);
      return (await stillSignedIn())
        ? readReleasePageSnapshot(userId, report, input, copy)
        : { status: "unavailable" };
    }, filmVersion);
    const filmReceipts = createDemoFilmReceipts();
    const reviewFilmRelease = (
      userId,
      input,
      stillSignedIn = async () => true,
      record,
      signal,
    ) => {
      const revision = filmReviewRevision;
      const grantRevision = observerAccessRevision;
      const observedSnapshot = snapshot;
      const current = () =>
        revision === filmReviewRevision &&
        observedSnapshot === snapshot &&
        (userId !== observer.id || grantRevision === observerAccessRevision);
      const observe = async () => {
        if (!current() || !(await stillSignedIn()))
          return { report: null, copy: null };
        const value = await observeFilmRelease(userId, input);
        return current() && (await stillSignedIn()) && current()
          ? value
          : { report: null, copy: null };
      };
      return readReleasePageSnapshot.review(
        userId,
        input,
        observe,
        async (target) => {
          const mode = filmReviewMode;
          const activeFilm =
            target.source === "radarr-main" && mode === "active-main"
              ? 38
              : target.source === "radarr-west" && mode === "active-west"
                ? 78
                : undefined;
          const queue = await readDemoFixtureQueue(
            { id: target.source, kind: "radarr" },
            {
              activeFilm,
              unavailable: mode === "queue-unavailable",
              incomplete: mode === "queue-incomplete",
            },
            signal,
          );
          if (!queue) return "queue-unavailable";
          if (queue.has(String(target.filmId))) return "active-transfer";
          return (
            (await readDemoFixtureFilmHistory(target, mode, signal)) ??
            "history-unavailable"
          );
        },
        (target, copy, capturedAt, evidence) => {
          if (record && current() && evidence === "clear")
            record({
              target,
              fileId: copy.fileId,
              digest: createHash("sha256")
                .update(JSON.stringify([copy, capturedAt, revision, evidence]))
                .digest("hex"),
            });
        },
      );
    };
    const readFilmReview = admitted(
      (userId, input, stillSignedIn, signal) =>
        reviewFilmRelease(userId, input, stillSignedIn, undefined, signal),
      filmVersion,
    );
    const filmProof = (userId, stillSignedIn) => async (input) => {
      let proof = null;
      await reviewFilmRelease(userId, input, stillSignedIn, (value) => {
        proof = value;
      });
      return proof;
    };
    const filmAuthorize = (userId, stillSignedIn) => async (source) => {
      const revision = observerAccessRevision;
      if (!(await stillSignedIn())) return false;
      const scope = await readFixtureScope(userId);
      return (
        (await stillSignedIn()) &&
        !!scope?.includes(source) &&
        (userId !== observer.id || revision === observerAccessRevision)
      );
    };
    const filmFollowup = async (
      userId,
      input,
      stillSignedIn = async () => true,
    ) => {
      const currentSnapshot = snapshot;
      const revision = observerAccessRevision;
      const fixtureRevision = filmReviewRevision;
      const followupRevision = filmFollowupRevision;
      const current = async () =>
        (await stillSignedIn()) &&
        currentSnapshot === snapshot &&
        fixtureRevision === filmReviewRevision &&
        followupRevision === filmFollowupRevision &&
        (userId !== observer.id || revision === observerAccessRevision);
      const authorize = filmAuthorize(userId, current);
      return readDemoFilmFollowup(
        () => filmReceipts.read(userId, input, authorize),
        async (target) => {
          const { copy } = await observeFilmRelease(userId, target);
          if (!copy || copy.tmdbId !== target.tmdbId || !(await current()))
            throw new Error("Film follow-up unavailable");
          const mode = filmFollowupScenario;
          if (mode === "unavailable") return null;
          const kinds =
            mode === "conflict"
              ? ["imported", "failed"]
              : mode === "verified"
                ? ["imported"]
                : mode === "other-queue" || mode === "partial-queue"
                  ? ["accepted"]
                  : [mode];
          const queueRows =
            mode === "queued"
              ? [{ ...target, id: 1 }]
              : mode === "other-queue"
                ? [
                    {
                      ...target,
                      id: 2,
                      receiptId: "10203040-5060-4080-90a0-010203040599",
                    },
                  ]
                : [];
          return {
            source: target.source,
            queue: {
              page: 1,
              pageSize: 25,
              totalRecords: mode === "partial-queue" ? 1 : queueRows.length,
              records: queueRows,
            },
            timeline: {
              ...demoHistoryWindow,
              page: 1,
              pageSize: 24,
              totalRecords: kinds.length,
              records: kinds.map((kind, i) => ({
                ...target,
                kind,
                id: i + 1,
                at: demoHistoryWindow.from,
              })),
            },
            // Independent, scenario-specific observation. The pre-existing
            // copy used during review is not evidence for this receipt.
            file:
              mode === "verified"
                ? {
                    status: "checked",
                    record: { ...target, fileId: copy.fileId + 10_000 },
                  }
                : { status: "not-checked" },
          };
        },
      );
    };
    const filmSimulation = {
      followup: filmFollowup,
      prepare: (userId, input, stillSignedIn) =>
        filmReceipts.prepare(userId, input, filmProof(userId, stillSignedIn)),
      confirm: (userId, input, stillSignedIn) =>
        filmReceipts.confirm(
          userId,
          input,
          filmProof(userId, stillSignedIn),
          filmAuthorize(userId, stillSignedIn),
        ),
      read: (userId, input, stillSignedIn = async () => true) =>
        filmReceipts.read(userId, input, filmAuthorize(userId, stillSignedIn)),
    };
    const readSeriesSettings = createDemoSeriesSettings(
      access.libraryFor,
      statusFixture.destinationReferences,
      access.seriesSeasonsFor,
    );
    login = createPrivateWebLogin(lease, vault.open);
    for (const [role, userId] of [
      ["administrator", admin.id],
      ["observer", observer.id],
    ]) {
      handlers.set(
        role,
        createDemoSeriesMcpHandler(
          () => readSeries(userId),
          () => readMovies(userId),
          () => readLibrary(userId),
          () => access.worksFor(userId),
          () => fixtureHealth.read(userId),
          () => readMissingFilms(userId),
          () => readMissingEpisodes(userId),
          compareCopies
            ? (input, signal) =>
                readReleasePage(userId, input, mcpReadContext(signal))
            : undefined,
          calendar ? () => readCalendar(userId) : undefined,
          calendar
            ? async () => {
                const history = await readComparisonHistory(userId);
                return history === "unavailable" ? null : history;
              }
            : undefined,
          {
            ...(compareCopies
              ? {
                  reviewFilmRelease: (input, signal) =>
                    readFilmReview(userId, input, mcpReadContext(signal)),
                  readFilmFollowup: (input) => filmFollowup(userId, input),
                  readFilmReceipt: (input) =>
                    filmSimulation.read(userId, input),
                }
              : {}),
            ...(readIsolatedReleaseComparison
              ? {
                  readIsolatedReleaseComparison: (input, signal) =>
                    readIsolatedReleaseComparison(
                      userId,
                      input,
                      mcpReadContext(signal),
                    ),
                }
              : {}),
            ...(readIsolatedReleasePage
              ? {
                  readIsolatedReleasePage: (input, signal) =>
                    readIsolatedReleasePage(userId, input, {
                      ...mcpReadContext(signal),
                      // Each handler belongs to one fixed fixture bearer token.
                      credential: "mcp:" + role,
                    }),
                }
              : {}),
            ...(episodeCandidates
              ? {
                  readEpisodeReleasePage: (input, signal) =>
                    readEpisodeReleasePage(
                      userId,
                      input,
                      mcpReadContext(signal),
                    ),
                  readEpisodeBatchFollowup: (input) =>
                    readBatchFollowup(userId, input),
                  readEpisodeBatchReceipt: (input) =>
                    batchSimulationFixture.read(userId, input),
                  reviewEpisodeReleaseBatch: (input, signal) =>
                    consultEpisodeReleaseBatch(
                      userId,
                      input,
                      mcpReadContext(signal),
                    ),
                  reviewEpisodeRelease: (input, signal) =>
                    reviewEpisodeRelease(userId, input, mcpReadContext(signal)),
                  readEpisodeReleaseFollowup: (input) =>
                    readEpisodeReleaseFollowup(userId, input),
                  readEpisodeReleaseReceipt: (input) =>
                    readEpisodeReleaseReceipt(userId, input),
                }
              : {}),
            ...(!dualHttpsPublication &&
            localPreview &&
            previewDraft &&
            role === "administrator"
              ? {
                  readDraftLibraryPreview: async () => {
                    const current = await localPreview.read(
                      userId,
                      previewDraft.id,
                    );
                    return current.state === "available"
                      ? current.library
                      : null;
                  },
                }
              : {}),
            ...(dualHttpsPublication
              ? {
                  readFixtureReferences: (source) =>
                    members
                      .find((member) => member.sourceId === source)
                      ?.readReferences?.(userId) ?? null,
                  previewFixtureAdditionBatch: previewFixtureAdditionBatch
                    ? (input) => previewFixtureAdditionBatch(userId, input)
                    : undefined,
                  previewFixtureAddition: (choice) =>
                    members
                      .find((member) => member.sourceId === choice.source)
                      ?.previewAddition?.(userId, choice) ??
                    Promise.resolve(null),
                  previewFixtureDestination: (choice) =>
                    members
                      .find((member) => member.sourceId === choice.source)
                      ?.previewDestination?.(userId, choice) ??
                    Promise.resolve(null),
                }
              : {}),
            ...(monitoringSimulations
              ? {
                  monitoringSimulations: {
                    record: (input) =>
                      monitoringSimulations.record(userId, "mcp", input),
                    read: () => monitoringSimulations.read(userId),
                    undo: (eventId) =>
                      monitoringSimulations.undo(userId, eventId),
                    undoBatch: (eventIds) =>
                      monitoringSimulations.undoBatch(userId, eventIds),
                  },
                }
              : {}),
            readMonitoringHistory: () => access.monitoringHistoryFor(userId),
            readMonitoringUndo: (request) =>
              access.monitoringUndoFor(userId, request),
            readMixedMonitoringBatch: (request) =>
              access.mixedMonitoringBatchFor(userId, request),
            readSeriesMonitoringBatch: (request) =>
              access.seriesMonitoringBatchFor(userId, request),
            readSeriesActivation: (request) =>
              access.seriesActivationFor(userId, request),
            readSeriesPause: (request) =>
              access.seriesPauseFor(userId, request),
            readMonitoringEvidence: (source) =>
              access.monitoringEvidenceFor(userId, source),
            readMonitoringSummary: () => access.monitoringSummaryFor(userId),
            readSeriesEpisodes: (selection, positions) =>
              access.seriesEpisodesFor(userId, selection, positions),
            readSeriesSettings: (selection, choice) =>
              readSeriesSettings(userId, selection, choice),
            readSeriesSeasons: (selection) =>
              access.seriesSeasonsFor(userId, selection),
            previewMovie: createDemoMoviePreview(
              () => fixtureHealth.read(userId),
              statusFixture.destinationReferences,
              (movieId, source) =>
                readMovieRegistration(userId, movieId, source),
              (source) => readMovieTags(userId, source),
            ),
            canSearchMovieCatalogue: async () => {
              const scope = await readFixtureScope(userId);
              return (
                scope !== null &&
                sources.some(
                  ({ kind, id }) => kind === "radarr" && scope.includes(id),
                )
              );
            },
          },
        ),
      );
    }
    const listening = once(server, "listening");
    server.listen(0, "127.0.0.1");
    await listening;
    const { port } = server.address();
    origin = "http://127.0.0.1:" + port;
    const fixtureScope = async (id) => {
      const current = await readFixtureScope(id);
      return current === null ? null : new Set(current);
    };
    const pending = oauth
      ? createLocalFixtureConsentRequests({ readScope: fixtureScope })
      : undefined;
    const consentHandles = pending
      ? {
          approve: pending.open({
            providerRequest: "browser-approve",
            accountId: admin.id,
            client: "Client local Orion",
            renewalAvailable: true,
            sources: ["sonarr-main", "radarr-main"],
          }),
          deny: pending.open({
            providerRequest: "browser-deny",
            accountId: observer.id,
            client: "Client local Véga",
            sources: ["sonarr-east"],
          }),
        }
      : undefined;
    const grants = oauth
      ? createLocalFixtureOAuthGrants(fixtureScope, oauthPersistence?.store)
      : undefined;
    if (grants) {
      grants.add(
        {
          id: "fixture-grant-admin",
          accountId: admin.id,
          clientId: "demo-client-admin",
          sources: ["sonarr-main", "radarr-main"],
        },
        "Client local Atlas",
      );
      grants.add(
        {
          id: "fixture-grant-observer",
          accountId: observer.id,
          clientId: "demo-client-observer",
          sources: ["sonarr-east"],
        },
        "Client local Boréal",
      );
    }

    routes = createLocalWebLoginRoutes({
      port,
      login,
      page,
      ...(grants
        ? {
            oauthGrants: grants,
            checkMcpConnection: runLocalMcpConnectionProbe,
          }
        : {}),
      ...(pending ? { oauthConsent: pending } : {}),
      readInstallationDiagnostics: async (actorId) => {
        const result = await lease.readAdministratorInstallation(actorId);
        return result.state === "available" && installationDiagnosticsPaused
          ? { state: "unavailable" }
          : result;
      },
      readSeries,
      readMovies,
      readLibrary,
      ...(readDual
        ? {
            readSourceDiagnostics: async (id) =>
              (await readDual(id))?.diagnostics ?? null,
          }
        : {}),
      readSeriesPause: access.seriesPauseFor,
      readSeriesActivation: access.seriesActivationFor,
      readSeriesMonitoringBatch: access.seriesMonitoringBatchFor,
      readMixedMonitoringBatch: access.mixedMonitoringBatchFor,
      readMonitoringHistory: access.monitoringHistoryFor,
      monitoringSimulations,
      readMonitoringUndo: access.monitoringUndoFor,
      readMonitoringEvidence: access.monitoringEvidenceFor,
      readMonitoringSummary: access.monitoringSummaryFor,
      readWorks: access.worksFor,
      readSeriesSeasons: access.seriesSeasonsFor,
      readSeriesSettings,
      readSeriesEpisodes: access.seriesEpisodesFor,
      readMissingFilms,
      readMissingEpisodes,
      ...(compareCopies
        ? { readReleasePage, reviewFilmRelease: readFilmReview, filmSimulation }
        : {}),
      ...(readIsolatedReleasePage ? { readIsolatedReleasePage } : {}),
      ...(readIsolatedReleaseComparison
        ? { readIsolatedReleaseComparison }
        : {}),
      ...(episodeCandidates
        ? {
            readEpisodeReleasePage,
            reviewEpisodeRelease,
            reviewEpisodeReleaseBatch: consultEpisodeReleaseBatch,
            batchSimulationFixture,
            simulateEpisodeRelease,
            readEpisodeReleaseReceipt,
            readEpisodeReleaseFollowup,
          }
        : {}),
      ...(calendar
        ? {
            readCalendar,
            readComparisonHistory,
            observationReadState: createDemoObservationReadState(
              readCalendarPair,
              calendarPersistence?.flags,
            ),
            digestPreferences: createDemoDigestPreferences(
              readCalendar,
              () => Date.UTC(2026, 11, 10, 13, 15),
              calendarPersistence?.receipts,
            ),
            calendarFeeds: createDemoPrivateCalendarFeeds({
              readCalendar,
              ...(calendarPersistence
                ? { store: calendarPersistence.store }
                : {}),
            }),
          }
        : {}),
      fixtureObserverAccess,
      fixtureHealth,
      readFixtureDestinationReferences: statusFixture.destinationReferences,
      readFixtureMovieRegistration: readMovieRegistration,
      readFixtureMovieTags: readMovieTags,
      ...(!dualHttpsPublication && localPreview && previewDraft
        ? {
            fixtureDraftPreview: {
              draftId: previewDraft.id,
              validate: (actor) =>
                localPreview.validate(actor, previewDraft.id),
              read: (actor) => localPreview.read(actor, previewDraft.id),
            },
          }
        : {}),
      ...(!dualHttpsPublication && fixturePublication
        ? { fixtureDraftPublication: fixturePublication }
        : {}),
      ...(dualHttpsPublication
        ? { fixtureDraftMembers: members, previewFixtureAdditionBatch }
        : {}),
      drafts: {
        list: lease.listArrDrafts,
        probe: statusFixture.probe,
        references: statusFixture.references,
        rename: lease.renameArrDraft,
        changeAddress: (userId, draft) =>
          updateFixtureDraft(userId, draft, lease.changeArrDraftAddress),
        addKey: (userId, draft) =>
          updateFixtureDraft(userId, draft, (actor, input) =>
            lease.addArrDraftKey(actor, input, vault),
          ),

        saveDemoDefaults: lease.saveArrDemoDefaults,
        create: (userId, draft) => lease.createArrDraft(userId, draft, vault),
      },
      resolveSession: (cookie) =>
        resolveWebSession(cookie, (digest) =>
          serializeFixtureRead(() => lease.readWebSession(digest)),
        ),
    });
    const stop = Promise.withResolvers();
    process.once("SIGINT", stop.resolve);
    process.once("SIGTERM", stop.resolve);
    // Deliberate terminal handoff for a disposable localhost fixture. No real credentials.
    process.stdout.write(
      JSON.stringify({
        url: origin,
        email: "fixture.admin@xn--exmple-cua.invalid",
        password: input.password,
        mcpUrl: origin + "/mcp",
        fixtureMcpToken: token,
        ...(consentHandles ? { fixtureOAuthConsent: consentHandles } : {}),
        ...(includeObserver || typeof process.send === "function"
          ? {
              fixtureObserver: {
                email: observer.email,
                password: observer.password,
                mcpToken: limitedToken,
              },
            }
          : {}),
      }) + "\n",
    );
    await stop.promise;
  } finally {
    server.closeAllConnections();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    for (const handler of handlers.values()) await handler.close();
    await login?.close();
    await release?.();
    for (const dispose of cleanup.reverse()) await dispose();
    expected.fill(0);
    expectedLimited.fill(0);
    if (process.connected) process.disconnect();
  }
}

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === "--code") {
  process.stdout.write(fixtureCode() + "\n");
} else if (
  args.length === 0 ||
  (args.length === 1 &&
    [
      "--observer",
      "--dual-arr",
      "--draft-preview",
      "--draft-publication",
      "--draft-https-publication",
      "--dual-draft-https-publication",
      "--compare-copies",
      "--expired-candidates",
      "--episode-candidates",
      "--walkthrough",
      "--calendar",
      "--calendar-storage",
      "--monitoring-journal",
      "--oauth-grants",
      "--oauth-grants-storage",
    ].includes(args[0]))
) {
  try {
    await serveFixture({
      includeObserver: [
        "--observer",
        "--draft-publication",
        "--draft-https-publication",
        "--dual-draft-https-publication",
        "--walkthrough",
        "--calendar",
        "--calendar-storage",
        "--monitoring-journal",
        "--oauth-grants",
        "--oauth-grants-storage",
      ].includes(args[0]),
      calendar: ["--calendar", "--walkthrough", "--calendar-storage"].includes(
        args[0],
      ),
      calendarStorage: args[0] === "--calendar-storage",
      monitoringJournal: args[0] === "--monitoring-journal",
      oauth:
        args[0] === "--oauth-grants" || args[0] === "--oauth-grants-storage",
      oauthStorage: args[0] === "--oauth-grants-storage",
      dualArr: args[0] === "--dual-arr",
      draftPreview: [
        "--draft-preview",
        "--draft-publication",
        "--draft-https-publication",
        "--dual-draft-https-publication",
      ].includes(args[0]),
      draftPublication: [
        "--draft-publication",
        "--draft-https-publication",
        "--dual-draft-https-publication",
      ].includes(args[0]),
      draftHttpsPublication: [
        "--draft-https-publication",
        "--dual-draft-https-publication",
      ].includes(args[0]),
      dualHttpsPublication: args[0] === "--dual-draft-https-publication",
      compareCopies:
        args[0] === "--compare-copies" ||
        args[0] === "--expired-candidates" ||
        args[0] === "--walkthrough",
      expiredCandidates: args[0] === "--expired-candidates",
      episodeCandidates:
        args[0] === "--episode-candidates" || args[0] === "--walkthrough",
    });
  } catch {
    process.stderr.write(
      "Démonstration indisponible : construire le dépôt et vérifier les fixtures.\n",
    );
    process.exitCode = 1;
  }
} else {
  process.stderr.write(
    "Usage : node apps/server/test/local-demo-harness.mjs [--code | --observer | --dual-arr | --draft-preview | --draft-publication | --draft-https-publication | --dual-draft-https-publication | --compare-copies | --expired-candidates | --episode-candidates | --walkthrough | --calendar | --calendar-storage | --monitoring-journal | --oauth-grants | --oauth-grants-storage]\n",
  );
  process.exitCode = 2;
}
