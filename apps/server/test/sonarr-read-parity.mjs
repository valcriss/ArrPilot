import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import process from "node:process";
import {
  demoCalendarPath,
  demoDestinationSettingsPath,
  filterDemoCalendar,
  summarizeDemoCalendar,
  demoMissingEpisodesPath,
  demoMissingFilmsPath,
  demoMoviesPath,
  summarizeDemoMissingEpisodes,
  summarizeDemoMissingFilms,
} from "@arrpilot/core";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope } from "@arrpilot/security";
import { fixture } from "./bootstrap-fixture.mjs";
import { initializeOfflineAdministrator } from "../dist/infrastructure/offline-bootstrap.js";
import { createPrivateWebLogin } from "../dist/application/private-web-login.js";
import { resolveWebSession } from "../dist/application/resolve-web-session.js";
import { createLocalWebLoginRoutes } from "../dist/http/local-web-login-routes.js";
import { createDemoSeriesMcpHandler } from "../dist/http/demo-series-mcp.js";

import { createDemoReadAdmission } from "../dist/application/demo-read-admission.js";
import { createIsolatedReleasePages } from "../dist/application/isolated-arr-release-pages.js";
import { createIsolatedReceiptFileFixture } from "./isolated-receipt-file-fixture.mjs";
import { createPinnedArrOAuthProof } from "./local-pinned-arr-oauth-proof.mjs";
import { localArrDiagnosticsPath } from "../dist/application/local-arr-source-diagnostics.js";
import { createLocalDualArrLibrary } from "../dist/application/local-dual-arr-library.js";
import { createLocalDualArrReaders } from "../dist/infrastructure/local-dual-arr-readers.js";

const libraryPath = "/api/v1/demo/library";
const seriesPath = "/api/v1/demo/series";
const seed = Buffer.from("12345678901234567890", "ascii"); // public TOTP test vector

function code() {
  const count = Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac("sha1", seed).update(count).digest();
  return String(
    (digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1_000_000,
  ).padStart(6, "0");
}

/** Compatibility proof using real session verification and the SDK MCP handler.
 * Only the Web HTTP listener is bound, on loopback. No MCP endpoint is exposed. */
export async function checkArrReadParity({
  kind = "sonarr",
  read,
  stop,
  populate,
  peer,
  dual,
  readEpisodes,
  readFilmWorks,
  expectedFilmDateSources,
  readQueue,
  preparePartialQueue,
  prepareFilmMetadata,
  readFilmResolution,
  destinationReferences,
}) {
  assert.ok(kind === "sonarr" || kind === "radarr");
  assert.ok(kind === "sonarr" || readEpisodes === undefined);
  const isSonarr = kind === "sonarr";
  assert.ok(!isSonarr || readFilmWorks === undefined);
  assert.equal(
    readFilmWorks === undefined,
    expectedFilmDateSources === undefined,
  );
  assert.equal(
    prepareFilmMetadata === undefined,
    readFilmResolution === undefined,
  );
  assert.ok(prepareFilmMetadata === undefined || (!isSonarr && readFilmWorks));
  assert.ok(dual === undefined || (isSonarr && peer !== undefined));
  assert.ok(
    !(dual?.releaseFeeds && dual?.populateHistory),
    "Release and history fixtures must be separate",
  );
  const historyEnabled = !!(dual?.releaseFeeds || dual?.populateHistory);
  const hasEpisodes = dual !== undefined || readEpisodes !== undefined;
  const hasFilms = dual !== undefined || readFilmWorks !== undefined;
  let filmResolutionReads = 0;
  let filmResolutionFailures = 0;
  let rejectFilmResolution = false;
  const sourceId = kind + "-main";
  const name = isSonarr ? "Isolated Sonarr" : "Isolated Radarr";
  const primary = { id: sourceId, kind, name, read };
  const secondary =
    peer === undefined
      ? undefined
      : {
          id: historyEnabled
            ? "radarr-main"
            : isSonarr
              ? "radarr-peer"
              : "sonarr-peer",
          kind: isSonarr ? "radarr" : "sonarr",
          name: isSonarr ? "Isolated Radarr peer" : "Isolated Sonarr peer",
          read: peer.read,
        };
  const cataloguePath = isSonarr ? seriesPath : demoMoviesPath;
  const catalogueTool = isSonarr
    ? "list_library_series"
    : "list_library_movies";
  const asOf = "2026-12-10";
  let rejectEpisodes = false;
  let rejectQueue = false;
  let destinationReads = 0;
  let rejectFolders = false;
  const destinationPath = demoDestinationSettingsPath + "?source=" + sourceId;
  const cleanup = [];
  let server;
  let mcp;
  let login;
  let lease;
  try {
    const { file, input, withDb } = await fixture({
      after: (dispose) => cleanup.push(dispose),
    });
    const admin = await initializeOfflineAdministrator(file, input);
    assert.equal(admin.kind, "created");
    const vault = createSecretEnvelope(
      "fixture-key",
      new Map([["fixture-key", randomBytes(32)]]),
    );
    const enrolledAt = Date.now() - 90_000;
    const recordId = "vendor-fixture-factor";
    withDb((db) => {
      db.prepare(
        "INSERT INTO totp_factors (id,user_id,secret_envelope,created_at_ms,confirmed_at_ms,last_accepted_step) VALUES (?,?,?,?,?,?)",
      ).run(
        recordId,
        admin.id,
        vault.seal(seed, { purpose: "totp", ownerId: admin.id, recordId }),
        enrolledAt,
        enrolledAt,
        Math.floor(enrolledAt / 30_000),
      );
      for (const source of [primary, secondary]) {
        if (source === undefined) continue;
        db.prepare(
          "INSERT INTO arr_instances (id,kind,name,is_enabled) VALUES (?,?,?,1)",
        ).run(source.id, source.kind, source.name);
        db.prepare(
          "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES (?,?,'read')",
        ).run(admin.id, source.id);
      }
    });
    const result = await acquireStartupDatabase(file);
    assert.equal(result.status, "verified");
    lease = result;
    login = createPrivateWebLogin(lease, vault.open);

    const scoped = async (subject) => {
      const current = await lease.readArrReadScope(subject);
      return current === null ? null : new Set(current);
    };
    const diagnosticsTime = asOf + "T12:00:00.000Z";
    const dualReaders =
      dual === undefined
        ? undefined
        : createLocalDualArrReaders({
            sonarr: { ...dual.sonarr, id: sourceId },
            radarr: { ...dual.radarr, id: secondary.id },
          });
    const readDual =
      dualReaders &&
      createLocalDualArrLibrary({
        ...dualReaders,
        asOf,
        getScope: scoped,
        clock: () => diagnosticsTime,
      });
    const releaseScopeRevisions = new Map();
    const pages = createIsolatedReleasePages();
    const admit = createDemoReadAdmission({ deadlineMs: 12000 });
    const readReleasePage =
      dual?.releaseFeeds &&
      ((subject, input, context) => {
        const revision = releaseScopeRevisions.get(input.source) ?? 0;
        const allowed = async () =>
          (await context.stillSignedIn()) &&
          (await scoped(subject))?.has(input.source) === true &&
          (releaseScopeRevisions.get(input.source) ?? 0) === revision;
        return admit(
          subject,
          input.source,
          context.signal,
          allowed,
          (signal) => {
            const canContinue = async () =>
              !signal.aborted && (await allowed()) && !signal.aborted;
            const permit = { signal, canContinue };
            return pages(
              input,
              {
                userId: subject,
                credential: context.credential,
                scopeRevision: revision,
                allowed: canContinue,
              },
              {
                resolve: (target) =>
                  dualReaders.resolveReleaseTarget(target, permit),
                observe: (exact) => dualReaders.readReleases(exact, permit),
              },
            );
          },
        );
      });
    const readNativeHistory =
      historyEnabled &&
      ((subject, input, context) => {
        if ((input.source === sourceId) !== (input.target.kind === "episode"))
          return Promise.resolve({ status: "unavailable" });
        const revision = releaseScopeRevisions.get(input.source) ?? 0;
        const allowed = async () =>
          (await context.stillSignedIn()) &&
          (await scoped(subject))?.has(input.source) === true &&
          (releaseScopeRevisions.get(input.source) ?? 0) === revision;
        return admit(subject, input.source, context.signal, allowed, (signal) =>
          dualReaders.readNativeHistory(input.target, {
            signal,
            canContinue: async () =>
              !signal.aborted && (await allowed()) && !signal.aborted,
          }),
        );
      });
    const fixtureReceipts = new Map();
    const readReceiptHistory =
      dual?.populateHistory &&
      ((subject, input, context) => {
        const receipt = fixtureReceipts.get(input.receiptRef);
        if (
          !receipt ||
          receipt.owner !== subject ||
          receipt.source !== input.source
        )
          return Promise.resolve({ status: "unavailable" });
        const revision = releaseScopeRevisions.get(receipt.source) ?? 0;
        const allowed = async () =>
          (await context.stillSignedIn()) &&
          (await scoped(subject))?.has(receipt.source) === true &&
          (releaseScopeRevisions.get(receipt.source) ?? 0) === revision &&
          fixtureReceipts.get(input.receiptRef) === receipt;
        return admit(
          subject,
          receipt.source,
          context.signal,
          allowed,
          async (signal) => {
            const canContinue = async () =>
              !signal.aborted && (await allowed()) && !signal.aborted;
            const history = await dualReaders.readReceiptHistory(
              receipt.target,
              receipt.downloadId,
              { signal, canContinue },
            );
            if (!receipt.observeFile) return history;
            if (!(await canContinue())) return { status: "unavailable" };
            const fixtureFileObservation = await receipt.observeFile();
            return { ...history, fixtureFileObservation };
          },
        );
      });
    const oauthProof = readDual
      ? createPinnedArrOAuthProof({
          accountId: admin.id,
          sources: [sourceId, secondary.id],
          scoped,
          readLibrary: readDual,
          readReleasePage,
          readNativeHistory,
          readReceiptHistory,
        })
      : undefined;

    async function readLibrary(subject, load = primary.read, source = primary) {
      const current = await lease.readArrReadScope(subject);
      if (current === null) return null;
      if (!current.includes(source.id)) return { sources: [] };
      const library = await load().catch(() => null);
      const confirmed = await lease.readArrReadScope(subject);
      if (confirmed === null) return null;
      if (!confirmed.includes(source.id)) return { sources: [] };
      return {
        sources: [
          library === null
            ? { id: source.id, kind: source.kind, status: "unavailable" }
            : {
                id: source.id,
                kind: source.kind,
                status: "available",
                library,
              },
        ],
      };
    }
    async function readCombinedLibrary(subject) {
      if (readDual) return (await readDual(subject))?.library ?? null;
      if (secondary === undefined) return readLibrary(subject);
      const current = await lease.readArrReadScope(subject);
      if (current === null) return null;
      const snapshots = await Promise.all(
        [primary, secondary]
          .filter(({ id }) => current.includes(id))
          .map(async ({ id, kind: sourceKind, read: readSource }) => {
            const library = await readSource().catch(() => null);
            return library === null
              ? { id, kind: sourceKind, status: "unavailable" }
              : { id, kind: sourceKind, status: "available", library };
          }),
      );
      // The database lease admits one operation at a time; only the network
      // reads fan out. Recheck all grants in one statement before publishing.
      const confirmed = await lease.readArrReadScope(subject);
      return confirmed === null
        ? null
        : { sources: snapshots.filter(({ id }) => confirmed.includes(id)) };
    }
    async function readCatalogue(subject, source) {
      if (source === undefined) return null;
      const result = readDual
        ? (await readDual(subject))?.library
        : await readLibrary(subject, source.read, source);
      const snapshot = result?.sources.find(({ id }) => id === source.id);
      return snapshot?.status === "available" ? snapshot.library : null;
    }
    const readSeries = (subject) =>
      readCatalogue(subject, isSonarr ? primary : secondary);
    const readMovies = (subject) =>
      readCatalogue(subject, isSonarr ? secondary : primary);
    async function readMissingEpisodes(subject) {
      if (readDual) return (await readDual(subject))?.missingEpisodes ?? null;
      const library = await readLibrary(subject);
      if (library === null) return null;
      const source = library.sources[0];
      const episodeFacts = new Map();
      let queue;
      if (source?.status === "available") {
        queue = await readQueue?.(rejectQueue).catch(() => undefined);
        for (const { id } of source.library.series) {
          const episodes = await readEpisodes(id, rejectEpisodes).catch(
            () => undefined,
          );
          if (episodes !== undefined)
            episodeFacts.set(
              id,
              episodes.map((item) => ({
                ...item,
                inProgress: queue?.has(id + ":" + item.nativeId) ?? false,
              })),
            );
        }
        const scope = await lease.readArrReadScope(subject);
        if (scope === null) return null;
        if (!scope.includes(sourceId))
          return summarizeDemoMissingEpisodes(
            { sources: [] },
            asOf,
            () => undefined,
          );
      }
      return summarizeDemoMissingEpisodes(
        library,
        asOf,
        (id, seriesId) =>
          id === sourceId ? episodeFacts.get(seriesId) : undefined,
        undefined,
        undefined,
        () => (queue === undefined ? "unavailable" : "observed"),
      );
    }
    async function readMissingFilms(subject) {
      if (readDual) return (await readDual(subject))?.missingFilms ?? null;
      let observations;
      let queue;
      const quality = new Map();
      const library = await readLibrary(subject, async () => {
        observations = await readFilmWorks(sourceId);
        queue = await readQueue?.(rejectQueue).catch(() => undefined);
        if (readFilmResolution !== undefined) {
          for (const movie of observations.catalogue.movies) {
            if (!movie.hasFile) continue;
            filmResolutionReads++;
            const observed = await readFilmResolution(
              movie.id,
              rejectFilmResolution,
            ).catch(() => {
              filmResolutionFailures++;
              return undefined;
            });
            quality.set(movie.id, { target: 2160, observed });
          }
        }
        return observations.catalogue;
      });
      if (library === null) return null;
      const facts = new Map(
        observations?.copies.map((copy) => [
          copy.media.id,
          copy.releaseEvidence,
        ]),
      );
      return summarizeDemoMissingFilms(
        library,
        asOf,
        (source, id) =>
          source === sourceId
            ? { ...facts.get(id), inProgress: queue?.has(String(id)) ?? false }
            : undefined,
        undefined,
        (source, id) => (source === sourceId ? quality.get(id) : undefined),
        undefined,
        () => (queue === undefined ? "unavailable" : "observed"),
      );
    }
    let routes;
    server = createServer(
      (request, response) => void routes(request, response),
    );
    const listening = once(server, "listening");
    server.listen(0, "127.0.0.1");
    await listening;
    const { port } = server.address();
    const origin = "http://127.0.0.1:" + port;
    routes = createLocalWebLoginRoutes({
      port,
      login,
      readLibrary: readCombinedLibrary,
      ...(oauthProof === undefined
        ? {}
        : {
            ...oauthProof.webOptions,
            ...(readReceiptHistory
              ? { readIsolatedReceiptHistory: readReceiptHistory }
              : {}),
            ...(readNativeHistory
              ? { readIsolatedNativeHistory: readNativeHistory }
              : {}),
            ...(readReleasePage
              ? { readIsolatedReleasePage: readReleasePage }
              : {}),
            readCalendar: async (subject) =>
              (await readDual(subject))?.calendar ?? null,
            readSourceDiagnostics: async (subject) =>
              (await readDual(subject))?.diagnostics ?? null,
          }),
      ...(destinationReferences === undefined
        ? {}
        : {
            fixtureHealth: {
              read: async (subject) => {
                const snapshot = await readLibrary(subject);
                if (snapshot === null) return null;
                return {
                  sources: snapshot.sources.map(({ id, status }) => ({
                    id,
                    state: status,
                  })),
                };
              },
              refresh: async () => false,
            },
            readFixtureDestinationReferences: async (id) => {
              assert.equal(id, sourceId);
              destinationReads++;
              return destinationReferences.read(rejectFolders);
            },
          }),
      ...(isSonarr || secondary !== undefined ? { readSeries } : {}),
      ...(!isSonarr || secondary !== undefined ? { readMovies } : {}),
      ...(hasEpisodes ? { readMissingEpisodes } : {}),
      ...(hasFilms ? { readMissingFilms } : {}),
      resolveSession: (cookie) =>
        resolveWebSession(cookie, lease.readWebSession),
    });
    mcp = createDemoSeriesMcpHandler(
      () => readSeries(admin.id),
      !isSonarr || secondary !== undefined
        ? () => readMovies(admin.id)
        : undefined,
      () => readCombinedLibrary(admin.id),
      undefined,
      undefined,
      hasFilms ? () => readMissingFilms(admin.id) : undefined,
      hasEpisodes ? () => readMissingEpisodes(admin.id) : undefined,
    );
    const request = (path, options) =>
      globalThis.fetch(origin + path, {
        redirect: "manual",
        signal: globalThis.AbortSignal.timeout(6000),
        ...options,
      });
    const initialRequestCounts = dual?.requestCounts?.();
    for (const path of [
      libraryPath,
      cataloguePath,
      ...(destinationReferences === undefined ? [] : [destinationPath]),
      ...(hasFilms ? [demoMissingFilmsPath] : []),
      ...(hasEpisodes ? [demoMissingEpisodesPath] : []),
    ]) {
      const signedOut = await request(path);
      assert.equal(signedOut.status, 401);
      await signedOut.body?.cancel();
    }

    if (initialRequestCounts !== undefined)
      assert.deepEqual(dual.requestCounts(), initialRequestCounts);

    const post = (path, data, cookie) =>
      request(path, {
        method: "POST",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          ...(cookie === undefined ? {} : { Cookie: cookie }),
        },
        body: JSON.stringify(data),
      });
    const challenge = await post("/api/v1/demo/login/password", {
      email: input.email.trim(),
      password: input.password,
    });
    assert.equal(challenge.status, 204, "fixture password must be accepted");
    const challengeCookie = challenge.headers.getSetCookie()[0]?.split(";")[0];
    assert.ok(challengeCookie?.startsWith("arrpilot-dev-challenge="));
    const verification = await post(
      "/api/v1/demo/login/totp",
      { code: code() },
      challengeCookie,
    );
    assert.equal(verification.status, 204, "fixture TOTP must be accepted");
    const cookie = verification.headers
      .getSetCookie()
      .find((value) => value.startsWith("arrpilot-dev-session="))
      ?.split(";")[0];
    assert.ok(cookie);
    const web = (path) => request(path, { headers: { Cookie: cookie } });
    async function expectDestinationStatus(status, path = destinationPath) {
      const response = await web(path);
      assert.equal(response.status, status);
      return response.text();
    }
    async function verifyDestination() {
      const response = await web(destinationPath);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual(await response.json(), {
        source: sourceId,
        profiles: destinationReferences.profiles.map(({ id, name }) => ({
          id,
          label: name,
        })),
        folders: [],
      });
    }
    async function tool(name) {
      const response = await mcp.fetch(
        new globalThis.Request(origin + "/mcp", {
          method: "POST",
          headers: {
            Accept: "application/json, text/event-stream",
            "Content-Type": "application/json",
            "MCP-Protocol-Version": "2025-11-25",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name, arguments: {} },
          }),
        }),
      );
      assert.equal(response.status, 200);
      const body = await response.text();
      const json = response.headers
        .get("content-type")
        ?.startsWith("text/event-stream")
        ? body
            .split("\n")
            .find((line) => line.startsWith("data: "))
            ?.slice(6)
        : body;
      return JSON.parse(json).result;
    }
    async function verifyLibrary(primarySnapshot) {
      const expected =
        secondary === undefined
          ? primarySnapshot
          : {
              sources: [
                ...primarySnapshot.sources,
                {
                  id: secondary.id,
                  kind: secondary.kind,
                  status: "available",
                  library: peer.library,
                },
              ],
            };
      const response = await web(libraryPath);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), expected);
      assert.deepEqual(
        (await tool("list_demo_library_sources")).structuredContent,
        expected,
      );
    }
    async function verifyAvailable(library) {
      await verifyLibrary({
        sources: [{ id: sourceId, kind, status: "available", library }],
      });
      const response = await web(cataloguePath);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), library);
      assert.deepEqual((await tool(catalogueTool)).structuredContent, library);
    }
    const revoke = () =>
      withDb((db) =>
        db
          .prepare(
            "DELETE FROM arr_instance_grants WHERE user_id = ? AND instance_id = ?",
          )
          .run(admin.id, sourceId),
      );
    async function verifyNoCatalogue() {
      const unavailable = await web(cataloguePath);
      assert.equal(unavailable.status, 404);
      await unavailable.body?.cancel();
      const error = await tool(catalogueTool);
      assert.equal(error.isError, true);
      assert.equal(error.structuredContent, undefined);
    }
    async function verifyEpisodes(assertSnapshot) {
      const response = await web(demoMissingEpisodesPath);
      assert.equal(response.status, 200);
      const snapshot = await response.json();
      assert.deepEqual(
        (await tool("list_demo_missing_episodes")).structuredContent,
        snapshot,
      );
      assertSnapshot(snapshot);
    }
    const defaultQueueObservation =
      readQueue === undefined ? "unavailable" : "observed";
    async function verifyMissingFilms(
      status,
      film,
      queueObservation = defaultQueueObservation,
      expectedResolution = 1080,
    ) {
      const response = await web(demoMissingFilmsPath);
      assert.equal(response.status, 200);
      const snapshot = await response.json();
      assert.deepEqual(
        (await tool("list_demo_missing_films")).structuredContent,
        snapshot,
      );
      assert.deepEqual(
        snapshot.sources,
        status === "revoked"
          ? []
          : [
              {
                id: sourceId,
                status,
                ...(status === "available" ? { queueObservation } : {}),
              },
            ],
      );
      assert.deepEqual(
        snapshot.rows,
        film === undefined || film.hasFile
          ? []
          : [
              {
                source: sourceId,
                film,
                genres: null,
                state:
                  queueObservation === "observed"
                    ? "eligible"
                    : "transfer-unknown",
                minimum: "released",
                eligibleOn: "2024-01-02",
                dateSources: expectedFilmDateSources,
              },
            ],
      );
      if (readFilmResolution !== undefined) {
        assert.deepEqual(
          snapshot.quality,
          film?.hasFile
            ? [
                {
                  source: sourceId,
                  film,
                  target: 2160,
                  observed: expectedResolution,
                  state:
                    expectedResolution === null ? "unknown" : "below-target",
                },
              ]
            : [],
        );
      }
    }
    if (readDual) {
      async function compare(path, name) {
        const response = await web(path);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("cache-control"), "no-store");
        const snapshot = await response.json();
        assert.deepEqual((await tool(name)).structuredContent, snapshot);
        return snapshot;
      }
      const compareLibrary = () =>
        compare(libraryPath, "list_demo_library_sources");
      const compareFilms = () =>
        compare(demoMissingFilmsPath, "list_demo_missing_films");
      const compareEpisodes = () =>
        compare(demoMissingEpisodesPath, "list_demo_missing_episodes");
      const filmSource = secondary.id;
      const oauth = await oauthProof.connect(
        { after: (dispose) => cleanup.push(dispose) },
        async (handle) => {
          const path = "/api/v1/demo/mcp/oauth-consent/" + handle;
          const offered = await web(path);
          assert.equal(offered.status, 200);
          const consent = await offered.json();
          assert.deepEqual(
            [...consent.sources].sort(),
            [filmSource, sourceId].sort(),
          );
          assert.equal(consent.scope, "library:read");
          const decision = await request(path, {
            method: "POST",
            headers: {
              Cookie: cookie,
              Origin: origin,
              "x-arrpilot-csrf": consent.csrf,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              kind: "approve",
              sources: [filmSource, sourceId],
            }),
          });
          assert.equal(decision.status, 204);
        },
      );
      async function sdkTool(name, argumentsValue = {}) {
        const response = await oauth.callTool({
          name,
          arguments: argumentsValue,
        });
        assert.notEqual(
          response.isError,
          true,
          JSON.stringify(response.content),
        );
        assert.ok(response.structuredContent);
        return response.structuredContent;
      }
      async function webSnapshot(path) {
        const response = await web(path);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("cache-control"), "no-store");
        return response.json();
      }
      async function verifyOAuthReadParity() {
        const library = await webSnapshot(libraryPath);
        assert.deepEqual(await sdkTool("list_demo_library_sources"), library);
        const calendar = filterDemoCalendar(
          await webSnapshot(demoCalendarPath),
        );
        assert.deepEqual(await sdkTool("get_demo_calendar"), calendar);
        assert.deepEqual(
          await sdkTool("get_demo_calendar_statistics"),
          summarizeDemoCalendar(calendar),
        );
        const diagnostics = await webSnapshot(localArrDiagnosticsPath);
        assert.deepEqual(
          await sdkTool("get_demo_source_diagnostics"),
          diagnostics,
        );
        return { calendar, diagnostics };
      }
      const emptyRead = await verifyOAuthReadParity();
      assert.deepEqual(emptyRead.calendar.events, []);
      assert.deepEqual(
        emptyRead.diagnostics.sources.map(
          ({ id, observedVersion, itemCount }) => ({
            id,
            observedVersion,
            itemCount,
          }),
        ),
        [
          {
            id: filmSource,
            observedVersion: dual.radarr.pinnedVersion,
            itemCount: 0,
          },
          {
            id: sourceId,
            observedVersion: dual.sonarr.pinnedVersion,
            itemCount: 0,
          },
        ],
      );

      assert.deepEqual((await compareLibrary()).sources, [
        {
          id: filmSource,
          kind: "radarr",
          status: "available",
          library: { movies: [] },
        },
        {
          id: sourceId,
          kind: "sonarr",
          status: "available",
          library: { series: [] },
        },
      ]);
      for (const snapshot of [await compareFilms(), await compareEpisodes()]) {
        assert.equal(snapshot.sources[0].status, "available");
        assert.deepEqual(snapshot.rows, []);
      }
      const { series, movies } = await populate();
      assert.equal(series.series[0].id, movies.movies[0].id);
      assert.deepEqual((await compareLibrary()).sources, [
        {
          id: filmSource,
          kind: "radarr",
          status: "available",
          library: movies,
        },
        { id: sourceId, kind: "sonarr", status: "available", library: series },
      ]);
      assert.deepEqual(
        await compare(seriesPath, "list_library_series"),
        series,
      );
      assert.deepEqual(
        await compare(demoMoviesPath, "list_library_movies"),
        movies,
      );
      const films = await compareFilms();
      assert.equal(films.rows.length, 1);
      assert.equal(films.rows[0].source, filmSource);
      assert.deepEqual(films.rows[0].film, movies.movies[0]);
      assert.equal(films.rows[0].eligibleOn, "2024-01-02");
      assert.equal(films.rows[0].state, "eligible");

      const episodes = await compareEpisodes();
      assert.equal(episodes.rows.length, 1);
      assert.equal(episodes.rows[0].source, sourceId);
      assert.deepEqual(episodes.rows[0].series, series.series[0]);
      assert.equal(episodes.rows[0].airedOn, "2024-01-02");
      assert.equal(episodes.rows[0].state, "eligible");
      const populatedRead = await verifyOAuthReadParity();
      assert.deepEqual(
        populatedRead.diagnostics.sources.map(({ itemCount }) => itemCount),
        [1, 1],
      );
      assert.ok(
        populatedRead.calendar.events.some((event) =>
          event.copies.some(({ source }) => source === filmSource),
        ),
      );
      assert.ok(
        populatedRead.calendar.events.some((event) =>
          event.copies.some(({ source }) => source === sourceId),
        ),
      );

      const releasePath = libraryPath + "/isolated-release-page";
      const releaseTool = "read_isolated_arr_release_page";
      async function webRelease(input, authorized = true) {
        const response = await request(releasePath, {
          method: "POST",
          headers: {
            ...(authorized ? { Cookie: cookie } : {}),
            Origin: origin,
            "content-type": "application/json",
          },
          body: JSON.stringify(input),
        });
        assert.equal(response.status, authorized ? 200 : 401);
        if (!authorized) return null;
        assert.equal(response.headers.get("cache-control"), "no-store");
        return response.json();
      }
      const historyPath = libraryPath + "/isolated-native-history";
      const historyTool = "read_isolated_arr_native_history";
      async function webHistory(input, authorized = true) {
        const response = await post(
          historyPath,
          input,
          authorized ? cookie : undefined,
        );
        assert.equal(response.status, authorized ? 200 : 401);
        if (!authorized) return null;
        assert.equal(response.headers.get("cache-control"), "no-store");
        return response.json();
      }
      const episodeHistory = {
        source: sourceId,
        target: {
          kind: "episode",
          seriesId: series.series[0].id,
          seasonNumber: 1,
          episodeNumber: 1,
        },
      };
      const filmHistory = {
        source: filmSource,
        target: { kind: "film", movieId: movies.movies[0].id },
      };
      const emptyHistory = {
        status: "empty",
        evidence: [],
        receiptCorrelation: "not-established",
        fileEvidence: "not-checked",
      };
      let retainedFilmHistory = emptyHistory;
      async function expectHistoryAcrossChannels(input, expected) {
        assert.deepEqual(await webHistory(input), expected);
        assert.deepEqual(await sdkTool(historyTool, input), expected);
      }
      if (readNativeHistory) {
        await webHistory(episodeHistory, false);
        for (const input of [episodeHistory, filmHistory]) {
          assert.deepEqual(await webHistory(input), emptyHistory);
          assert.deepEqual(await sdkTool(historyTool, input), emptyHistory);
        }
        const wrongSource = { ...episodeHistory, source: filmSource };
        const wrongEpisode = {
          ...episodeHistory,
          target: { ...episodeHistory.target, episodeId: 2_000_000_017 },
        };
        for (const input of [wrongSource, wrongEpisode]) {
          assert.deepEqual(await webHistory(input), { status: "unavailable" });
          assert.deepEqual(await sdkTool(historyTool, input), {
            status: "unavailable",
          });
        }
      }
      const receiptPath = libraryPath + "/isolated-receipt-history";
      const receiptTool = "read_isolated_arr_receipt_history";
      const seedReceipt = (
        source,
        target,
        attempt,
        owner = admin.id,
        observeFile,
      ) => {
        const receiptRef = randomBytes(24).toString("base64url");
        fixtureReceipts.set(receiptRef, {
          source,
          target,
          owner,
          downloadId: "arrpilot-fixture-attempt-" + attempt,
          observeFile,
        });
        return { source, receiptRef };
      };
      async function expectReceiptAcrossChannels(input, expected) {
        const response = await post(receiptPath, input, cookie);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.deepEqual(await response.json(), expected);
        assert.deepEqual(await sdkTool(receiptTool, input), expected);
      }
      const unavailableReceipt = { status: "unavailable" };
      let episodeReceipt, filmReceipt, filmProof;
      let fileReads = 0;
      await using fixtureFile = dual.populateHistory
        ? await createIsolatedReceiptFileFixture()
        : undefined;
      if (dual.populateHistory) {
        const fixtureSetup = {
          signal: new globalThis.AbortController().signal,
          canContinue: async () => true,
        };
        const exactEpisode = await dualReaders.resolveReleaseTarget(
          episodeHistory.target,
          fixtureSetup,
        );
        const exactFilm = await dualReaders.resolveReleaseTarget(
          filmHistory.target,
          fixtureSetup,
        );
        const observedHistory = {
          ...emptyHistory,
          status: "observed",
          evidence: ["grab-recorded", "import-recorded", "failure-recorded"],
        };
        await dual.populateHistory(exactEpisode, 3);
        await dual.populateHistory(exactFilm, 3);
        await expectHistoryAcrossChannels(episodeHistory, observedHistory);
        await expectHistoryAcrossChannels(filmHistory, observedHistory);
        episodeReceipt = seedReceipt(sourceId, exactEpisode, "a");
        filmReceipt = seedReceipt(filmSource, exactFilm, "b", admin.id, () => {
          fileReads++;
          return fixtureFile.observe();
        });
        const common = { status: "correlated", fileEvidence: "not-checked" };
        filmProof = {
          ...common,
          grabRecorded: false,
          importRecorded: true,
          failureRecorded: false,
          fixtureFileObservation: "fixture-file-missing",
        };
        assert.equal((await post(receiptPath, episodeReceipt)).status, 401);
        await expectReceiptAcrossChannels(episodeReceipt, {
          ...common,
          grabRecorded: true,
          importRecorded: false,
          failureRecorded: true,
        });
        // An import logged before the marker exists is not file evidence.
        await expectReceiptAcrossChannels(filmReceipt, filmProof);
        await fixtureFile.seed();
        await expectReceiptAcrossChannels(filmReceipt, {
          ...filmProof,
          fixtureFileObservation: "fixture-file-verified",
        });
        // Even a second receipt with the same media and attempt cannot inherit the file observation.
        const historyOnly = {
          ...common,
          grabRecorded: false,
          importRecorded: true,
          failureRecorded: false,
        };
        const beforeOther = fileReads;
        await expectReceiptAcrossChannels(
          seedReceipt(filmSource, exactFilm, "b"),
          historyOnly,
        );
        await expectReceiptAcrossChannels(
          { ...filmReceipt, source: sourceId },
          unavailableReceipt,
        );
        assert.equal(fileReads, beforeOther);
        await fixtureFile.remove();
        await expectReceiptAcrossChannels(filmReceipt, filmProof);
        await expectReceiptAcrossChannels(
          { ...episodeReceipt, source: filmSource },
          unavailableReceipt,
        );
        await expectReceiptAcrossChannels(
          seedReceipt(sourceId, exactEpisode, "a", "fixture-other-owner"),
          unavailableReceipt,
        );
        await expectReceiptAcrossChannels(
          {
            ...episodeReceipt,
            receiptRef: randomBytes(24).toString("base64url"),
          },
          unavailableReceipt,
        );
        await dual.populateHistory(exactEpisode, 26);
        await expectHistoryAcrossChannels(episodeHistory, {
          ...emptyHistory,
          status: "unverified",
        });
        await expectHistoryAcrossChannels(filmHistory, observedHistory);
        await expectReceiptAcrossChannels(episodeReceipt, {
          status: "unverified",
          grabRecorded: false,
          importRecorded: false,
          failureRecorded: false,
          fileEvidence: "not-checked",
        });
        retainedFilmHistory = observedHistory;
      }
      let revokedRelease;
      let unaffectedRelease;
      if (dual.releaseFeeds) {
        for (const [feed, input, scope] of [
          [
            dual.releaseFeeds.sonarr,
            {
              source: sourceId,
              target: {
                kind: "episode",
                seriesId: series.series[0].id,
                seasonNumber: 1,
                episodeNumber: 1,
              },
            },
            "episode",
          ],
          [
            dual.releaseFeeds.radarr,
            {
              source: filmSource,
              target: { kind: "film", movieId: movies.movies[0].id },
            },
            "film",
          ],
        ]) {
          await webRelease(input, false);
          const webResult = await webRelease(input);
          const mcpResult = await sdkTool(releaseTool, input);
          const { sessionId: webId, ...webEvidence } = webResult;
          const { sessionId: mcpId, ...mcpEvidence } = mcpResult;
          assert.equal(webEvidence.status, "observed");
          assert.equal(webEvidence.feedHealth, "unverified");
          assert.equal(webEvidence.rows.length, 1);
          assert.equal(webEvidence.rows[0].scope, scope);
          assert.equal(webEvidence.rows[0].sizeBytes, 125000000);
          assert.notEqual(webId, mcpId);
          assert.deepEqual(webEvidence, mcpEvidence);
          const firstSearches = feed.stats().searches;
          assert.ok(firstSearches >= 2);
          for (const [call, id] of [
            [webRelease, webId],
            [(value) => sdkTool(releaseTool, value), mcpId],
          ]) {
            const page = await call({
              ...input,
              sessionId: id,
              page: 2,
              pageSize: 1,
            });
            assert.deepEqual(page.rows, []);
            assert.equal(page.total, 1);
          }
          assert.deepEqual(
            await sdkTool(releaseTool, { ...input, sessionId: webId }),
            { status: "unavailable" },
          );
          assert.deepEqual(await webRelease({ ...input, sessionId: mcpId }), {
            status: "unavailable",
          });
          assert.equal(feed.stats().searches, firstSearches);
          feed.change("empty");
          const empty = await webRelease(input);
          assert.equal(empty.status, "empty");
          assert.equal(empty.feedHealth, "unverified");
          const priorOutages = feed.stats().outages;
          feed.change("outage");
          const ambiguous = await sdkTool(releaseTool, input);
          assert.equal(ambiguous.status, "empty");
          assert.equal(ambiguous.feedHealth, "unverified");
          assert.deepEqual(ambiguous.rows, []);
          assert.ok(feed.stats().outages > priorOutages);
          assert.equal(feed.stats().downloads, 0);
          if (scope === "episode")
            revokedRelease = { ...input, sessionId: mcpId };
          else unaffectedRelease = { ...input, sessionId: mcpId };
        }
      }
      const callsBeforeRevocation = dual.requestCounts?.()[0];
      releaseScopeRevisions.set(sourceId, 1);
      revoke();
      if (episodeReceipt) {
        await expectReceiptAcrossChannels(episodeReceipt, unavailableReceipt);
        await expectReceiptAcrossChannels(filmReceipt, filmProof);
      }
      if (readNativeHistory) {
        assert.deepEqual(await webHistory(episodeHistory), {
          status: "unavailable",
        });
        assert.deepEqual(await sdkTool(historyTool, episodeHistory), {
          status: "unavailable",
        });
        await expectHistoryAcrossChannels(filmHistory, retainedFilmHistory);
        if (!dual.populateHistory)
          process.stdout.write(
            "Pinned mixed history parity: private Web and OAuth MCP matched exact media, refused crossed identities and respected source revocation.\n",
          );
      }
      if (revokedRelease) {
        const calls = dual.releaseFeeds.sonarr.stats().searches;
        assert.deepEqual(await sdkTool(releaseTool, revokedRelease), {
          status: "unavailable",
        });
        assert.equal(dual.releaseFeeds.sonarr.stats().searches, calls);
        assert.equal(
          (await sdkTool(releaseTool, unaffectedRelease)).status,
          "observed",
        );
        process.stdout.write(
          "Pinned mixed release parity: authenticated Web and OAuth MCP matched native rows, reused pages, refused crossed and revoked sessions, and left both feeds unverified after empty responses or HTTP 503.\n",
        );
      }
      assert.deepEqual((await compareLibrary()).sources, [
        {
          id: filmSource,
          kind: "radarr",
          status: "available",
          library: movies,
        },
      ]);
      const revokedEpisodes = await compareEpisodes();
      assert.deepEqual(revokedEpisodes.sources, []);
      assert.deepEqual(revokedEpisodes.rows, []);
      assert.deepEqual(await compareFilms(), films);
      await verifyNoCatalogue();
      const revoked = await verifyOAuthReadParity();
      assert.deepEqual(
        revoked.diagnostics.sources.map(({ id }) => id),
        [filmSource],
      );
      assert.deepEqual(
        await sdkTool("get_demo_source_diagnostics", { source: sourceId }),
        {
          checkedAt: diagnosticsTime,
          sources: [],
        },
      );
      if (callsBeforeRevocation !== undefined)
        assert.equal(dual.requestCounts()[0], callsBeforeRevocation);
      withDb((db) =>
        db
          .prepare(
            "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES (?,?,'read')",
          )
          .run(admin.id, sourceId),
      );

      if (revokedRelease)
        assert.deepEqual(await sdkTool(releaseTool, revokedRelease), {
          status: "unavailable",
        });

      async function verifySonarrUnavailable() {
        assert.deepEqual((await compareLibrary()).sources, [
          {
            id: filmSource,
            kind: "radarr",
            status: "available",
            library: movies,
          },
          { id: sourceId, kind: "sonarr", status: "unavailable" },
        ]);
        const stopped = await compareEpisodes();
        assert.deepEqual(stopped.sources, [
          { id: sourceId, status: "unavailable" },
        ]);
        assert.deepEqual(stopped.rows, []);
        assert.deepEqual(await compareFilms(), films);
        await verifyNoCatalogue();
        const outage = await verifyOAuthReadParity();
        assert.equal(outage.diagnostics.sources[0].state, "catalogue-observed");
        assert.equal(outage.diagnostics.sources[1].state, "unavailable");
        assert.equal(outage.diagnostics.sources[1].id, sourceId);
        assert.deepEqual(
          outage.calendar.sources.find(({ id }) => id === sourceId),
          {
            id: sourceId,
            kind: "sonarr",
            status: "unavailable",
          },
        );
      }
      if (dual.changeSonarrIdentity !== undefined) {
        for (const change of ["kind", "version"]) {
          const restore = dual.changeSonarrIdentity(change);
          try {
            await verifySonarrUnavailable();
          } finally {
            restore();
          }
        }
        assert.deepEqual(await compareEpisodes(), episodes);
      }
      await stop();
      await verifySonarrUnavailable();
      if (dual.populateHistory) {
        await expectHistoryAcrossChannels(episodeHistory, {
          status: "unavailable",
        });
        await expectHistoryAcrossChannels(filmHistory, retainedFilmHistory);
        process.stdout.write(
          "Pinned populated history parity: private Web and OAuth MCP separated title history from exact synthetic receipts, refused foreign and revoked receipts, and verified the independent test marker without treating it as a media file.\n",
        );
      }
      return;
    }
    let library = isSonarr ? { series: [] } : { movies: [] };
    await verifyAvailable(library);
    if (readFilmWorks !== undefined) await verifyMissingFilms("available");
    let unknownDestination;
    if (destinationReferences === undefined) {
      await expectDestinationStatus(404);
    } else {
      assert.equal(
        destinationReads,
        0,
        "Signed-out request did not read references",
      );
      unknownDestination = await expectDestinationStatus(
        404,
        demoDestinationSettingsPath + "?source=unknown-source",
      );
      assert.equal(
        destinationReads,
        0,
        "Unknown source did not read references",
      );
      await verifyDestination();
      rejectFolders = true;
      await expectDestinationStatus(503);
      rejectFolders = false;
      await verifyDestination();
      assert.equal(destinationReads, 3);
    }
    if (populate !== undefined) {
      library = await populate();
      assert.equal(
        (isSonarr ? library.series : library.movies).length,
        1,
        "The fixture must produce one expected row",
      );
      await verifyAvailable(library);
      if (readFilmWorks !== undefined) {
        const film = library.movies[0];
        await verifyMissingFilms("available", film);
        if (readQueue !== undefined) {
          rejectQueue = true;
          await verifyMissingFilms("available", film, "unavailable");
          rejectQueue = false;
          if (preparePartialQueue !== undefined) {
            const restoreQueue = preparePartialQueue();
            try {
              await verifyMissingFilms("available", film, "unavailable");
            } finally {
              restoreQueue();
            }
          }
        }
      }
      if (prepareFilmMetadata !== undefined) {
        assert.equal(
          filmResolutionReads,
          0,
          "A film without a file has no resolution read",
        );
        const [movie] = library.movies;
        library = await prepareFilmMetadata(movie);
        assert.deepEqual(library.movies, [{ ...movie, hasFile: true }]);
        await verifyAvailable(library);
        await verifyMissingFilms("available", library.movies[0]);
        assert.equal(
          filmResolutionReads,
          2,
          "Web and MCP each read the known file metadata",
        );
        rejectFilmResolution = true;
        await verifyMissingFilms(
          "available",
          library.movies[0],
          defaultQueueObservation,
          null,
        );
        assert.equal(
          filmResolutionFailures,
          2,
          "Both reads of the file catalogue were refused",
        );
        await verifyAvailable(library);
        rejectFilmResolution = false;
        await verifyMissingFilms("available", library.movies[0]);
        assert.equal(filmResolutionReads, 6);
        assert.equal(filmResolutionFailures, 2);
      }
      if (readEpisodes !== undefined) {
        const series = library.series[0];
        const verifyEpisodeWithoutFile = (queueObservation) =>
          verifyEpisodes(({ sources, seriesStates, rows, seasons }) => {
            assert.equal(sources[0].queueObservation, queueObservation);
            assert.equal(seriesStates.length, 1);
            assert.equal(seriesStates[0].episodesObservation, "observed");
            assert.deepEqual(rows, [
              {
                source: sourceId,
                series,
                genres: null,
                season: 1,
                episode: 1,
                monitored: true,
                inProgress: false,
                airedOn: "2024-01-02",
                state:
                  queueObservation === "observed"
                    ? "eligible"
                    : "transfer-unknown",
              },
            ]);
            assert.equal(seasons.length, 1);
            assert.equal(seasons[0].aired, 1);
            assert.equal(seasons[0].present, 0);
          });
        await verifyEpisodeWithoutFile(
          readQueue === undefined ? "unavailable" : "observed",
        );
        if (readQueue !== undefined) {
          rejectQueue = true;
          await verifyEpisodeWithoutFile("unavailable");
          rejectQueue = false;
          if (preparePartialQueue !== undefined) {
            const restoreQueue = preparePartialQueue();
            try {
              await verifyEpisodeWithoutFile("unavailable");
            } finally {
              restoreQueue();
            }
          }
        }
        rejectEpisodes = true;
        await verifyEpisodes(({ sources, seriesStates, rows, seasons }) => {
          assert.equal(sources[0].status, "available");
          assert.equal(seriesStates[0].episodesObservation, "unavailable");
          assert.deepEqual(rows, []);
          assert.deepEqual(seasons, []);
        });
        rejectEpisodes = false;
      }
    }
    if (
      populate !== undefined ||
      !isSonarr ||
      destinationReferences !== undefined
    ) {
      revoke();
      const readsBeforeRevocationCheck = filmResolutionReads;
      await verifyLibrary({ sources: [] });
      await verifyNoCatalogue();
      if (destinationReferences !== undefined) {
        assert.equal(await expectDestinationStatus(404), unknownDestination);
        assert.equal(
          destinationReads,
          3,
          "Revoked grant did not read references",
        );
      }
      if (readFilmWorks !== undefined) await verifyMissingFilms("revoked");
      assert.equal(filmResolutionReads, readsBeforeRevocationCheck);
      if (readEpisodes !== undefined)
        await verifyEpisodes(({ sources, seriesStates, rows }) => {
          assert.deepEqual(sources, []);
          assert.deepEqual(seriesStates, []);
          assert.deepEqual(rows, []);
        });
      withDb((db) =>
        db
          .prepare(
            "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES (?,?,'read')",
          )
          .run(admin.id, sourceId),
      );
      await verifyAvailable(library);
      if (destinationReferences !== undefined) await verifyDestination();
      if (readFilmWorks !== undefined)
        await verifyMissingFilms("available", library.movies[0]);
    }

    await stop();
    await verifyLibrary({
      sources: [{ id: sourceId, kind, status: "unavailable" }],
    });
    await verifyNoCatalogue();
    if (destinationReferences !== undefined) {
      assert.equal(await expectDestinationStatus(404), unknownDestination);
      assert.equal(
        destinationReads,
        4,
        "Stopped vendor did not read references",
      );
    }
    if (secondary !== undefined) {
      const response = await web(isSonarr ? demoMoviesPath : seriesPath);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), peer.library);
      assert.deepEqual(
        (await tool(isSonarr ? "list_library_movies" : "list_library_series"))
          .structuredContent,
        peer.library,
      );
    }
    if (readFilmWorks !== undefined) await verifyMissingFilms("unavailable");
    revoke();
    await verifyLibrary({ sources: [] });
  } finally {
    server?.closeAllConnections();
    if (server?.listening)
      await new Promise((resolve) => server.close(resolve));
    await mcp?.close();
    await login?.close();
    await lease?.release();
    for (const dispose of cleanup.reverse()) await dispose();
  }
}
