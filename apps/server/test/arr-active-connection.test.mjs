import {
  seedFictionalConfirmedMfa,
  recordFictionalMfaSession,
} from "../../../packages/database/test/fictional-mfa-session.mjs";
/** Real loopback TLS, verified SQLite and the local HTTP entry point. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes, randomUUID } from "node:crypto";
import { Buffer } from "node:buffer";
import { readWebSessionDigest } from "@arrpilot/security";
import { createServer } from "node:http";
import { URL } from "node:url";
import { test } from "node:test";
import { acquireStartupDatabase } from "@arrpilot/database";
import { localPreviewFixture } from "./local-preview-fixture.mjs";
import { startArrHttpsDraftFixture } from "./arr-https-draft-fixture.mjs";
import { loadExternalSecretEnvelope } from "../dist/infrastructure/external-encryption-key.js";
import { observeQualityGoalGroup } from "../dist/application/private-quality-goal-group.js";
import { createQualityGoalScheduleWorker } from "../dist/application/quality-goal-schedule-worker.js";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import {
  createActiveArrConnections,
  activeArrBindingStore,
} from "../dist/application/active-arr-connection.js";
import {
  createLocalMcpAdminConsentCatalogue,
  createLocalMcpLibraryLists,
  createLocalMcpPersonalCalendar,
  createLocalMcpGroupedCalendar,
  createLocalMcpWatchCalendar,
  createLocalMcpLibraryOverview,
  createLocalMcpLibraryWatch,
  createLocalMcpLibraryQualityGoals,
} from "../dist/application/local-mcp-private-arr.js";
import { createLocalMcpCalendarSubscriptions } from "../dist/application/local-mcp-calendar-subscriptions.js";
import { createLocalMcpPrivateCatalogueEndpoint } from "../dist/http/local-mcp-private-catalogue-endpoint.js";
import { startLocalMcpPrivateCatalogueListener } from "../dist/http/local-mcp-private-catalogue-listener.js";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { createLocalWebLoginRoutes } from "../dist/http/local-web-login-routes.js";
import { resolveWebSession } from "../dist/application/resolve-web-session.js";

test("local Web activation and current grant bind real TLS reads and separate MCP scope", async (t) => {
  const cleanup = [];
  t.after(async () => {
    for (const work of cleanup.reverse()) await work();
  });
  const f = await localPreviewFixture(
    { after: (fn) => cleanup.push(fn) },
    { previousSessionLifetimeMs: 300_000 },
  );
  const vault = await loadExternalSecretEnvelope(f.env, "installation-v1", {
    privateFile: true,
  });
  const lease = await acquireStartupDatabase(f.file);
  assert.equal(lease.status, "verified");
  cleanup.push(() => lease.release());
  const fixtures = new Map();
  for (const [kind, copy] of [
    ["sonarr", false],
    ["radarr", false],
    ["sonarr", true],
  ]) {
    const fixture = await startArrHttpsDraftFixture(kind, {
      detailedLibrary: true,
      metadataLookup: kind === "radarr",
      calendarFixture: kind === "sonarr",
      shiftedCalendarFixture: copy,
      datedMovies: kind === "radarr",
      futureCalendarFixture: true,
      seasonCalendarFixture: kind === "sonarr",
    });
    cleanup.push(fixture.close);
    const draft = await lease.createArrDraft(
      f.adminId,
      {
        kind,
        name: copy ? "sonarr-copy" : kind,
        baseUrl: fixture.baseUrl,
        apiKey: fixture.apiKey,
      },
      vault,
    );
    assert.ok(draft);
    fixtures.set(draft.id, {
      fixture,
      draft,
      transport: fixture.bind(draft.id).fixtureTransport,
    });
  }
  const ids = [...fixtures.keys()];
  const trialIds = ids.slice(0, 2);
  const approval = {
    find(id) {
      const f = fixtures.get(id);
      return f
        ? {
            draftId: id,
            baseUrl: f.fixture.baseUrl,
            address: "127.0.0.1",
            keySha256: f.fixture.bind(id).digest.toString("hex"),
          }
        : null;
    },
    admit(id, url, addresses) {
      return fixtures.get(id)?.transport.admit(id, url, addresses) ?? null;
    },
  };
  const connect = createLocalVerifiedArrChannel(
    [...fixtures.values()].map(({ fixture }) => fixture.ca).join("\n"),
  );
  const options = {
    approval,
    store: lease,
    openEnvelope: vault.open,
    connect,
    qualityGoalSchedulerAvailable: () => true,
  };
  const activation = createActiveArrConnections(options);
  let routes;
  const server = createServer((req, res) => void routes(req, res));
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await listening;
  cleanup.push(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  const { port } = server.address(),
    origin = "http://127.0.0.1:" + port;
  routes = createLocalWebLoginRoutes({
    port,
    privateSourceSetup: true,
    activeConnections: activation,
    login: {
      beginBrowser: async () => null,
      completeBrowser: async () => null,
      cancelBrowser: async () => undefined,
    },
    resolveSession: (token) => resolveWebSession(token, lease.readWebSession),
    drafts: { list: lease.listArrDrafts, create: async () => null },
  });
  const cookie = "arrpilot-dev-session=" + f.previous;
  const list = await (
    await globalThis.fetch(origin + "/api/v1/demo/instance-drafts", {
      headers: { cookie },
    })
  ).json();
  assert.equal(list.activeConnectionsAvailable, true);
  const path = origin + "/api/v1/local/active-arr-connections";
  const send = (input, headers = { cookie, "x-arrpilot-csrf": list.csrf }) =>
    globalThis.fetch(path, {
      method: "POST",
      headers: { origin, "content-type": "application/json", ...headers },
      body: JSON.stringify(input),
    });
  assert.equal((await send({ action: "list" }, {})).status, 401);
  assert.equal((await send({ action: "list" }, { cookie })).status, 403);
  assert.equal(
    (await send({ action: "list", url: "https://invalid.invalid" })).status,
    400,
  );
  const run = async (input) => {
    const response = await send(input);
    assert.equal(response.status, 200);
    const raw = await response.text();
    for (const { fixture } of fixtures.values())
      assert.ok(!raw.includes(fixture.apiKey));
    return JSON.parse(raw);
  };
  const initialLayout = await run({ action: "dashboard-layout-read" });
  assert.equal(initialLayout.state, "dashboard-layout");
  assert.equal(initialLayout.result.layout.version, 0);
  const widgets = initialLayout.result.layout.widgets.map((v) => ({ ...v }));
  [widgets[0], widgets[1]] = [widgets[1], widgets[0]];
  widgets[0].visible = false;
  const changedLayout = await run({
    action: "dashboard-layout-save",
    expectedVersion: 0,
    widgets,
  });
  assert.equal(changedLayout.result.state, "saved");
  assert.equal(changedLayout.result.layout.version, 1);
  assert.deepEqual(
    (await run({ action: "list" })).dashboardLayout,
    changedLayout.result.layout,
  );
  assert.equal(
    (await run({ action: "dashboard-layout-reset", expectedVersion: 0 })).result
      .state,
    "conflict",
  );
  assert.equal(
    (
      await send({
        action: "dashboard-layout-save",
        expectedVersion: 1,
        widgets,
        actor: "foreign",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await send(
        { action: "dashboard-layout-reset", expectedVersion: 1 },
        { cookie },
      )
    ).status,
    403,
  );
  const resetLayout = await run({
    action: "dashboard-layout-reset",
    expectedVersion: 1,
  });
  assert.equal(resetLayout.result.layout.version, 2);
  assert.deepEqual(
    resetLayout.result.layout.widgets,
    initialLayout.result.layout.widgets,
  );
  const catalogue = createLocalMcpAdminConsentCatalogue(
    { ...options, store: activeArrBindingStore(options) },
    trialIds,
    async ({ token }) => tokens.get(token) ?? null,
    true,
  );
  cleanup.push(() => catalogue.consent.close());
  assert.deepEqual(await catalogue.readScope(f.adminId), new Set());
  const baselineLibraries = new Map();
  for (const [id, { fixture, draft }] of fixtures) {
    assert.equal(
      (await run({ action: "read", draftId: id })).state,
      "draft-changed",
    );
    const tested = await run({ action: "test", draftId: id });
    assert.equal(tested.state, "tested");
    assert.equal(tested.profiles, 1);
    assert.equal(tested.folders, 1);
    const revert = fixture.changeVersion();
    assert.equal(
      (await run({ action: "activate", draftId: id, proof: tested.proof }))
        .state,
      "stale",
    );
    revert();
    const fresh = await run({ action: "test", draftId: id });
    assert.equal(
      (await run({ action: "activate", draftId: id, proof: fresh.proof }))
        .state,
      "activated",
    );
    const before = fixture.countReads().received;
    assert.equal(
      (await run({ action: "activate", draftId: id, proof: fresh.proof }))
        .state,
      "stale",
    );
    assert.equal(fixture.countReads().received, before);
    const observed = await run({ action: "read", draftId: id });
    assert.equal(observed.state, "available");
    assert.equal(observed.kind, draft.kind);
    assert.equal(Object.values(observed.library)[0].length, 1);
    baselineLibraries.set(id, observed.library);
  }
  assert.deepEqual(await catalogue.readScope(f.adminId), new Set(trialIds));
  assert.equal((await run({ action: "list" })).items.length, 3);
  assert.deepEqual((await lease.listArrDrafts(f.adminId)).items, []);
  // The actual HTTP route resolves two different persisted Web sessions.
  // Both are local fixture administrators, but only one has both source grants.
  const secondId = "fixture-second-admin";
  const secondToken = "ws1_" + randomBytes(32).toString("base64url");
  const secondDigest = readWebSessionDigest(secondToken);
  const radarrId = ids.find((id) => fixtures.get(id).draft.kind === "radarr");
  const sonarrId = ids.find((id) => fixtures.get(id).draft.kind === "sonarr");
  const sonarrCopyId = ids.find(
    (id) => id !== sonarrId && fixtures.get(id).draft.kind === "sonarr",
  );
  assert.ok(radarrId && sonarrId && sonarrCopyId);
  try {
    f.withDb((db) => {
      const now = Date.now();
      db.prepare(
        "INSERT INTO user_accounts VALUES (?,?,1,'administrator',CURRENT_TIMESTAMP)",
      ).run(secondId, "second@example.invalid");
      seedFictionalConfirmedMfa(db, secondId, now - 1000);
      db.prepare("INSERT INTO web_sessions VALUES (?,?,?,?,?,?,NULL)").run(
        "fixture-second-session",
        secondId,
        secondDigest,
        now,
        now,
        now + 300_000,
      );
      recordFictionalMfaSession(db, secondId, "fixture-second-session");
      db.prepare("INSERT INTO arr_instance_grants VALUES (?,?,'read')").run(
        secondId,
        radarrId,
      );
    });
  } finally {
    secondDigest.fill(0);
  }
  const secondCookie = "arrpilot-dev-session=" + secondToken;
  const secondPage = await globalThis.fetch(
    origin + "/api/v1/demo/instance-drafts",
    {
      headers: { cookie: secondCookie },
    },
  );
  assert.equal(secondPage.status, 200);
  const secondCsrf = (await secondPage.json()).csrf;
  assert.notEqual(secondCsrf, list.csrf);
  assert.equal(
    (
      await send(
        { action: "list" },
        { cookie: secondCookie, "x-arrpilot-csrf": list.csrf },
      )
    ).status,
    403,
  );
  const secondRun = async (input) => {
    const response = await send(input, {
      cookie: secondCookie,
      "x-arrpilot-csrf": secondCsrf,
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  // Run the real SDK/HTTP tool boundary with isolated synthetic bearer
  // identities; this deliberately does not claim multi-account OIDC login.
  const tokens = new Map();
  const actors = [
    { id: f.adminId, session: f.previous, sources: trialIds },
    { id: secondId, session: secondToken, sources: [radarrId] },
  ].map((actor, index) => ({
    ...actor,
    token: randomBytes(32).toString("base64url"),
    clientId: "fixture-sdk-" + index,
    consentId: "fixture-consent-" + index,
  }));
  const oauth = {
    readConsent: catalogue.consent.read,
    revalidate: async ({ token }) => tokens.get(token) ?? null,
  };
  const mcpOptions = { ...options, store: activeArrBindingStore(options) };
  const listener = await startLocalMcpPrivateCatalogueListener(
    (resourceOrigin) => {
      for (const actor of actors) {
        tokens.set(actor.token, {
          token: actor.token,
          clientId: actor.clientId,
          resource: new URL("/mcp", resourceOrigin),
          scopes: ["library:read", "preferences:read", "preferences:write"],
          expiresAt: Math.floor(Date.now() / 1000) + 240,
          extra: { accountId: actor.id, consentId: actor.consentId },
        });
      }
      return createLocalMcpPrivateCatalogueEndpoint({
        resourceOrigin,
        issuer: resourceOrigin,
        verifier: {
          async verifyAccessToken(token) {
            const auth = tokens.get(token);
            if (!auth)
              throw new OAuthError(
                OAuthErrorCode.InvalidToken,
                "Invalid fixture token",
              );
            return auth;
          },
        },
        readPage: catalogue.readPage,
        readMixedAgenda: catalogue.readPage.readMixedAgenda,
        readSonarrCalendar: catalogue.readPage.readSonarrCalendar,
        readSeasonCalendar: catalogue.readPage.readSeasonCalendar,
        calendarSubscriptions: createLocalMcpCalendarSubscriptions(
          mcpOptions,
          oauth,
          catalogue.consent,
        ),
        libraryOverview: createLocalMcpLibraryOverview(mcpOptions, oauth),
        readPersonalCalendar: createLocalMcpPersonalCalendar(mcpOptions, oauth),
        readGroupedCalendar: createLocalMcpGroupedCalendar(mcpOptions, oauth),
        readWatchCalendar: createLocalMcpWatchCalendar(mcpOptions, oauth),
        libraryLists: createLocalMcpLibraryLists(
          mcpOptions,
          oauth,
          catalogue.consent,
        ),
        libraryQualityGoals: createLocalMcpLibraryQualityGoals(
          mcpOptions,
          oauth,
          catalogue.consent,
        ),
        libraryWatch: createLocalMcpLibraryWatch(
          mcpOptions,
          oauth,
          catalogue.consent,
        ),
      });
    },
  );
  cleanup.push(listener.close);
  const clients = [];
  for (const actor of actors) {
    assert.equal(
      await catalogue.consent.activate({
        id: actor.consentId,
        accountId: actor.id,
        clientId: actor.clientId,
        sources: actor.sources,
        preferencesRead: true,
        preferencesWrite: true,
        sessionDigest: () => readWebSessionDigest(actor.session),
        stillSignedIn: async () => true,
      }),
      true,
    );
    const client = new Client({ name: actor.clientId, version: "1.0.0" });
    clients.push(client);
    cleanup.push(() => client.close());
    await client.connect(
      new StreamableHTTPClientTransport(new URL("/mcp", listener.origin), {
        authProvider: { token: async () => actor.token },
      }),
    );
  }
  const [ownerSdk, recipientSdk] = clients;
  const calendarQuery = {
    sonarrSource: sonarrId,
    radarrSource: radarrId,
    window: { from: "2025-02-25", to: "2025-03-03", includeUnmonitored: true },
    page: 1,
    includeStatistics: true,
  };
  const webCalendar = await run({
    action: "calendar-overview",
    query: calendarQuery,
  });
  assert.equal(
    webCalendar.state,
    "calendar-overview",
    JSON.stringify(webCalendar),
  );
  assert.equal(webCalendar.result.state, "observed");
  assert.equal(webCalendar.result.statistics.kinds.episode, 3);
  assert.equal(webCalendar.result.statistics.kinds.digitalOn, 1);
  const sdkCalendar = await ownerSdk.callTool({
    name: "get_calendar_statistics",
    arguments: calendarQuery,
  });
  assert.deepEqual(sdkCalendar.structuredContent, webCalendar.result);
  const recipientCalendar = await recipientSdk.callTool({
    name: "get_calendar",
    arguments: calendarQuery,
  });
  assert.equal(recipientCalendar.structuredContent.state, "partial");
  assert.equal(
    recipientCalendar.structuredContent.statistics.sourceEvents.sonarr,
    null,
  );
  assert.equal(
    recipientCalendar.structuredContent.statistics.sourceEvents.radarr,
    1,
  );
  assert.ok(
    recipientCalendar.structuredContent.rows.every(
      (row) => row.kind === "movie-release",
    ),
  );
  const groupedQuery = {
    sources: [
      { source: sonarrId, kind: "sonarr" },
      { source: sonarrCopyId, kind: "sonarr" },
      { source: radarrId, kind: "radarr" },
    ],
    window: calendarQuery.window,
    page: 1,
  };
  const groupedWeb = await run({
    action: "grouped-calendar",
    query: groupedQuery,
  });
  assert.equal(
    groupedWeb.state,
    "grouped-calendar",
    JSON.stringify(groupedWeb),
  );
  assert.equal(groupedWeb.result.state, "observed");
  assert.equal(groupedWeb.result.totalMatches, 4);
  assert.equal(groupedWeb.result.totalCopies, 7);
  assert.deepEqual(
    groupedWeb.result.sources.map((s) => s.events),
    [3, 3, 1],
  );
  assert.equal(
    groupedWeb.result.groups.filter(
      (g) => g.dateConsistency === "different-declared-dates",
    ).length,
    1,
  );
  assert.ok(
    groupedWeb.result.groups
      .filter((g) => g.kind === "episode")
      .every((g) => g.copies.length === 2),
  );
  const sdkGroupedQuery = {
    ...groupedQuery,
    sources: groupedQuery.sources.filter((s) => s.source !== sonarrCopyId),
  };
  const sdkGroupedWeb = await run({
    action: "grouped-calendar",
    query: sdkGroupedQuery,
  });
  const groupedSdk = await ownerSdk.callTool({
    name: "get_grouped_calendar",
    arguments: sdkGroupedQuery,
  });
  assert.deepEqual(groupedSdk.structuredContent, sdkGroupedWeb.result);
  const unknownWatchQuery = {
    ...sdkGroupedQuery,
    watchScope: "exact-item",
    watchStatus: "unknown",
  };
  const unknownWatchWeb = await run({
    action: "watch-calendar",
    query: unknownWatchQuery,
  });
  const unknownWatchSdk = await ownerSdk.callTool({
    name: "get_watch_calendar",
    arguments: unknownWatchQuery,
  });
  assert.equal(
    unknownWatchWeb.state,
    "watch-calendar",
    JSON.stringify(unknownWatchWeb),
  );
  assert.deepEqual(unknownWatchSdk.structuredContent, unknownWatchWeb.result);
  assert.equal(unknownWatchSdk.structuredContent.totalCopies, 4);
  assert.equal(
    unknownWatchSdk.structuredContent.watch.sources.reduce(
      (n, s) => n + s.unknownWatch,
      0,
    ),
    4,
  );
  const unknownWatchBefore = fixtures
    .get(sonarrId)
    .fixture.countReads().received;
  assert.equal(
    (
      await recipientSdk.callTool({
        name: "get_watch_calendar",
        arguments: unknownWatchQuery,
      })
    ).isError,
    true,
  );
  assert.equal(
    fixtures.get(sonarrId).fixture.countReads().received,
    unknownWatchBefore,
  );

  const scopeOverflowBefore = fixtures
    .get(sonarrCopyId)
    .fixture.countReads().received;
  assert.equal(
    (
      await ownerSdk.callTool({
        name: "get_grouped_calendar",
        arguments: groupedQuery,
      })
    ).isError,
    true,
  );
  assert.equal(
    fixtures.get(sonarrCopyId).fixture.countReads().received,
    scopeOverflowBefore,
  );
  // A separate real SDK enrollment selects exactly the two Sonarr instances.
  // This proves deduplication through MCP without relaxing the two-source consent cap.
  let pairAuth;
  const pairCatalogue = createLocalMcpAdminConsentCatalogue(
    mcpOptions,
    [sonarrId, sonarrCopyId],
    async ({ token }) => (token === pairAuth?.token ? pairAuth : null),
    true,
  );
  cleanup.push(() => pairCatalogue.consent.close());
  const pairToken = randomBytes(32).toString("base64url"),
    pairClientId = "fixture-group-pair-client",
    pairConsentId = "fixture-group-pair-consent";
  const pairListener = await startLocalMcpPrivateCatalogueListener(
    (resourceOrigin) => {
      pairAuth = {
        token: pairToken,
        clientId: pairClientId,
        resource: new URL("/mcp", resourceOrigin),
        scopes: ["library:read"],
        expiresAt: Math.floor(Date.now() / 1000) + 240,
        extra: { accountId: f.adminId, consentId: pairConsentId },
      };
      return createLocalMcpPrivateCatalogueEndpoint({
        resourceOrigin,
        issuer: resourceOrigin,
        verifier: {
          async verifyAccessToken(token) {
            if (token !== pairToken)
              throw new OAuthError(
                OAuthErrorCode.InvalidToken,
                "Invalid pair token",
              );
            return pairAuth;
          },
        },
        readPage: pairCatalogue.readPage,
        readGroupedCalendar: createLocalMcpGroupedCalendar(mcpOptions, {
          readConsent: pairCatalogue.consent.read,
          revalidate: async ({ token }) =>
            token === pairToken ? pairAuth : null,
        }),
      });
    },
  );
  cleanup.push(pairListener.close);
  assert.equal(
    await pairCatalogue.consent.activate({
      id: pairConsentId,
      accountId: f.adminId,
      clientId: pairClientId,
      sources: [sonarrId, sonarrCopyId],
      sessionDigest: () => readWebSessionDigest(f.previous),
      stillSignedIn: async () => true,
    }),
    true,
  );
  const pairSdk = new Client({ name: pairClientId, version: "1.0.0" });
  cleanup.push(() => pairSdk.close());
  await pairSdk.connect(
    new StreamableHTTPClientTransport(new URL("/mcp", pairListener.origin), {
      authProvider: { token: async () => pairToken },
    }),
  );
  const duplicateQuery = {
    ...groupedQuery,
    sources: groupedQuery.sources.filter((s) => s.kind === "sonarr"),
  };
  const duplicateWeb = await run({
    action: "grouped-calendar",
    query: duplicateQuery,
  });
  const duplicateSdk = await pairSdk.callTool({
    name: "get_grouped_calendar",
    arguments: duplicateQuery,
  });
  assert.deepEqual(duplicateSdk.structuredContent, duplicateWeb.result);
  assert.equal(duplicateSdk.structuredContent.totalMatches, 3);
  assert.equal(duplicateSdk.structuredContent.totalCopies, 6);
  assert.equal(
    duplicateSdk.structuredContent.groups.filter(
      (g) => g.dateConsistency === "different-declared-dates",
    ).length,
    1,
  );
  const groupedReadBefore =
    fixtures.get(sonarrId).fixture.countReads().received +
    fixtures.get(sonarrCopyId).fixture.countReads().received;
  const groupedDenied = await recipientSdk.callTool({
    name: "get_grouped_calendar",
    arguments: sdkGroupedQuery,
  });
  assert.equal(groupedDenied.isError, true);
  const groupedPartial = await secondRun({
    action: "grouped-calendar",
    query: groupedQuery,
  });
  assert.equal(groupedPartial.result.state, "partial");
  assert.deepEqual(
    groupedPartial.result.sources.map((s) => s.events),
    [null, null, 1],
  );
  assert.equal(groupedPartial.result.groups[0].copies[0].source, radarrId);
  assert.equal(
    fixtures.get(sonarrId).fixture.countReads().received +
      fixtures.get(sonarrCopyId).fixture.countReads().received,
    groupedReadBefore,
  );
  const notMonitored = await run({
    action: "calendar-overview",
    query: { ...calendarQuery, monitoring: "unmonitored" },
  });
  assert.equal(notMonitored.result.totalMatches, 1);
  assert.equal(notMonitored.result.rows[0].episodeNumber, 2);
  const exported = await run({
    action: "calendar-export",
    query: { ...calendarQuery, monitoring: "unmonitored" },
  });
  assert.equal(exported.state, "calendar-export");
  assert.match(exported.ics, /BEGIN:VCALENDAR/);
  assert.match(exported.ics, /Calendar fixture unmonitored/);
  assert.doesNotMatch(
    exported.ics,
    /Calendar fixture premiere|Calendar fixture unknown/,
  );
  assert.deepEqual(
    await secondRun({ action: "calendar-export", query: calendarQuery }),
    { state: "denied" },
  );

  // The explicitly selected list is private and distinct from the ordinary agenda.
  const personalList = await run({
    action: "lists-save",
    draftId: sonarrId,
    confirmedByUser: true,
    operation: {
      action: "create",
      name: "Personal calendar fixture",
      kind: "watch-later",
    },
  });
  assert.equal(personalList.result.state, "saved");
  const personalId = personalList.result.list.id;
  const personalAdd = async (version, reference) =>
    run({
      action: "lists-save",
      draftId: sonarrId,
      confirmedByUser: true,
      operation: {
        action: "add-item",
        listId: personalId,
        expectedVersion: version,
        reference,
        title: null,
      },
    });
  assert.equal(
    (await personalAdd(1, { kind: "series", canonicalId: 401 })).result.state,
    "saved",
  );
  const personalQuery = { ...calendarQuery, listId: personalId };
  const ownPersonal = await run({
    action: "personal-calendar",
    query: personalQuery,
  });
  assert.equal(
    ownPersonal.state,
    "personal-calendar",
    JSON.stringify(ownPersonal),
  );
  assert.equal(ownPersonal.result.agenda.totalMatches, 3);
  assert.ok(ownPersonal.result.agenda.rows.every((r) => r.kind === "episode"));
  assert.deepEqual(ownPersonal.result.unidentifiedSourceRows, {
    sonarr: 0,
    radarr: 0,
  });
  assert.deepEqual(
    (
      await ownerSdk.callTool({
        name: "get_personal_calendar",
        arguments: personalQuery,
      })
    ).structuredContent,
    ownPersonal.result,
  );
  const addedFilm = await personalAdd(2, { kind: "film", canonicalId: 401 });
  assert.equal(addedFilm.result.state, "saved");
  const withFilm = await ownerSdk.callTool({
    name: "get_personal_calendar",
    arguments: personalQuery,
  });
  assert.equal(withFilm.structuredContent.agenda.totalMatches, 4);
  assert.equal(withFilm.structuredContent.list.version, 3);
  assert.doesNotMatch(
    JSON.stringify(withFilm),
    /canonicalId|Personal calendar fixture|recipients/,
  );
  const personalBeforeDenied =
    fixtures.get(sonarrId).fixture.countReads().received +
    fixtures.get(radarrId).fixture.countReads().received;
  assert.equal(
    (
      await recipientSdk.callTool({
        name: "get_personal_calendar",
        arguments: personalQuery,
      })
    ).isError,
    true,
  );
  assert.equal(
    (await secondRun({ action: "personal-calendar", query: personalQuery }))
      .state,
    "denied",
  );
  assert.equal(
    fixtures.get(sonarrId).fixture.countReads().received +
      fixtures.get(radarrId).fixture.countReads().received,
    personalBeforeDenied,
  );

  assert.equal(
    (
      await run({
        action: "lists-save",
        draftId: sonarrId,
        confirmedByUser: true,
        operation: { action: "delete", listId: personalId, expectedVersion: 3 },
      })
    ).result.state,
    "deleted",
  );
  assert.equal(
    (
      await ownerSdk.callTool({
        name: "get_personal_calendar",
        arguments: personalQuery,
      })
    ).isError,
    true,
  );

  const today = new Date().toISOString().slice(0, 10);
  const upcomingMovieQuery = {
    name: "get_upcoming_movies",
    arguments: {
      source: radarrId,
      window: { from: today, to: today, kind: "physicalOn" },
    },
  };
  const expectedMovie = await ownerSdk.callTool(upcomingMovieQuery);
  assert.equal(
    expectedMovie.structuredContent.totalMatches,
    1,
    JSON.stringify(expectedMovie),
  );
  assert.deepEqual(expectedMovie.structuredContent.rows[0].releaseDates, {
    physicalOn: today,
  });
  assert.equal(expectedMovie.structuredContent.releaseCoverage.considered, 1);
  assert.equal(
    (await recipientSdk.callTool(upcomingMovieQuery)).structuredContent
      .totalMatches,
    1,
  );
  const dates = await ownerSdk.callTool({
    name: "get_movie_release_dates",
    arguments: { source: radarrId, tmdbId: 401 },
  });
  assert.equal(dates.structuredContent.totalMatches, 1, JSON.stringify(dates));
  assert.deepEqual(dates.structuredContent.rows[0].releaseDates, {
    theatricalOn: "2025-02-01",
    digitalOn: "2025-03-01",
    physicalOn: today,
  });
  const upcomingEpisodeQuery = {
    name: "get_upcoming_episodes",
    arguments: { source: sonarrId, window: { from: today, to: today } },
  };
  const episodes = await ownerSdk.callTool(upcomingEpisodeQuery);
  assert.equal(
    episodes.structuredContent.totalMatches,
    1,
    JSON.stringify(episodes),
  );
  assert.equal(
    episodes.structuredContent.rows[0].episodeTitle,
    "Upcoming synthetic episode",
  );
  assert.equal(
    (await recipientSdk.callTool(upcomingEpisodeQuery)).isError,
    true,
  );
  const recent = await ownerSdk.callTool({
    name: "get_recent_releases",
    arguments: { ...calendarQuery, window: { from: today, to: today } },
  });
  assert.equal(
    recent.structuredContent.totalMatches,
    2,
    JSON.stringify(recent),
  );
  assert.equal(recent.structuredContent.statistics.kinds.episode, 1);
  assert.equal(recent.structuredContent.statistics.kinds.physicalOn, 1);

  const seasonCatalogue = await ownerSdk.callTool({
    name: "read_local_arr_catalogue_page",
    arguments: { source: sonarrId, includeEpisodeRefs: true },
  });
  const seasonRef = seasonCatalogue.structuredContent.rows[0].episodeRef;
  assert.match(seasonRef, /^eps_[A-Za-z0-9_-]{43}$/);
  const scopeSeason = { source: sonarrId, episodeRef: seasonRef };
  const seasonSchedule = await ownerSdk.callTool({
    name: "get_season_schedule",
    arguments: { ...scopeSeason, season: 3 },
  });
  assert.equal(
    seasonSchedule.structuredContent.totalMatches,
    2,
    JSON.stringify(seasonSchedule),
  );
  assert.deepEqual(
    seasonSchedule.structuredContent.rows.map((row) => row.declaredFinale),
    ["midseason", "season"],
  );
  assert.equal(seasonSchedule.structuredContent.rows[0].airDateUtc, null);
  const premiere = await ownerSdk.callTool({
    name: "get_upcoming_seasons",
    arguments: {
      ...scopeSeason,
      window: { from: today, to: today, includeUnmonitored: true },
    },
  });
  assert.equal(
    premiere.structuredContent.totalMatches,
    1,
    JSON.stringify(premiere),
  );
  assert.equal(premiere.structuredContent.rows[0].seasonNumber, 2);
  assert.equal(premiere.structuredContent.rows[0].episodeMonitored, false);
  assert.equal(premiere.structuredContent.rows[0].timing, "today-declared-day");
  const finales = await ownerSdk.callTool({
    name: "get_season_finales",
    arguments: scopeSeason,
  });
  assert.equal(finales.structuredContent.totalMatches, 2);
  assert.ok(finales.structuredContent.counts.unknown > 0);
  const complete = await ownerSdk.callTool({
    name: "get_completed_seasons",
    arguments: scopeSeason,
  });
  assert.equal(
    complete.structuredContent.totalMatches,
    1,
    JSON.stringify(complete),
  );
  assert.equal(complete.structuredContent.rows[0].seasonNumber, 3);
  assert.equal(complete.structuredContent.rows[0].declaredEpisodes, 2);
  assert.equal(complete.structuredContent.counts.unknown, 1);
  const webCatalogue = await run({ action: "read", draftId: sonarrId });
  const webProof = webCatalogue.episodeSelections["21"];
  assert.match(webProof, /^[0-9]{13}[.][a-f0-9]{64}$/);
  const webSeason = (query) => ({
    action: "season-calendar",
    draftId: sonarrId,
    seriesId: 21,
    selection: webProof,
    query: { source: sonarrId, ...query },
  });
  for (const [query, mcp] of [
    [{ mode: "schedule", season: 3 }, seasonSchedule],
    [
      {
        mode: "upcoming",
        window: { from: today, to: today, includeUnmonitored: true },
      },
      premiere,
    ],
    [{ mode: "finales", includeSpecials: false }, finales],
    [{ mode: "completed" }, complete],
  ]) {
    const web = await run(webSeason(query));
    assert.equal(web.state, "season-calendar", JSON.stringify(web));
    assert.deepEqual(web.result.rows, mcp.structuredContent.rows);
    assert.deepEqual(web.result.counts, mcp.structuredContent.counts);
  }
  const webBeforeDenied = fixtures.get(sonarrId).fixture.countReads().received;
  assert.equal(
    (await secondRun(webSeason({ mode: "completed" }))).state,
    "denied",
  );
  assert.equal(
    (
      await run({
        ...webSeason({ mode: "completed" }),
        selection: "1790000000000." + "a".repeat(64),
      })
    ).state,
    "denied",
  );
  assert.equal(
    (await run({ ...webSeason({ mode: "completed" }), seriesId: 22 })).state,
    "denied",
  );
  assert.equal(
    fixtures.get(sonarrId).fixture.countReads().received,
    webBeforeDenied,
  );
  const beforeDeniedSeason = fixtures
    .get(sonarrId)
    .fixture.countReads().received;
  for (const [client, args] of [
    [recipientSdk, scopeSeason],
    [ownerSdk, { ...scopeSeason, episodeRef: "eps_" + "x".repeat(43) }],
  ]) {
    const denied = await client.callTool({
      name: "get_season_finales",
      arguments: args,
    });
    assert.equal(denied.isError, true);
  }
  assert.equal(
    fixtures.get(sonarrId).fixture.countReads().received,
    beforeDeniedSeason,
  );

  const subSelection = {
    sonarr: sonarrId,
    radarr: radarrId,
    horizon: 30,
    lifetimeDays: 10,
    includeUnmonitored: true,
    filters: {
      eventKind: "episode",
      fileState: "none",
      monitoring: "monitored",
    },
  };
  const webSubscription = await run({
    action: "calendar-subscription-issue",
    query: subSelection,
    confirmedByUser: true,
  });
  assert.equal(
    webSubscription.state,
    "calendar-subscription-issued",
    JSON.stringify(webSubscription),
  );
  assert.match(
    webSubscription.feedPath,
    /^\/api\/v1\/local\/calendar-feed\/[A-Za-z0-9_-]{43}\.ics$/,
  );
  const feed = await globalThis.fetch(origin + webSubscription.feedPath);
  assert.equal(feed.status, 200);
  assert.equal(feed.headers.get("cache-control"), "no-store");
  const issuedCalendar = await feed.text();
  assert.match(issuedCalendar, /Upcoming synthetic episode/);
  assert.doesNotMatch(issuedCalendar, /Film fictif/);
  assert.deepEqual(webSubscription.subscription.filters, subSelection.filters);
  const hiddenSubs = await secondRun({ action: "calendar-subscriptions-list" });
  assert.deepEqual(hiddenSubs.result, []);
  const mcpList = await ownerSdk.callTool({
    name: "list_calendar_subscriptions",
    arguments: {},
  });
  assert.equal(mcpList.structuredContent.subscriptions.length, 1);
  assert.deepEqual(
    mcpList.structuredContent.subscriptions[0].filters,
    subSelection.filters,
  );
  assert.doesNotMatch(JSON.stringify(mcpList), /calendar-feed|secret|digest/);
  assert.equal(
    (
      await recipientSdk.callTool({
        name: "create_calendar_subscription",
        arguments: { selection: subSelection, confirmedByUser: true },
      })
    ).isError,
    true,
  );
  const mcpCreated = await ownerSdk.callTool({
    name: "create_calendar_subscription",
    arguments: { selection: subSelection, confirmedByUser: true },
  });
  assert.equal(
    mcpCreated.structuredContent.requiresWebRotation,
    true,
    JSON.stringify(mcpCreated),
  );
  assert.doesNotMatch(
    JSON.stringify(mcpCreated),
    /calendar-feed|secret|digest/,
  );
  const rotated = await run({
    action: "calendar-subscription-rotate",
    id: mcpCreated.structuredContent.subscription.id,
    confirmedByUser: true,
  });
  assert.equal(rotated.state, "calendar-subscription-issued");
  assert.equal(
    (
      await ownerSdk.callTool({
        name: "revoke_calendar_subscription",
        arguments: {
          id: mcpCreated.structuredContent.subscription.id,
          confirmedByUser: true,
        },
      })
    ).structuredContent.revoked,
    true,
  );
  assert.equal((await globalThis.fetch(origin + rotated.feedPath)).status, 404);
  assert.equal(
    (
      await run({
        action: "calendar-subscription-revoke",
        id: webSubscription.subscription.id,
        confirmedByUser: true,
      })
    ).state,
    "calendar-subscription-revoked",
  );
  assert.equal(
    (await globalThis.fetch(origin + webSubscription.feedPath)).status,
    404,
  );

  const sdkReadList = (client, source, listId) =>
    client.callTool({
      name: "read_personal_lists",
      arguments: { source, operation: { action: "read", listId, page: 1 } },
    });
  const sdkReadWatch = (client, source, target) =>
    client.callTool({
      name: "get_watch_status",
      arguments: { source, target },
    });
  const film = { kind: "film", canonicalId: 401 };
  const totalReads = () =>
    [...fixtures.values()].reduce(
      (sum, { fixture }) => sum + fixture.countReads().received,
      0,
    );
  const webQuery = {
    action: "library-search",
    query: { sources: [radarrId] },
    exportFormat: "csv",
  };
  const authorizedExport = await secondRun(webQuery);
  assert.equal(authorizedExport.state, "library-search");
  assert.equal(authorizedExport.exported.format, "csv");
  assert.equal(
    authorizedExport.exported.rowCount,
    authorizedExport.result.rows.length,
  );
  assert.equal(authorizedExport.exported.rowCount, 1);
  assert.ok(authorizedExport.exported.csv.includes('"summary"'));
  const beforeDeniedExport = totalReads();
  assert.deepEqual(
    await secondRun({ ...webQuery, query: { sources: [sonarrId] } }),
    { state: "denied" },
  );
  assert.equal(totalReads(), beforeDeniedExport);
  const movieStats = await secondRun({
    action: "library-statistics",
    draftId: radarrId,
  });
  assert.equal(movieStats.state, "library-statistics");
  assert.equal(
    movieStats.result.runtime.buckets.find((b) => b.band === "91-120").count,
    1,
  );
  assert.deepEqual(movieStats.result.technical.videoCodecs.buckets, [
    { value: "hevc", count: 1 },
  ]);
  assert.deepEqual(movieStats.result.technical.audioLanguages.buckets, [
    { value: "fra", count: 1 },
  ]);
  assert.equal(movieStats.result.technical.audioLanguages.partialFiles, 1);
  assert.equal(movieStats.result.technical.audioCodecs.taggedFiles, 1);
  assert.ok(!JSON.stringify(movieStats).includes("private-stats-file"));
  assert.deepEqual(movieStats.result.quality.qualityIds.buckets, [
    { id: 5, count: 1 },
  ]);
  assert.deepEqual(movieStats.result.quality.customFormatIds.buckets, [
    { id: 17, count: 1 },
    { id: 22, count: 1 },
  ]);
  assert.deepEqual(movieStats.result.quality.scoreSigns, {
    negative: 1,
    zero: 0,
    positive: 0,
    unknown: 0,
  });
  assert.ok(!JSON.stringify(movieStats).includes("private format name"));
  const qualitySearch = await secondRun({
    action: "library-search",
    query: {
      sources: [radarrId],
      filters: {
        fileQualityId: 5,
        customFormatId: 17,
        maxCustomFormatScore: 0,
      },
    },
    exportFormat: "csv",
  });
  assert.equal(qualitySearch.state, "library-search");
  assert.equal(qualitySearch.result.total, 1);
  assert.deepEqual(qualitySearch.result.rows[0].fileQualityMetadata, {
    qualityId: 5,
    customFormatIds: [17, 22],
    customFormatScore: -5,
  });
  assert.ok(qualitySearch.exported.csv.includes('"file_quality_metadata"'));

  const mcpMovieStats = await recipientSdk.callTool({
    name: "get_library_statistics",
    arguments: { sources: [radarrId] },
  });
  assert.notEqual(mcpMovieStats.isError, true);
  assert.deepEqual(
    mcpMovieStats.structuredContent.sources[0].statistics.technical,
    movieStats.result.technical,
  );
  assert.deepEqual(
    mcpMovieStats.structuredContent.sources[0].statistics.quality,
    movieStats.result.quality,
  );
  assert.deepEqual(
    mcpMovieStats.structuredContent.sources[0].statistics.runtime,
    movieStats.result.runtime,
  );
  const webSeriesStats = await run({
    action: "library-statistics",
    draftId: sonarrId,
  });
  assert.equal(webSeriesStats.state, "library-statistics");
  assert.deepEqual(webSeriesStats.result.seriesStructure.seasonDeclarations, {
    knownSeries: 1,
    unknownSeries: 0,
    declaredCount: "3",
    seriesWithSpecials: 1,
  });
  assert.deepEqual(webSeriesStats.result.seriesStructure.episodeDeclarations, {
    knownSeries: 1,
    unknownSeries: 0,
    declaredCount: "5",
  });
  assert.deepEqual(webSeriesStats.result.seriesStructure.declaredCoverage, {
    equal: 0,
    below: 1,
    empty: 0,
    unknown: 0,
  });
  const ownerMetrics = await ownerSdk.callTool({
    name: "get_library_statistics",
    arguments: { sources: [sonarrId, radarrId] },
  });
  assert.notEqual(ownerMetrics.isError, true);
  assert.deepEqual(
    ownerMetrics.structuredContent.sources.find((s) => s.source === sonarrId)
      .statistics.seriesStructure,
    webSeriesStats.result.seriesStructure,
  );
  const beforeDeniedMetrics = totalReads();
  assert.deepEqual(
    await secondRun({ action: "library-statistics", draftId: sonarrId }),
    { state: "denied" },
  );
  assert.equal(
    (
      await recipientSdk.callTool({
        name: "get_library_statistics",
        arguments: { sources: [sonarrId] },
      })
    ).isError,
    true,
  );
  assert.equal(totalReads(), beforeDeniedMetrics);
  // Exact personal goals through real authenticated Web and SDK routes; the
  // synthetic Arr fixture provides stable declared file/profile evidence.
  const goalTargets = [
    { source: radarrId, target: { kind: "film", movieId: 21, tmdbId: 401 } },
  ];
  const radix = fixtures.get(radarrId).fixture;
  const goalWrites = radix.countMovieMonitoringPuts() + radix.countMoviePosts();
  const goalQuery = {
    criterion: "configured-quality-and-format-target",
    dueOn: "2027-01-31",
    targets: goalTargets,
    confirmedByUser: true,
  };
  const ownerGoal = await run({
    action: "quality-goal-create",
    query: goalQuery,
  });
  assert.equal(ownerGoal.state, "quality-goal");
  assert.equal(ownerGoal.result.state, "created");
  const goalId = ownerGoal.result.goalId,
    goalRead = { goalId, sources: [radarrId] };
  const goalReadCall = { name: "get_quality_goal", arguments: goalRead };
  const beforeGoalReads = totalReads();
  assert.deepEqual(
    await secondRun({ action: "quality-goal-read", query: goalRead }),
    { state: "denied" },
  );
  assert.equal((await recipientSdk.callTool(goalReadCall)).isError, true);
  const ownerView = await ownerSdk.callTool(goalReadCall);
  assert.equal(ownerView.structuredContent.goal.id, goalId);
  assert.equal(ownerView.structuredContent.goal.progress, null);
  assert.doesNotMatch(
    JSON.stringify(ownerView),
    /profileRevision|sourceRevision|activationId|private-stats-file/u,
  );
  assert.equal(totalReads(), beforeGoalReads);
  const evaluation = await ownerSdk.callTool({
    name: "evaluate_quality_goal",
    arguments: { ...goalRead, expectedVersion: 1, confirmedByUser: true },
  });
  assert.notEqual(evaluation.isError, true);
  assert.equal(evaluation.structuredContent.goal.progress.notMet, 1);
  assert.equal(evaluation.structuredContent.goal.progress.met, 0);
  const ownerWebView = await run({
    action: "quality-goal-read",
    query: goalRead,
  });
  assert.deepEqual(ownerWebView.result.goal, evaluation.structuredContent.goal);
  // Explicit Web opt-in, read-only SDK metadata, then real claim evaluation
  // over the same isolated TLS Arr. No OAuth session is used by the worker.
  const noticePrefQuery = {
    ...goalRead,
    expectedVersion: 0,
    mode: "internal",
    confirmedByUser: true,
  };
  const noticePref = await ownerSdk.callTool({
    name: "set_quality_goal_notification_preference",
    arguments: noticePrefQuery,
  });
  assert.equal(noticePref.structuredContent.preference.mode, "internal");
  assert.equal(
    (
      await recipientSdk.callTool({
        name: "get_quality_goal_notification_preference",
        arguments: goalRead,
      })
    ).isError,
    true,
  );
  const scheduleInput = {
    ...goalRead,
    expectedDefinitionVersion: 1,
    expectedScheduleVersion: 0,
    mode: "daily",
    confirmedByUser: true,
  };
  const schedRead = { name: "get_quality_goal_schedule", arguments: goalRead };
  assert.equal(
    (await ownerSdk.callTool(schedRead)).structuredContent.schedule,
    null,
  );
  assert.equal((await recipientSdk.callTool(schedRead)).isError, true);
  const enabled = await run({
    action: "quality-goal-configure-schedule",
    query: scheduleInput,
  });
  assert.equal(enabled.result.schedule.status, "enabled");
  assert.equal(enabled.result.schedule.version, 1);
  assert.equal(
    (await ownerSdk.callTool(schedRead)).structuredContent.schedule.version,
    1,
  );
  f.withDb((db) =>
    db
      .prepare(
        "UPDATE library_quality_goal_schedules SET next_due_at_ms=? WHERE goal_id=?",
      )
      .run(Date.now(), goalId),
  );
  const worker = createQualityGoalScheduleWorker({
    store: lease,
    approval,
    openEnvelope: vault.open,
    connect,
    qualified: () => true,
  });
  assert.equal((await worker()).state, "finished");
  assert.equal(
    (await ownerSdk.callTool(goalReadCall)).structuredContent.goal.progress
      .notMet,
    1,
  );
  assert.equal((await worker()).state, "idle");
  radix.setReferenceScenario("profile-renamed");
  f.withDb((db) =>
    db
      .prepare(
        "UPDATE library_quality_goal_schedules SET next_due_at_ms=? WHERE goal_id=?",
      )
      .run(Date.now(), goalId),
  );
  assert.equal((await worker()).state, "suspended");
  assert.equal(
    (await ownerSdk.callTool(schedRead)).structuredContent.schedule.reason,
    "profile-changed",
  );
  assert.equal((await worker()).state, "idle");
  const noticeQuery = { sources: [radarrId], page: 1, unreadOnly: false };
  const inbox = await ownerSdk.callTool({
    name: "get_quality_goal_notifications",
    arguments: noticeQuery,
  });
  assert.equal(inbox.structuredContent.unread, 1);
  assert.equal(inbox.structuredContent.notices[0].code, "profile-changed");
  const recipientInbox = await recipientSdk.callTool({
    name: "get_quality_goal_notifications",
    arguments: noticeQuery,
  });
  assert.equal(recipientInbox.structuredContent.total, 0);
  const overviewQuery = { sources: [radarrId, sonarrId], days: 7 };
  const sourceNoticeIds = [randomUUID(), randomUUID()];
  f.withDb((db) => {
    const seed = db.prepare(
      "INSERT INTO arr_notification_events VALUES(?,?,?,?,?,?,?,?,?,?)",
    );
    for (const [index, source] of overviewQuery.sources.entries()) {
      const binding = db
        .prepare(
          "SELECT activation_id FROM arr_instance_connections WHERE instance_id=?",
        )
        .get(source);
      db.prepare(
        "INSERT OR REPLACE INTO arr_notification_preferences VALUES(?,?,'health','individual')",
      ).run(f.adminId, source);
      seed.run(
        sourceNoticeIds[index],
        "notification-overview-fixture-" + index,
        source,
        binding.activation_id,
        "health",
        "native-health-warning",
        "opened",
        "warning",
        Date.now() - 50 - index,
        null,
      );
    }
  });
  const overviewReads = totalReads();
  const webOverview = await run({
    action: "notification-overview",
    query: overviewQuery,
  });
  assert.equal(
    webOverview.state,
    "notification-overview",
    JSON.stringify(webOverview),
  );
  assert.deepEqual(
    webOverview.result.sources.map((s) => s.source),
    overviewQuery.sources,
  );
  assert.equal(webOverview.result.goals.unread, 1);
  assert.equal(webOverview.result.goals.retentionDays, 366);
  for (const id of sourceNoticeIds)
    assert.ok(
      webOverview.result.items.some(
        (i) =>
          i.kind === "source" && i.event.id === id && i.event.readAtMs === null,
      ),
    );
  assert.ok(
    webOverview.result.items.some(
      (i) =>
        i.kind === "goal" &&
        i.notice.id === inbox.structuredContent.notices[0].id,
    ),
  );
  const mcpOverview = await ownerSdk.callTool({
    name: "get_notification_overview",
    arguments: overviewQuery,
  });
  assert.equal(
    mcpOverview.structuredContent.state,
    "overview",
    JSON.stringify(mcpOverview),
  );
  assert.deepEqual(
    mcpOverview.structuredContent.items,
    webOverview.result.items,
  );
  assert.equal(
    (
      await recipientSdk.callTool({
        name: "get_notification_overview",
        arguments: overviewQuery,
      })
    ).isError,
    true,
  );
  assert.deepEqual(
    await secondRun({ action: "notification-overview", query: overviewQuery }),
    { state: "denied" },
  );
  const recipientOverview = await recipientSdk.callTool({
    name: "get_notification_overview",
    arguments: { sources: [radarrId], days: 7 },
  });
  assert.equal(recipientOverview.structuredContent.goals.total, 0);
  assert.equal(
    await run({
      action: "notification-mark",
      draftId: radarrId,
      eventId: sourceNoticeIds[0],
    }).then((r) => r.state),
    "notification-saved",
  );
  const reread = await ownerSdk.callTool({
    name: "get_notification_overview",
    arguments: overviewQuery,
  });
  assert.ok(
    reread.structuredContent.items.find(
      (i) => i.kind === "source" && i.event.id === sourceNoticeIds[0],
    ).event.readAtMs,
  );
  assert.equal(totalReads(), overviewReads);
  const marked = await run({
    action: "quality-goal-mark-notice",
    query: { id: inbox.structuredContent.notices[0].id, sources: null },
  });
  assert.equal(marked.result.state, "marked");
  assert.equal(
    (
      await ownerSdk.callTool({
        name: "get_quality_goal_notifications",
        arguments: noticeQuery,
      })
    ).structuredContent.unread,
    0,
  );

  radix.setReferenceScenario("normal");
  const disabled = await ownerSdk.callTool({
    name: "configure_quality_goal_schedule",
    arguments: { ...scheduleInput, expectedScheduleVersion: 2, mode: "off" },
  });
  assert.equal(disabled.structuredContent.schedule.status, "disabled");
  assert.equal(disabled.structuredContent.schedule.version, 3);
  radix.setReferenceScenario("profile-renamed");
  const changed = await run({
    action: "quality-goal-refresh",
    query: { ...goalRead, expectedVersion: 1, confirmedByUser: true },
  });
  assert.equal(changed.result.goal.progress.profileChanged, 1);
  assert.equal(changed.result.goal.progress.met, 0);
  radix.setReferenceScenario("normal");
  const groupRef = { kind: "radarr-instance", source: radarrId };
  const preview = await run({
    action: "quality-goal-preview-group",
    query: groupRef,
  });
  assert.equal(preview.result.state, "observed");
  assert.deepEqual(preview.result.targets, goalTargets);
  const sdkPreview = await ownerSdk.callTool({
    name: "preview_quality_goal_group",
    arguments: groupRef,
  });
  assert.deepEqual(sdkPreview.structuredContent, preview.result);
  const foreignGroupBefore = totalReads();
  assert.equal(
    (
      await recipientSdk.callTool({
        name: "preview_quality_goal_group",
        arguments: {
          kind: "sonarr-series",
          source: sonarrId,
          seriesId: 21,
          tvdbId: 401,
        },
      })
    ).isError,
    true,
  );
  assert.equal(totalReads(), foreignGroupBefore);
  const groupCreated = await run({
    action: "quality-goal-create",
    query: { ...goalQuery, criterion: "declared-file", group: groupRef },
  });
  assert.equal(groupCreated.result.state, "created");
  const groupedId = groupCreated.result.goalId,
    groupedRead = { goalId: groupedId, sources: [radarrId] };
  assert.equal(
    (
      await ownerSdk.callTool({
        name: "set_quality_goal_notification_preference",
        arguments: { ...noticePrefQuery, ...groupedRead },
      })
    ).structuredContent.preference.mode,
    "internal",
  );
  assert.equal(
    (
      await run({
        action: "quality-goal-configure-schedule",
        query: { ...scheduleInput, ...groupedRead },
      })
    ).result.schedule.status,
    "enabled",
  );
  const dueGroup = () =>
    f.withDb((db) =>
      db
        .prepare(
          "UPDATE library_quality_goal_schedules SET next_due_at_ms=? WHERE goal_id=?",
        )
        .run(Date.now(), groupedId),
    );
  dueGroup();
  assert.equal((await worker()).state, "finished");
  const reviewed = (
    await ownerSdk.callTool({
      name: "get_quality_goal",
      arguments: groupedRead,
    })
  ).structuredContent.goal;
  assert.equal(reviewed.group.state, "reviewed");
  assert.equal(reviewed.progress.total, 1);
  radix.setReferenceScenario("group-member-added");
  dueGroup();
  assert.equal((await worker()).state, "suspended");
  const reviewedChanged = (
    await ownerSdk.callTool({
      name: "get_quality_goal",
      arguments: groupedRead,
    })
  ).structuredContent.goal;
  assert.equal(reviewedChanged.group.state, "review-required");
  assert.deepEqual(reviewedChanged.targets, reviewed.targets);
  assert.deepEqual(reviewedChanged.progress, reviewed.progress);
  assert.equal(
    (
      await ownerSdk.callTool({
        name: "get_quality_goal_schedule",
        arguments: groupedRead,
      })
    ).structuredContent.schedule.reason,
    "goal-changed",
  );
  assert.equal(
    (
      await ownerSdk.callTool({
        name: "get_quality_goal_notifications",
        arguments: noticeQuery,
      })
    ).structuredContent.notices.some(
      (n) => n.code === "group-changed" && n.goalId === groupedId,
    ),
    true,
  );
  radix.setReferenceScenario("normal");
  assert.equal(
    (
      await run({
        action: "quality-goal-manage",
        query: {
          ...groupedRead,
          action: "delete",
          expectedVersion: 1,
          confirmedByUser: true,
        },
      })
    ).result.state,
    "deleted",
  );
  const ownSecond = await recipientSdk.callTool({
    name: "create_quality_goal",
    arguments: { ...goalQuery, criterion: "declared-file" },
  });
  assert.notEqual(ownSecond.isError, true);
  const secondGoalId = ownSecond.structuredContent.goalId;
  assert.deepEqual(
    await run({
      action: "quality-goal-read",
      query: { goalId: secondGoalId, sources: [radarrId] },
    }),
    { state: "denied" },
  );
  const ownList = await recipientSdk.callTool({
    name: "get_quality_goals",
    arguments: { sources: [radarrId], page: 1 },
  });
  assert.equal(ownList.structuredContent.total, 1);
  assert.equal(ownList.structuredContent.goals[0].id, secondGoalId);
  const deniedGoalBefore = totalReads();
  assert.equal(
    (
      await recipientSdk.callTool({
        name: "create_quality_goal",
        arguments: {
          ...goalQuery,
          targets: [
            {
              source: sonarrId,
              target: {
                kind: "episode",
                seriesId: 21,
                episodeId: 91,
                seasonNumber: 1,
                episodeNumber: 1,
              },
            },
          ],
        },
      })
    ).isError,
    true,
  );
  assert.equal(totalReads(), deniedGoalBefore);
  assert.equal(
    radix.countMovieMonitoringPuts() + radix.countMoviePosts(),
    goalWrites,
  );
  const beforeList = totalReads();
  const writeList = (operation) =>
    run({
      action: "lists-save",
      draftId: radarrId,
      confirmedByUser: true,
      operation,
    });
  const created = await writeList({
    action: "create",
    name: "Shared fixture",
    kind: "custom",
  });
  assert.equal(created.result.state, "saved");
  const listId = created.result.list.id;
  const readList = {
    action: "lists-read",
    draftId: radarrId,
    operation: { action: "read", listId, page: 1 },
  };
  assert.deepEqual(await secondRun(readList), { state: "denied" });
  assert.equal(
    (await sdkReadList(recipientSdk, radarrId, listId)).isError,
    true,
  );
  assert.equal(
    (await sdkReadList(ownerSdk, radarrId, listId)).structuredContent.list
      .owned,
    true,
  );
  const added = await writeList({
    action: "add-item",
    listId,
    expectedVersion: 1,
    reference: film,
    title: null,
  });
  assert.equal(added.result.state, "saved");
  const shared = await writeList({
    action: "share",
    listId,
    expectedVersion: 2,
    recipientId: secondId,
  });
  assert.equal(shared.result.state, "saved");
  const sharedView = await secondRun(readList);
  assert.equal(sharedView.result.list.canEdit, false);
  assert.deepEqual(sharedView.result.recipients, []);
  assert.equal(sharedView.result.items[0].canonicalId, 401);
  const sdkShared = await sdkReadList(recipientSdk, radarrId, listId);
  assert.equal(sdkShared.structuredContent.list.canEdit, false);
  assert.deepEqual(sdkShared.structuredContent.recipients, []);
  assert.equal(sdkShared.structuredContent.items[0].canonicalId, 401);
  assert.equal(
    (await sdkReadList(recipientSdk, sonarrId, listId)).isError,
    true,
  );
  assert.deepEqual(await secondRun({ ...readList, draftId: sonarrId }), {
    state: "denied",
  });
  const watchRead = { action: "watch-read", draftId: radarrId, target: film };
  const watchSave = {
    action: "watch-save",
    draftId: radarrId,
    target: film,
    confirmedByUser: true,
    expectedVersion: 0,
  };
  assert.equal((await secondRun(watchRead)).result.entry.status, "unknown");
  assert.equal(
    (await run({ ...watchSave, status: "watched" })).result.entry.status,
    "watched",
  );
  assert.equal((await secondRun(watchRead)).result.entry.status, "unknown");
  assert.equal(
    (await secondRun({ ...watchSave, status: "in-progress" })).result.entry
      .status,
    "in-progress",
  );
  assert.equal((await run(watchRead)).result.entry.status, "watched");
  assert.equal(
    (await sdkReadWatch(ownerSdk, radarrId, film)).structuredContent.entry
      .status,
    "watched",
  );
  assert.equal(
    (await sdkReadWatch(recipientSdk, radarrId, film)).structuredContent.entry
      .status,
    "in-progress",
  );
  assert.equal(
    (await sdkReadWatch(recipientSdk, sonarrId, film)).isError,
    true,
  );
  // A separate SDK writer updates only its own persisted watch declaration.
  const sdkSaved = await recipientSdk.callTool({
    name: "set_watch_status",
    arguments: {
      source: radarrId,
      target: film,
      status: "abandoned",
      expectedVersion: 1,
      confirmedByUser: true,
    },
  });
  assert.equal(sdkSaved.structuredContent.entry.status, "abandoned");
  assert.equal((await secondRun(watchRead)).result.entry.status, "abandoned");
  assert.equal(
    (await sdkReadWatch(ownerSdk, radarrId, film)).structuredContent.entry
      .status,
    "watched",
  );
  assert.equal(totalReads(), beforeList);
  const watchedQuery = {
    ...sdkGroupedQuery,
    watchStatus: "watched",
    watchScope: "exact-item",
  };
  const watched = await ownerSdk.callTool({
    name: "get_watch_calendar",
    arguments: watchedQuery,
  });
  assert.equal(watched.structuredContent.totalMatches, 1);
  assert.equal(watched.structuredContent.groups[0].copies[0].source, radarrId);
  const abandoned = await recipientSdk.callTool({
    name: "get_watch_calendar",
    arguments: {
      ...watchedQuery,
      watchStatus: "abandoned",
      sources: [{ source: radarrId, kind: "radarr" }],
    },
  });
  assert.equal(abandoned.structuredContent.totalMatches, 1);
  assert.equal(
    (
      await recipientSdk.callTool({
        name: "get_watch_calendar",
        arguments: {
          ...watchedQuery,
          sources: [{ source: radarrId, kind: "radarr" }],
        },
      })
    ).structuredContent.totalMatches,
    0,
  );
  assert.equal(
    (
      await run({
        action: "watch-calendar",
        query: {
          ...watchedQuery,
          sources: [{ source: radarrId, kind: "radarr" }],
        },
      })
    ).result.totalMatches,
    1,
  );
  const presence = await secondRun({
    action: "lists-presence",
    draftId: radarrId,
    listId,
    page: 1,
  });
  assert.equal(presence.result.rows[0].state, "registered");
  const sdkPresence = await recipientSdk.callTool({
    name: "check_personal_list_presence",
    arguments: { source: radarrId, listId, page: 1 },
  });
  assert.equal(sdkPresence.structuredContent.rows[0].state, "registered");
  assert.ok(totalReads() > beforeList);
  const listGroup = { kind: "radarr-personal-list", source: radarrId, listId };
  const priorSharedRead = totalReads();
  const sharedGoalPreview = await recipientSdk.callTool({
    name: "preview_quality_goal_group",
    arguments: listGroup,
  });
  assert.deepEqual(sharedGoalPreview.structuredContent, {
    state: "unavailable",
    reference: listGroup,
  });
  assert.equal(totalReads(), priorSharedRead);
  const ownListPreview = await ownerSdk.callTool({
    name: "preview_quality_goal_group",
    arguments: listGroup,
  });
  assert.equal(ownListPreview.structuredContent.state, "observed");
  assert.deepEqual(ownListPreview.structuredContent.targets, goalTargets);
  assert.doesNotMatch(
    JSON.stringify(ownListPreview),
    /Shared fixture|recipientId|owner_id/u,
  );
  const listGoal = await run({
    action: "quality-goal-create",
    query: { ...goalQuery, criterion: "declared-file", group: listGroup },
  });
  assert.equal(listGoal.result.state, "created");
  const listGoalId = listGoal.result.goalId,
    listGoalRead = { goalId: listGoalId, sources: [radarrId] };
  assert.equal(
    (
      await run({
        action: "quality-goal-configure-schedule",
        query: { ...scheduleInput, ...listGoalRead },
      })
    ).result.schedule.status,
    "enabled",
  );
  const dueList = () =>
    f.withDb((db) =>
      db
        .prepare(
          "UPDATE library_quality_goal_schedules SET next_due_at_ms=? WHERE goal_id=?",
        )
        .run(Date.now(), listGoalId),
    );
  dueList();
  assert.equal((await worker()).state, "finished");
  const listGoalBefore = (
    await ownerSdk.callTool({
      name: "get_quality_goal",
      arguments: listGoalRead,
    })
  ).structuredContent.goal;
  assert.equal(listGoalBefore.group.state, "reviewed");
  assert.equal(listGoalBefore.progress.total, 1);
  const afterPresence = totalReads();
  const sdkForbiddenEdit = await recipientSdk.callTool({
    name: "update_personal_list",
    arguments: {
      source: radarrId,
      confirmedByUser: true,
      operation: {
        action: "remove-item",
        listId,
        expectedVersion: 3,
        reference: film,
      },
    },
  });
  assert.equal(sdkForbiddenEdit.isError, true);
  assert.deepEqual(
    await secondRun({
      action: "lists-save",
      draftId: radarrId,
      confirmedByUser: true,
      operation: {
        action: "remove-item",
        listId,
        expectedVersion: 3,
        reference: film,
      },
    }),
    { state: "denied" },
  );
  assert.equal(
    (
      await writeList({
        action: "remove-item",
        listId,
        expectedVersion: 3,
        reference: film,
      })
    ).result.state,
    "saved",
  );
  assert.deepEqual((await secondRun(readList)).result.items, []);
  assert.equal((await run(watchRead)).result.entry.status, "watched");
  assert.equal((await secondRun(watchRead)).result.entry.status, "abandoned");
  assert.deepEqual(
    (await sdkReadList(recipientSdk, radarrId, listId)).structuredContent.items,
    [],
  );
  assert.equal(totalReads(), afterPresence);
  dueList();
  assert.equal((await worker()).state, "suspended");
  const listGoalAfter = (
    await ownerSdk.callTool({
      name: "get_quality_goal",
      arguments: listGoalRead,
    })
  ).structuredContent.goal;
  assert.equal(listGoalAfter.group.state, "review-required");
  assert.deepEqual(listGoalAfter.progress, listGoalBefore.progress);
  assert.deepEqual(listGoalAfter.targets, listGoalBefore.targets);
  assert.equal(totalReads(), afterPresence);
  assert.equal(
    (
      await run({
        action: "quality-goal-manage",
        query: {
          ...listGoalRead,
          action: "delete",
          expectedVersion: 1,
          confirmedByUser: true,
        },
      })
    ).result.state,
    "deleted",
  );
  // A grant revoked independently of list sharing blocks the next HTTP read.
  f.withDb((db) =>
    db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
      )
      .run(secondId, radarrId),
  );
  assert.deepEqual(await secondRun(readList), { state: "denied" });
  assert.deepEqual(await secondRun(watchRead), { state: "denied" });
  assert.deepEqual(
    await secondRun({
      action: "quality-goal-read",
      query: { goalId: secondGoalId, sources: [radarrId] },
    }),
    { state: "denied" },
  );
  assert.equal(
    (
      await recipientSdk.callTool({
        name: "get_quality_goal",
        arguments: { goalId: secondGoalId, sources: [radarrId] },
      })
    ).isError,
    true,
  );
  assert.equal(
    (await sdkReadList(recipientSdk, radarrId, listId)).isError,
    true,
  );
  assert.equal(
    (await sdkReadWatch(recipientSdk, radarrId, film)).isError,
    true,
  );
  assert.equal(
    (await sdkReadList(ownerSdk, radarrId, listId)).structuredContent.items
      .length,
    0,
  );
  const staleHeaders = await secondRun({
    action: "quality-goal-headers",
    query: { page: 1 },
  });
  assert.equal(staleHeaders.result.state, "headers");
  assert.equal(staleHeaders.result.total, 1);
  assert.equal(staleHeaders.result.headers[0].id, secondGoalId);
  assert.doesNotMatch(
    JSON.stringify(staleHeaders),
    /sourceRevision|activationId|targets|profileRevision/u,
  );
  const staleDelete = await secondRun({
    action: "quality-goal-manage",
    query: {
      goalId: secondGoalId,
      sources: [radarrId],
      expectedVersion: 1,
      action: "delete",
      confirmedByUser: true,
    },
  });
  assert.equal(staleDelete.result.state, "deleted");
  assert.equal(totalReads(), afterPresence);
  const ownerAfterRemoval = await run({ action: "read", draftId: radarrId });
  assert.equal(ownerAfterRemoval.state, "available");
  assert.deepEqual(ownerAfterRemoval.library, baselineLibraries.get(radarrId));

  const son = fixtures.get(sonarrId).fixture;
  son.setReferenceScenario("sonarr-aggregate-enabled");
  const sonRef = { kind: "sonarr-instance", source: sonarrId };
  const sonPreview = await run({
    action: "quality-goal-preview-group",
    query: sonRef,
  });
  assert.equal(sonPreview.result.state, "observed");
  assert.deepEqual(sonPreview.result.reference.series, [
    { seriesId: 21, tvdbId: 401 },
    { seriesId: 22, tvdbId: 402 },
  ]);
  const sonSdk = await ownerSdk.callTool({
    name: "preview_quality_goal_group",
    arguments: sonRef,
  });
  assert.deepEqual(sonSdk.structuredContent, sonPreview.result);
  const sonDraft = {
    ...goalQuery,
    criterion: "declared-file",
    targets: sonPreview.result.targets,
    group: sonPreview.result.reference,
  };
  assert.equal(
    (
      await send({
        action: "quality-goal-create",
        query: { ...sonDraft, group: sonRef },
      })
    ).status,
    400,
  );
  const sonCreated = await run({
    action: "quality-goal-create",
    query: sonDraft,
  });
  assert.equal(sonCreated.result?.state, "created", JSON.stringify(sonCreated));
  const sonRead = { goalId: sonCreated.result.goalId, sources: [sonarrId] };
  assert.equal(
    (
      await run({
        action: "quality-goal-configure-schedule",
        query: { ...scheduleInput, ...sonRead },
      })
    ).result.schedule.status,
    "enabled",
  );
  const dueSon = () =>
    f.withDb((db) =>
      db
        .prepare(
          "UPDATE library_quality_goal_schedules SET next_due_at_ms=? WHERE goal_id=?",
        )
        .run(Date.now(), sonRead.goalId),
    );
  dueSon();
  assert.equal((await worker()).state, "finished");
  const sonBefore = (
    await ownerSdk.callTool({ name: "get_quality_goal", arguments: sonRead })
  ).structuredContent.goal;
  assert.equal(sonBefore.group.state, "reviewed");
  son.setReferenceScenario("sonarr-canonical-changed");
  dueSon();
  assert.equal((await worker()).state, "suspended");
  const sonAfter = (
    await ownerSdk.callTool({ name: "get_quality_goal", arguments: sonRead })
  ).structuredContent.goal;
  assert.equal(sonAfter.group.state, "review-required");
  assert.deepEqual(sonAfter.progress, sonBefore.progress);
  assert.deepEqual(sonAfter.targets, sonBefore.targets);
  assert.equal(
    (
      await run({
        action: "quality-goal-manage",
        query: {
          ...sonRead,
          action: "delete",
          expectedVersion: 1,
          confirmedByUser: true,
        },
      })
    ).result.state,
    "deleted",
  );
  son.setReferenceScenario("sonarr-aggregate-enabled");
  const sonWriteList = (operation) =>
    run({
      action: "lists-save",
      draftId: sonarrId,
      confirmedByUser: true,
      operation,
    });
  const newList = await sonWriteList({
    action: "create",
    name: "Synthetic series list",
    kind: "custom",
  });
  assert.equal(newList.result.state, "saved");
  const sonListId = newList.result.list.id;
  for (const [index, canonicalId] of [401, 402].entries()) {
    assert.equal(
      (
        await sonWriteList({
          action: "add-item",
          listId: sonListId,
          expectedVersion: index + 1,
          reference: { kind: "series", canonicalId },
          title: null,
        })
      ).result.state,
      "saved",
    );
  }
  const sonListRef = {
    kind: "sonarr-personal-list",
    source: sonarrId,
    listId: sonListId,
  };
  const sonListPreview = await ownerSdk.callTool({
    name: "preview_quality_goal_group",
    arguments: sonListRef,
  });
  assert.equal(sonListPreview.structuredContent.state, "observed");
  assert.deepEqual(
    sonListPreview.structuredContent.reference.series,
    sonPreview.result.reference.series,
  );
  const sonListCreated = await run({
    action: "quality-goal-create",
    query: { ...sonDraft, group: sonListPreview.structuredContent.reference },
  });
  assert.equal(
    sonListCreated.result?.state,
    "created",
    JSON.stringify(sonListCreated),
  );
  const sonListRead = {
    goalId: sonListCreated.result.goalId,
    sources: [sonarrId],
  };
  assert.equal(
    (
      await run({
        action: "quality-goal-configure-schedule",
        query: { ...scheduleInput, ...sonListRead },
      })
    ).result.schedule.status,
    "enabled",
  );
  const dueSonList = () =>
    f.withDb((db) =>
      db
        .prepare(
          "UPDATE library_quality_goal_schedules SET next_due_at_ms=? WHERE goal_id=?",
        )
        .run(Date.now(), sonListRead.goalId),
    );
  dueSonList();
  assert.equal((await worker()).state, "finished");
  const sonListBefore = (
    await ownerSdk.callTool({
      name: "get_quality_goal",
      arguments: sonListRead,
    })
  ).structuredContent.goal;
  assert.equal(
    (
      await sonWriteList({
        action: "remove-item",
        listId: sonListId,
        expectedVersion: 3,
        reference: { kind: "series", canonicalId: 402 },
      })
    ).result.state,
    "saved",
  );
  dueSonList();
  assert.equal((await worker()).state, "suspended");
  const sonListAfter = (
    await ownerSdk.callTool({
      name: "get_quality_goal",
      arguments: sonListRead,
    })
  ).structuredContent.goal;
  assert.equal(sonListAfter.group.state, "review-required");
  assert.deepEqual(sonListAfter.progress, sonListBefore.progress);
  assert.equal(
    (
      await run({
        action: "quality-goal-manage",
        query: {
          ...sonListRead,
          action: "delete",
          expectedVersion: 1,
          confirmedByUser: true,
        },
      })
    ).result.state,
    "deleted",
  );
  const mixedNew = await writeList({
    action: "create",
    name: "Synthetic mixed list",
    kind: "custom",
  });
  assert.equal(mixedNew.result.state, "saved");
  const mixedListId = mixedNew.result.list.id;
  const mixedMembers = [
    { kind: "film", canonicalId: 401 },
    { kind: "series", canonicalId: 401 },
    { kind: "series", canonicalId: 402 },
  ];
  for (const [index, reference] of mixedMembers.entries()) {
    assert.equal(
      (
        await writeList({
          action: "add-item",
          listId: mixedListId,
          expectedVersion: index + 1,
          reference,
          title: null,
        })
      ).result.state,
      "saved",
    );
  }
  const mixedRef = {
    kind: "mixed-personal-list",
    listId: mixedListId,
    filmSource: radarrId,
    seriesSource: sonarrId,
  };
  const mixedBeforeDenied = totalReads();
  assert.equal(
    (
      await recipientSdk.callTool({
        name: "preview_quality_goal_group",
        arguments: mixedRef,
      })
    ).isError,
    true,
  );
  assert.deepEqual(
    await secondRun({ action: "quality-goal-preview-group", query: mixedRef }),
    { state: "denied" },
  );
  assert.equal(totalReads(), mixedBeforeDenied);
  const mixedPreview = await run({
    action: "quality-goal-preview-group",
    query: mixedRef,
  });
  assert.equal(
    mixedPreview.result?.state,
    "observed",
    JSON.stringify(mixedPreview),
  );
  assert.deepEqual(
    mixedPreview.result.reference.series,
    sonPreview.result.reference.series,
  );
  assert.deepEqual(mixedPreview.result.targets, [
    ...goalTargets,
    ...sonPreview.result.targets,
  ]);
  const mixedViaMcp = await ownerSdk.callTool({
    name: "preview_quality_goal_group",
    arguments: mixedRef,
  });
  assert.deepEqual(mixedViaMcp.structuredContent, mixedPreview.result);
  const mixedDraft = {
    ...goalQuery,
    criterion: "declared-file",
    targets: mixedPreview.result.targets,
    group: mixedPreview.result.reference,
  };
  assert.equal(
    (
      await send({
        action: "quality-goal-create",
        query: { ...mixedDraft, group: mixedRef },
      })
    ).status,
    400,
  );
  const mixedCreated = await run({
    action: "quality-goal-create",
    query: mixedDraft,
  });
  assert.equal(
    mixedCreated.result?.state,
    "created",
    JSON.stringify(mixedCreated),
  );
  const mixedRead = {
    goalId: mixedCreated.result.goalId,
    sources: [radarrId, sonarrId],
  };
  assert.equal(
    (
      await ownerSdk.callTool({
        name: "get_quality_goal",
        arguments: { ...mixedRead, sources: [radarrId] },
      })
    ).isError,
    true,
  );
  assert.equal(
    (
      await run({
        action: "quality-goal-configure-schedule",
        query: { ...scheduleInput, ...mixedRead },
      })
    ).result.schedule.status,
    "enabled",
  );
  const dueMixed = () =>
    f.withDb((db) =>
      db
        .prepare(
          "UPDATE library_quality_goal_schedules SET next_due_at_ms=? WHERE goal_id=?",
        )
        .run(Date.now(), mixedRead.goalId),
    );
  dueMixed();
  assert.equal((await worker()).state, "finished");
  let mixedBefore = (
    await ownerSdk.callTool({ name: "get_quality_goal", arguments: mixedRead })
  ).structuredContent.goal;
  assert.equal(mixedBefore.group.state, "reviewed");
  assert.equal(mixedBefore.progress.total, mixedDraft.targets.length);
  assert.equal(
    (
      await writeList({
        action: "move-item",
        listId: mixedListId,
        expectedVersion: 4,
        reference: { kind: "series", canonicalId: 402 },
        position: 1,
      })
    ).result.state,
    "saved",
  );
  dueMixed();
  assert.equal((await worker()).state, "finished");
  mixedBefore = (
    await ownerSdk.callTool({ name: "get_quality_goal", arguments: mixedRead })
  ).structuredContent.goal;
  assert.equal(mixedBefore.group.state, "reviewed");

  assert.equal(
    (
      await writeList({
        action: "remove-item",
        listId: mixedListId,
        expectedVersion: 5,
        reference: { kind: "series", canonicalId: 402 },
      })
    ).result.state,
    "saved",
  );
  const beforeMixedChanged = totalReads();
  dueMixed();
  assert.equal((await worker()).state, "suspended");
  const mixedAfter = (
    await ownerSdk.callTool({ name: "get_quality_goal", arguments: mixedRead })
  ).structuredContent.goal;
  assert.equal(mixedAfter.group.state, "review-required");
  assert.deepEqual(mixedAfter.progress, mixedBefore.progress);
  assert.deepEqual(mixedAfter.targets, mixedBefore.targets);
  assert.equal(totalReads(), beforeMixedChanged);
  assert.equal(
    (
      await run({
        action: "quality-goal-manage",
        query: {
          ...mixedRead,
          action: "delete",
          expectedVersion: 1,
          confirmedByUser: true,
        },
      })
    ).result.state,
    "deleted",
  );
  son.setReferenceScenario("normal");
  assert.equal(son.countSeriesPosts() + son.countEpisodeMonitoringPuts(), 0);

  // Series-level status is a distinct declaration; it never becomes episode status.
  const seriesWatch = await ownerSdk.callTool({
    name: "set_watch_status",
    arguments: {
      source: sonarrId,
      target: { kind: "series", canonicalId: 401 },
      status: "in-progress",
      expectedVersion: 0,
      confirmedByUser: true,
    },
  });
  assert.equal(seriesWatch.structuredContent.entry.status, "in-progress");
  const seriesMode = {
    ...sdkGroupedQuery,
    watchStatus: "in-progress",
    watchScope: "series-or-film",
  };
  const seriesCalendar = await ownerSdk.callTool({
    name: "get_watch_calendar",
    arguments: seriesMode,
  });
  assert.equal(seriesCalendar.structuredContent.totalMatches, 3);
  assert.ok(
    seriesCalendar.structuredContent.groups.every((g) => g.kind === "episode"),
  );
  const notInherited = await ownerSdk.callTool({
    name: "get_watch_calendar",
    arguments: { ...seriesMode, watchScope: "exact-item" },
  });
  assert.equal(notInherited.structuredContent.totalMatches, 0);
  assert.equal(
    (
      await run({
        action: "watch-calendar",
        query: { ...seriesMode, sources: groupedQuery.sources },
      })
    ).result.totalCopies,
    6,
  );

  for (const [id, { fixture }] of fixtures) {
    assert.equal(
      (await run({ action: "disable", draftId: id })).state,
      "disabled",
    );
    const before = fixture.countReads().received;
    assert.equal(
      (await run({ action: "read", draftId: id })).state,
      "draft-changed",
    );
    assert.equal(fixture.countReads().received, before);
  }
  assert.deepEqual(await catalogue.readScope(f.adminId), new Set());
});

test("group previews use real bounded native series and local collections, never partial or mutation", async (t) => {
  const sonarr = await startArrHttpsDraftFixture("sonarr", {
    episodeMonitoring: true,
    metadataLookup: true,
    sonarrAggregate: true,
  });
  const radarr = await startArrHttpsDraftFixture("radarr", {
    knownCollections: true,
    metadataLookup: true,
  });
  t.after(async () => {
    await sonarr.close();
    await radarr.close();
  });
  const source = "arr-00000000-0000-0000-0000-000000000022";
  const permit = {
    signal: globalThis.AbortSignal.timeout(15000),
    canContinue: async () => true,
  };
  const query = (f, kind, ref, list) =>
    observeQualityGoalGroup(
      {
        ...f.bind(source).fixtureTransport,
        readKey: async (id) =>
          id === source ? Buffer.from(f.apiKey, "ascii") : null,
      },
      {
        kind,
        instanceId: source,
        storedBaseUrl: f.baseUrl,
        addresses: ["127.0.0.1"],
      },
      permit,
      ref,
      list,
    );
  const series = { kind: "sonarr-series", source, seriesId: 21, tvdbId: 401 };
  const episodes = await query(sonarr, "Sonarr", series);
  assert.equal(episodes.state, "observed");
  assert.ok(episodes.targets.length > 0);
  assert.ok(
    episodes.targets.every(
      (e) => e.target.seriesId === 21 && e.target.kind === "episode",
    ),
  );
  assert.equal(
    (await query(sonarr, "Sonarr", { ...series, tvdbId: 402 })).state,
    "unavailable",
  );
  const aggregate = { kind: "sonarr-instance", source };
  const allSeries = await query(sonarr, "Sonarr", aggregate);
  assert.equal(allSeries.state, "observed");
  assert.deepEqual(allSeries.reference.series, [
    { seriesId: 21, tvdbId: 401 },
    { seriesId: 22, tvdbId: 402 },
  ]);
  assert.deepEqual(allSeries.targets, episodes.targets);
  const listRef = {
    kind: "sonarr-personal-list",
    source,
    listId: "22222222-2222-4222-8222-222222222222",
  };
  const fromList = await query(sonarr, "Sonarr", listRef, async () => ({
    state: "observed",
    ids: [401, 402],
    version: 1,
  }));
  assert.equal(fromList.state, "observed");
  assert.deepEqual(fromList.targets, episodes.targets);
  assert.deepEqual(fromList.reference.series, allSeries.reference.series);
  sonarr.setReferenceScenario("sonarr-canonical-changed");
  assert.equal(
    (await query(sonarr, "Sonarr", allSeries.reference)).state,
    "changed",
  );
  sonarr.setReferenceScenario("normal");
  const collection = {
    kind: "radarr-collection",
    source,
    collectionId: 8,
    tmdbId: 777,
  };
  assert.equal(
    (await query(radarr, "Radarr", collection)).state,
    "unregistered",
  );
  radarr.setReferenceScenario("group-member-added");
  const all = await query(radarr, "Radarr", collection);
  assert.equal(all.state, "observed");
  assert.deepEqual(
    all.targets.map((e) => e.target),
    [
      { kind: "film", movieId: 21, tmdbId: 401 },
      { kind: "film", movieId: 22, tmdbId: 402 },
    ],
  );
  assert.equal(
    (await query(radarr, "Radarr", { ...collection, collectionId: 9 })).state,
    "unavailable",
  );
  assert.equal(
    radarr.countMoviePosts() +
      radarr.countMovieMonitoringPuts() +
      sonarr.countSeriesPosts() +
      sonarr.countEpisodeMonitoringPuts(),
    0,
  );
});
