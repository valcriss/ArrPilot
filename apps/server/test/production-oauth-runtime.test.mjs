import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import {
  createServer as createBackend,
  request as httpRequest,
} from "node:http";
import {
  createServer as createEdge,
  request as httpsRequest,
} from "node:https";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { URL, URLSearchParams } from "node:url";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { makeFixtureCertificate } from "./fixture-tls-material.mjs";
import { createSecretEnvelope } from "@arrpilot/security";
import {
  loadDownloadQueueApp,
  queueAppUri,
  healthAppUri,
  loadInstanceHealthApp,
  calendarAppUri,
  loadGroupedCalendarApp,
  wantedAppUri,
  qualityAppUri,
  loadQualityApp,
  loadListsApp,
  movieLookupAppUri,
  releaseAppUri,
  loadReleaseApp,
  loadMoviePreparationApp,
  loadSeriesPreparationApp,
  moviePreparationAppUri,
  seriesPreparationAppUri,
  seriesLookupAppUri,
  loadMovieLookupApp,
  loadSeriesLookupApp,
  listsAppUri,
  loadWantedApp,
} from "../dist/http/local-mcp-library-app.js";
import { assembleProductionWebRuntime } from "../dist/application/assemble-production-web-runtime.js";
import { createLocalVerifiedTargetedSearchChannel } from "../dist/network/local-verified-arr-command-channel.js";
import { createLocalVerifiedReleaseGrabChannel } from "../dist/network/local-verified-arr-release-grab-channel.js";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import { createLocalVerifiedMovieAdditionChannel } from "../dist/network/local-verified-radarr-movie-addition-channel.js";
import { createLocalVerifiedMovieMonitoringChannel } from "../dist/network/local-verified-radarr-movie-monitoring-channel.js";
import { createProductionPrivateHttpArrReadChannel } from "../dist/network/production-private-http-arr-read-channel.js";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "./local-preview-fixture.mjs";
const supported =
  process.platform === "linux" && (process.geteuid?.() ?? 0) > 0;
const nativeHttp = process.env.ARRPILOT_NATIVE_HTTP_QUALIFICATION === "1";
const nativeAddress = "192.168.249.17";
const upgradeDraftQualification =
  process.env.ARRPILOT_PRODUCTION_MCP_UPGRADE_DRAFT_QUALIFICATION === "1";
const goalWriteQualification =
  process.env.ARRPILOT_PRODUCTION_MCP_GOAL_WRITE_QUALIFICATION === "1";
const nativePreferenceTls =
  process.env.ARRPILOT_PRODUCTION_PREFERENCE_WRITE_QUALIFICATION === "1";
const nativeMonitoringLoopback =
  process.env.ARRPILOT_PRODUCTION_MONITORING_LOOPBACK_FIXTURE === "1";
const nativeMonitoringTls =
  nativeMonitoringLoopback ||
  process.env.ARRPILOT_PRODUCTION_MONITORING_WRITE_QUALIFICATION === "1";
const nativeMonitoringGroupQualification =
  process.env.ARRPILOT_PRODUCTION_MONITORING_GROUP_QUALIFICATION === "1";
const nativeMonitoringQualification =
  nativeMonitoringTls ||
  process.env.ARRPILOT_PRODUCTION_MONITORING_CONSENT_QUALIFICATION === "1";
const nativeAdditionLoopback =
  process.env.ARRPILOT_PRODUCTION_ADDITION_LOOPBACK_FIXTURE === "1";
const nativeAdditionTls =
  nativeAdditionLoopback ||
  process.env.ARRPILOT_PRODUCTION_ADDITION_WRITE_QUALIFICATION === "1";
const nativeAdditionGroupQualification =
  process.env.ARRPILOT_PRODUCTION_ADDITION_GROUP_QUALIFICATION === "1";
const nativeAdditionQualification =
  nativeAdditionTls ||
  process.env.ARRPILOT_PRODUCTION_ADDITION_CONSENT_QUALIFICATION === "1";
const nativeCommandLoopback =
  process.env.ARRPILOT_PRODUCTION_COMMAND_LOOPBACK_FIXTURE === "1";
const targetedBatchQualification =
  process.env.ARRPILOT_PRODUCTION_TARGETED_BATCH_MCP_QUALIFICATION === "1";
const targetedBatchLostResponse =
  targetedBatchQualification &&
  process.env.ARRPILOT_PRODUCTION_TARGETED_BATCH_LOST_RESPONSE === "1";
const explicitGoalGroupScheduleQualification =
  process.env.ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUP_SCHEDULE_QUALIFICATION ===
  "1";
const namedGoalScheduleQualification =
  process.env.ARRPILOT_PRODUCTION_QUALITY_GOAL_NAMED_SCHEDULE_QUALIFICATION ===
  "1";
const goalGroupScheduleQualification =
  explicitGoalGroupScheduleQualification || namedGoalScheduleQualification;
const goalGroupQualification =
  goalGroupScheduleQualification ||
  process.env.ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUP_QUALIFICATION === "1";
const goalScheduleQualification =
  process.env.ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULE_QUALIFICATION === "1";
const schedulerQualification =
  process.env.ARRPILOT_PRODUCTION_SCHEDULER_QUALIFICATION === "1";
const schedulerLostResponse =
  schedulerQualification &&
  process.env.ARRPILOT_PRODUCTION_SCHEDULER_LOST_RESPONSE === "1";
const targetedQualification =
  schedulerQualification ||
  targetedBatchQualification ||
  process.env.ARRPILOT_PRODUCTION_TARGETED_MCP_QUALIFICATION === "1";
const releaseGroupQualification =
  process.env.ARRPILOT_PRODUCTION_RELEASE_GROUP_MCP_QUALIFICATION === "1";
const releaseGroupLostResponse =
  releaseGroupQualification &&
  process.env.ARRPILOT_PRODUCTION_RELEASE_GROUP_LOST_RESPONSE === "1";
const releaseGrabQualification =
  releaseGroupQualification ||
  process.env.ARRPILOT_PRODUCTION_RELEASE_GRAB_MCP_QUALIFICATION === "1";
const nativeCommandQualification =
  targetedQualification || releaseGrabQualification;
const nativeTls =
  upgradeDraftQualification ||
  goalWriteQualification ||
  nativePreferenceTls ||
  nativeMonitoringTls ||
  nativeAdditionTls ||
  nativeCommandQualification ||
  goalScheduleQualification ||
  goalGroupQualification;
const preferenceWriteQualification =
  nativePreferenceTls ||
  process.env.ARRPILOT_PRODUCTION_PREFERENCE_WRITE_CONSENT_QUALIFICATION ===
    "1";
const extraScope =
  process.env.ARRPILOT_PRODUCTION_EXTRA_SCOPE_QUALIFICATION === "1";
const calendarScope =
  extraScope || process.env.ARRPILOT_PRODUCTION_CALENDAR_QUALIFICATION === "1";
const preferencesScope =
  goalWriteQualification ||
  preferenceWriteQualification ||
  extraScope ||
  process.env.ARRPILOT_PRODUCTION_PREFERENCES_QUALIFICATION === "1";
const mediaSearchScope =
  nativeAdditionQualification ||
  extraScope ||
  process.env.ARRPILOT_PRODUCTION_MEDIA_SEARCH_QUALIFICATION === "1";
const globalSupervisionScope =
  process.env.ARRPILOT_PRODUCTION_GLOBAL_SUPERVISION_QUALIFICATION === "1";
const mcpStatisticsScope =
  process.env.ARRPILOT_PRODUCTION_MCP_STATISTICS_QUALIFICATION === "1";
const supervisionScope =
  upgradeDraftQualification ||
  mcpStatisticsScope ||
  globalSupervisionScope ||
  extraScope ||
  process.env.ARRPILOT_PRODUCTION_SUPERVISION_QUALIFICATION === "1";
const releaseOnly =
  process.env.ARRPILOT_PRODUCTION_RELEASE_SEARCH_QUALIFICATION === "1";
const releaseSearchScope = extraScope || releaseOnly;
const qualityScope =
  upgradeDraftQualification ||
  goalWriteQualification ||
  extraScope ||
  process.env.ARRPILOT_PRODUCTION_QUALITY_QUALIFICATION === "1";
const extraScopes = [
  "calendar:read",
  "statistics:read",
  "downloads:read",
  "history:read",
  "health:read",
  "diagnostics:read",
  "preferences:read",
  "media:search",
  "supervision:read",
  "quality:read",
  "releases:search",
];
const requestedScope = [
  ...(targetedQualification
    ? [
        "quality:read",
        "downloads:read",
        "releases:search",
        "preferences:read",
        "downloads:write",
      ]
    : releaseGrabQualification
      ? ["releases:search", "release:grab"]
      : []),
  ...(targetedBatchQualification ? ["downloads:bulk"] : []),
  ...(releaseGroupQualification ? ["release:bulk"] : []),
  "library:read",
  ...(extraScope
    ? extraScopes
    : [
        ...(calendarScope ? ["calendar:read"] : []),
        ...(preferencesScope ? ["preferences:read"] : []),
        ...(mediaSearchScope ? ["media:search"] : []),
        ...(supervisionScope ? ["supervision:read"] : []),
        ...(qualityScope ? ["quality:read"] : []),
        ...(releaseSearchScope ? ["releases:search"] : []),
      ]),
  ...(globalSupervisionScope ? ["supervision:global"] : []),
  ...(mcpStatisticsScope ? ["supervision:statistics"] : []),
  ...(preferenceWriteQualification ? ["preferences:write"] : []),
  ...(goalWriteQualification ? ["quality:goals:write"] : []),
  ...(upgradeDraftQualification ? ["quality:rules:write"] : []),
  ...(nativeMonitoringQualification ? ["monitoring:write"] : []),
  ...(nativeMonitoringGroupQualification ? ["monitoring:bulk"] : []),
  ...(nativeAdditionQualification ? ["media:add"] : []),
  ...(nativeAdditionGroupQualification ? ["media:bulk"] : []),
].join(" ");
const advertisedScopes = [
  ...(targetedBatchQualification ? ["downloads:bulk"] : []),
  ...(releaseGroupQualification ? ["release:bulk"] : []),
  ...(targetedQualification ? ["downloads:write"] : []),
  ...(releaseGrabQualification ? ["release:grab"] : []),
  "library:read",
  ...extraScopes,
  "supervision:global",
  "supervision:statistics",
  ...(preferenceWriteQualification ? ["preferences:write"] : []),
  ...(goalWriteQualification ? ["quality:goals:write"] : []),
  ...(upgradeDraftQualification ? ["quality:rules:write"] : []),
  ...(nativeMonitoringQualification ? ["monitoring:write"] : []),
  ...(nativeMonitoringGroupQualification ? ["monitoring:bulk"] : []),
  ...(nativeAdditionQualification ? ["media:add", "series:add"] : []),
  ...(nativeAdditionGroupQualification ? ["media:bulk", "series:bulk"] : []),
];

test(
  "explicit production OAuth Web consent, PKCE, opaque SDK admission, refresh rotation and replay notice on a real TLS edge",
  {
    skip: !supported,
    timeout:
      nativeMonitoringTls ||
      nativeAdditionTls ||
      nativeCommandQualification ||
      goalScheduleQualification ||
      goalGroupQualification ||
      goalWriteQualification ||
      upgradeDraftQualification
        ? 250000
        : 60000,
  },
  async (t) => {
    const seed = await localPreviewFixture(t),
      root = await mkdtemp(join(tmpdir(), "arrpilot-production-oauth-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const data = join(root, "data"),
      backups = join(root, "backups"),
      file = join(data, "arrpilot.sqlite");
    await mkdir(data, { mode: 0o700 });
    await mkdir(backups, { mode: 0o700 });
    seed.withDb((db) => db.exec("PRAGMA wal_checkpoint(TRUNCATE)"));
    await copyFile(seed.file, file);
    await chmod(file, 0o600);
    const source = "arr-11111111-1111-4111-8111-111111111111",
      foreign = "arr-22222222-2222-4222-8222-222222222222";
    const ownList = "11111111-2222-4333-8444-555555555555",
      sharedList = "11111111-2222-4333-8444-666666666666",
      privateList = "11111111-2222-4333-8444-777777777777",
      otherActor = "other-pref-fixture";
    const ownGoal = "a1111111-2222-4333-8444-555555555555",
      otherGoal = "a1111111-2222-4333-8444-666666666666",
      foreignGoal = "a1111111-2222-4333-8444-777777777777",
      ownNotice = "b1111111-2222-4333-8444-555555555555";
    const ownCommand = "c1111111-2222-4333-8444-555555555555",
      otherCommand = "c1111111-2222-4333-8444-666666666666",
      foreignCommand = "c1111111-2222-4333-8444-777777777777",
      ownWindow = "d1111111-2222-4333-8444-555555555555",
      foreignWindow = "d1111111-2222-4333-8444-777777777777";
    const acceptedCommand = "e1111111-2222-4333-8444-555555555555";
    let acceptedAt = 0;
    const apiKey = "fixture-only-key";
    const address = nativeHttp || nativeTls ? nativeAddress : "192.168.244.1";
    let sourceUrl = "https://synthetic.invalid/",
      fixtureNativePort;
    const nativeHits = [];
    const nativeMonitorWrites = [];
    const nativeAdditionWrites = [];
    const nativeCommandWrites = [];
    const batchCommands = new Map();
    let commandAt = 0;
    let goalFilePresent = upgradeDraftQualification;
    let namedMembershipChanged = false;
    const addedMovies = new Map();
    let secondMovieMonitored = true;
    let movieMonitored = true,
      loseMonitoringResponse = false;
    if (nativeHttp || nativeTls) {
      const handler = async (req, res) => {
        nativeHits.push({
          method: req.method,
          path: req.url,
          key: req.headers["x-api-key"],
          host: req.headers.host,
        });
        res.setHeader("Content-Type", "application/json");
        if (req.headers["x-api-key"] !== apiKey)
          return res.writeHead(401).end();
        if (
          nativeAdditionQualification &&
          req.method === "POST" &&
          req.url === "/private/api/v3/movie"
        ) {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const command = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          assert.deepEqual(
            Object.keys(command).sort(),
            [
              "tmdbId",
              "title",
              "qualityProfileId",
              "rootFolderPath",
              "monitored",
              "minimumAvailability",
              "tags",
              "addOptions",
            ].sort(),
          );
          assert.ok([12346, 12347].includes(command.tmdbId));
          assert.equal(command.qualityProfileId, 11);
          assert.equal(command.rootFolderPath, "/synthetic/root");
          assert.deepEqual(command.tags, []);
          assert.equal(command.minimumAvailability, "released");
          assert.equal(command.monitored, false);
          assert.deepEqual(command.addOptions, { searchForMovie: false });
          assert.ok(!addedMovies.has(command.tmdbId));
          nativeAdditionWrites.push(command);
          const record = {
            ...command,
            id: command.tmdbId - 12000,
            year: 2026,
            hasFile: false,
          };
          addedMovies.set(command.tmdbId, record);
          if (command.tmdbId === 12347) {
            req.socket.destroy();
            return;
          }
          return res.writeHead(201).end(JSON.stringify(record));
        }
        if (
          nativeMonitoringQualification &&
          req.method === "PUT" &&
          req.url === "/private/api/v3/movie/editor"
        ) {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const command = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          assert.deepEqual(
            Object.keys(command).sort(),
            ["monitored", "moveFiles", "movieIds"].sort(),
          );
          if (nativeMonitoringGroupQualification)
            assert.ok(
              command.movieIds.length === 1 &&
                [42, 43].includes(command.movieIds[0]),
            );
          else assert.deepEqual(command.movieIds, [42]);
          assert.equal(command.moveFiles, false);
          assert.equal(typeof command.monitored, "boolean");
          nativeMonitorWrites.push(command.monitored);
          if (command.movieIds[0] === 43)
            secondMovieMonitored = command.monitored;
          else movieMonitored = command.monitored;
          if (loseMonitoringResponse) {
            loseMonitoringResponse = false;
            req.socket.destroy();
            return;
          }
          return res.end(
            JSON.stringify([
              command.movieIds[0] === 43
                ? { id: 43, tmdbId: 12348, monitored: secondMovieMonitored }
                : { id: 42, tmdbId: 12345, monitored: movieMonitored },
            ]),
          );
        }
        if (nativeCommandQualification && req.method === "POST") {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const command = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          if (targetedQualification && req.url === "/private/api/v3/command") {
            if (targetedBatchQualification) {
              const index = nativeCommandWrites.length,
                movieId = [42, 43][index];
              assert.ok(movieId);
              assert.deepEqual(command, {
                name: "MoviesSearch",
                movieIds: [movieId],
              });
              const id = 102 + index,
                queued = new Date().toISOString();
              nativeCommandWrites.push(command);
              const row = {
                id,
                name: "MoviesSearch",
                body: { movieIds: [movieId] },
                queued,
                status: "queued",
              };
              batchCommands.set(id, row);
              if (targetedBatchLostResponse && index === 0) {
                req.socket.destroy();
                return;
              }
              return res.writeHead(201).end(JSON.stringify(row));
            }
            assert.deepEqual(command, { name: "MoviesSearch", movieIds: [42] });
            assert.equal(nativeCommandWrites.length, 0);
            nativeCommandWrites.push(command);
            commandAt = Date.now();
            if (schedulerLostResponse) {
              req.socket.destroy();
              return;
            }
            return res.writeHead(201).end(
              JSON.stringify({
                id: 102,
                name: "MoviesSearch",
                body: { movieIds: [42] },
                status: "queued",
                queued: new Date(commandAt).toISOString(),
              }),
            );
          }
          if (
            releaseGrabQualification &&
            req.url === "/private/api/v3/release"
          ) {
            const index = nativeCommandWrites.length;
            if (releaseGroupQualification) assert.ok(index < 2);
            else assert.equal(index, 0);
            assert.deepEqual(command, {
              guid:
                index === 1
                  ? "fixture-hidden-guid-second"
                  : "fixture-hidden-guid",
              indexerId: 21,
            });
            nativeCommandWrites.push(command);
            if (releaseGroupLostResponse && index === 0) {
              req.socket.destroy();
              return;
            }
            return res.end(JSON.stringify(command));
          }
        }
        if (
          targetedBatchQualification &&
          /^\/private\/api\/v3\/command\/[0-9]+$/u.test(req.url)
        ) {
          const row = batchCommands.get(Number(req.url.split("/").at(-1)));
          if (row)
            return res.end(JSON.stringify({ ...row, status: "completed" }));
        }
        if (
          req.url === "/private/api/v3/command/102" &&
          targetedQualification &&
          commandAt
        )
          return res.end(
            JSON.stringify({
              id: 102,
              name: "MoviesSearch",
              body: { movieIds: [42] },
              status: "completed",
              queued: new Date(commandAt).toISOString(),
            }),
          );
        if (req.method !== "GET") return res.writeHead(401).end();
        if (req.url === "/private/api/v3/system/status")
          return res.end(
            JSON.stringify({ appName: "Radarr", version: "7.0.3.10918" }),
          );
        if (req.url === "/private/api/v3/health")
          return res.end(JSON.stringify([]));
        if (req.url === "/private/api/v3/diskspace")
          return res.end(
            JSON.stringify([{ freeSpace: 800, totalSpace: 1000 }]),
          );
        if (req.url === "/private/api/v3/qualityprofile")
          return res.end(
            JSON.stringify([
              {
                id: 11,
                name: "Fixture profile",
                cutoff: 3,
                upgradeAllowed: true,
                items: [
                  {
                    id: 0,
                    name: null,
                    quality: { id: 3, name: "HDTV-1080p" },
                    allowed: true,
                    items: [],
                  },
                ],
                minFormatScore: 0,
                cutoffFormatScore: upgradeDraftQualification ? 10 : 0,
                minUpgradeFormatScore: 0,
                formatItems: [],
              },
            ]),
          );
        if (req.url === "/private/api/v3/rootfolder")
          return res.end(JSON.stringify([{ id: 21, path: "/synthetic/root" }]));
        if (
          namedGoalScheduleQualification &&
          [
            "/private/api/v3/collection",
            "/private/api/v3/collection?tmdbId=777",
          ].includes(req.url)
        )
          return res.end(
            JSON.stringify([
              {
                id: 3,
                tmdbId: 777,
                title: "Synthetic collection",
                monitored: false,
                searchOnAdd: false,
                movies: [
                  {
                    tmdbId: 12345,
                    title: "Synthetic private HTTP title",
                    year: 2025,
                    isExisting: true,
                    isExcluded: false,
                  },
                  ...(!namedMembershipChanged
                    ? [
                        {
                          tmdbId: 12348,
                          title: "Second synthetic title",
                          year: 2025,
                          isExisting: true,
                          isExcluded: false,
                        },
                      ]
                    : []),
                ],
              },
            ]),
          );
        if (req.url === "/private/api/v3/collection")
          return res.end(JSON.stringify([]));
        if (req.url === "/private/api/v3/movie/lookup?term=tmdb%3A12345")
          return res.end(
            JSON.stringify([
              {
                tmdbId: 12345,
                title: "Synthetic metadata title",
                year: 2025,
                id: 0,
                overview: "Synthetic metadata only",
                remotePoster: "https://fixture.invalid/private",
              },
            ]),
          );
        if (req.url === "/private/api/v3/movie/lookup?term=tmdb%3A12346")
          return res.end(
            JSON.stringify([
              {
                tmdbId: 12346,
                title: "Synthetic new metadata title",
                year: 2026,
                id: 0,
              },
            ]),
          );
        if (
          nativeAdditionQualification &&
          req.url === "/private/api/v3/movie/lookup?term=tmdb%3A12347"
        )
          return res.end(
            JSON.stringify([
              {
                tmdbId: 12347,
                title: "Synthetic additional metadata",
                year: 2026,
                id: 0,
              },
            ]),
          );
        if (
          nativeAdditionQualification &&
          [
            "/private/api/v3/movie?tmdbId=12346",
            "/private/api/v3/movie?tmdbId=12347",
          ].includes(req.url)
        ) {
          const id = Number(req.url.split("=")[1]);
          const record = addedMovies.get(id);
          return res.end(JSON.stringify(record ? [record] : []));
        }
        if (
          req.url === "/private/api/v3/movie?tmdbId=12346" ||
          req.url === "/private/api/v3/tag"
        )
          return res.end(JSON.stringify([]));
        if (
          (nativeMonitoringGroupQualification ||
            targetedBatchQualification ||
            namedGoalScheduleQualification) &&
          req.url === "/private/api/v3/movie?tmdbId=12348"
        )
          return res.end(
            JSON.stringify([
              {
                id: 43,
                tmdbId: 12348,
                title: "Second synthetic title",
                year: 2025,
                monitored: secondMovieMonitored,
                qualityProfileId: 11,
                minimumAvailability: "released",
                path: "/fictional/movie2",
                rootFolderPath: "/fictional",
                tags: [],
                hasFile: false,
              },
            ]),
          );
        if (req.url === "/private/api/v3/movie?tmdbId=12345")
          return res.end(
            JSON.stringify([
              {
                id: 42,
                tmdbId: 12345,
                title: "Synthetic private HTTP title",
                year: 2025,
                monitored: movieMonitored,
                ...(nativeMonitoringQualification ||
                namedGoalScheduleQualification
                  ? {
                      qualityProfileId: 11,
                      minimumAvailability: "released",
                      path: "/fictional/movie",
                      rootFolderPath: "/fictional",
                      tags: [],
                    }
                  : {}),
                hasFile: false,
              },
            ]),
          );
        if (
          req.url ===
          "/private/api/v3/wanted/missing?page=1&pageSize=25&monitored=true"
        )
          return res.end(
            JSON.stringify({
              page: 1,
              pageSize: 25,
              totalRecords: targetedBatchQualification ? 2 : 1,
              records: [
                {
                  id: 42,
                  tmdbId: 12345,
                  title: "Synthetic missing movie",
                  monitored: true,
                  hasFile: false,
                  movieFileId: 0,
                  qualityProfileId: 11,
                  isAvailable: true,
                },
                ...(targetedBatchQualification
                  ? [
                      {
                        id: 43,
                        tmdbId: 12348,
                        title: "Second synthetic missing movie",
                        monitored: true,
                        hasFile: false,
                        movieFileId: 0,
                        qualityProfileId: 11,
                        isAvailable: true,
                      },
                    ]
                  : []),
              ],
            }),
          );
        if (req.url === "/private/api/v3/command/101")
          return res.end(
            JSON.stringify({
              id: 101,
              name: "MoviesSearch",
              body: { movieIds: [44] },
              status: "completed",
              queued: new Date(acceptedAt - 1).toISOString(),
            }),
          );
        if (
          req.url === "/private/api/v3/release?movieId=42" ||
          (releaseGroupQualification &&
            req.url === "/private/api/v3/release?movieId=43")
        ) {
          const second = req.url.endsWith("=43");
          const release = {
            approved: true,
            rejected: false,
            temporarilyRejected: false,
            downloadAllowed: true,
            mappedMovieId: second ? 43 : 42,
            tmdbId: second ? 12348 : 12345,
            title: second
              ? "Synthetic second approved release"
              : "Synthetic approved release",
            quality: { quality: { id: 5, name: "HDTV", resolution: 1080 } },
            size: 1024,
            protocol: "torrent",
            age: 2,
            customFormatScore: 4,
            customFormats: [{ name: "Example" }],
            indexer: "Synthetic indexer",
            indexerId: 21,
            guid: second ? "fixture-hidden-guid-second" : "fixture-hidden-guid",
            downloadUrl: "https://fixture.invalid/private-release",
            rejections: [],
          };
          return res.end(
            JSON.stringify([
              release,
              {
                ...release,
                title: "Synthetic rejected release",
                guid: second
                  ? "fixture-hidden-other-guid-second"
                  : "fixture-hidden-other-guid",
                approved: false,
                rejected: true,
                size: 2048,
                customFormatScore: 1,
                rejections: ["Release is blocklisted"],
              },
            ]),
          );
        }
        if (
          (releaseGroupQualification || goalGroupQualification) &&
          req.url === "/private/api/v3/movie/43"
        )
          return res.end(
            JSON.stringify({
              id: 43,
              title: "Second synthetic title",
              tmdbId: 12348,
              hasFile: goalGroupScheduleQualification && goalFilePresent,
              movieFileId:
                goalGroupScheduleQualification && goalFilePresent ? 701 : 0,
              monitored: true,
              qualityProfileId: 11,
            }),
          );
        if (
          (upgradeDraftQualification ||
            goalScheduleQualification ||
            goalGroupScheduleQualification) &&
          (req.url === "/private/api/v3/moviefile/700" ||
            (goalGroupScheduleQualification &&
              req.url === "/private/api/v3/moviefile/701"))
        ) {
          const second = req.url.endsWith("/701");
          return res.end(
            JSON.stringify({
              id: second ? 701 : 700,
              movieId: second ? 43 : 42,
              size: 1024,
              quality: {
                quality: { id: 3, name: "HDTV-1080p", resolution: 1080 },
              },
              customFormatScore: 0,
            }),
          );
        }
        if (req.url === "/private/api/v3/movie/42")
          return res.end(
            JSON.stringify({
              id: 42,
              title: "Synthetic private HTTP title",
              tmdbId: 12345,
              hasFile:
                (upgradeDraftQualification ||
                  goalScheduleQualification ||
                  goalGroupScheduleQualification) &&
                goalFilePresent,
              movieFileId:
                (upgradeDraftQualification ||
                  goalScheduleQualification ||
                  goalGroupScheduleQualification) &&
                goalFilePresent
                  ? 700
                  : 0,
              monitored: true,
              qualityProfileId: 11,
            }),
          );
        if (
          req.url ===
          "/private/api/v3/queue?page=1&pageSize=25&status=downloading"
        )
          return res.end(
            JSON.stringify({
              page: 1,
              pageSize: 25,
              totalRecords: 1,
              records: [
                {
                  id: 7,
                  movieId: 42,
                  title: "Synthetic queue row",
                  status: "downloading",
                  size: 100,
                  sizeleft: 40,
                  protocol: "torrent",
                },
              ],
            }),
          );
        if (req.url === "/private/api/v3/movie")
          return res.end(
            JSON.stringify([
              {
                id: 42,
                tmdbId: 12345,
                title: "Synthetic private HTTP title",
                year: 2025,
                monitored: true,
                hasFile: false,
                digitalRelease: "2027-01-07T00:00:00Z",
              },
            ]),
          );
        if (
          req.url === "/private/api/v3/queue?page=1&pageSize=25&movieIds=42" ||
          (releaseGroupQualification &&
            (req.url ===
              "/private/api/v3/queue?page=1&pageSize=25&movieIds=43" ||
              req.url ===
                "/private/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeMovie=true&movieIds=43")) ||
          req.url ===
            "/private/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeMovie=true&movieIds=42" ||
          req.url === "/private/api/v3/queue?page=1&pageSize=25" ||
          req.url ===
            "/private/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeMovie=true"
        )
          return res.end(
            JSON.stringify({
              page: 1,
              pageSize: 25,
              totalRecords: 0,
              records: [],
            }),
          );
        return res.writeHead(404).end();
      };
      let native;
      if (nativeTls) {
        const certs = await makeFixtureCertificate("radarr.fixture.invalid");
        const original = getCACertificates("default");
        setDefaultCACertificates([...original, certs.ca.toString("utf8")]);
        t.after(() => setDefaultCACertificates(original));
        native = createEdge(
          { key: certs.key, cert: certs.cert },
          handler,
        ).listen(
          0,
          nativeMonitoringLoopback ||
            nativeAdditionLoopback ||
            nativeCommandLoopback
            ? "127.0.0.1"
            : address,
        );
      } else native = createBackend(handler).listen(0, address);
      await once(native, "listening");
      fixtureNativePort = native.address().port;
      t.after(() => new Promise((resolve) => native.close(resolve)));
      sourceUrl = `${nativeTls ? "https" : "http"}://radarr.fixture.invalid:${native.address().port}/private/`;
    }
    const vaultKey = Buffer.from(
        (await readFile(seed.env.ARRPILOT_ENCRYPTION_KEY_FILE, "utf8")).trim(),
        "hex",
      ),
      vault = createSecretEnvelope(
        "installation-v1",
        new Map([["installation-v1", vaultKey]]),
      );
    vaultKey.fill(0);
    const db = new DatabaseSync(file);
    try {
      db.exec("PRAGMA foreign_keys=ON");
      db.prepare(
        "INSERT INTO installation_settings VALUES(1,'fr','UTC') ON CONFLICT(id) DO UPDATE SET locale=excluded.locale, timeZone=excluded.timeZone",
      ).run();
      const now = Date.now();
      db.prepare(
        "INSERT INTO user_accounts VALUES(?,?,1,'user',CURRENT_TIMESTAMP)",
      ).run(otherActor, "other-pref@example.invalid");
      for (const [id, owner, name] of [
        [ownList, seed.adminId, "Own fixture list"],
        [sharedList, otherActor, "Shared fixture list"],
        [privateList, otherActor, "Private fixture list"],
      ])
        db.prepare(
          "INSERT INTO library_personal_lists VALUES(?,?,?,'custom',1,?,?)",
        ).run(id, owner, name, now, now);
      db.prepare("INSERT INTO library_personal_list_shares VALUES(?,?,?)").run(
        sharedList,
        seed.adminId,
        now,
      );
      db.prepare(
        "INSERT INTO library_personal_list_items VALUES(?,'film',12345,'Own fixture item',1,?)",
      ).run(ownList, now);
      db.prepare(
        "INSERT INTO library_watch_status VALUES(?,'film',12345,-1,-1,'watched',1,?)",
      ).run(seed.adminId, now);
      db.prepare(
        "INSERT INTO library_taste_preferences VALUES(?,'[]','[]',70,0,1,?)",
      ).run(seed.adminId, now);
      for (const id of [source, foreign]) {
        const inactive = nativeHttp && id === source;
        db.prepare("INSERT INTO arr_instances VALUES(?,?,?,?)").run(
          id,
          "radarr",
          id === source ? "Approved fixture" : "Foreign fixture",
          inactive ? 0 : 1,
        );
        for (const [commandId, creator] of id === source
          ? [
              [ownCommand, seed.adminId],
              [otherCommand, otherActor],
            ]
          : [[foreignCommand, seed.adminId]]) {
          db.prepare(
            "INSERT INTO arr_command_intents(id,creator_id,instance_id,operation,channel,target_kind,media_id,item_id,tmdb_id,state,reason,created_at_ms,updated_at_ms) VALUES(?,?,?,'targeted-search','web','film',?,?,?,'reserved','confirmed-intent',?,?)",
          ).run(
            commandId,
            creator,
            id,
            commandId === otherCommand ? 43 : 42,
            commandId === otherCommand ? 43 : 42,
            commandId === otherCommand ? 12346 : 12345,
            now,
            now,
          );
          db.prepare(
            "INSERT INTO arr_command_events(command_id,observed_at_ms,state,reason,origin) VALUES(?,?,'reserved','confirmed-intent','actor')",
          ).run(commandId, now);
        }
        db.prepare(
          "INSERT INTO arr_scheduler_maintenance_windows VALUES(?,?,?,?,?,60000,0,?,NULL)",
        ).run(
          id === source ? ownWindow : foreignWindow,
          id,
          seed.adminId,
          now,
          now + 60000,
          now + 120000,
        );
        const envelope = vault.seal(Buffer.from(apiKey), {
          purpose: "arr-api-key",
          recordId: id,
          ownerId: "arrpilot-instance",
        });
        if (inactive) {
          db.prepare("INSERT INTO arr_instance_drafts VALUES(?,?,?)").run(
            id,
            sourceUrl,
            envelope,
          );
          continue;
        }
        db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,?)").run(
          seed.adminId,
          id,
          (targetedQualification || upgradeDraftQualification) && id === source
            ? "write"
            : "read",
        );
        const activatedAt = Date.now(),
          activationId = id.slice(4);
        db.prepare(
          "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
        ).run(
          id,
          sourceUrl,
          envelope,
          address,
          "7.0.3.10918",
          activatedAt,
          activationId,
        );
        if (
          (targetedQualification || upgradeDraftQualification) &&
          id === source
        )
          db.prepare(
            "INSERT INTO arr_targeted_search_grants VALUES(?,?,?,?,?)",
          ).run(
            seed.adminId,
            id,
            activationId,
            "55555555-5555-4555-8555-555555555555",
            now,
          );
        if (releaseGrabQualification && id === source)
          db.prepare(
            "INSERT INTO arr_release_grab_grants VALUES(?,?,?,?,?)",
          ).run(
            seed.adminId,
            id,
            activationId,
            "66666666-6666-4666-8666-666666666666",
            now,
          );
        if (nativeAdditionQualification && id === source)
          db.prepare(
            "INSERT INTO arr_movie_addition_grants VALUES(?,?,?,?,?)",
          ).run(
            seed.adminId,
            id,
            activationId,
            "44444444-4444-4444-8444-444444444444",
            now,
          );
        if (nativeMonitoringQualification && id === source)
          db.prepare(
            "INSERT INTO arr_movie_monitoring_grants VALUES(?,?,?,?,?)",
          ).run(
            seed.adminId,
            id,
            activationId,
            "33333333-3333-4333-8333-333333333333",
            now,
          );
        const revision = createHash("sha256")
          .update(
            JSON.stringify([
              id,
              "radarr",
              sourceUrl,
              envelope,
              address,
              String(activatedAt),
              "7.0.3.10918",
              activationId,
            ]),
          )
          .digest("hex");
        for (const [goalId, creator] of id === source
          ? [
              [ownGoal, seed.adminId],
              [otherGoal, otherActor],
            ]
          : [[foreignGoal, seed.adminId]]) {
          db.prepare(
            "INSERT INTO library_quality_goals VALUES(?,?,'declared-file',NULL,'active',1,?,?)",
          ).run(goalId, creator, now, now);
          db.prepare(
            "INSERT INTO library_quality_goal_targets VALUES(?,0,?,?,?,'film',42,12345,NULL,NULL,NULL,NULL)",
          ).run(goalId, id, activationId, revision);
          if (goalId === ownGoal) {
            db.prepare(
              "INSERT INTO library_quality_goal_notice_preferences VALUES(?,'internal',1)",
            ).run(goalId);
            db.prepare(
              "INSERT INTO library_quality_goal_notices VALUES(?,?,1,'goal-met',?,NULL)",
            ).run(ownNotice, goalId, now);
          }
        }
      }
    } finally {
      db.close();
    }
    const approval = join(root, "approval.json");
    await writeFile(
      approval,
      JSON.stringify({
        version: 1,
        sources: [
          {
            draftId: source,
            baseUrl: sourceUrl,
            address,
            keySha256: createHash("sha256").update(apiKey).digest("hex"),
            ...(nativeHttp ? { allowPlainHttp: true } : {}),
          },
        ],
      }),
      { mode: 0o600 },
    );
    const hostname = "arrpilot.example.com",
      keyFile = join(root, "key.pem"),
      certFile = join(root, "cert.pem");
    execFileSync(
      "openssl",
      [
        "req",
        "-new",
        "-x509",
        "-nodes",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:prime256v1",
        "-days",
        "1",
        "-subj",
        "/CN=" + hostname,
        "-addext",
        "subjectAltName=DNS:" + hostname,
        "-keyout",
        keyFile,
        "-out",
        certFile,
      ],
      { stdio: "ignore", timeout: 5000 },
    );
    const key = await readFile(keyFile),
      cert = await readFile(certFile);
    let runtime,
      backend,
      collect,
      closed = false;
    const edge = createEdge({ key, cert }, (req, res) => {
      if (!backend) {
        res.writeHead(503).end();
        return;
      }
      const outbound = httpRequest(
        {
          host: "127.0.0.1",
          port: backend.address().port,
          path: req.url,
          method: req.method,
          headers: {
            ...Object.fromEntries(
              Object.entries(req.headers).filter(
                ([name]) =>
                  name !== "forwarded" &&
                  !name.startsWith("x-forwarded-") &&
                  name !== "x-real-ip" &&
                  name !== "via",
              ),
            ),
            "x-forwarded-proto": "https",
            "x-forwarded-for": "203.0.113.11",
          },
        },
        (reply) => {
          res.writeHead(reply.statusCode, reply.headers);
          reply.pipe(res);
        },
      );
      outbound.on("error", () => {
        if (!res.headersSent) res.writeHead(503).end();
      });
      req.pipe(outbound);
    }).listen(0, "127.0.0.1");
    await once(edge, "listening");
    const port = edge.address().port,
      origin = "https://" + hostname + ":" + port,
      client = "arrpilot-manual-fixture123",
      callback = "https://claude.ai/api/mcp/auth_callback",
      resource = origin + "/mcp";
    const jar = new Map();
    async function send(
      path,
      { body, form, authorization, headers = {} } = {},
    ) {
      const payload = form
        ? new URLSearchParams(form).toString()
        : body === undefined
          ? undefined
          : JSON.stringify(body);
      return new Promise((resolve, reject) => {
        const req = httpsRequest(
          {
            host: "127.0.0.1",
            port,
            servername: hostname,
            ca: cert,
            path,
            method: payload === undefined ? "GET" : "POST",
            headers: {
              Host: new URL(origin).host,
              ...(path === "/token" || path === "/reg"
                ? {}
                : { Origin: origin }),
              "Sec-Fetch-Site": "same-origin",
              ...(jar.size
                ? { Cookie: [...jar].map(([n, v]) => n + "=" + v).join("; ") }
                : {}),
              ...(payload === undefined
                ? {}
                : {
                    "Content-Type": form
                      ? "application/x-www-form-urlencoded"
                      : "application/json",
                    "Content-Length": Buffer.byteLength(payload),
                  }),
              ...(authorization
                ? { Authorization: "Bearer " + authorization }
                : {}),
              ...headers,
            },
          },
          (res) => {
            const chunks = [];
            for (const value of res.headers["set-cookie"] ?? []) {
              const pair = value.split(";")[0],
                eq = pair.indexOf("=");
              if (pair.slice(eq + 1))
                jar.set(pair.slice(0, eq), pair.slice(eq + 1));
              else jar.delete(pair.slice(0, eq));
            }
            res.on("data", (chunk) => chunks.push(chunk));
            res.on("end", () =>
              resolve({
                status: res.statusCode,
                location: res.headers.location,
                body: Buffer.concat(chunks).toString(),
                headers: res.headers,
              }),
            );
          },
        );
        // The native coordinator may perform multiple separately bounded TLS
        // observations. Only the fixture client deadline changes; production
        // operation budgets remain unchanged.
        const nativeOperation =
          (nativeMonitoringTls ||
            nativeAdditionTls ||
            nativeCommandQualification ||
            upgradeDraftQualification) &&
          body?.method === "tools/call";
        // Named membership checks observe the complete reference before and
        // after its individually bounded registrations. Only this fixture's
        // outer Web client deadline is widened; runtime limits are unchanged.
        const namedGoalOperation =
          namedGoalScheduleQualification &&
          path === "/api/v1/local/active-arr-connections" &&
          typeof body?.action === "string" &&
          body.action.startsWith("quality-goal-");
        req.setTimeout(
          nativeOperation ? 100000 : namedGoalOperation ? 60000 : 8000,
          () =>
            req.destroy(
              new Error(
                "fixture deadline: " +
                  (nativeOperation
                    ? body.params?.name
                    : namedGoalOperation
                      ? body.action
                      : path.split("?")[0]),
              ),
            ),
        );
        req.on("error", reject);
        req.end(payload);
      });
    }
    const env = {
      ARRPILOT_RUNTIME_MODE: "production",
      ARRPILOT_PUBLIC_URL: origin,
      ARRPILOT_BIND_IP: "127.0.0.1",
      ARRPILOT_PORT: "8080",
      ARRPILOT_TRUST_PROXY: "127.0.0.1",
      ARRPILOT_DATA_PATH: data,
      ARRPILOT_BACKUP_PATH: backups,
      ARRPILOT_ENCRYPTION_KEY_FILE: seed.env.ARRPILOT_ENCRYPTION_KEY_FILE,
      ARRPILOT_SESSION_SECRET: "cd".repeat(32),
      ARRPILOT_SOURCE_APPROVAL_FILE: approval,
      ARRPILOT_PRODUCTION_MCP: "1",
      ...(schedulerQualification ? { ARRPILOT_PRODUCTION_SCHEDULER: "1" } : {}),
      ...(goalScheduleQualification || goalGroupScheduleQualification
        ? { ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER: "1" }
        : {}),
      ...(goalGroupQualification && !namedGoalScheduleQualification
        ? { ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS: "1" }
        : {}),
      ...(explicitGoalGroupScheduleQualification
        ? { ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUP_SCHEDULER: "1" }
        : {}),
      ...(namedGoalScheduleQualification
        ? {
            ARRPILOT_PRODUCTION_QUALITY_GOAL_FILM_REFERENCES: "1",
            ARRPILOT_PRODUCTION_QUALITY_GOAL_NAMED_SCHEDULER: "1",
          }
        : {}),
      ...(targetedQualification
        ? {
            ARRPILOT_PRODUCTION_TARGETED_SEARCH: "1",
            ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_WRITE: "1",
            ...(targetedBatchQualification
              ? { ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_BULK_WRITE: "1" }
              : {}),
          }
        : {}),
      ...(releaseGrabQualification
        ? {
            ARRPILOT_PRODUCTION_RELEASE_GRAB: "1",
            ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_WRITE: "1",
            ...(releaseGroupQualification
              ? { ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_BULK_WRITE: "1" }
              : {}),
          }
        : {}),
      ...(preferenceWriteQualification
        ? { ARRPILOT_PRODUCTION_MCP_PREFERENCE_WRITE: "1" }
        : {}),
      ...(goalWriteQualification
        ? { ARRPILOT_PRODUCTION_MCP_QUALITY_GOAL_WRITE: "1" }
        : {}),
      ...(upgradeDraftQualification
        ? {
            ARRPILOT_PRODUCTION_NATIVE_MONITORING: "0",
            ARRPILOT_PRODUCTION_TARGETED_SEARCH: "1",
            ARRPILOT_PRODUCTION_MCP_QUALITY_UPGRADE_DRAFT: "1",
          }
        : {}),
      ...(nativeMonitoringGroupQualification
        ? { ARRPILOT_PRODUCTION_MCP_MONITORING_BULK_WRITE: "1" }
        : {}),
      ...(nativeMonitoringQualification
        ? {
            ARRPILOT_PRODUCTION_NATIVE_MONITORING: "1",
            ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE: "1",
          }
        : {}),
      ...(nativeAdditionGroupQualification
        ? { ARRPILOT_PRODUCTION_MCP_ADDITION_BULK_WRITE: "1" }
        : {}),
      ...(nativeAdditionQualification
        ? {
            ARRPILOT_PRODUCTION_NATIVE_ADDITIONS: "1",
            ARRPILOT_PRODUCTION_MCP_ADDITION_WRITE: "1",
          }
        : {}),
      ...(nativeHttp && extraScope
        ? { ARRPILOT_PRODUCTION_OBSERVATIONS: "1" }
        : {}),
      ARRPILOT_OAUTH_MANUAL_CLIENT_ID: client,
      ARRPILOT_OAUTH_MANUAL_REDIRECT_URI: callback,
    };
    try {
      // Local-only fixture: actual TLS to a loopback listener and a projected
      // synthetic private address. This is intentionally NOT native network
      // admission evidence; official isolated-network CI uses the real pinned
      // address and does not inject connectors.
      const relay = (connect) => async (target, signal) => {
        assert.equal(target.address, nativeAddress);
        assert.equal(target.port, fixtureNativePort);
        assert.equal(target.identity, "radarr.fixture.invalid");
        const channel = await connect(
          { ...target, address: "127.0.0.1" },
          signal,
        );
        return {
          ...channel,
          peer: () => {
            const observed = channel.peer();
            assert.equal(observed.address, "127.0.0.1");
            assert.equal(observed.tls.authorized, true);
            return { ...observed, address: nativeAddress };
          },
        };
      };
      let scheduledCycle, goalCycle;
      runtime = await assembleProductionWebRuntime(env, undefined, {
        scheduleQualityGoals(cycle, interval) {
          assert.equal(
            goalScheduleQualification || goalGroupScheduleQualification,
            true,
          );
          assert.equal(interval, 60000);
          goalCycle = () => cycle(globalThis.AbortSignal.timeout(90000));
          return {
            async close() {},
            available: () => true,
            snapshot: () => ({}),
          };
        },
        scheduleSearches(cycle, interval) {
          assert.equal(schedulerQualification, true);
          assert.equal(interval, 60000);
          scheduledCycle = () => cycle(globalThis.AbortSignal.timeout(90000));
          return {
            async close() {},
            available: () => true,
            snapshot: () => ({}),
          };
        },

        ...(nativeMonitoringLoopback ||
        nativeAdditionLoopback ||
        nativeCommandLoopback
          ? {
              connectPrivateArrRead: relay(createLocalVerifiedArrChannel()),
              connectPrivateTargetedSearch: relay(
                createLocalVerifiedTargetedSearchChannel(),
              ),
              connectPrivateReleaseGrab: relay(
                createLocalVerifiedReleaseGrabChannel(),
              ),
              connectPrivateMovieAddition: relay(
                createLocalVerifiedMovieAdditionChannel(),
              ),
              connectPrivateMovieMonitoring: relay(
                createLocalVerifiedMovieMonitoringChannel(),
              ),
            }
          : {}),
        scheduleObservations(cycle, interval) {
          assert.equal(interval, 60_000);
          assert.equal(collect, undefined);
          collect = () => cycle(globalThis.AbortSignal.timeout(30_000));
          return {
            async close() {
              closed = true;
            },
            available: () => !closed,
            snapshot: () => ({}),
          };
        },
      });
      assert.equal(typeof collect === "function", nativeHttp && extraScope);
      backend = createBackend(
        (req, res) => void runtime.handler(req, res),
      ).listen(0, "127.0.0.1");
      await once(backend, "listening");
      const meta = await send("/.well-known/oauth-authorization-server");
      assert.equal(meta.status, 200, meta.body);
      const discovered = JSON.parse(meta.body);
      assert.equal(discovered.issuer, origin);
      assert.ok(discovered.code_challenge_methods_supported.includes("S256"));
      assert.deepEqual(
        new Set(
          discovered.scopes_supported.filter((scope) => scope !== "openid"),
        ),
        new Set(advertisedScopes),
      );
      const resourceMetadata = await send(
        "/.well-known/oauth-protected-resource/mcp",
      );
      assert.equal(resourceMetadata.status, 200, resourceMetadata.body);
      assert.deepEqual(
        new Set(JSON.parse(resourceMetadata.body).scopes_supported),
        new Set(advertisedScopes),
      );
      const registered = await send("/reg", {
        body: {
          client_name: "Fixture registered client",
          redirect_uris: [callback],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
          application_type: "web",
          scope: requestedScope,
        },
      });
      assert.equal(registered.status, 201, registered.body);
      assert.match(
        JSON.parse(registered.body).client_id,
        /^aprod-[A-Za-z0-9_-]{32}$/u,
      );
      const verifier = "a".repeat(64),
        challenge = createHash("sha256").update(verifier).digest("base64url");
      const query = new URLSearchParams({
        client_id: client,
        redirect_uri: callback,
        response_type: "code",
        scope: requestedScope,
        resource,
        code_challenge: challenge,
        code_challenge_method: "S256",
        state: "fixture-state",
      });
      let next = await send("/auth?" + query);
      assert.ok([302, 303].includes(next.status), next.body);
      let interaction = new URL(next.location, origin);
      assert.equal(interaction.origin, origin);
      assert.match(interaction.pathname, /^\/private-interaction\//u);
      const unauthenticated = await send(interaction.pathname);
      assert.equal(unauthenticated.status, 303);
      assert.match(unauthenticated.location, /^\/login#oauth-resume=/u);
      const login = await send("/login");
      assert.equal(login.status, 200);
      assert.ok(login.body.includes("oauth-resume"));
      assert.ok(login.body.includes("/pwa/manifest.webmanifest"));
      const manifest = await send("/pwa/manifest.webmanifest");
      assert.equal(manifest.status, 200);
      assert.equal(JSON.parse(manifest.body).display, "standalone");
      const worker = await send("/pwa-worker.js");
      assert.equal(worker.status, 200);
      assert.match(worker.body, /Aucune donnée personnelle/);
      assert.doesNotMatch(worker.body, /caches\.|indexedDB|localStorage/);
      assert.equal((await send("/pwa-worker.js?x=1")).status, 404);
      assert.equal(
        (
          await send("/api/v1/demo/login/password", {
            body: { email: seed.email, password: seed.password },
          })
        ).status,
        204,
      );
      assert.equal(
        (
          await send("/api/v1/demo/login/totp", {
            body: { code: localPreviewFixtureCode() },
          })
        ).status,
        204,
      );
      if (goalGroupQualification) {
        const path = "/api/v1/local/active-arr-connections";
        const context = await send(path);
        assert.equal(context.status, 200);
        const info = JSON.parse(context.body);
        assert.equal(
          info.capabilities.qualityGoalGroups,
          namedGoalScheduleQualification ? undefined : true,
        );
        assert.equal(
          info.capabilities.qualityGoalNamedScheduler,
          namedGoalScheduleQualification ? true : undefined,
        );
        assert.equal(
          info.capabilities.qualityGoalScheduler,
          goalGroupScheduleQualification ? true : undefined,
        );
        assert.equal(
          info.capabilities.qualityGoalGroupScheduler,
          explicitGoalGroupScheduleQualification ? true : undefined,
        );
        const goal = async (action, query) => {
          const response = await send(path, {
            body: { action: "quality-goal-" + action, query },
            headers: { "X-ArrPilot-Csrf": info.csrf },
          });
          assert.equal(response.status, 200, response.body);
          return JSON.parse(response.body);
        };
        const target = (movieId, tmdbId, selectedSource = source) => ({
          source: selectedSource,
          target: { kind: "film", movieId, tmdbId },
        });
        const targets = [target(42, 12345), target(43, 12348)];
        const group = {
          kind: "radarr-collection",
          source,
          collectionId: 3,
          tmdbId: 777,
        };
        if (namedGoalScheduleQualification) {
          const preview = (await goal("preview-group", group)).result;
          assert.equal(preview.state, "observed", JSON.stringify(preview));
          assert.deepEqual(preview.targets, targets);
        }
        const draft = {
          ...(namedGoalScheduleQualification ? { group } : {}),
          criterion: "declared-file",
          dueOn: null,
          targets,
          confirmedByUser: true,
        };
        const before = nativeHits.length;
        const foreignResult = await send(path, {
          body: {
            action: "quality-goal-create",
            query: {
              ...draft,
              targets: [targets[0], target(43, 12348, foreign)],
            },
          },
          headers: { "X-ArrPilot-Csrf": info.csrf },
        });
        if (foreignResult.status === 200) {
          const denied = JSON.parse(foreignResult.body);
          assert.ok(
            denied.state === "not-approved" || denied.state === "denied",
            foreignResult.body,
          );
        } else {
          assert.equal(
            namedGoalScheduleQualification,
            true,
            foreignResult.body,
          );
          assert.equal(foreignResult.status, 400, foreignResult.body);
        }
        assert.equal(nativeHits.length, before);
        let created = (await goal("create", draft)).result;
        assert.equal(created?.state, "created", JSON.stringify(created));
        let query = { goalId: created.goalId, sources: [source] };
        const opened = (await goal("read", query)).result;
        assert.deepEqual(opened.goal.targets, targets);
        const evaluated = (
          await goal("refresh", {
            ...query,
            expectedVersion: 1,
            confirmedByUser: true,
          })
        ).result;
        assert.equal(evaluated.state, "visible", JSON.stringify(evaluated));
        assert.equal(evaluated.goal.progress.total, 2);
        assert.equal(evaluated.goal.progress.notMet, 2);
        assert.ok(
          nativeHits.slice(before).every((hit) => hit.method === "GET"),
        );
        assert.ok(
          [42, 43].every((id) =>
            nativeHits
              .slice(before)
              .some((hit) => hit.path === "/private/api/v3/movie/" + id),
          ),
        );
        if (goalGroupScheduleQualification) {
          const consentTable = namedGoalScheduleQualification
            ? "library_production_quality_goal_named_consents"
            : "library_production_quality_goal_group_consents";
          const pref = (await goal("notice-preference", query)).result;
          const notice = (
            await goal("set-notice-preference", {
              ...query,
              mode: "internal",
              expectedVersion: pref.preference.version,
              confirmedByUser: true,
            })
          ).result;
          assert.equal(notice.preference.mode, "internal");
          const start = nativeHits.length;
          const schedule = (
            await goal("configure-schedule", {
              ...query,
              mode: "daily",
              expectedDefinitionVersion: 1,
              expectedScheduleVersion: 0,
              confirmedByUser: true,
            })
          ).result;
          assert.equal(schedule?.state, "configured", JSON.stringify(schedule));
          assert.equal(schedule.schedule.status, "enabled");
          await goalCycle();
          assert.equal(nativeHits.length, start);
          const RealDate = globalThis.Date;
          let now = schedule.schedule.nextDueAtMs + 1;
          try {
            globalThis.Date = class extends RealDate {
              constructor(...args) {
                super(...(args.length ? args : [now]));
              }
              static now() {
                return now;
              }
            };
            goalFilePresent = true;
            await goalCycle();
            const hits = nativeHits.slice(start);
            assert.ok(hits.every((hit) => hit.method === "GET"));
            assert.ok(
              [42, 43].every((id) =>
                hits.some((hit) => hit.path === "/private/api/v3/movie/" + id),
              ),
            );
            const check = new DatabaseSync(file, {
              readOnly: true,
              allowExtension: false,
            });
            try {
              const progress = check
                .prepare(
                  "SELECT total,met,not_met,evaluated_at_ms FROM library_quality_goal_progress WHERE goal_id=?",
                )
                .get(created.goalId);
              assert.equal(progress.total, 2);
              assert.equal(progress.not_met, 0);
              assert.equal(progress.met, 2);
              assert.equal(
                check
                  .prepare(
                    "SELECT count(*) AS n FROM library_quality_goal_notices WHERE goal_id=? AND code='goal-met'",
                  )
                  .get(created.goalId).n,
                1,
              );
              assert.ok(progress.evaluated_at_ms >= now);
              assert.match(
                check
                  .prepare(
                    "SELECT selection_digest FROM " +
                      consentTable +
                      " WHERE goal_id=?",
                  )
                  .get(created.goalId).selection_digest,
                /^[a-f0-9]{64}$/,
              );
            } finally {
              check.close();
            }
            assert.ok(
              [700, 701].every((id) =>
                hits.some(
                  (hit) => hit.path === "/private/api/v3/moviefile/" + id,
                ),
              ),
            );
            const after = nativeHits.length;
            await goalCycle();
            assert.equal(
              nativeHits.length,
              after,
              "no repeated evaluation in the daily interval",
            );
            if (namedGoalScheduleQualification) {
              namedMembershipChanged = true;
              now += 86400000;
              await goalCycle();
              const driftHits = nativeHits.slice(after);
              assert.ok(
                driftHits.length > 0 &&
                  driftHits.every((hit) => hit.method === "GET"),
              );
              const changed = new DatabaseSync(file, {
                readOnly: true,
                allowExtension: false,
              });
              try {
                assert.equal(
                  changed
                    .prepare(
                      "SELECT status FROM library_quality_goal_schedules WHERE goal_id=?",
                    )
                    .get(created.goalId).status,
                  "suspended",
                );
                assert.equal(
                  changed
                    .prepare(
                      "SELECT state FROM library_quality_goal_groups WHERE goal_id=?",
                    )
                    .get(created.goalId).state,
                  "review-required",
                );
                assert.equal(
                  changed
                    .prepare(
                      "SELECT count(*) AS n FROM library_quality_goal_notices WHERE goal_id=? AND code='group-changed'",
                    )
                    .get(created.goalId).n,
                  1,
                );
              } finally {
                changed.close();
              }
              namedMembershipChanged = false;
            } else {
              const revoke = new DatabaseSync(file);
              try {
                revoke
                  .prepare(
                    "DELETE FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
                  )
                  .run(seed.adminId, source);
                revoke
                  .prepare("INSERT INTO arr_instance_grants VALUES(?,?,'read')")
                  .run(seed.adminId, source);
              } finally {
                revoke.close();
              }
              now += 86400000;
              await goalCycle();
              assert.equal(
                nativeHits.length,
                after,
                "restored grant cannot silently resume",
              );
              const final = new DatabaseSync(file, {
                readOnly: true,
                allowExtension: false,
              });
              try {
                assert.equal(
                  final
                    .prepare(
                      "SELECT status FROM library_quality_goal_schedules WHERE goal_id=?",
                    )
                    .get(created.goalId).status,
                  "suspended",
                );
              } finally {
                final.close();
              }
            }
          } finally {
            globalThis.Date = RealDate;
          }
          // A real operator restart with group scheduling disabled revokes
          // an independently re-authorized active group without waking Arr.
          if (namedGoalScheduleQualification) {
            created = (await goal("create", draft)).result;
            assert.equal(created.state, "created", JSON.stringify(created));
            query = { goalId: created.goalId, sources: [source] };
          }
          const current = (await goal("schedule", query)).result;
          const reenabled = (
            await goal("configure-schedule", {
              ...query,
              mode: "weekly",
              expectedDefinitionVersion: 1,
              expectedScheduleVersion: current.schedule?.version ?? 0,
              confirmedByUser: true,
            })
          ).result;
          assert.equal(
            reenabled.state,
            "configured",
            JSON.stringify(reenabled),
          );
          const beforeRestart = nativeHits.length;
          await runtime.close();
          const groupRuntimeDependencies = {
            scheduleQualityGoals(cycle, interval) {
              assert.equal(interval, 60000);
              goalCycle = () => cycle(globalThis.AbortSignal.timeout(90000));
              return {
                async close() {},
                available: () => true,
                snapshot: () => ({}),
              };
            },
            ...(nativeCommandLoopback
              ? {
                  connectPrivateArrRead: relay(createLocalVerifiedArrChannel()),
                }
              : {}),
          };
          runtime = await assembleProductionWebRuntime(
            {
              ...env,
              [namedGoalScheduleQualification
                ? "ARRPILOT_PRODUCTION_QUALITY_GOAL_NAMED_SCHEDULER"
                : "ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUP_SCHEDULER"]: "0",
            },
            undefined,
            groupRuntimeDependencies,
          );
          const disabled = new DatabaseSync(file, {
            readOnly: true,
            allowExtension: false,
          });
          try {
            assert.equal(
              disabled
                .prepare("SELECT count(*) AS n FROM " + consentTable)
                .get().n,
              0,
            );
            assert.equal(
              disabled
                .prepare(
                  "SELECT status FROM library_quality_goal_schedules WHERE goal_id=?",
                )
                .get(created.goalId).status,
              "suspended",
            );
          } finally {
            disabled.close();
          }
          await runtime.close();
          runtime = await assembleProductionWebRuntime(
            env,
            undefined,
            groupRuntimeDependencies,
          );
          await goalCycle();
          assert.equal(
            nativeHits.length,
            beforeRestart,
            "operator re-enable must not recreate group authority",
          );
          globalThis.console.log(
            namedGoalScheduleQualification
              ? "Verified named collection schedule through production Web TLS, GET-only observation, membership drift notice and no revival."
              : "Verified separately consented scheduled two-film selection through production Web TLS, exact GET-only group observation and no repeat/revival.",
          );
          return;
        }
        assert.equal(
          (
            await goal("manage", {
              ...query,
              expectedVersion: 1,
              action: "pause",
              confirmedByUser: true,
            })
          ).result.state,
          "updated",
        );
        assert.equal(
          (
            await goal("manage", {
              ...query,
              expectedVersion: 2,
              action: "delete",
              confirmedByUser: true,
            })
          ).result.state,
          "deleted",
        );
        globalThis.console.log(
          "Verified bounded exact two-film personal goal through production Web TLS, native GET only, no scheduled evaluation.",
        );
        return;
      }
      if (goalScheduleQualification) {
        const path = "/api/v1/local/active-arr-connections";
        const context = await send(path);
        assert.equal(context.status, 200);
        const info = JSON.parse(context.body);
        assert.equal(info.capabilities.qualityGoalScheduler, true);
        assert.equal(typeof goalCycle, "function");
        const goal = async (action, query) => {
          const response = await send(path, {
            body: { action: "quality-goal-" + action, query },
            headers: { "X-ArrPilot-Csrf": info.csrf },
          });
          assert.equal(response.status, 200, response.body);
          return JSON.parse(response.body).result;
        };
        // A historical local enabled schedule must not be executed or silently adopted.
        const local = new DatabaseSync(file);
        try {
          local
            .prepare(
              "INSERT INTO library_quality_goal_schedules VALUES(?,1,1,1,'enabled','configured',?,NULL,NULL)",
            )
            .run(ownGoal, Date.now() - 1);
        } finally {
          local.close();
        }
        const before = nativeHits.length;
        await goalCycle();
        assert.equal(nativeHits.length, before);
        const target = {
          source,
          target: { kind: "film", movieId: 42, tmdbId: 12345 },
        };
        const created = await goal("create", {
          criterion: "declared-file",
          dueOn: null,
          targets: [target],
          confirmedByUser: true,
        });
        assert.equal(created?.state, "created", JSON.stringify(created));
        const query = { goalId: created.goalId, sources: [source] };
        const initial = await goal("schedule", query);
        assert.equal(initial.state, "schedule");
        assert.equal(initial.schedule, null);
        const pref = await goal("notice-preference", query);
        const notice = await goal("set-notice-preference", {
          ...query,
          mode: "internal",
          expectedVersion: pref.preference.version,
          confirmedByUser: true,
        });
        assert.equal(notice.preference.mode, "internal");
        const start = nativeHits.length;
        const enabled = await goal("configure-schedule", {
          ...query,
          mode: "daily",
          expectedDefinitionVersion: 1,
          expectedScheduleVersion: 0,
          confirmedByUser: true,
        });
        assert.equal(enabled?.state, "configured", JSON.stringify(enabled));
        assert.equal(enabled.schedule.status, "enabled");
        assert.equal(enabled.schedule.version, 1);
        await goalCycle();
        assert.equal(
          nativeHits.length,
          start,
          "consent is not immediate evaluation",
        );
        const RealDate = globalThis.Date;
        let now = enabled.schedule.nextDueAtMs + 1;
        try {
          globalThis.Date = class extends RealDate {
            constructor(...args) {
              super(...(args.length ? args : [now]));
            }
            static now() {
              return now;
            }
          };
          goalFilePresent = true;
          await goalCycle();
          const inspect = new DatabaseSync(file, {
            readOnly: true,
            allowExtension: false,
          });
          try {
            const progress = inspect
              .prepare(
                "SELECT total,met,not_met,unknown FROM library_quality_goal_progress WHERE goal_id=?",
              )
              .get(created.goalId);
            assert.deepEqual(
              { ...progress },
              { total: 1, met: 1, not_met: 0, unknown: 0 },
            );
            assert.equal(
              inspect
                .prepare(
                  "SELECT count(*) AS n FROM library_quality_goal_notices WHERE goal_id=? AND code='goal-met'",
                )
                .get(created.goalId).n,
              1,
            );
            assert.equal(
              inspect
                .prepare(
                  "SELECT count(*) AS n FROM library_quality_goal_progress WHERE goal_id=?",
                )
                .get(ownGoal).n,
              0,
            );
          } finally {
            inspect.close();
          }
          const after = nativeHits.length;
          assert.ok(after > start);
          assert.ok(
            nativeHits.slice(start).every((hit) => hit.method === "GET"),
          );
          assert.ok(
            nativeHits
              .slice(start)
              .some((hit) => hit.path === "/private/api/v3/moviefile/700"),
          );
          await goalCycle();
          assert.equal(nativeHits.length, after, "no repeat within interval");
          // An independent grant revision change must invalidate the durable consent.
          const revoked = new DatabaseSync(file);
          try {
            revoked
              .prepare(
                "DELETE FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
              )
              .run(seed.adminId, source);
            revoked
              .prepare("INSERT INTO arr_instance_grants VALUES(?,?,'read')")
              .run(seed.adminId, source);
          } finally {
            revoked.close();
          }
          now += 86400000;
          await goalCycle();
          assert.equal(
            nativeHits.length,
            after,
            "a restored grant cannot revive consent",
          );
          const final = new DatabaseSync(file, {
            readOnly: true,
            allowExtension: false,
          });
          try {
            assert.equal(
              final
                .prepare(
                  "SELECT status FROM library_quality_goal_schedules WHERE goal_id=?",
                )
                .get(created.goalId).status,
              "suspended",
            );
          } finally {
            final.close();
          }
        } finally {
          globalThis.Date = RealDate;
        }
        globalThis.console.log(
          "Verified explicit production personal goal schedule, legacy isolation, native GET-only evaluation, internal milestone, no repeat.",
        );
        return;
      }
      if (schedulerQualification) {
        const path = "/api/v1/local/active-arr-connections";
        const context = await send(path);
        assert.equal(context.status, 200, context.body);
        const info = JSON.parse(context.body);
        assert.equal(info.capabilities.scheduler, true);
        const web = async (body) => {
          const response = await send(path, {
            body,
            headers: { "X-ArrPilot-Csrf": info.csrf },
          });
          assert.equal(response.status, 200, response.body);
          return JSON.parse(response.body);
        };
        assert.equal(typeof scheduledCycle, "function");
        assert.equal(nativeCommandWrites.length, 0);
        const prepared = await web({
          action: "scheduled-draft-prepare",
          draftId: source,
          mode: "missing",
          selection: [
            {
              target: { kind: "film", movieId: 42, tmdbId: 12345 },
              priority: 50,
            },
          ],
          intervalDays: 1,
          perRun: 1,
          perDay: 1,
          cooldownDays: 1,
        });
        assert.equal(
          prepared.state,
          "scheduled-draft-preview",
          JSON.stringify(prepared),
        );
        assert.equal(prepared.effect, "save-disabled-draft-only");
        const saved = await web({
          action: "scheduled-draft-save",
          draftId: source,
          proof: prepared.proof,
        });
        assert.equal(
          saved.state,
          "scheduled-draft-saved",
          JSON.stringify(saved),
        );
        await scheduledCycle();
        assert.equal(
          nativeCommandWrites.length,
          0,
          "saving a disabled draft must not launch a search",
        );
        const review = await web({
          action: "scheduled-rule-prepare",
          draftId: source,
          ruleId: saved.ruleId,
        });
        assert.equal(
          review.state,
          "scheduled-rule-preview",
          JSON.stringify(review),
        );
        assert.equal(review.effect, "separate-durable-scheduler-consent");
        const enabled = await web({
          action: "scheduled-rule-confirm",
          draftId: source,
          ruleId: saved.ruleId,
          proof: review.proof,
        });
        assert.equal(
          enabled.state,
          "scheduled-rule-enabled",
          JSON.stringify(enabled),
        );
        assert.equal(
          nativeCommandWrites.length,
          0,
          "enabling must not immediately launch a search",
        );
        const replay = await web({
          action: "scheduled-rule-confirm",
          draftId: source,
          ruleId: saved.ruleId,
          proof: review.proof,
        });
        assert.equal(replay.state, "scheduled-rule-stale");
        const RealDate = globalThis.Date;
        let fixtureNow = review.nextRunMs + 1;
        try {
          // Advance wall-clock timestamps and scheduler checks together while
          // preserving explicit Date parsing and the monotonic deadline clock.
          globalThis.Date = class extends RealDate {
            constructor(...args) {
              super(...(args.length ? args : [fixtureNow]));
            }
            static now() {
              return fixtureNow;
            }
          };
          await scheduledCycle();
          assert.deepEqual(nativeCommandWrites, [
            { name: "MoviesSearch", movieIds: [42] },
          ]);
          const inspect = () => {
            const db = new DatabaseSync(file, {
              readOnly: true,
              allowExtension: false,
            });
            try {
              return {
                rule: db
                  .prepare(
                    "SELECT status,reason FROM arr_scheduled_search_rules WHERE id=?",
                  )
                  .get(enabled.rule.ruleId),
                command: db
                  .prepare(
                    "SELECT state,native_command_id,reconciled_at_ms FROM arr_command_intents WHERE channel='scheduler'",
                  )
                  .get(),
                consent: Number(
                  db
                    .prepare(
                      "SELECT count(*) AS n FROM arr_production_scheduler_consents",
                    )
                    .get().n,
                ),
              };
            } finally {
              db.close();
            }
          };
          const first = inspect();
          assert.equal(first.consent, 1);
          if (schedulerLostResponse) {
            assert.equal(first.rule.status, "suspended");
            assert.equal(first.command.state, "outcome-unknown");
          } else {
            assert.equal(first.command.state, "accepted");
            assert.equal(first.command.native_command_id, 102);
          }
          fixtureNow += 1000;
          await scheduledCycle();
          assert.equal(
            nativeCommandWrites.length,
            1,
            "follow-up must not repeat native dispatch",
          );
          if (!schedulerLostResponse)
            assert.ok(inspect().command.reconciled_at_ms !== null);
          assert.ok(
            nativeHits.some((hit) => hit.path === "/private/api/v3/health"),
          );
          assert.ok(
            nativeHits.some((hit) => hit.path === "/private/api/v3/diskspace"),
          );
        } finally {
          globalThis.Date = RealDate;
        }
        return;
      }
      if (nativeHttp) {
        const drafts = await send("/api/v1/demo/instance-drafts");
        assert.equal(drafts.status, 200);
        const sourceCsrf = JSON.parse(drafts.body).csrf;
        assert.ok(sourceCsrf);
        const activePath = "/api/v1/local/active-arr-connections";
        assert.equal(nativeHits.length, 0);
        const tested = await send(activePath, {
          body: { action: "test", draftId: source },
          headers: { "X-ArrPilot-Csrf": sourceCsrf },
        });
        assert.equal(tested.status, 200, tested.body);
        const proof = JSON.parse(tested.body);
        assert.equal(proof.state, "tested", tested.body);
        assert.equal(proof.profiles, 1);
        assert.equal(proof.folders, 1);
        const activated = await send(activePath, {
          body: { action: "activate", draftId: source, proof: proof.proof },
          headers: { "X-ArrPilot-Csrf": sourceCsrf },
        });
        assert.equal(activated.status, 200, activated.body);
        assert.deepEqual(JSON.parse(activated.body), {
          state: "activated",
          mode: "read-only",
        });
        if (extraScope) {
          // A synthetic own receipt is seeded after activation; no command is issued.
          const fixtureDb = new DatabaseSync(file);
          try {
            fixtureDb.exec("PRAGMA foreign_keys=ON");
            const activation = fixtureDb
              .prepare(
                "SELECT activation_id FROM arr_instance_connections WHERE instance_id=?",
              )
              .get(source).activation_id;
            acceptedAt = Date.now();
            fixtureDb
              .prepare(
                "INSERT INTO arr_command_intents(id,creator_id,instance_id,operation,channel,target_kind,media_id,item_id,tmdb_id,state,reason,created_at_ms,updated_at_ms,claim_digest,dispatch_admitted_at_ms,native_command_id,source_activation_id) VALUES(?,?,?,'targeted-search','web','film',44,44,12347,'accepted','adapter-accepted',?,?,?,?,101,?)",
              )
              .run(
                acceptedCommand,
                seed.adminId,
                source,
                acceptedAt - 2,
                acceptedAt,
                "b".repeat(64),
                acceptedAt - 1,
                activation,
              );
            const event = fixtureDb.prepare(
              "INSERT INTO arr_command_events(command_id,observed_at_ms,state,reason,origin) VALUES(?,?,?,?,?)",
            );
            event.run(
              acceptedCommand,
              acceptedAt - 2,
              "reserved",
              "confirmed-intent",
              "actor",
            );
            event.run(
              acceptedCommand,
              acceptedAt - 1,
              "dispatching",
              "dispatch-intent",
              "actor",
            );
            event.run(
              acceptedCommand,
              acceptedAt,
              "accepted",
              "adapter-accepted",
              "adapter",
            );
          } finally {
            fixtureDb.close();
          }
        }
        const webRead = await send(activePath, {
          body: { action: "read", draftId: source },
          headers: { "X-ArrPilot-Csrf": sourceCsrf },
        });
        assert.equal(webRead.status, 200, webRead.body);
        assert.ok(
          webRead.body.includes("Synthetic private HTTP title"),
          webRead.body,
        );
        assert.doesNotMatch(
          webRead.body,
          /fixture-only-key|radarr\.fixture\.invalid/,
        );
        const before = nativeHits.length;
        const denied = await send(activePath, {
          body: { action: "read", draftId: foreign },
          headers: { "X-ArrPilot-Csrf": sourceCsrf },
        });
        assert.ok(!denied.body.includes("Synthetic private HTTP title"));
        assert.equal(nativeHits.length, before);
        if (collect) {
          await collect();
          assert.ok(
            nativeHits.some((hit) => hit.path === "/private/api/v3/health"),
          );
          assert.ok(
            nativeHits.some((hit) => hit.path === "/private/api/v3/diskspace"),
          );
          assert.ok(
            nativeHits.some(
              (hit) => hit.path === "/private/api/v3/queue?page=1&pageSize=25",
            ),
          );
          assert.ok(
            nativeHits.every(
              (hit) => hit.method === "GET" && hit.key === apiKey,
            ),
          );
        }
      }
      const nativeHitsBeforeConsent = nativeHits.length;
      const page = await send(interaction.pathname);
      assert.equal(page.status, 200, page.body);
      assert.ok(page.body.includes("Approved fixture"));
      assert.ok(!page.body.includes("Foreign fixture"));
      for (const scope of extraScopes)
        assert.equal(
          page.body.includes(scope),
          requestedScope.split(" ").includes(scope),
          scope,
        );
      assert.ok(page.body.includes("library:read"));
      assert.equal(
        page.body.includes("supervision:global"),
        globalSupervisionScope,
      );
      if (globalSupervisionScope)
        assert.match(page.body, /toute l’installation/);
      assert.equal(
        page.body.includes("supervision:statistics"),
        mcpStatisticsScope,
      );
      if (mcpStatisticsScope) assert.match(page.body, /pseudonymisés/);
      if (upgradeDraftQualification) {
        assert.ok(page.body.includes("quality:rules:write"));
        assert.match(page.body, /brouillon désactivé/);
        assert.ok(!page.body.includes("downloads:write"));
      }
      if (goalWriteQualification) {
        assert.ok(page.body.includes("quality:goals:write"));
        assert.match(page.body, /non planifiés pour un seul film/);
        assert.ok(!page.body.includes("preferences:write"));
      }
      if (preferenceWriteQualification) {
        assert.ok(page.body.includes("preferences:write"));
        assert.ok(page.body.includes("lecture et écriture locale limitée"));
      }
      if (nativeMonitoringQualification) {
        assert.ok(page.body.includes("monitoring:write"));
        assert.ok(page.body.includes("surveillance native"));
      }
      if (nativeAdditionQualification) {
        assert.ok(page.body.includes("media:add"));
        assert.ok(page.body.includes("ajouts natifs"));
      }
      const csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(page.body)?.[1];
      assert.ok(csrf);
      const bad = await send(interaction.pathname, {
        form: { csrf: "a".repeat(64), decision: "approve", source },
      });
      assert.equal(bad.status, 403);
      next = await send(interaction.pathname, {
        form: { csrf, decision: "approve", source },
      });
      assert.ok([302, 303].includes(next.status), next.body);
      for (let i = 0; i < 5; i++) {
        const location = new URL(next.location, origin);
        if (location.origin !== origin) {
          assert.equal(location.origin, new URL(callback).origin);
          assert.equal(location.pathname, new URL(callback).pathname);
          assert.equal(location.searchParams.get("state"), "fixture-state");
          assert.equal(location.searchParams.get("iss"), origin);
          const code = location.searchParams.get("code");
          assert.ok(code);
          const token = await send("/token", {
            form: {
              grant_type: "authorization_code",
              client_id: client,
              code,
              redirect_uri: callback,
              code_verifier: verifier,
              resource,
            },
          });
          assert.equal(token.status, 200, token.body);
          const access = JSON.parse(token.body);
          assert.equal(access.expires_in, 900);
          assert.ok(access.access_token && access.refresh_token);
          assert.deepEqual(
            new Set(access.scope.split(" ")),
            new Set(requestedScope.split(" ")),
          );
          // SDK initialize does not contact the fake Arr target. No real source
          // or vendor callback is ever contacted by this fixture.
          const init = await send("/mcp", {
            authorization: access.access_token,
            body: {
              jsonrpc: "2.0",
              id: 1,
              method: "initialize",
              params: {
                protocolVersion: "2025-11-25",
                capabilities: {},
                clientInfo: { name: "fixture", version: "1.0" },
              },
            },
            headers: { Accept: "application/json, text/event-stream" },
          });
          assert.equal(init.status, 200, init.body);
          const tools = await send("/mcp", {
            authorization: access.access_token,
            body: { jsonrpc: "2.0", id: 5, method: "tools/list" },
            headers: {
              Accept: "application/json, text/event-stream",
              "MCP-Protocol-Version": "2025-11-25",
            },
          });
          assert.equal(tools.status, 200, tools.body);
          for (const name of [
            "list_instances",
            "search_library",
            "list_library_movies",
            "list_library_series",
            "export_library",
            "read_local_arr_mixed_catalogue",
            "read_local_arr_work_catalogue",
            "list_local_sonarr_episodes",
            "get_media_versions",
            "get_recently_added",
            "read_local_radarr_collections",
          ])
            assert.ok(tools.body.includes(name), name);
          if (
            !nativeAdditionGroupQualification &&
            !nativeMonitoringGroupQualification
          )
            assert.doesNotMatch(tools.body, /"name":"execute_/);
          else if (nativeMonitoringGroupQualification)
            assert.deepEqual(
              [...tools.body.matchAll(/"name":"(execute_[^"]+)"/gu)]
                .map((m) => m[1])
                .sort(),
              [
                "execute_episode_monitoring_group",
                "execute_movie_monitoring_group",
              ],
            );
          else
            assert.deepEqual(
              [...tools.body.matchAll(/"name":"(execute_[^"]+)"/gu)].map(
                (m) => m[1],
              ),
              ["execute_movie_addition_group"],
            );
          assert.equal(
            tools.body.includes('"name":"launch_targeted_search"'),
            targetedQualification,
          );
          assert.equal(
            tools.body.includes('"name":"grab_exact_release"'),
            releaseGrabQualification,
          );
          assert.equal(
            tools.body.includes('"name":"grab_release_group"'),
            releaseGroupQualification,
          );
          const finishGrant = async (afterRefresh) => {
            const grantsView = await send("/api/v1/session/oauth-grants");
            assert.equal(grantsView.status, 200, grantsView.body);
            const grants = JSON.parse(grantsView.body);
            assert.equal(grants.items.length, 1);
            assert.equal(grants.items[0].clientKind, "manual-client");
            assert.deepEqual(
              new Set(grants.items[0].additionalScopes ?? []),
              new Set(
                requestedScope
                  .split(" ")
                  .filter((scope) => scope !== "library:read"),
              ),
            );
            assert.equal(
              (
                await send("/api/v1/session/oauth-grants/revoke", {
                  body: { id: grants.items[0].id, csrf: "a".repeat(64) },
                })
              ).status,
              403,
            );
            if (nativeHttp && extraScope && !releaseOnly)
              assert.equal(
                nativeHits.filter(
                  (hit) => hit.path === "/private/api/v3/release?movieId=42",
                ).length,
                0,
                "granting a release-search scope never implicitly queries indexers",
              );
            const refresh = await send("/token", {
              form: {
                grant_type: "refresh_token",
                client_id: client,
                refresh_token: access.refresh_token,
                resource,
              },
            });
            assert.equal(refresh.status, 200, refresh.body);
            const rotated = JSON.parse(refresh.body);
            assert.deepEqual(
              new Set(rotated.scope.split(" ")),
              new Set(requestedScope.split(" ")),
            );
            assert.notEqual(rotated.refresh_token, access.refresh_token);
            if (afterRefresh) await afterRefresh(rotated.access_token);
            const replay = await send("/token", {
              form: {
                grant_type: "refresh_token",
                client_id: client,
                refresh_token: access.refresh_token,
                resource,
              },
            });
            assert.equal(replay.status, 400, replay.body);
            assert.equal(JSON.parse(replay.body).error, "invalid_grant");
            const deniedMcp = await send("/mcp", {
              authorization: rotated.access_token,
              body: {
                jsonrpc: "2.0",
                id: 2,
                method: "initialize",
                params: {
                  protocolVersion: "2025-11-25",
                  capabilities: {},
                  clientInfo: { name: "fixture", version: "1.0" },
                },
              },
              headers: { Accept: "application/json, text/event-stream" },
            });
            assert.equal(deniedMcp.status, 401, deniedMcp.body);
            assert.equal(
              JSON.parse((await send("/api/v1/session/oauth-grants")).body)
                .items.length,
              0,
            );
            const notice = await send("/api/v1/private/account-security");
            assert.equal(notice.status, 200, notice.body);
            assert.ok(
              JSON.parse(notice.body).items.some(
                (row) => row.code === "oauth-refresh-replay",
              ),
            );
          };
          if (upgradeDraftQualification) {
            for (const name of [
              "prepare_quality_upgrade_rule",
              "create_quality_upgrade_rule",
              "get_quality_upgrade_rule_drafts",
              "get_quality_upgrade_rule_draft",
            ])
              assert.ok(tools.body.includes(`"name":"${name}"`), name);
            for (const name of [
              "launch_targeted_search",
              "execute_targeted_search",
              "grab_exact_release",
              "create_quality_goal",
              "configure_quality_goal_schedule",
              "activate_quality_upgrade_rule",
              "write_local_arr_personal_preference",
            ])
              assert.ok(!tools.body.includes(`"name":"${name}"`), name);
            const rpc = async (name, args, token = access.access_token) => {
              const res = await send("/mcp", {
                authorization: token,
                body: {
                  jsonrpc: "2.0",
                  id: 203,
                  method: "tools/call",
                  params: { name, arguments: args },
                },
                headers: {
                  Accept: "application/json, text/event-stream",
                  "MCP-Protocol-Version": "2025-11-25",
                },
              });
              assert.equal(res.status, 200, res.body);
              const line = res.body
                .split("\n")
                .find((x) => x.startsWith("data: "));
              return JSON.parse(line ? line.slice(6) : res.body);
            };
            const input = {
              source,
              target: { kind: "film", movieId: 42, tmdbId: 12345 },
              priority: 50,
              intervalDays: 1,
              cooldownDays: 1,
            };
            const before = nativeHits.length;
            const initialLedger = new DatabaseSync(file, { readOnly: true });
            let previousIntents;
            try {
              previousIntents = initialLedger
                .prepare("SELECT * FROM arr_command_intents ORDER BY id")
                .all();
            } finally {
              initialLedger.close();
            }

            const foreignDraft = await rpc("prepare_quality_upgrade_rule", {
              ...input,
              source: foreign,
            });
            assert.equal(
              foreignDraft.result?.isError,
              true,
              JSON.stringify(foreignDraft),
            );
            assert.equal(nativeHits.length, before);
            const preview = (await rpc("prepare_quality_upgrade_rule", input))
              .result?.structuredContent;
            assert.equal(preview?.state, "preview", JSON.stringify(preview));
            assert.equal(preview.effect, "save-disabled-draft-only");
            assert.equal(preview.execution, "not-attempted");
            assert.equal(preview.perRun, 1);
            assert.equal(preview.perDay, 1);
            const confirm = {
              source,
              proof: preview.proof,
              planDigest: preview.planDigest,
              confirmedByUser: true,
            };
            for (const args of [
              { ...confirm, confirmedByUser: false },
              { ...confirm, planDigest: "0".repeat(64) },
              { ...confirm, activate: true },
            ]) {
              const bad = await rpc("create_quality_upgrade_rule", args);
              assert.ok(bad.error || bad.result?.isError, JSON.stringify(bad));
            }
            const noDraft = await rpc("get_quality_upgrade_rule_drafts", {
              source,
            });
            assert.deepEqual(noDraft.result?.structuredContent?.rules, []);
            const saved = await rpc("create_quality_upgrade_rule", confirm);
            assert.equal(
              saved.result?.structuredContent?.state,
              "saved",
              JSON.stringify(saved),
            );
            const ruleId = saved.result.structuredContent.ruleId;
            assert.equal(saved.result.structuredContent.status, "draft");
            assert.equal(
              saved.result.structuredContent.execution,
              "not-attempted",
            );
            const replay = await rpc("create_quality_upgrade_rule", confirm);
            assert.equal(replay.result?.isError, true, JSON.stringify(replay));
            const read = await rpc("get_quality_upgrade_rule_draft", {
              source,
              ruleId,
            });
            assert.equal(
              read.result?.structuredContent?.state,
              "draft",
              JSON.stringify(read),
            );
            const after = await rpc("get_quality_upgrade_rule_drafts", {
              source,
            });
            assert.equal(
              after.result?.structuredContent?.rules?.length,
              1,
              JSON.stringify(after),
            );
            const deniedRead = await rpc("get_quality_upgrade_rule_draft", {
              source: foreign,
              ruleId,
            });
            assert.equal(
              deniedRead.result?.isError,
              true,
              JSON.stringify(deniedRead),
            );
            await finishGrant(async (token) => {
              const fresh = await rpc(
                "get_quality_upgrade_rule_draft",
                { source, ruleId },
                token,
              );
              assert.equal(
                fresh.result?.structuredContent?.ruleId,
                ruleId,
                JSON.stringify(fresh),
              );
            });
            assert.ok(nativeHits.length > before);
            assert.ok(
              nativeHits
                .slice(before)
                .every((hit) => hit.method === "GET" && hit.key === apiKey),
              JSON.stringify(nativeHits),
            );
            const check = new DatabaseSync(file, { readOnly: true });
            try {
              assert.equal(
                check
                  .prepare(
                    "SELECT status FROM arr_scheduled_search_drafts WHERE id=?",
                  )
                  .get(ruleId).status,
                "draft",
              );
              assert.equal(
                check
                  .prepare(
                    "SELECT count(*) AS n FROM arr_scheduled_search_rules",
                  )
                  .get().n,
                0,
              );
              assert.deepEqual(
                check
                  .prepare("SELECT * FROM arr_command_intents ORDER BY id")
                  .all(),
                previousIntents,
              );
            } finally {
              check.close();
            }
            globalThis.console.log(
              "Verified dedicated production MCP quality upgrade draft preview and explicit save, inactive persistence, no native write or activation, refresh and revocation.",
            );
            return;
          }
          if (goalWriteQualification) {
            for (const name of [
              "create_quality_goal",
              "evaluate_quality_goal",
              "manage_quality_goal",
              "get_quality_goal",
              "get_quality_goals",
            ])
              assert.ok(tools.body.includes(`"name":"${name}"`), name);
            for (const name of [
              "configure_quality_goal_schedule",
              "set_quality_goal_notification_preference",
              "mark_quality_goal_notification_read",
              "write_local_arr_personal_preference",
              "update_personal_list",
              "set_watch_status",
              "launch_targeted_search",
            ])
              assert.ok(!tools.body.includes(`"name":"${name}"`), name);
            const rpc = async (name, args, token = access.access_token) => {
              const res = await send("/mcp", {
                authorization: token,
                body: {
                  jsonrpc: "2.0",
                  id: 202,
                  method: "tools/call",
                  params: { name, arguments: args },
                },
                headers: {
                  Accept: "application/json, text/event-stream",
                  "MCP-Protocol-Version": "2025-11-25",
                },
              });
              assert.equal(res.status, 200, res.body);
              const line = res.body
                .split("\n")
                .find((x) => x.startsWith("data: "));
              return JSON.parse(line ? line.slice(6) : res.body);
            };
            const query = { sources: [source], goalId: ownGoal };
            // Existing even-disabled schedules are outside the dedicated grant.
            const local = new DatabaseSync(file);
            try {
              local
                .prepare(
                  "INSERT INTO library_quality_goal_schedules VALUES(?,1,1,1,'disabled','disabled',NULL,NULL,NULL)",
                )
                .run(ownGoal);
            } finally {
              local.close();
            }
            const before = nativeHits.length;
            const scheduled = await rpc("get_quality_goal", query);
            assert.equal(
              scheduled.result?.structuredContent?.goal?.canEdit,
              false,
              JSON.stringify(scheduled),
            );
            const pauseScheduled = await rpc("manage_quality_goal", {
              ...query,
              action: "pause",
              expectedVersion: 1,
              confirmedByUser: true,
            });
            assert.equal(
              pauseScheduled.result?.isError,
              true,
              JSON.stringify(pauseScheduled),
            );
            for (const goalId of [otherGoal, foreignGoal]) {
              const denied = await rpc("manage_quality_goal", {
                sources: [source],
                goalId,
                action: "delete",
                expectedVersion: 1,
                confirmedByUser: true,
              });
              assert.equal(
                denied.result?.isError,
                true,
                JSON.stringify(denied),
              );
            }
            const target = {
              source,
              target: { kind: "film", movieId: 42, tmdbId: 12345 },
            };
            const draft = {
              criterion: "declared-file",
              dueOn: null,
              targets: [target],
              confirmedByUser: true,
            };
            for (const wrong of [
              { ...draft, confirmedByUser: false },
              {
                ...draft,
                targets: [
                  target,
                  {
                    ...target,
                    target: { kind: "film", movieId: 43, tmdbId: 12348 },
                  },
                ],
              },
              { ...draft, targets: [{ ...target, source: foreign }] },
            ]) {
              const denied = await rpc("create_quality_goal", wrong);
              assert.ok(
                denied.error || denied.result?.isError,
                JSON.stringify(denied),
              );
            }
            assert.equal(
              nativeHits.length,
              before,
              "denied goals make no native requests",
            );
            const created = (await rpc("create_quality_goal", draft)).result
              ?.structuredContent;
            assert.equal(created?.state, "created", JSON.stringify(created));
            const exact = { sources: [source], goalId: created.goalId };
            const list = (
              await rpc("get_quality_goals", { sources: [source], page: 1 })
            ).result?.structuredContent;
            assert.equal(
              list?.goals.find((g) => g.id === created.goalId)?.canEdit,
              true,
              JSON.stringify(list),
            );
            assert.equal(
              list?.goals.find((g) => g.id === ownGoal)?.canEdit,
              false,
              JSON.stringify(list),
            );
            const observation = await rpc("evaluate_quality_goal", {
              ...exact,
              expectedVersion: 1,
              confirmedByUser: true,
            });
            assert.equal(
              observation.result?.structuredContent?.goal?.progress?.total,
              1,
              JSON.stringify(observation),
            );
            const pause = await rpc("manage_quality_goal", {
              ...exact,
              action: "pause",
              expectedVersion: 1,
              confirmedByUser: true,
            });
            assert.equal(
              pause.result?.structuredContent?.version,
              2,
              JSON.stringify(pause),
            );
            const stale = await rpc("manage_quality_goal", {
              ...exact,
              action: "resume",
              expectedVersion: 1,
              confirmedByUser: true,
            });
            assert.equal(stale.result?.isError, true, JSON.stringify(stale));
            const resume = await rpc("manage_quality_goal", {
              ...exact,
              action: "resume",
              expectedVersion: 2,
              confirmedByUser: true,
            });
            assert.equal(
              resume.result?.structuredContent?.version,
              3,
              JSON.stringify(resume),
            );
            const current = await rpc("get_quality_goal", exact);
            assert.equal(
              current.result?.structuredContent?.goal?.canEdit,
              true,
              JSON.stringify(current),
            );
            await finishGrant(async (token) => {
              const deleted = await rpc(
                "manage_quality_goal",
                {
                  ...exact,
                  action: "delete",
                  expectedVersion: 3,
                  confirmedByUser: true,
                },
                token,
              );
              assert.equal(
                deleted.result?.structuredContent?.state,
                "deleted",
                JSON.stringify(deleted),
              );
            });
            assert.ok(nativeHits.length > before);
            assert.ok(
              nativeHits
                .slice(before)
                .every((hit) => hit.method === "GET" && hit.key === apiKey),
              JSON.stringify(nativeHits),
            );
            const check = new DatabaseSync(file, { readOnly: true });
            try {
              assert.equal(
                check
                  .prepare(
                    "SELECT count(*) AS n FROM library_quality_goals WHERE id=?",
                  )
                  .get(created.goalId).n,
                0,
              );
              assert.equal(
                check
                  .prepare(
                    "SELECT status FROM library_quality_goals WHERE id=?",
                  )
                  .get(ownGoal).status,
                "active",
              );
              assert.equal(
                check
                  .prepare(
                    "SELECT count(*) AS n FROM library_quality_goal_schedules",
                  )
                  .get().n,
                1,
              );
            } finally {
              check.close();
            }
            globalThis.console.log(
              "Verified dedicated production MCP singleton quality goal writes, exact scope and source, explicit confirmation, stale and scheduled denial, GET-only, refresh and revocation.",
            );
            return;
          }
          const globalNames = [
            "get_system_health",
            "get_arrpilot_health",
            "get_supervision_report",
            "get_backup_status",
            "get_supervision_notifications",
          ];
          for (const name of globalNames)
            assert.equal(
              tools.body.includes(`"name":"${name}"`),
              globalSupervisionScope,
              name,
            );
          assert.equal(
            tools.body.includes('"name":"get_mcp_statistics"'),
            mcpStatisticsScope,
          );
          if (mcpStatisticsScope) {
            const before = nativeHits.length;
            const rpc = async (name, args, token = access.access_token) => {
              const res = await send("/mcp", {
                authorization: token,
                body: {
                  jsonrpc: "2.0",
                  id: 103,
                  method: "tools/call",
                  params: { name, arguments: args },
                },
                headers: {
                  Accept: "application/json, text/event-stream",
                  "MCP-Protocol-Version": "2025-11-25",
                },
              });
              assert.equal(res.status, 200, res.body);
              const line = res.body
                .split("\n")
                .find((x) => x.startsWith("data: "));
              return JSON.parse(line ? line.slice(6) : res.body);
            };
            const list = await rpc("list_instances", {});
            assert.ok(list.result?.structuredContent, JSON.stringify(list));
            const denied = await rpc("get_monitoring_summary", {
              source: foreign,
              kind: "radarr",
            });
            assert.equal(denied.result?.isError, true, JSON.stringify(denied));
            const check = async (token) => {
              const response = await rpc(
                "get_mcp_statistics",
                { days: 1 },
                token,
              );
              assert.ok(
                response.result?.structuredContent,
                JSON.stringify(response),
              );
              const data = response.result.structuredContent;
              assert.equal(data.basis, "executed-tool-callbacks-only");
              assert.ok(
                data.summary.calls >= 2 && data.summary.errors >= 1,
                JSON.stringify(data),
              );
              assert.ok(
                data.tools.some(
                  (x) => x.key === "list_instances" && x.calls >= 1,
                ),
              );
              assert.ok(
                data.tools.some(
                  (x) => x.key === "get_monitoring_summary" && x.errors >= 1,
                ),
              );
              assert.equal(data.actors.length, 1);
              assert.match(data.actors[0].key, /^actor-[a-f0-9]{64}$/);
              assert.equal(data.clients.length, 1);
              assert.match(data.clients[0].key, /^client-[a-f0-9]{64}$/);
              for (const forbidden of [
                seed.adminId,
                client,
                source,
                foreign,
                access.access_token,
                "fixture-only-key",
              ])
                assert.ok(!JSON.stringify(data).includes(forbidden), forbidden);
              return data;
            };
            const first = await check(access.access_token);
            const drafts = await send("/api/v1/demo/instance-drafts");
            assert.equal(drafts.status, 200, drafts.body);
            const csrf = JSON.parse(drafts.body).csrf;
            assert.ok(csrf);
            const webStats = await send(
              "/api/v1/local/active-arr-connections",
              {
                body: { action: "system-mcp-statistics", days: 1 },
                headers: { "X-ArrPilot-Csrf": csrf },
              },
            );
            assert.equal(webStats.status, 200, webStats.body);
            const web = JSON.parse(webStats.body);
            assert.equal(web.state, "system-mcp-statistics");
            assert.ok(web.result.summary.calls >= first.summary.calls);
            assert.equal(web.result.actors[0].key, first.actors[0].key);
            assert.equal(web.result.clients[0].key, first.clients[0].key);
            await finishGrant(async (token) => {
              const next = await check(token);
              assert.equal(next.actors[0].key, first.actors[0].key);
              assert.equal(next.clients[0].key, first.clients[0].key);
            });
            assert.equal(
              nativeHits.length,
              before,
              "statistics and observed source denials never contact Arr",
            );
            return;
          }
          if (globalSupervisionScope) {
            const before = nativeHits.length;
            const rpc = async (method, params, token = access.access_token) => {
              const response = await send("/mcp", {
                authorization: token,
                body: { jsonrpc: "2.0", id: 101, method, params },
                headers: {
                  Accept: "application/json, text/event-stream",
                  "MCP-Protocol-Version": "2025-11-25",
                },
              });
              assert.equal(response.status, 200, response.body);
              const line = response.body
                .split("\n")
                .find((x) => x.startsWith("data: "));
              return JSON.parse(line ? line.slice(6) : response.body);
            };
            const check = async (token) => {
              const response = await rpc(
                "tools/call",
                { name: "get_system_health", arguments: {} },
                token,
              );
              assert.ok(
                response.result?.structuredContent,
                JSON.stringify(response),
              );
              const data = response.result.structuredContent;
              assert.equal(data.database.journalMode, "wal");
              assert.ok(data.sources.enabled >= 2); // explicitly global, not one selected source.
              assert.equal(data.runtime.mcpAvailable, true);
              assert.ok(
                !JSON.stringify(data).includes(source) &&
                  !JSON.stringify(data).includes(foreign),
              );
              assert.doesNotMatch(
                JSON.stringify(data),
                /fixture-only-key|Foreign fixture|Approved fixture|synthetic.invalid/,
              );
              const backup = await rpc(
                "tools/call",
                { name: "get_backup_status", arguments: {} },
                token,
              );
              assert.deepEqual(backup.result?.structuredContent, {
                enabled: false,
                state: "unknown",
              });
              const notifications = await rpc(
                "tools/call",
                { name: "get_supervision_notifications", arguments: {} },
                token,
              );
              assert.ok(notifications.result?.structuredContent);
              const resource = await rpc(
                "resources/read",
                { uri: "arrpilot://system/health" },
                token,
              );
              const read = JSON.parse(resource.result.contents[0].text);
              assert.equal(read.database.journalMode, "wal");
              assert.equal(read.sources.enabled, data.sources.enabled);
            };
            await check(access.access_token);
            await finishGrant(check);
            assert.equal(
              nativeHits.length,
              before,
              "global supervision must never contact Arr",
            );
            return;
          }
          if (nativeCommandQualification) {
            const call = async (name, args, token = access.access_token) => {
              const response = await send("/mcp", {
                authorization: token,
                body: {
                  jsonrpc: "2.0",
                  id: 99,
                  method: "tools/call",
                  params: { name, arguments: args },
                },
                headers: {
                  Accept: "application/json, text/event-stream",
                  "MCP-Protocol-Version": "2025-11-25",
                },
              });
              assert.equal(response.status, 200, response.body);
              const line = response.body
                .split("\n")
                .find((x) => x.startsWith("data: "));
              return JSON.parse(line ? line.slice(6) : response.body);
            };
            const target = { kind: "film", movieId: 42, tmdbId: 12345 };
            assert.equal(nativeCommandWrites.length, 0);
            if (releaseGroupQualification) {
              const targets = [
                  target,
                  { kind: "film", movieId: 43, tmdbId: 12348 },
                ],
                items = [];
              for (const t of targets) {
                const first = await call("review_group_release_item", {
                  source,
                  target: t,
                });
                const sessionId = first.result?.structuredContent?.sessionId;
                assert.ok(sessionId, JSON.stringify(first));
                const rank = first.result.structuredContent.rows.find(
                  (r) => r.decision === "approved",
                )?.rank;
                assert.ok(rank);
                const prep = await call("review_group_release_item", {
                  source,
                  target: t,
                  sessionId,
                  prepareRank: rank,
                });
                const p = prep.result?.structuredContent?.preparation;
                assert.equal(p?.status, "revalidated", JSON.stringify(prep));
                const confirmed = await call("review_group_release_item", {
                  source,
                  target: t,
                  sessionId,
                  confirmPreparationRef: p.preparationRef,
                });
                assert.equal(
                  confirmed.result?.structuredContent?.confirmation?.status,
                  "selection-recorded",
                  JSON.stringify(confirmed),
                );
                items.push({
                  target: t,
                  sessionId,
                  preparationRef: p.preparationRef,
                  rank,
                });
              }
              const preview = await call("prepare_release_grab_group", {
                source,
                items,
              });
              const plan = preview.result?.structuredContent?.plan;
              assert.ok(plan, JSON.stringify(preview));
              assert.equal(plan.childIds.length, 2);
              assert.doesNotMatch(
                JSON.stringify(preview),
                /fixture-hidden-guid|fixture-only-key/,
              );
              const request = {
                source,
                items,
                groupRef: plan.groupRef,
                planDigest: plan.planDigest,
                confirmedByUser: true,
              };
              await call("grab_release_group", {
                ...request,
                confirmedByUser: false,
              });
              await call("grab_release_group", {
                ...request,
                planDigest: "f".repeat(64),
              });
              await call("grab_exact_release", {
                source,
                ...items[0],
                confirmedByUser: true,
              });
              assert.equal(nativeCommandWrites.length, 0);
              const execution = await call("grab_release_group", request);
              const result = execution.result?.structuredContent;
              assert.ok(result, JSON.stringify(execution));
              const outcomes = releaseGroupLostResponse
                ? ["needs-reconciliation", "not-attempted"]
                : ["accepted", "accepted"];
              assert.deepEqual(
                result.children.map((x) => x.status),
                outcomes,
                JSON.stringify(result),
              );
              await call("grab_release_group", request);
              assert.equal(
                nativeCommandWrites.length,
                releaseGroupLostResponse ? 1 : 2,
              );
              const receiptQuery = (i) => ({
                source,
                groupRef: plan.groupRef,
                planDigest: plan.planDigest,
                position: i + 1,
                size: 2,
                selection: items[i],
                operationId: plan.childIds[i],
              });
              const checkReceipts = async (token) => {
                for (let i = 0; i < 2; i++) {
                  const receipt = await call(
                    "get_release_group_receipt",
                    receiptQuery(i),
                    token,
                  );
                  if (releaseGroupLostResponse && i === 1)
                    assert.ok(receipt.result?.isError, JSON.stringify(receipt));
                  else
                    assert.equal(
                      receipt.result?.structuredContent?.receipt?.state,
                      releaseGroupLostResponse ? "outcome-unknown" : "accepted",
                      JSON.stringify(receipt),
                    );
                  const singleton = await call(
                    "get_release_grab_receipt",
                    { source, operationId: plan.childIds[i] },
                    token,
                  );
                  assert.ok(
                    singleton.result?.isError,
                    JSON.stringify(singleton),
                  );
                }
              };
              await checkReceipts(access.access_token);
              await finishGrant(checkReceipts);
              return;
            }
            if (targetedBatchQualification) {
              const targets = [
                  target,
                  { kind: "film", movieId: 43, tmdbId: 12348 },
                ],
                args = { source, targets, page: 1 };
              assert.ok(
                tools.body.includes('"name":"launch_targeted_search_batch"'),
              );
              const p = await call("review_targeted_search_batch", args);
              assert.equal(
                p.result?.structuredContent?.page?.targetedSearchPlan?.state,
                "prepared",
                JSON.stringify(p),
              );
              const preparationRef =
                p.result.structuredContent.page.targetedSearchPlan
                  .preparationRef;
              const c = await call("review_targeted_search_batch", {
                ...args,
                preparationRef,
              });
              assert.equal(
                c.result?.structuredContent?.page?.targetedSearchPlan?.state,
                "confirmed-preview",
                JSON.stringify(c),
              );
              const planDigest = c.result.structuredContent.planDigest;
              assert.match(planDigest, /^[a-f0-9]{64}$/u);
              const launch = {
                ...args,
                preparationRef,
                planDigest,
                confirmedByUser: true,
              };
              await call("launch_targeted_search_batch", {
                ...launch,
                confirmedByUser: false,
              });
              await call("launch_targeted_search_batch", {
                ...launch,
                source: foreign,
              });
              assert.equal(nativeCommandWrites.length, 0);
              const launchAt = globalThis.performance.now();
              const launched = await call(
                "launch_targeted_search_batch",
                launch,
              );
              const launchElapsedMs = Math.round(
                globalThis.performance.now() - launchAt,
              );
              const result = launched.result?.structuredContent;
              assert.equal(
                result?.state,
                "batch-result",
                JSON.stringify(launched),
              );
              assert.equal(result.planDigest, planDigest);
              const expectedOutcomes = targetedBatchLostResponse
                ? ["outcome-unknown", "not-attempted"]
                : ["accepted", "accepted"];
              const outcomes = result.entries.map((e) => e.outcome);
              if (
                JSON.stringify(outcomes) !== JSON.stringify(expectedOutcomes)
              ) {
                const db = new DatabaseSync(file, { readOnly: true });
                try {
                  const rows = db
                    .prepare(
                      "SELECT batch_position,state,reason,dispatch_admitted_at_ms IS NOT NULL AS admitted FROM arr_command_intents WHERE batch_ref=? ORDER BY batch_position",
                    )
                    .all(preparationRef);
                  assert.deepEqual(
                    outcomes,
                    expectedOutcomes,
                    JSON.stringify({
                      result,
                      launchElapsedMs,
                      nativeWriteCount: nativeCommandWrites.length,
                      rows,
                    }),
                  );
                } finally {
                  db.close();
                }
              }
              assert.deepEqual(outcomes, expectedOutcomes);
              assert.equal(
                nativeCommandWrites.length,
                targetedBatchLostResponse ? 1 : 2,
              );
              await call("launch_targeted_search_batch", launch);
              assert.equal(
                nativeCommandWrites.length,
                targetedBatchLostResponse ? 1 : 2,
              );
              for (const [i, t] of targets.entries()) {
                const req = {
                  source,
                  batchRef: preparationRef,
                  planDigest,
                  position: i + 1,
                  size: 2,
                  target: t,
                };
                const r = await call("get_targeted_search_batch_receipt", req);
                if (targetedBatchLostResponse && i === 1) {
                  assert.equal(r.result?.isError, true, JSON.stringify(r));
                  continue;
                }
                assert.equal(
                  r.result?.structuredContent?.receipt?.state,
                  targetedBatchLostResponse ? "outcome-unknown" : "accepted",
                  JSON.stringify(r),
                );
                const wrong = await call("get_targeted_search_batch_receipt", {
                  ...req,
                  planDigest: "b".repeat(64),
                });
                assert.equal(
                  wrong.result?.isError,
                  true,
                  JSON.stringify(wrong),
                );
                const reconciled = await call(
                  "reconcile_targeted_search_batch_receipt",
                  req,
                );
                assert.equal(
                  reconciled.result?.structuredContent?.state,
                  targetedBatchLostResponse ? "not-reconciled" : "reconciled",
                  JSON.stringify(reconciled),
                );
              }
            } else if (targetedQualification) {
              const args = { source, target, page: 1 };
              const review = await call("review_targeted_search", args);
              assert.equal(
                review.result?.structuredContent?.targetedSearchPlan?.state,
                "prepared",
                JSON.stringify(review),
              );
              const preparationRef =
                review.result.structuredContent.targetedSearchPlan
                  .preparationRef;
              await call("launch_targeted_search", {
                ...args,
                preparationRef,
                confirmedByUser: false,
              });
              await call("launch_targeted_search", {
                ...args,
                source: foreign,
                preparationRef,
                confirmedByUser: true,
              });
              assert.equal(nativeCommandWrites.length, 0);
              const early = await call("launch_targeted_search", {
                ...args,
                preparationRef,
                confirmedByUser: true,
              });
              assert.equal(
                early.result?.structuredContent?.state,
                "not-submitted",
              );
              const confirmedPreview = await call("review_targeted_search", {
                ...args,
                preparationRef,
              });
              assert.equal(
                confirmedPreview.result?.structuredContent?.targetedSearchPlan
                  ?.state,
                "confirmed-preview",
                JSON.stringify(confirmedPreview),
              );
              const launched = await call("launch_targeted_search", {
                ...args,
                preparationRef,
                confirmedByUser: true,
              });
              assert.equal(
                launched.result?.structuredContent?.receipt?.state,
                "accepted",
                JSON.stringify(launched),
              );
              assert.equal(nativeCommandWrites.length, 1);
              await call("launch_targeted_search", {
                ...args,
                preparationRef,
                confirmedByUser: true,
              });
              const receipt = await call("get_targeted_search_receipt", {
                source,
                operationId: preparationRef,
              });
              assert.equal(
                receipt.result?.structuredContent?.receipt?.state,
                "accepted",
                JSON.stringify(receipt),
              );
              const reconciled = await call(
                "reconcile_targeted_search_receipt",
                { source, operationId: preparationRef },
              );
              assert.equal(
                reconciled.result?.structuredContent?.state,
                "reconciled",
                JSON.stringify(reconciled),
              );
            } else {
              const first = await call("review_exact_release_grab", {
                source,
                target,
              });
              const sessionId = first.result?.structuredContent?.sessionId;
              assert.ok(sessionId, JSON.stringify(first));
              const row = first.result.structuredContent.rows.find(
                (row) => row.scope === "singleton" || row.rank === 1,
              );
              assert.ok(row);
              const prep = await call("review_exact_release_grab", {
                source,
                target,
                sessionId,
                prepareRank: row.rank,
              });
              const p = prep.result?.structuredContent?.preparation;
              assert.equal(p?.status, "revalidated", JSON.stringify(prep));
              const confirmed = await call("review_exact_release_grab", {
                source,
                target,
                sessionId,
                confirmPreparationRef: p.preparationRef,
              });
              assert.equal(
                confirmed.result?.structuredContent?.confirmation?.status,
                "selection-recorded",
                JSON.stringify(confirmed),
              );
              assert.equal(nativeCommandWrites.length, 0);
              const args = {
                source,
                target,
                sessionId,
                preparationRef: p.preparationRef,
              };
              await call("grab_exact_release", {
                ...args,
                confirmedByUser: false,
              });
              assert.equal(nativeCommandWrites.length, 0);
              const grab = await call("grab_exact_release", {
                ...args,
                confirmedByUser: true,
              });
              assert.equal(
                grab.result?.structuredContent?.acknowledgment,
                "accepted",
                JSON.stringify(grab),
              );
              assert.doesNotMatch(
                JSON.stringify(grab),
                /fixture-hidden-guid|fixture-only-key/,
              );
              const operationId = grab.result.structuredContent.operationId;
              await call("grab_exact_release", {
                ...args,
                confirmedByUser: true,
              });
              const receipt = await call("get_release_grab_receipt", {
                source,
                operationId,
              });
              assert.equal(
                receipt.result?.structuredContent?.receipt?.state,
                "accepted",
                JSON.stringify(receipt),
              );
              const observation = await call("observe_release_grab_receipt", {
                source,
                operationId,
              });
              assert.ok(
                observation.result?.structuredContent,
                JSON.stringify(observation),
              );
            }
            assert.equal(
              nativeCommandWrites.length,
              targetedBatchQualification && !targetedBatchLostResponse ? 2 : 1,
            );
            await finishGrant();
            return;
          }
          for (const name of [
            "inspect_movie_monitoring",
            "review_movie_monitoring",
            "set_movie_monitoring",
            "get_movie_monitoring_receipt",
            "reconcile_movie_monitoring_receipt",
            "prepare_movie_monitoring_undo",
            "undo_movie_monitoring",
            "review_episode_monitoring",
            "set_episode_monitoring",
          ])
            assert.equal(
              tools.body.includes(`"name":"${name}"`),
              nativeMonitoringQualification,
              name,
            );
          for (const name of [
            "set_movie_monitoring_batch",
            "set_episode_monitoring_batch",
            "set_episode_monitoring_mode",
            "set_series_monitoring_policy",
            "set_season_monitoring_policy",
            "get_movie_monitoring_history",
          ])
            assert.ok(!tools.body.includes(`"name":"${name}"`), name);
          if (nativeMonitoringTls) {
            const call = async (name, args, token = access.access_token) => {
              const response = await send("/mcp", {
                authorization: token,
                body: {
                  jsonrpc: "2.0",
                  id: 99,
                  method: "tools/call",
                  params: { name, arguments: args },
                },
                headers: {
                  Accept: "application/json, text/event-stream",
                  "MCP-Protocol-Version": "2025-11-25",
                },
              });
              assert.equal(response.status, 200, response.body);
              const line = response.body
                .split("\n")
                .find((line) => line.startsWith("data: "));
              return line
                ? JSON.parse(line.slice(6))
                : JSON.parse(response.body);
            };
            const exact = { source, tmdbId: 12345, nativeMovieId: 42 };
            if (nativeMonitoringGroupQualification) {
              assert.ok(
                tools.body.includes('"name":"review_movie_monitoring_group"'),
              );
              const plan = {
                items: [
                  { ...exact, monitored: false },
                  {
                    source,
                    tmdbId: 12348,
                    nativeMovieId: 43,
                    monitored: false,
                  },
                ],
              };
              const review = (await call("review_movie_monitoring_group", plan))
                .result?.structuredContent;
              assert.equal(
                review?.state,
                "batch-review",
                JSON.stringify(review),
              );
              assert.equal(review.confirmable, true);
              assert.deepEqual(
                review.entries.map((e) => e.outcome),
                ["ready", "ready"],
              );
              assert.equal(nativeMonitorWrites.length, 0);
              const proof = {
                batchRef: review.batchRef,
                planDigest: review.planDigest,
              };
              const noConfirmation = await call(
                "execute_movie_monitoring_group",
                proof,
              );
              assert.ok(noConfirmation.error || noConfirmation.result?.isError);
              const wrong = await call("execute_movie_monitoring_group", {
                ...proof,
                planDigest: "0".repeat(64),
                confirmedByUser: true,
              });
              assert.ok(
                wrong.result?.structuredContent?.state === "not-submitted" ||
                  wrong.result?.isError,
              );
              assert.equal(nativeMonitorWrites.length, 0);
              const result = (
                await call("execute_movie_monitoring_group", {
                  ...proof,
                  confirmedByUser: true,
                })
              ).result?.structuredContent;
              assert.equal(
                result?.state,
                "batch-result",
                JSON.stringify(result),
              );
              assert.deepEqual(
                result.entries.map((e) => e.outcome),
                ["change-observed", "change-observed"],
              );
              assert.deepEqual(nativeMonitorWrites, [false, false]);
              await call("execute_movie_monitoring_group", {
                ...proof,
                confirmedByUser: true,
              });
              assert.equal(nativeMonitorWrites.length, 2);
              const receipts = (
                await call("get_movie_monitoring_group_receipts", {
                  batchRef: review.batchRef,
                  plan,
                })
              ).result?.structuredContent;
              assert.equal(
                receipts?.state,
                "batch-receipts",
                JSON.stringify(receipts),
              );
              assert.deepEqual(
                receipts.entries.map((e) => e.state),
                ["visible", "visible"],
              );
              const singleton = await call("get_movie_monitoring_receipt", {
                source,
                operationId: receipts.entries[0].operationId,
              });
              assert.ok(
                singleton.result?.structuredContent?.state ===
                  "not-submitted" || singleton.result?.isError,
              );
              assert.equal(nativeMonitorWrites.length, 2);
              await finishGrant(async (token) => {
                const refreshed = (
                  await call(
                    "get_movie_monitoring_group_receipts",
                    { batchRef: review.batchRef, plan },
                    token,
                  )
                ).result?.structuredContent;
                assert.deepEqual(refreshed, receipts);
              });
              return;
            }

            const inspect = await call("inspect_movie_monitoring", exact);
            assert.equal(
              inspect.result?.structuredContent?.monitored,
              true,
              JSON.stringify(inspect),
            );
            const before = nativeHits.length;
            const denied = await call("review_movie_monitoring", {
              ...exact,
              source: foreign,
              monitored: false,
            });
            assert.ok(
              denied.result?.isError === true || denied.error,
              JSON.stringify(denied),
            );
            assert.equal(nativeHits.length, before);
            const review = await call("review_movie_monitoring", {
              ...exact,
              monitored: false,
            });
            assert.equal(
              review.result?.structuredContent?.state,
              "movie-monitoring-review",
              JSON.stringify(review),
            );
            const proof = review.result.structuredContent.proof;
            assert.equal(nativeMonitorWrites.length, 0);
            const unconfirmed = await call("set_movie_monitoring", {
              source,
              proof,
            });
            assert.ok(
              unconfirmed.result?.isError === true || unconfirmed.error,
              JSON.stringify(unconfirmed),
            );
            assert.equal(nativeMonitorWrites.length, 0);
            const wrongRoute = await call("undo_movie_monitoring", {
              source,
              proof,
              confirmedByUser: true,
            });
            assert.equal(
              wrongRoute.result?.structuredContent?.state,
              "not-submitted",
              JSON.stringify(wrongRoute),
            );
            assert.equal(nativeMonitorWrites.length, 0);
            const set = await call("set_movie_monitoring", {
              source,
              proof,
              confirmedByUser: true,
            });
            assert.equal(
              set.result?.structuredContent?.result?.receipt?.state,
              "change-observed",
              JSON.stringify(set),
            );
            assert.deepEqual(nativeMonitorWrites, [false]);
            const replay = await call("set_movie_monitoring", {
              source,
              proof,
              confirmedByUser: true,
            });
            assert.equal(
              replay.result?.structuredContent?.state,
              "not-submitted",
              JSON.stringify(replay),
            );
            assert.deepEqual(nativeMonitorWrites, [false]);
            const inverse = await call("prepare_movie_monitoring_undo", {
              source,
              operationId: proof,
            });
            assert.equal(
              inverse.result?.structuredContent?.state,
              "movie-monitoring-undo-review",
              JSON.stringify(inverse),
            );
            const inverseProof = inverse.result.structuredContent.proof;
            loseMonitoringResponse = true;
            const lost = await call("undo_movie_monitoring", {
              source,
              proof: inverseProof,
              confirmedByUser: true,
            });
            assert.equal(
              lost.result?.structuredContent?.result?.receipt?.state,
              "outcome-unknown",
              JSON.stringify(lost),
            );
            assert.deepEqual(nativeMonitorWrites, [false, true]);
            const receipt = await call("get_movie_monitoring_receipt", {
              source,
              operationId: inverseProof,
            });
            assert.equal(
              receipt.result?.structuredContent?.receipt?.state,
              "outcome-unknown",
              JSON.stringify(receipt),
            );
            const reconciled = await call(
              "reconcile_movie_monitoring_receipt",
              { source, operationId: inverseProof },
            );
            assert.equal(
              reconciled.result?.structuredContent?.receipt?.state,
              "change-observed",
              JSON.stringify(reconciled),
            );
            assert.deepEqual(nativeMonitorWrites, [false, true]);
            assert.ok(
              nativeHits
                .filter((x) => x.method !== "GET")
                .every(
                  (x) =>
                    x.method === "PUT" &&
                    x.path === "/private/api/v3/movie/editor",
                ),
            );
          }
          for (const name of [
            "read_local_arr_command_status",
            "diagnose_download",
            "read_local_arr_media_download_evidence",
            "diagnose_media",
          ])
            assert.equal(
              tools.body.includes(`"name":"${name}"`),
              extraScope,
              name,
            );
          if (nativeMonitoringQualification) {
            const reconcilers = [
              ...tools.body.matchAll(/"name":"(reconcile_[^"]+)"/gu),
            ]
              .map((match) => match[1])
              .sort();
            assert.deepEqual(reconcilers, [
              "reconcile_episode_monitoring_receipt",
              "reconcile_movie_monitoring_receipt",
            ]);
          } else if (nativeAdditionQualification) {
            assert.deepEqual(
              [...tools.body.matchAll(/"name":"(reconcile_[^"]+)"/gu)].map(
                (m) => m[1],
              ),
              ["reconcile_movie_addition_receipt"],
            );
          } else assert.doesNotMatch(tools.body, /"name":"reconcile_/);
          assert.equal(
            tools.body.includes('"name":"get_monitoring_summary"'),
            supervisionScope,
          );
          assert.equal(
            tools.body.includes('"name":"get_grouped_calendar"'),
            calendarScope,
          );
          for (const name of ["get_watch_calendar", "get_personal_calendar"])
            assert.equal(
              tools.body.includes(`"name":"${name}"`),
              calendarScope && preferencesScope,
              name,
            );
          assert.equal(
            tools.body.includes(calendarAppUri),
            calendarScope && loadGroupedCalendarApp() !== null,
          );

          for (const name of [
            "read_local_arr_quality_profiles",
            "diagnose_quality",
            "read_local_arr_wanted_page",
          ])
            assert.equal(
              tools.body.includes(`"name":"${name}"`),
              qualityScope,
              name,
            );
          if (calendarScope) {
            const before = nativeHits.length;
            const denied = await send("/mcp", {
              authorization: access.access_token,
              body: {
                jsonrpc: "2.0",
                id: 171,
                method: "tools/call",
                params: {
                  name: "get_grouped_calendar",
                  arguments: {
                    sources: [{ source: foreign, kind: "radarr" }],
                    window: { from: "2027-01-01", to: "2027-01-12" },
                  },
                },
              },
              headers: {
                Accept: "application/json, text/event-stream",
                "MCP-Protocol-Version": "2025-11-25",
              },
            });
            assert.ok(denied.body.includes('"isError":true'), denied.body);
            assert.equal(nativeHits.length, before);
          }
          assert.equal(
            tools.body.includes(wantedAppUri),
            qualityScope && loadWantedApp() !== null,
          );
          assert.equal(
            tools.body.includes(qualityAppUri),
            qualityScope && loadQualityApp() !== null,
          );
          if (qualityScope) {
            const before = nativeHits.length;
            const callQuality = (name, args) =>
              send("/mcp", {
                authorization: access.access_token,
                body: {
                  jsonrpc: "2.0",
                  id: 17,
                  method: "tools/call",
                  params: { name, arguments: args },
                },
                headers: {
                  Accept: "application/json, text/event-stream",
                  "MCP-Protocol-Version": "2025-11-25",
                },
              });
            for (const [name, args] of [
              ["read_local_arr_quality_profiles", { source: foreign }],
              [
                "read_local_arr_wanted_page",
                { source: foreign, mode: "missing" },
              ],
            ]) {
              const denied = await callQuality(name, args);
              assert.ok(denied.body.includes('"isError":true'), denied.body);
            }
            if (!extraScope) {
              const denied = await callQuality("read_local_arr_wanted_page", {
                source,
                mode: "missing",
                triage: true,
              });
              assert.ok(denied.body.includes('"isError":true'), denied.body);
            }
            const deniedPlan = await callQuality("read_local_arr_wanted_page", {
              source,
              mode: "missing",
              triage: true,
              selection: [{ kind: "film", movieId: 42, tmdbId: 12345 }],
              targetedSearch: { stage: "prepare" },
            });
            assert.ok(
              deniedPlan.body.includes('"isError":true') ||
                deniedPlan.body.includes('"error"'),
              deniedPlan.body,
            );
            assert.equal(
              nativeHits.length,
              before,
              "Denied quality requests never reach Arr",
            );
          }

          for (const name of [
            "get_scheduler_status",
            "get_maintenance_windows",
            "read_local_arr_command_journal",
          ])
            assert.equal(
              tools.body.includes(`"name":"${name}"`),
              supervisionScope,
              name,
            );
          if (supervisionScope) {
            const before = nativeHits.length;
            const read = (name, args) =>
              send("/mcp", {
                authorization: access.access_token,
                body: {
                  jsonrpc: "2.0",
                  id: 18,
                  method: "tools/call",
                  params: { name, arguments: args },
                },
                headers: {
                  Accept: "application/json, text/event-stream",
                  "MCP-Protocol-Version": "2025-11-25",
                },
              });
            const beforeMonitoring = nativeHits.length;
            const foreignSummary = await read("get_monitoring_summary", {
              source: foreign,
              kind: "radarr",
            });
            assert.ok(
              foreignSummary.body.includes('"isError":true'),
              foreignSummary.body,
            );
            if (!preferencesScope) {
              const deniedRecommendations = await read(
                "get_monitoring_summary",
                { source, kind: "radarr", recommendations: true },
              );
              assert.ok(
                deniedRecommendations.body.includes('"isError":true'),
                deniedRecommendations.body,
              );
            }
            assert.equal(nativeHits.length, beforeMonitoring);
            const journal = await read("read_local_arr_command_journal", {
              source,
              summaryDays: 7,
            });
            assert.ok(
              journal.body.includes('"state":"listed"') &&
                journal.body.includes(ownCommand),
              journal.body,
            );
            assert.ok(
              !journal.body.includes(otherCommand) &&
                !journal.body.includes(foreignCommand),
              journal.body,
            );
            const status = await read("get_scheduler_status", { source });
            assert.ok(
              status.body.includes('"rules":[]') &&
                !status.body.includes('"isError":true'),
              status.body,
            );
            if (extraScope) {
              for (const [sourceId, operationId] of [
                [source, otherCommand],
                [foreign, foreignCommand],
              ]) {
                const denied = await read("read_local_arr_command_status", {
                  source: sourceId,
                  operationId,
                });
                assert.ok(denied.body.includes('"isError":true'), denied.body);
              }
              for (const [name, args] of [
                [
                  "diagnose_download",
                  { source: foreign, anchor: { page: 1, queueId: 7 } },
                ],
                [
                  "read_local_arr_media_download_evidence",
                  {
                    source: foreign,
                    kind: "radarr",
                    nativeId: 42,
                    queuePage: 1,
                    historyPage: 1,
                  },
                ],
                [
                  "diagnose_media",
                  { source: foreign, kind: "radarr", nativeId: 42 },
                ],
              ]) {
                const denied = await read(name, args);
                assert.ok(denied.body.includes('"isError":true'), denied.body);
              }
              const pending = await read("read_local_arr_command_status", {
                source,
                operationId: ownCommand,
              });
              assert.ok(
                pending.body.includes('"state":"unverified"') &&
                  pending.body.includes('"reason":"not-accepted-search"'),
                pending.body,
              );
            }
            const windows = await read("get_maintenance_windows", { source });
            assert.ok(
              windows.body.includes(ownWindow) &&
                !windows.body.includes(foreignWindow),
              windows.body,
            );
            for (const name of [
              "get_scheduler_status",
              "get_maintenance_windows",
              "read_local_arr_command_journal",
            ]) {
              const denied = await read(name, { source: foreign });
              assert.ok(denied.body.includes('"isError":true'), denied.body);
              assert.ok(
                !denied.body.includes(foreignWindow) &&
                  !denied.body.includes(foreignCommand),
                denied.body,
              );
            }
            assert.equal(
              nativeHits.length,
              before,
              "Stored supervision reads never contact Arr",
            );
          }

          for (const name of [
            "search_local_radarr_titles",
            "search_local_sonarr_titles",
            "prepare_movie_addition",
            "prepare_series_addition",
          ])
            assert.equal(
              tools.body.includes(`"name":"${name}"`),
              mediaSearchScope,
              name,
            );
          for (const name of [
            "review_movie_addition",
            "add_movie",
            "get_movie_addition_receipt",
            "reconcile_movie_addition_receipt",
          ])
            assert.equal(
              tools.body.includes(`"name":"${name}"`),
              nativeAdditionQualification,
              name,
            );
          assert.doesNotMatch(
            tools.body,
            /"name":"(add_series|add_movies|review_movie_addition_batch|execute_movie_addition|execute_series_addition)"/,
          );
          if (nativeAdditionTls) {
            const call = async (name, args, token = access.access_token) => {
              const response = await send("/mcp", {
                authorization: token,
                body: {
                  jsonrpc: "2.0",
                  id: 199,
                  method: "tools/call",
                  params: { name, arguments: args },
                },
                headers: {
                  Accept: "application/json, text/event-stream",
                  "MCP-Protocol-Version": "2025-11-25",
                },
              });
              assert.equal(response.status, 200, response.body);
              const line = response.body
                .split("\n")
                .find((x) => x.startsWith("data: "));
              return line
                ? JSON.parse(line.slice(6))
                : JSON.parse(response.body);
            };
            const selection = {
              profileId: 11,
              folderId: 21,
              tagIds: [],
              minimumAvailability: "released",
              mode: "unmonitored",
            };
            const exact = { source, tmdbId: 12346, selection };
            if (nativeAdditionGroupQualification) {
              assert.ok(
                tools.body.includes('"name":"review_movie_addition_group"'),
              );
              assert.ok(
                !tools.body.includes('"name":"review_series_addition_group"'),
              );
              const plan = { items: [exact, { ...exact, tmdbId: 12347 }] };
              const review = (await call("review_movie_addition_group", plan))
                .result?.structuredContent;
              assert.equal(
                review?.state,
                "batch-review",
                JSON.stringify(review),
              );
              assert.equal(review.confirmable, true);
              assert.deepEqual(
                review.entries.map((e) => e.outcome),
                ["ready", "ready"],
              );
              assert.equal(nativeAdditionWrites.length, 0);
              const proof = {
                batchRef: review.batchRef,
                planDigest: review.planDigest,
              };
              const noConfirmation = await call(
                "execute_movie_addition_group",
                proof,
              );
              assert.ok(noConfirmation.error || noConfirmation.result?.isError);
              const wrong = await call("execute_movie_addition_group", {
                ...proof,
                planDigest: "0".repeat(64),
                confirmedByUser: true,
              });
              assert.ok(
                wrong.result?.structuredContent?.state === "not-submitted" ||
                  wrong.result?.isError,
              );
              assert.equal(nativeAdditionWrites.length, 0);
              const result = (
                await call("execute_movie_addition_group", {
                  ...proof,
                  confirmedByUser: true,
                })
              ).result?.structuredContent;
              assert.equal(
                result?.state,
                "batch-result",
                JSON.stringify(result),
              );
              assert.deepEqual(
                result.entries.map((e) => e.outcome),
                ["accepted", "outcome-unknown"],
              );
              assert.deepEqual(
                nativeAdditionWrites.map((e) => e.tmdbId),
                [12346, 12347],
              );
              await call("execute_movie_addition_group", {
                ...proof,
                confirmedByUser: true,
              });
              assert.equal(nativeAdditionWrites.length, 2);
              const receipts = (
                await call("get_movie_addition_group_receipts", {
                  batchRef: review.batchRef,
                  plan,
                })
              ).result?.structuredContent;
              assert.equal(
                receipts?.state,
                "batch-receipts",
                JSON.stringify(receipts),
              );
              assert.deepEqual(
                receipts.entries.map((e) => e.state),
                ["visible", "visible"],
              );
              assert.deepEqual(
                receipts.entries.map((e) => e.receipt.state),
                ["accepted", "outcome-unknown"],
              );
              const singleton = await call("get_movie_addition_receipt", {
                source,
                operationId: receipts.entries[0].operationId,
              });
              assert.ok(
                singleton.result?.structuredContent?.state ===
                  "not-submitted" || singleton.result?.isError,
              );
              assert.equal(nativeAdditionWrites.length, 2);
              await finishGrant(async (token) => {
                const refreshed = (
                  await call(
                    "get_movie_addition_group_receipts",
                    { batchRef: review.batchRef, plan },
                    token,
                  )
                ).result?.structuredContent;
                assert.deepEqual(refreshed, receipts);
              });
              return;
            }

            const before = nativeHits.length;
            const foreignReview = await call("review_movie_addition", {
              ...exact,
              source: foreign,
            });
            assert.ok(
              foreignReview.result?.isError ||
                foreignReview.error ||
                foreignReview.result?.structuredContent?.state ===
                  "not-submitted",
            );
            assert.equal(nativeHits.length, before);
            const review = (await call("review_movie_addition", exact)).result
              ?.structuredContent;
            assert.equal(
              review?.state,
              "movie-addition-review",
              JSON.stringify(review),
            );
            assert.equal(review.settings.searchRequested, false);
            assert.equal(nativeAdditionWrites.length, 0);
            const wrong = await call("add_movie", {
              source,
              proof: review.proof,
              confirmedByUser: false,
            });
            assert.ok(wrong.error || wrong.result?.isError);
            assert.equal(nativeAdditionWrites.length, 0);
            const result = await call("add_movie", {
              source,
              proof: review.proof,
              confirmedByUser: true,
            });
            assert.equal(
              result.result?.structuredContent?.result?.receipt?.state,
              "accepted",
              JSON.stringify(result),
            );
            assert.equal(nativeAdditionWrites.length, 1);
            await call("add_movie", {
              source,
              proof: review.proof,
              confirmedByUser: true,
            });
            assert.equal(nativeAdditionWrites.length, 1);
            const unknownReview = (
              await call("review_movie_addition", { ...exact, tmdbId: 12347 })
            ).result?.structuredContent;
            assert.equal(
              unknownReview?.state,
              "movie-addition-review",
              JSON.stringify(unknownReview),
            );
            const lost = await call("add_movie", {
              source,
              proof: unknownReview.proof,
              confirmedByUser: true,
            });
            assert.equal(
              lost.result?.structuredContent?.result?.receipt?.state,
              "outcome-unknown",
              JSON.stringify(lost),
            );
            assert.equal(nativeAdditionWrites.length, 2);
            const reconciled = await call("reconcile_movie_addition_receipt", {
              source,
              operationId: unknownReview.proof,
            });
            assert.equal(
              reconciled.result?.structuredContent?.receipt?.state,
              "registration-observed",
              JSON.stringify(reconciled),
            );
            assert.equal(nativeAdditionWrites.length, 2);
            assert.ok(
              nativeHits
                .filter((x) => x.method !== "GET")
                .every(
                  (x) =>
                    x.method === "POST" && x.path === "/private/api/v3/movie",
                ),
            );
          }
          assert.equal(
            tools.body.includes(movieLookupAppUri),
            mediaSearchScope && loadMovieLookupApp() !== null,
          );
          assert.equal(
            tools.body.includes(seriesLookupAppUri),
            mediaSearchScope && loadSeriesLookupApp() !== null,
          );
          assert.equal(
            tools.body.includes(moviePreparationAppUri),
            mediaSearchScope && loadMoviePreparationApp() !== null,
          );
          assert.equal(
            tools.body.includes(seriesPreparationAppUri),
            mediaSearchScope && loadSeriesPreparationApp() !== null,
          );
          if (mediaSearchScope) {
            const before = nativeHits.length;
            const denied = await send("/mcp", {
              authorization: access.access_token,
              body: {
                jsonrpc: "2.0",
                id: 19,
                method: "tools/call",
                params: {
                  name: "search_local_radarr_titles",
                  arguments: {
                    source: foreign,
                    query: { mode: "tmdb", id: 12345 },
                  },
                },
              },
              headers: {
                Accept: "application/json, text/event-stream",
                "MCP-Protocol-Version": "2025-11-25",
              },
            });
            assert.ok(denied.body.includes('"isError":true'), denied.body);
            assert.doesNotMatch(denied.body, /arrpilot\/lookupSelection/);
            assert.equal(nativeHits.length, before);
          }

          for (const name of [
            "search_local_arr_release_page",
            "get_release_rejections",
          ])
            assert.equal(
              tools.body.includes(`"name":"${name}"`),
              releaseSearchScope,
              name,
            );
          assert.doesNotMatch(
            tools.body,
            /"name":"(grab_local_arr_release|execute_targeted_search|launch_targeted_search)"/,
          );
          assert.equal(
            tools.body.includes(releaseAppUri),
            releaseSearchScope && loadReleaseApp() !== null,
          );
          if (releaseSearchScope) {
            const before = nativeHits.length,
              target = { kind: "film", movieId: 42, tmdbId: 12345 };
            for (const args of [
              { source: foreign, target },
              {
                source,
                target,
                sessionId: "10000000-0000-4000-8000-000000000001",
                prepareRank: 1,
              },
              {
                source,
                target,
                sessionId: "10000000-0000-4000-8000-000000000001",
                confirmPreparationRef: "10000000-0000-4000-8000-000000000002",
              },
            ]) {
              const denied = await send("/mcp", {
                authorization: access.access_token,
                body: {
                  jsonrpc: "2.0",
                  id: 19,
                  method: "tools/call",
                  params: {
                    name: "search_local_arr_release_page",
                    arguments: args,
                  },
                },
                headers: {
                  Accept: "application/json, text/event-stream",
                  "MCP-Protocol-Version": "2025-11-25",
                },
              });
              assert.ok(
                /"isError":true|"error":/.test(denied.body),
                denied.body,
              );
            }
            assert.equal(nativeHits.length, before);
          }

          for (const name of [
            "get_upcoming_movies",
            "get_movie_release_dates",
            "get_upcoming_episodes",
            "get_calendar",
            "get_calendar_statistics",
          ])
            assert.equal(
              tools.body.includes(`"name":"${name}"`),
              calendarScope,
              name,
            );
          for (const name of [
            "get_library_statistics",
            "get_library_storage",
            "get_library_summary",
            "get_library_duplicates",
            "read_local_arr_download_queue",
            "read_local_arr_download_history",
            "get_recently_imported",
            "get_instance_health",
            "get_supervision_history",
            "diagnose_instance",
            "diagnose_instances",
            "list_source_incidents",
            "get_diagnostic_report",
            "get_download_observations",
            "get_library_growth",
          ])
            assert.equal(
              tools.body.includes(`"name":"${name}"`),
              extraScope,
              name,
            );
          assert.equal(
            tools.body.includes(queueAppUri),
            extraScope && loadDownloadQueueApp() !== null,
            "download queue UI requires the download scope and a valid bundle",
          );
          assert.equal(
            tools.body.includes(healthAppUri),
            extraScope && loadInstanceHealthApp() !== null,
            "health UI requires the health scope and a valid bundle",
          );
          for (const name of [
            "read_personal_lists",
            "check_personal_list_presence",
            "get_watch_status",
            "get_watch_progress",
            "get_next_unwatched_episode",
            "get_media_preferences",
            "get_recommendation_candidates",
            "read_local_arr_personal_preference",
            "preview_quality_goal_group",
            "get_quality_goals",
            "get_quality_goal",
            "get_quality_goal_schedule",
            "get_quality_goal_notification_preference",
            "get_notification_overview",
            "get_quality_goal_notifications",
          ])
            assert.equal(
              tools.body.includes(`"name":"${name}"`),
              preferencesScope,
              name,
            );
          for (const name of [
            "update_personal_list",
            "set_watch_status",
            "update_media_preferences",
            "create_quality_goal",
            "evaluate_quality_goal",
            "manage_quality_goal",
            "configure_quality_goal_schedule",
            "set_quality_goal_notification_preference",
            "mark_quality_goal_notification_read",
          ])
            assert.ok(!tools.body.includes(`"name":"${name}"`), name);
          assert.equal(
            tools.body.includes('"name":"write_local_arr_personal_preference"'),
            preferenceWriteQualification,
          );
          assert.equal(
            tools.body.includes(listsAppUri),
            preferencesScope && loadListsApp() !== null,
          );
          if (preferencesScope) {
            const preferenceCall = (name, args) =>
              send("/mcp", {
                authorization: access.access_token,
                body: {
                  jsonrpc: "2.0",
                  id: 20,
                  method: "tools/call",
                  params: { name, arguments: args },
                },
                headers: {
                  Accept: "application/json, text/event-stream",
                  "MCP-Protocol-Version": "2025-11-25",
                },
              });
            const before = nativeHits.length;
            const lists = await preferenceCall("read_personal_lists", {
              source,
              operation: { action: "list", page: 1 },
            });
            assert.equal(lists.status, 200, lists.body);
            assert.equal(
              lists.body.includes('"arrpilot/listsSelection"'),
              loadListsApp() !== null,
            );
            assert.ok(lists.body.includes("Own fixture list"), lists.body);
            assert.ok(lists.body.includes("Shared fixture list"), lists.body);
            assert.doesNotMatch(
              lists.body,
              /Private fixture list|"canCreate":true|"canEdit":true/,
              lists.body,
            );
            const items = await preferenceCall("read_personal_lists", {
              source,
              operation: { action: "read", listId: ownList, page: 1 },
            });
            assert.ok(items.body.includes("Own fixture item"), items.body);
            assert.equal(
              items.body.includes('"arrpilot/listsSelection"'),
              loadListsApp() !== null,
            );
            assert.doesNotMatch(items.body, /"canEdit":true/);
            for (const query of [
              {
                source,
                operation: { action: "read", listId: privateList, page: 1 },
              },
              { source: foreign, operation: { action: "list", page: 1 } },
            ]) {
              const denied = await preferenceCall("read_personal_lists", query);
              assert.ok(denied.body.includes('"isError":true'), denied.body);
              assert.doesNotMatch(denied.body, /arrpilot\/listsSelection/);
              assert.doesNotMatch(
                denied.body,
                /Private fixture list|Own fixture item/,
              );
            }
            const watch = await preferenceCall("get_watch_status", {
              source,
              target: { kind: "film", canonicalId: 12345 },
            });
            assert.ok(watch.body.includes('"status":"watched"'), watch.body);
            assert.doesNotMatch(watch.body, /"canEdit":true/);
            const taste = await preferenceCall("get_media_preferences", {
              source,
            });
            assert.ok(taste.body.includes('"state":"visible"'), taste.body);
            assert.doesNotMatch(taste.body, /"canEdit":true/);
            const goals = await preferenceCall("get_quality_goals", {
              sources: [source],
              page: 1,
            });
            assert.equal(goals.status, 200, goals.body);
            assert.ok(goals.body.includes('"state":"listed"'), goals.body);
            assert.doesNotMatch(goals.body, /"canEdit":true/);
            assert.ok(
              !goals.body.includes(otherGoal) &&
                !goals.body.includes(foreignGoal),
              goals.body,
            );
            if (!nativeHttp) {
              assert.ok(goals.body.includes(ownGoal), goals.body);
              const goal = await preferenceCall("get_quality_goal", {
                sources: [source],
                goalId: ownGoal,
              });
              assert.ok(goal.body.includes('"state":"visible"'), goal.body);
              assert.doesNotMatch(goal.body, /"canEdit":true/);
              const schedule = await preferenceCall(
                "get_quality_goal_schedule",
                { sources: [source], goalId: ownGoal },
              );
              assert.ok(
                schedule.body.includes('"state":"schedule"'),
                schedule.body,
              );
              const pref = await preferenceCall(
                "get_quality_goal_notification_preference",
                { sources: [source], goalId: ownGoal },
              );
              assert.ok(pref.body.includes('"state":"preference"'), pref.body);
              const notices = await preferenceCall(
                "get_quality_goal_notifications",
                { sources: [source], page: 1, unreadOnly: true },
              );
              assert.ok(notices.body.includes(ownNotice), notices.body);
              for (const goalId of [otherGoal, foreignGoal]) {
                const denied = await preferenceCall("get_quality_goal", {
                  sources: [source],
                  goalId,
                });
                assert.ok(denied.body.includes('"isError":true'), denied.body);
              }
            }
            const overview = await preferenceCall("get_notification_overview", {
              sources: [source],
              days: 7,
            });
            assert.ok(
              overview.body.includes('"state":"overview"'),
              overview.body,
            );
            if (!nativeHttp)
              assert.ok(overview.body.includes(ownNotice), overview.body);
            const deniedGoals = await preferenceCall("get_quality_goals", {
              sources: [source, foreign],
              page: 1,
            });
            assert.ok(
              deniedGoals.body.includes('"isError":true'),
              deniedGoals.body,
            );
            assert.ok(
              !deniedGoals.body.includes(foreignGoal),
              deniedGoals.body,
            );
            assert.equal(
              nativeHits.length,
              before,
              "Account local reads must not query Arr",
            );
            if (nativeTls) {
              const target = { kind: "film", movieId: 42, tmdbId: 12345 };
              const readArgs = { source, target };
              const initial = await preferenceCall(
                "read_local_arr_personal_preference",
                readArgs,
              );
              assert.ok(
                initial.body.includes('"state":"visible"') &&
                  initial.body.includes('"canEdit":true') &&
                  initial.body.includes('"version":0'),
                initial.body,
              );
              const write = {
                ...readArgs,
                expectedVersion: 0,
                preference: {
                  priority: "high",
                  exclusion: "ignored",
                  untilMs: null,
                  reason: "Confirmed synthetic preference",
                },
                confirmedByUser: true,
              };
              let hits = nativeHits.length;
              for (const input of [
                { ...write, confirmedByUser: false },
                { ...write, confirmedByUser: undefined },
                { ...write, target: { kind: "film", movieId: 42 } },
                { ...write, source: foreign },
              ]) {
                const denied = await preferenceCall(
                  "write_local_arr_personal_preference",
                  input,
                );
                assert.ok(
                  denied.body.includes('"isError":true') ||
                    denied.body.includes('"error"'),
                  denied.body,
                );
              }
              assert.equal(nativeHits.length, hits);
              const changed = await preferenceCall(
                "write_local_arr_personal_preference",
                write,
              );
              assert.ok(
                changed.body.includes('"state":"saved"') &&
                  changed.body.includes('"version":1'),
                changed.body,
              );
              const stale = await preferenceCall(
                "write_local_arr_personal_preference",
                write,
              );
              assert.ok(stale.body.includes('"state":"conflict"'), stale.body);
              const after = await preferenceCall(
                "read_local_arr_personal_preference",
                readArgs,
              );
              assert.ok(
                after.body.includes('"priority":"high"') &&
                  after.body.includes('"version":1'),
                after.body,
              );
              assert.ok(nativeHits.length > hits);
              assert.ok(
                nativeHits.every(
                  (hit) => hit.method === "GET" && hit.key === apiKey,
                ),
              );
              const verify = new DatabaseSync(file, { readOnly: true });
              try {
                assert.deepEqual(
                  verify
                    .prepare(
                      "SELECT user_id AS owner,instance_id AS source,priority,exclusion,version FROM arr_personal_media_preferences",
                    )
                    .all()
                    .map((row) => ({ ...row })),
                  [
                    {
                      owner: seed.adminId,
                      source,
                      priority: "high",
                      exclusion: "ignored",
                      version: 1,
                    },
                  ],
                );
              } finally {
                verify.close();
              }
            }
          }
          const instances = await send("/mcp", {
            authorization: access.access_token,
            body: {
              jsonrpc: "2.0",
              id: 6,
              method: "tools/call",
              params: { name: "list_instances", arguments: {} },
            },
            headers: {
              Accept: "application/json, text/event-stream",
              "MCP-Protocol-Version": "2025-11-25",
            },
          });
          assert.equal(instances.status, 200, instances.body);
          assert.ok(
            instances.body.includes("Approved fixture"),
            instances.body,
          );
          assert.ok(instances.body.includes(source));
          assert.doesNotMatch(
            instances.body,
            /Foreign fixture|fixture-only-key|synthetic.invalid|radarr.fixture.invalid/,
          );
          assert.ok(!instances.body.includes(foreign));
          if (nativeHttp) {
            assert.equal(nativeHits.length, nativeHitsBeforeConsent);
            const read = await send("/mcp", {
              authorization: access.access_token,
              body: {
                jsonrpc: "2.0",
                id: 3,
                method: "tools/call",
                params: {
                  name: "read_local_arr_catalogue_page",
                  arguments: { source, page: 1 },
                },
              },
              headers: {
                Accept: "application/json, text/event-stream",
                "MCP-Protocol-Version": "2025-11-25",
              },
            });
            assert.equal(read.status, 200, read.body);
            assert.ok(
              read.body.includes("Synthetic private HTTP title"),
              read.body,
            );
            assert.doesNotMatch(
              read.body,
              /fixture-only-key|radarr\.fixture\.invalid/,
            );
            assert.ok(
              nativeHits.some((hit) => hit.path === "/private/api/v3/movie"),
            );
            assert.ok(
              nativeHits.every(
                (hit) =>
                  hit.method === "GET" &&
                  hit.key === apiKey &&
                  hit.host === new URL(sourceUrl).host,
              ),
            );
            const before = nativeHits.length;
            const foreignRead = await send("/mcp", {
              authorization: access.access_token,
              body: {
                jsonrpc: "2.0",
                id: 4,
                method: "tools/call",
                params: {
                  name: "read_local_arr_catalogue_page",
                  arguments: { source: foreign, page: 1 },
                },
              },
              headers: {
                Accept: "application/json, text/event-stream",
                "MCP-Protocol-Version": "2025-11-25",
              },
            });
            assert.ok(
              !foreignRead.body.includes("Synthetic private HTTP title"),
            );
            assert.equal(nativeHits.length, before);
            const search = await send("/mcp", {
              authorization: access.access_token,
              body: {
                jsonrpc: "2.0",
                id: 7,
                method: "tools/call",
                params: {
                  name: "list_library_movies",
                  arguments: { sources: [source] },
                },
              },
              headers: {
                Accept: "application/json, text/event-stream",
                "MCP-Protocol-Version": "2025-11-25",
              },
            });
            assert.equal(search.status, 200, search.body);
            assert.ok(
              search.body.includes("Synthetic private HTTP title"),
              search.body,
            );
            const callScoped = (name, args) =>
              send("/mcp", {
                authorization: access.access_token,
                body: {
                  jsonrpc: "2.0",
                  id: 8,
                  method: "tools/call",
                  params: { name, arguments: args },
                },
                headers: {
                  Accept: "application/json, text/event-stream",
                  "MCP-Protocol-Version": "2025-11-25",
                },
              });
            if (releaseOnly) {
              const target = { kind: "film", movieId: 42, tmdbId: 12345 };
              const countSearch = () =>
                nativeHits.filter(
                  (hit) => hit.path === "/private/api/v3/release?movieId=42",
                ).length;
              const parseResult = (response) => {
                const event = response.body
                  .split("\n")
                  .find((line) => line.startsWith("data: "));
                const message = JSON.parse(
                  event ? event.slice(6) : response.body,
                );
                assert.ok(
                  message.result && !message.result.isError,
                  response.body,
                );
                return message.result.structuredContent;
              };
              const before = countSearch();
              const first = await callScoped("search_local_arr_release_page", {
                source,
                target,
                filter: "all",
              });
              const result = parseResult(first);
              assert.equal(
                first.body.includes('"arrpilot/releaseSelection"'),
                loadReleaseApp() !== null,
              );
              assert.equal(result.status, "observed");
              assert.equal(result.rows.length, 2);
              assert.equal(result.compatible, 1);
              assert.equal(result.rejected, 1);
              assert.doesNotMatch(
                first.body,
                /fixture-hidden|private-release|downloadUrl|fixture-only-key/,
              );
              assert.equal(countSearch(), before + 1);
              const cached = {
                source,
                target,
                sessionId: result.sessionId,
                filter: "all",
              };
              const comparison = parseResult(
                await callScoped("search_local_arr_release_page", {
                  ...cached,
                  compareRanks: [1, 2],
                }),
              );
              assert.equal(comparison.comparison.status, "observed");
              assert.equal(comparison.comparison.difference.sizeBytes, 1024);
              const rejection = parseResult(
                await callScoped("get_release_rejections", {
                  source,
                  target,
                  sessionId: result.sessionId,
                }),
              );
              assert.equal(rejection.summary.rejectedCandidates, 1);
              assert.equal(
                countSearch(),
                before + 1,
                "cached comparison and rejections never query indexers",
              );
              const changed = await callScoped(
                "search_local_arr_release_page",
                { ...cached, target: { ...target, tmdbId: 12346 } },
              );
              assert.ok(
                /"status":"unavailable"|"isError":true/.test(changed.body),
                changed.body,
              );
              assert.equal(countSearch(), before + 1);
            }
            const collections = await callScoped(
              "read_local_radarr_collections",
              { source, selection: { mode: "known" } },
            );
            assert.ok(
              collections.body.includes('"state":"known"'),
              collections.body,
            );
            if (extraScope) {
              const commandStatus = await callScoped(
                "read_local_arr_command_status",
                { source, operationId: acceptedCommand },
              );
              assert.ok(
                commandStatus.body.includes('"state":"observed"') &&
                  commandStatus.body.includes('"status":"completed"') &&
                  commandStatus.body.includes('"transfer":"not-checked"') &&
                  commandStatus.body.includes('"file":"not-checked"'),
                commandStatus.body,
              );
              const mediaEvidence = await callScoped(
                "read_local_arr_media_download_evidence",
                {
                  source,
                  kind: "radarr",
                  nativeId: 42,
                  queuePage: 1,
                  historyPage: 1,
                },
              );
              assert.ok(
                mediaEvidence.body.includes('"state":"observed"') &&
                  mediaEvidence.body.includes('"fileState":"none"') &&
                  mediaEvidence.body.includes('"diskEvidence":"not-checked"'),
                mediaEvidence.body,
              );
              const mediaDiagnosis = await callScoped("diagnose_media", {
                source,
                kind: "radarr",
                nativeId: 42,
              });
              assert.ok(
                mediaDiagnosis.body.includes('"evidenceState":"observed"') &&
                  mediaDiagnosis.body.includes('"code":"file-none"'),
                mediaDiagnosis.body,
              );
              const download = await callScoped("diagnose_download", {
                source,
                anchor: {
                  page: 1,
                  queueId: 7,
                  filters: { nativeStatus: "downloading" },
                },
              });
              assert.ok(
                download.body.includes('"evidenceState":"partial"') &&
                  download.body.includes('"history":"unavailable"'),
                download.body,
              );
              const calendarQuery = {
                sources: [{ source, kind: "radarr" }],
                window: { from: "2027-01-01", to: "2027-01-12" },
                page: 1,
              };
              const groupedCalendar = await callScoped(
                "get_grouped_calendar",
                calendarQuery,
              );
              assert.ok(
                groupedCalendar.body.includes('"state":"observed"') &&
                  groupedCalendar.body.includes("2027-01-07") &&
                  groupedCalendar.body.includes(
                    '"basis":"canonical-source-declared-events-only"',
                  ),
                groupedCalendar.body,
              );
              const watchedCalendar = await callScoped("get_watch_calendar", {
                ...calendarQuery,
                watchStatus: "watched",
              });
              assert.ok(
                watchedCalendar.body.includes('"state":"observed"') &&
                  watchedCalendar.body.includes("2027-01-07") &&
                  watchedCalendar.body.includes(
                    '"basis":"account-declared-watch-status"',
                  ),
                watchedCalendar.body,
              );
              const summary = await callScoped("get_monitoring_summary", {
                source,
                kind: "radarr",
              });
              assert.ok(
                summary.body.includes('"state":"observed"') &&
                  summary.body.includes('"diskEvidence":"not-checked"') &&
                  summary.body.includes('"state":"not-requested"'),
                summary.body,
              );
              const suggestions = await callScoped("get_monitoring_summary", {
                source,
                kind: "radarr",
                recommendations: true,
              });
              assert.ok(
                suggestions.body.includes('"effect":"advisory-only"') &&
                  suggestions.body.includes('"preferences":"checked"'),
                suggestions.body,
              );
              const noForeignRead = nativeHits.length;
              for (const [name, args] of [
                [
                  "get_grouped_calendar",
                  {
                    ...calendarQuery,
                    sources: [
                      { source, kind: "radarr" },
                      { source: foreign, kind: "radarr" },
                    ],
                  },
                ],
                [
                  "get_watch_calendar",
                  {
                    ...calendarQuery,
                    sources: [{ source: foreign, kind: "radarr" }],
                    watchStatus: "watched",
                  },
                ],
                [
                  "get_personal_calendar",
                  {
                    sonarrSource: foreign,
                    radarrSource: source,
                    window: calendarQuery.window,
                    listId: ownList,
                  },
                ],
              ]) {
                const denied = await callScoped(name, args);
                assert.ok(denied.body.includes('"isError":true'), denied.body);
              }
              assert.equal(nativeHits.length, noForeignRead);
              const profile = await callScoped(
                "read_local_arr_quality_profiles",
                { source, profileId: 11 },
              );
              assert.ok(
                profile.body.includes('"state":"observed"') &&
                  profile.body.includes("Fixture profile"),
                profile.body,
              );
              if (loadQualityApp())
                assert.ok(
                  profile.body.includes('"arrpilot/qualitySelection"'),
                  profile.body,
                );
              const wanted = await callScoped("read_local_arr_wanted_page", {
                source,
                mode: "missing",
              });
              assert.ok(
                wanted.body.includes('"state":"observed"') &&
                  wanted.body.includes("Synthetic missing movie"),
                wanted.body,
              );
              if (loadWantedApp())
                assert.ok(
                  wanted.body.includes('"arrpilot/wantedSelection"'),
                  wanted.body,
                );
              const metadata = await callScoped("search_local_radarr_titles", {
                source,
                query: { mode: "tmdb", id: 12345 },
              });
              assert.ok(
                metadata.body.includes('"state":"observed"') &&
                  metadata.body.includes("Synthetic metadata title"),
                metadata.body,
              );
              assert.doesNotMatch(
                metadata.body,
                /fixture\.invalid\/private|fixture-only-key/,
              );
              assert.ok(
                metadata.body.includes('"registration":"not-checked"'),
                metadata.body,
              );
              assert.equal(
                metadata.body.includes('"arrpilot/lookupSelection"'),
                loadMovieLookupApp() !== null,
              );
              const readMcpResult = (response) => {
                const event = response.body
                  .split("\n")
                  .find((line) => line.startsWith("data: "));
                const message = JSON.parse(
                  event ? event.slice(6) : response.body,
                );
                assert.ok(
                  message.result && !message.result.isError,
                  response.body,
                );
                return message.result.structuredContent;
              };
              const observedMetadata = readMcpResult(metadata);
              assert.equal(observedMetadata.pagination.page, 1);
              assert.equal(observedMetadata.pagination.total, 1);
              const beforeCachedMetadata = nativeHits.length;
              const cachedMetadata = await callScoped(
                "search_local_radarr_titles",
                {
                  source,
                  query: { mode: "tmdb", id: 12345 },
                  sessionId: observedMetadata.pagination.sessionId,
                  page: 1,
                  pageSize: 10,
                },
              );
              assert.deepEqual(readMcpResult(cachedMetadata), observedMetadata);
              const wrongMetadata = await callScoped(
                "search_local_radarr_titles",
                {
                  source,
                  query: { mode: "tmdb", id: 12346 },
                  sessionId: observedMetadata.pagination.sessionId,
                  page: 1,
                  pageSize: 10,
                },
              );
              assert.ok(
                /"isError":true|"error":/.test(wrongMetadata.body),
                wrongMetadata.body,
              );
              assert.equal(
                nativeHits.length,
                beforeCachedMetadata,
                "cached metadata must not dial the native service",
              );
              const verifyQuery = {
                source,
                query: { mode: "tmdb", id: 12345 },
                sessionId: observedMetadata.pagination.sessionId,
                page: 1,
                pageSize: 10,
                verifyPresenceId: 12345,
              };
              const wrongCandidate = await callScoped(
                "search_local_radarr_titles",
                { ...verifyQuery, verifyPresenceId: 12346 },
              );
              assert.ok(
                /"isError":true|"error":/.test(wrongCandidate.body),
                wrongCandidate.body,
              );
              assert.equal(nativeHits.length, beforeCachedMetadata);
              const lookupPresence = readMcpResult(
                await callScoped("search_local_radarr_titles", verifyQuery),
              );
              assert.deepEqual(
                lookupPresence.candidates,
                observedMetadata.candidates,
              );
              assert.equal(lookupPresence.presenceCheck.state, "registered");
              assert.equal(lookupPresence.presenceCheck.candidateId, 12345);
              assert.equal(lookupPresence.presenceCheck.nativeId, 42);
              assert.equal(lookupPresence.presenceCheck.fileState, "none");
              assert.equal(lookupPresence.presenceCheck.quality, null);
              assert.deepEqual(
                nativeHits.slice(beforeCachedMetadata).map((x) => x.path),
                [
                  "/private/api/v3/system/status",
                  "/private/api/v3/movie?tmdbId=12345",
                ],
              );
              const beforeExistingLookup = nativeHits.filter((hit) =>
                hit.path.includes("/movie/lookup?"),
              ).length;
              const existing = await callScoped("prepare_movie_addition", {
                source,
                tmdbId: 12345,
              });
              assert.equal(
                existing.body.includes('"arrpilot/preparationSelection"'),
                loadMoviePreparationApp() !== null,
              );
              assert.ok(
                existing.body.includes('"state":"existing"'),
                existing.body,
              );
              assert.ok(
                existing.body.includes("Synthetic private HTTP title"),
                existing.body,
              );
              assert.equal(
                nativeHits.filter((hit) => hit.path.includes("/movie/lookup?"))
                  .length,
                beforeExistingLookup,
                "already registered movie is not looked up again",
              );
              const prepared = await callScoped("prepare_movie_addition", {
                source,
                tmdbId: 12346,
                selection: {
                  profileId: 11,
                  folderId: 21,
                  tagIds: [],
                  minimumAvailability: "released",
                  mode: "unmonitored",
                },
              });
              assert.ok(
                prepared.body.includes('"state":"prepared"') &&
                  prepared.body.includes("Synthetic new metadata title"),
                prepared.body,
              );
              assert.doesNotMatch(
                prepared.body,
                /\/synthetic\/root|fixture-only-key/,
              );
              assert.ok(
                nativeHits.every((hit) => hit.method === "GET"),
                "metadata and preview never write",
              );
              const presence = await callScoped(
                "check_personal_list_presence",
                { source, listId: ownList, page: 1 },
              );
              assert.equal(presence.status, 200, presence.body);
              assert.ok(
                presence.body.includes('"state":"registered"'),
                presence.body,
              );
              assert.ok(
                !presence.body.includes('"isError":true'),
                presence.body,
              );
              const beforeForeignPresence = nativeHits.length;
              const foreignPresence = await callScoped(
                "check_personal_list_presence",
                { source: foreign, listId: ownList, page: 1 },
              );
              assert.ok(
                foreignPresence.body.includes('"isError":true'),
                foreignPresence.body,
              );
              assert.equal(nativeHits.length, beforeForeignPresence);
              const group = await callScoped("preview_quality_goal_group", {
                kind: "radarr-instance",
                source,
              });
              assert.equal(group.status, 200, group.body);
              assert.ok(
                group.body.includes('"state":"observed"') &&
                  group.body.includes('"tmdbId":12345'),
                group.body,
              );
              assert.ok(!group.body.includes('"isError":true'), group.body);
              const beforeForeignGroup = nativeHits.length;
              const foreignGroup = await callScoped(
                "preview_quality_goal_group",
                { kind: "radarr-instance", source: foreign },
              );
              assert.ok(
                foreignGroup.body.includes('"isError":true'),
                foreignGroup.body,
              );
              assert.equal(nativeHits.length, beforeForeignGroup);

              const dates = await callScoped("get_movie_release_dates", {
                source,
                tmdbId: 12345,
              });
              assert.equal(dates.status, 200, dates.body);
              assert.ok(dates.body.includes("2027-01-07"), dates.body);
              assert.ok(!dates.body.includes('"isError":true'), dates.body);
              for (const [name, args, marker] of [
                [
                  "get_library_statistics",
                  { sources: [source] },
                  '"view":"statistics"',
                ],
                [
                  "read_local_arr_download_queue",
                  { source, page: 1 },
                  '"state":"observed"',
                ],
                [
                  "read_local_arr_download_history",
                  { source, page: 1 },
                  '"state":"observed"',
                ],
              ]) {
                const response = await callScoped(name, args);
                assert.equal(response.status, 200, response.body);
                assert.ok(response.body.includes(marker), response.body);
                if (
                  name === "read_local_arr_download_queue" &&
                  loadDownloadQueueApp()
                ) {
                  assert.ok(
                    response.body.includes('"arrpilot/queueSelection"'),
                    response.body,
                  );
                  assert.ok(response.body.includes(source), response.body);
                }
                assert.ok(
                  !response.body.includes('"isError":true'),
                  response.body,
                );
              }
              assert.ok(
                nativeHits.some(
                  (hit) =>
                    hit.path === "/private/api/v3/queue?page=1&pageSize=25",
                ),
              );
              assert.ok(
                nativeHits.some((hit) =>
                  hit.path.startsWith("/private/api/v3/history?"),
                ),
              );
              const beforeObservations = nativeHits.length;
              for (const [name, args, marker] of [
                [
                  "get_instance_health",
                  { source, days: 1 },
                  '"state":"operational"',
                ],
                ["diagnose_instance", { source }, '"stored-observations-only"'],
                [
                  "get_download_observations",
                  { source, days: 1 },
                  '"state":"observed"',
                ],
                [
                  "get_library_growth",
                  { source, months: 3, page: 1 },
                  '"recordedDays":1',
                ],
                ["list_source_incidents", { source, days: 1 }, '"source"'],
                ["get_diagnostic_report", { source, days: 1 }, '"source"'],
              ]) {
                const response = await callScoped(name, args);
                assert.equal(response.status, 200, response.body);
                assert.ok(
                  response.body.includes(marker) &&
                    !response.body.includes('"isError":true'),
                  response.body,
                );
                assert.doesNotMatch(
                  response.body,
                  /fixture-only-key|radarr.fixture.invalid|synthetic\/root/,
                );
              }
              const foreignDiagnostic = await callScoped("diagnose_instance", {
                source: foreign,
              });
              assert.ok(
                foreignDiagnostic.body.includes('"isError":true'),
                foreignDiagnostic.body,
              );
              assert.doesNotMatch(
                foreignDiagnostic.body,
                /Foreign fixture|fixture-only-key|synthetic\/root/,
              );
              assert.equal(nativeHits.length, beforeObservations);
            } else {
              const beforeDenied = nativeHits.length;
              for (const args of [
                { source, page: 1, includeStatistics: true },
                { source, page: 1, includeFileCounts: true },
                { source, page: 1, includeReleaseDates: true },
              ]) {
                const response = await callScoped(
                  "read_local_arr_catalogue_page",
                  args,
                );
                assert.ok(
                  response.body.includes('"isError":true') ||
                    !response.body.includes("Synthetic private HTTP title"),
                  response.body,
                );
              }
              assert.equal(nativeHits.length, beforeDenied);
            }
          }
          await finishGrant();
          return;
        }
        next = await send(location.pathname + location.search);
        assert.ok(
          [302, 303].includes(next.status),
          JSON.stringify({
            status: next.status,
            path: location.pathname,
            body: next.body,
          }),
        );
      }
      assert.fail("No admitted client callback");
    } finally {
      if (backend) await new Promise((resolve) => backend.close(resolve));
      await runtime?.close();
      if (collect) assert.equal(closed, true);
      await new Promise((resolve) => edge.close(resolve));
    }
  },
);

test(
  "isolated direct private HTTP channel refuses public, redirects, repeat and oversized reads",
  { skip: !nativeHttp || !supported, timeout: 10000 },
  async (t) => {
    const seen = [];
    const server = createBackend((req, res) => {
      seen.push([
        req.method,
        req.url,
        req.headers["x-api-key"],
        req.headers.host,
      ]);
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/redirect")
        return res
          .writeHead(302, { Location: "http://127.0.0.1/forbidden" })
          .end();
      if (req.url === "/oversized") return res.end("x".repeat(800));
      return res.end("{}");
    }).listen(0, nativeAddress);
    await once(server, "listening");
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const port = server.address().port,
      connect = createProductionPrivateHttpArrReadChannel();
    const target = {
      address: nativeAddress,
      port,
      identity: "synthetic.fixture.invalid",
      secure: false,
    };
    const read = {
      method: "GET",
      path: "/approved",
      authority: `synthetic.fixture.invalid:${port}`,
      headers: { Accept: "application/json", "X-Api-Key": "fixture-only" },
    };
    const deadline = () => globalThis.AbortSignal.timeout(2000);
    for (const address of [
      "127.0.0.1",
      "169.254.169.254",
      "8.8.8.8",
      "synthetic.fixture.invalid",
    ]) {
      await assert.rejects(
        connect({ ...target, address }, deadline()),
        /unavailable/,
      );
    }
    assert.equal(seen.length, 0);
    let channel = await connect(target, deadline());
    assert.equal(channel.peer().address, nativeAddress);
    assert.equal(channel.peer().port, port);
    assert.equal((await channel.exchange(read, 1024, deadline())).status, 200);
    await assert.rejects(
      channel.exchange(read, 1024, deadline()),
      /unavailable/,
    );
    channel = await connect(target, deadline());
    assert.equal(
      (await channel.exchange({ ...read, path: "/redirect" }, 1024, deadline()))
        .status,
      302,
    );
    channel = await connect(target, deadline());
    await assert.rejects(
      channel.exchange({ ...read, path: "/oversized" }, 32, deadline()),
      /exceeded/,
    );
    assert.deepEqual(
      seen.map((hit) => hit.slice(0, 2)),
      [
        ["GET", "/approved"],
        ["GET", "/redirect"],
        ["GET", "/oversized"],
      ],
    );
    assert.ok(
      seen.every(
        (hit) => hit[2] === "fixture-only" && hit[3] === read.authority,
      ),
    );
  },
);
