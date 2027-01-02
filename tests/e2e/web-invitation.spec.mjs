import { createLocalVerifiedSeriesMonitoringPolicyChannel } from "../../apps/server/dist/network/local-verified-sonarr-series-monitoring-policy-channel.js";
import { createLocalVerifiedSeasonMonitoringPolicyChannel } from "../../apps/server/dist/network/local-verified-sonarr-season-monitoring-policy-channel.js";
import { createLocalVerifiedReleaseGrabChannel } from "../../apps/server/dist/network/local-verified-arr-release-grab-channel.js";
import { createLocalVerifiedTargetedSearchChannel } from "../../apps/server/dist/network/local-verified-arr-command-channel.js";
import { createLocalVerifiedMovieMonitoringChannel } from "../../apps/server/dist/network/local-verified-radarr-movie-monitoring-channel.js";
import { createLocalVerifiedEpisodeMonitoringChannel } from "../../apps/server/dist/network/local-verified-sonarr-episode-monitoring-channel.js";
import { createLocalVerifiedMovieAdditionChannel } from "../../apps/server/dist/network/local-verified-radarr-movie-addition-channel.js";
import { createLocalVerifiedSeriesAdditionChannel } from "../../apps/server/dist/network/local-verified-sonarr-series-addition-channel.js";
import { createLocalVerifiedArrChannel } from "../../apps/server/dist/network/local-verified-arr-channel.js";
import { Buffer } from "node:buffer";
import {
  createHash,
  createHmac,
  createSecretKey,
  randomUUID,
} from "node:crypto";
import { once } from "node:events";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  rm,
  writeFile,
} from "node:fs/promises";
import {
  createServer as backendServer,
  request as backendRequest,
} from "node:http";
import { createServer as edgeServer, request as edgeRequest } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "../../apps/server/test/local-preview-fixture.mjs";
import {
  makeFixtureCertificate,
  makeLoopbackMcpFixtureCertificate,
} from "../../apps/server/test/fixture-tls-material.mjs";
import { loadExternalSecretEnvelope } from "../../apps/server/dist/infrastructure/external-encryption-key.js";
import { assembleProductionWebRuntime } from "../../apps/server/dist/application/assemble-production-web-runtime.js";
import {
  acquireStartupDatabase,
  generateOfflineRecoveryCodes,
} from "../../packages/database/dist/index.mjs";
import { createWebInvitationEnrollment } from "../../apps/server/dist/application/web-invitation-enrollment.js";
import { createWebInvitationRoutes } from "../../apps/server/dist/http/web-invitation-routes.js";
import { createBoundedSerialOperationQueue } from "../../apps/server/dist/application/bounded-serial-operation-queue.js";
import { createLocalWebLoginRoutes } from "../../apps/server/dist/http/local-web-login-routes.js";
import { createPrivateWebLogin } from "../../apps/server/dist/application/private-web-login.js";
import { createWebPasswordReset } from "../../apps/server/dist/application/web-password-reset.js";
import { createWebPasswordResetRoutes } from "../../apps/server/dist/http/web-password-reset-routes.js";
import {
  hashPassword,
  verifyPassword,
} from "../../packages/security/src/password-hash.mjs";

import { resolveWebSession } from "../../apps/server/dist/application/resolve-web-session.js";
import { loadLocalWebPreviewBundle } from "../../apps/server/dist/infrastructure/local-web-preview-bundle.js";
const fixtureAdminSessionId = "f0000000-0000-4000-8000-000000000001";
const fixtureOtherSessionId = "f0000000-0000-4000-8000-000000000002";
import { readWebSessionDigest } from "../../packages/security/src/web-session-token.mjs";
import { generateRecoveryCodesOffline } from "../../packages/database/dist/account-recovery-codes.js";
// The public host-only wrapper deliberately does not forward a test clock.
// Import the real implementation directly for this fixture's synthetic clock.
import { openOfflineAccountAdministration } from "../../packages/database/dist/offline-account-admin.js";
import { createWebPasswordChange } from "../../apps/server/dist/application/web-password-change.js";
import { createWebRecoveryCodeManagement } from "../../apps/server/dist/application/web-recovery-code-management.js";
import { insertSessionAssuranceWithinWriter } from "../../packages/database/dist/mfa-policy-store.mjs";
import { createFirstFactorManagement } from "../../apps/server/dist/application/first-factor-management.js";
import { createOwnMfaLifecycle } from "../../apps/server/dist/application/own-mfa-lifecycle.js";
import { createWebCustomRoleAdministration } from "../../apps/server/dist/application/web-custom-role-administration.js";
import { insertCustomRoleDefinitionWithinWriter } from "../../packages/database/dist/custom-role-store.mjs";
import { createWebAccountAdministration } from "../../apps/server/dist/application/web-account-administration.js";
import { createWebPasskeyManagement } from "../../apps/server/dist/application/web-passkey-management.js";
import { createPasskeyRelyingParty } from "../../packages/database/dist/index.mjs";
import { fixtureAuthenticator } from "../../packages/database/test/webauthn-test-fixture.mjs";
const hostname = "invitation.arrpilot.example.com";
const address = "recipient@fixture.invalid";
const password = "An explicitly fictitious invitation passphrase";
const resetPassword = "An explicitly fictitious reset passphrase";
const oldPassword = "An explicitly fictitious existing password";
const resetTarget = "fixture-existing-recipient";

test.use({
  // Synthetic TLS only; browsers use the isolated HTTPS loopback edge.
  ignoreHTTPSErrors: true,
  trace: "off",
  screenshot: "off",
  video: "off",
  launchOptions: {
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {}),
    args: ["--no-proxy-server"],
  },
});
test.skip(
  process.platform !== "linux" || (process.geteuid?.() ?? 0) === 0,
  "Production fixture requires non-root Linux",
);

function codeFor(seed, at = Date.now()) {
  const bits = Array.from(seed, (c) =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"),
  ).join("");
  const key = Buffer.from(
    bits.match(/.{8}/gu).map((part) => Number.parseInt(part, 2)),
  );
  try {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
    const mac = createHmac("sha1", key).update(counter).digest();
    try {
      return String(
        (mac.readUInt32BE(mac.at(-1) & 15) & 0x7fffffff) % 1000000,
      ).padStart(6, "0");
    } finally {
      mac.fill(0);
    }
  } finally {
    key.fill(0);
  }
}

function resetCode(at = Date.now()) {
  const secret = Buffer.alloc(20, 43),
    counter = Buffer.alloc(8);
  try {
    counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
    const mac = createHmac("sha1", secret).update(counter).digest();
    try {
      return String(
        (mac.readUInt32BE(mac.at(-1) & 15) & 0x7fffffff) % 1000000,
      ).padStart(6, "0");
    } finally {
      mac.fill(0);
    }
  } finally {
    secret.fill(0);
  }
}

/**
 * Synthetic, local-only TLS Radarr fixture. The injected connector maps one
 * exact logical RFC1918 pin to the actual ephemeral loopback socket. It still
 * verifies the TLS certificate and identity, streams the real HTTP response,
 * and never sends any request to the logical fixture IP. This qualifies the
 * production application/read pipeline, not the physical network routing.
 */
async function connectFixtureMonitoring(
  verified,
  logical,
  port,
  identity,
  target,
  signal,
) {
  if (
    target.address !== logical ||
    target.port !== port ||
    target.identity !== identity ||
    !target.secure
  )
    throw Error("Unexpected synthetic monitoring route");
  const channel = await verified({ ...target, address: "127.0.0.1" }, signal);
  return {
    ...channel,
    peer() {
      const observed = channel.peer();
      if (
        observed.address !== "127.0.0.1" ||
        observed.port !== port ||
        !observed.tls?.authorized ||
        observed.tls.identity !== identity
      )
        throw Error("Unverified synthetic monitoring peer");
      return { ...observed, address: logical };
    },
  };
}
async function openMetadataRelay(
  cleanup,
  kind,
  allowWrites = false,
  releaseReview = false,
  allowMonitoring = false,
  allowTargeted = false,
  allowGrab = false,
  allowGroupMonitoring = false,
  allowPolicyMonitoring = false,
  allowSeriesGoals = false,
  allowNamedFilmGoals = false,
  allowSeriesAggregates = false,
) {
  const film = kind === "radarr",
    identity = kind + ".metadata.fixture.invalid",
    logicalAddress = film ? "192.168.10.2" : "192.168.10.4",
    native = film ? "movie" : "series",
    external = film ? "tmdb" : "tvdb",
    idKey = external + "Id",
    keyValue = film ? "fixture-source-key" : "fixture-series-key",
    version = film ? "7.0.3.10918" : "4.0.20.3014";
  const { key, cert, ca } = await makeFixtureCertificate(
    identity,
    "ArrPilot Metadata Fixture CA",
  );
  const hits = [],
    rejected = [],
    writes = [],
    registered = new Map();
  let profileLabel = "Fixture profile",
    lose = false;
  const monitorWrites = [];
  const policyWrites = [];
  const searchWrites = [];
  const grabWrites = [];
  let grabEvidenceBlocked = false;
  const seriesFixture = {
    id: 7,
    tvdbId: 42000,
    title: "Fictional series 01",
    year: 2020,
    monitored: allowTargeted,
    monitorNewItems: "none",
    qualityProfileId: 11,
    seriesType: "standard",
    seasonFolder: true,
    path: "/fixture/private/series",
    seasons: [{ seasonNumber: 1, monitored: true }],
    tags: [],
    statistics: { episodeFileCount: 1, episodeCount: 2, totalEpisodeCount: 2 },
  };
  const emptySeriesFixture = {
    ...seriesFixture,
    id: 8,
    tvdbId: 42001,
    title: "Fictional empty series 02",
    statistics: { episodeFileCount: 0, episodeCount: 0, totalEpisodeCount: 0 },
    seasons: [],
  };
  let aggregateMembershipChanged = false;
  const episodeFixture = [
    {
      id: 91,
      tvdbId: 42091,
      seriesId: 7,
      seasonNumber: 1,
      episodeNumber: 1,
      title: "Fictional episode",
      hasFile: true,
      episodeFileId: 701,
      monitored: true,
    },
    {
      id: 92,
      tvdbId: 42092,
      seriesId: 7,
      seasonNumber: 1,
      episodeNumber: 2,
      title: "Second synthetic episode",
      airDateUtc: "2020-01-02T10:00:00Z",
      hasFile: false,
      episodeFileId: 0,
      monitored: true,
    },
  ];
  const media = Array.from({ length: 12 }, (_, i) => ({
    [idKey]: 42000 + i,
    title: "Fictional metadata " + kind + " " + String(i + 1).padStart(2, "0"),
    year: 2020,
    originalTitle: "Original fiction",
    overview: "Synthetic synopsis for a metadata test",
    genres: ["Drama"],
    runtime: 120,
    ...(film
      ? { ratings: { tmdb: { value: 8.2, votes: 10 } } }
      : { ratings: { value: 7.8, votes: 10 } }),
    imdbId: "tt" + String(1000000 + i),
    id: 0,
    ...(film
      ? { status: "released", isExcluded: false }
      : {
          status: "continuing",
          seriesType: "standard",
          seasons: [
            { seasonNumber: 0 },
            { seasonNumber: 1 },
            { seasonNumber: 2 },
          ],
        }),
  }));
  const targetMovie = {
    ...media[0],
    id: 7,
    title: "Fictional missing film",
    monitored: true,
    hasFile: false,
    movieFileId: 0,
    qualityProfileId: 11,
    isAvailable: true,
  };
  const namedMovies = [
    { ...targetMovie, title: "Fictional film 01" },
    { ...targetMovie, id: 8, tmdbId: 42001, title: "Fictional film 02" },
  ];
  const namedCollection = {
    id: 3,
    tmdbId: 777,
    title: "Fictional collection",
    monitored: false,
    searchOnAdd: false,
    movies: namedMovies.map((m) => ({
      tmdbId: m.tmdbId,
      title: m.title,
      year: m.year,
      status: "released",
      isExisting: true,
      isExcluded: false,
    })),
  };
  const grabResults = Array.from({ length: film ? 2 : 3 }, (_, i) => ({
    approved: i !== 1,
    rejected: i === 1,
    temporarilyRejected: false,
    downloadAllowed: i !== 1,
    title:
      i === 0
        ? "Fictional precise " + kind + " release"
        : i === 1
          ? "Fictional rejected release"
          : "Fictional broader pack",
    guid: "synthetic-" + kind + "-release-guid-" + i,
    indexerId: 21 + i,
    indexer: "Synthetic indexer",
    protocol: "usenet",
    quality: { quality: { id: 5, name: "Fixture HD", resolution: 1080 } },
    size: 1024 * (i + 1),
    customFormatScore: i,
    rejections: i === 1 ? ["Sample"] : [],
    ...(film
      ? { mappedMovieId: 7, tmdbId: 42000 }
      : {
          mappedSeriesId: 7,
          mappedSeasonNumber: 1,
          mappedEpisodeNumbers: i === 2 ? [1, 2] : [2],
          fullSeason: i === 2,
          mappedEpisodeInfo:
            i === 2
              ? [
                  { id: 91, seasonNumber: 1, episodeNumber: 1 },
                  { id: 92, seasonNumber: 1, episodeNumber: 2 },
                ]
              : [{ id: 92, seasonNumber: 1, episodeNumber: 2 }],
        }),
  }));
  const relay = edgeServer({ key, cert, minVersion: "TLSv1.2" }, (req, res) => {
    const u = new globalThis.URL(req.url, "https://" + identity);
    if (
      allowGrab &&
      req.method === "POST" &&
      u.pathname === "/api/v3/release" &&
      !u.search &&
      req.headers["x-api-key"] === keyValue &&
      req.headers.host === identity + ":" + relay.address().port
    ) {
      let data = "";
      req.setEncoding("utf8");
      req.on("data", (chunk) => {
        data += chunk;
        if (data.length > 4096) req.destroy();
      });
      req.on("end", () => {
        try {
          const payload = JSON.parse(data),
            expected = {
              guid: grabResults[0].guid,
              indexerId: grabResults[0].indexerId,
            };
          if (JSON.stringify(payload) !== JSON.stringify(expected))
            throw Error("unexpected synthetic exact grab");
          grabWrites.push(payload);
          if (lose) {
            lose = false;
            res.destroy();
            return;
          }
          res
            .writeHead(200, {
              "Content-Type": "application/json",
              Connection: "close",
            })
            .end(JSON.stringify({ ...payload, shouldOverride: false }));
        } catch {
          rejected.push("POST-release");
          res.writeHead(409, { Connection: "close" }).end();
        }
      });
      return;
    }
    if (
      allowTargeted &&
      req.method === "POST" &&
      u.pathname === "/api/v3/command" &&
      !u.search &&
      req.headers["x-api-key"] === keyValue &&
      req.headers.host === identity + ":" + relay.address().port
    ) {
      let data = "";
      req.setEncoding("utf8");
      req.on("data", (chunk) => {
        data += chunk;
        if (data.length > 4096) req.destroy();
      });
      req.on("end", () => {
        try {
          const value = JSON.parse(data);
          const expected = film
            ? { name: "MoviesSearch", movieIds: [7] }
            : { name: "EpisodeSearch", episodeIds: [92] };
          if (JSON.stringify(value) !== JSON.stringify(expected))
            throw Error("Unexpected synthetic command");
          searchWrites.push(value);
          if (lose) {
            lose = false;
            res.destroy();
            return;
          }
          res
            .writeHead(201, {
              "Content-Type": "application/json",
              Connection: "close",
            })
            .end(
              JSON.stringify({
                id: 710 + searchWrites.length,
                name: value.name,
                body: film ? { movieIds: [7] } : { episodeIds: [92] },
                status: "queued",
                queued: new Date().toISOString(),
              }),
            );
        } catch {
          rejected.push("POST-command");
          res.writeHead(409, { Connection: "close" }).end();
        }
      });
      return;
    }
    if (
      allowPolicyMonitoring &&
      !film &&
      ((req.method === "PUT" && u.pathname === "/api/v3/series/editor") ||
        (req.method === "POST" && u.pathname === "/api/v3/seasonpass")) &&
      !u.search &&
      req.headers["x-api-key"] === keyValue &&
      req.headers.host === identity + ":" + relay.address().port
    ) {
      let data = "";
      req.setEncoding("utf8");
      req.on("data", (chunk) => {
        data += chunk;
        if (data.length > 4096) req.destroy();
      });
      req.on("end", () => {
        try {
          const value = JSON.parse(data),
            series = u.pathname.endsWith("/editor");
          if (series) {
            if (
              Object.keys(value).length !== 3 ||
              !Array.isArray(value.seriesIds) ||
              value.seriesIds.length !== 1 ||
              value.seriesIds[0] !== 7 ||
              value.moveFiles !== false ||
              (typeof value.monitored !== "boolean") ===
                !["all", "none"].includes(value.monitorNewItems)
            )
              throw Error("unexpected fixture policy");
            if (typeof value.monitored === "boolean")
              seriesFixture.monitored = value.monitored;
            else seriesFixture.monitorNewItems = value.monitorNewItems;
          } else {
            const row = value.series?.[0],
              season = row?.seasons?.[0];
            if (
              Object.keys(value).length !== 1 ||
              value.series.length !== 1 ||
              Object.keys(row).length !== 2 ||
              row.id !== 7 ||
              row.seasons.length !== 1 ||
              Object.keys(season).length !== 2 ||
              season.seasonNumber !== 1 ||
              typeof season.monitored !== "boolean"
            )
              throw Error("unexpected fixture season policy");
            seriesFixture.seasons[0].monitored = season.monitored;
          }
          policyWrites.push({ method: req.method, path: u.pathname, value });
          if (lose) {
            lose = false;
            res.destroy();
            return;
          }
          res
            .writeHead(202, {
              "Content-Type": "application/json",
              Connection: "close",
            })
            .end(JSON.stringify(series ? [seriesFixture] : {}));
        } catch {
          rejected.push("PUT-policy");
          res.writeHead(409, { Connection: "close" }).end();
        }
      });
      return;
    }
    if (
      allowMonitoring &&
      !film &&
      req.method === "PUT" &&
      u.pathname === "/api/v3/episode/monitor" &&
      !u.search &&
      req.headers["x-api-key"] === keyValue &&
      req.headers.host === identity + ":" + relay.address().port
    ) {
      let data = "";
      req.setEncoding("utf8");
      req.on("data", (chunk) => {
        data += chunk;
        if (data.length > 4096) req.destroy();
      });
      req.on("end", () => {
        try {
          const value = JSON.parse(data);
          if (
            Object.keys(value).length !== 2 ||
            !Array.isArray(value.episodeIds) ||
            !(allowGroupMonitoring
              ? value.episodeIds.length === 2 &&
                value.episodeIds[0] === 91 &&
                value.episodeIds[1] === 92
              : value.episodeIds.length === 1 && value.episodeIds[0] === 91) ||
            typeof value.monitored !== "boolean"
          )
            throw Error("invalid synthetic command");
          monitorWrites.push(value);
          for (const episode of episodeFixture.filter((e) =>
            value.episodeIds.includes(e.id),
          ))
            episode.monitored = value.monitored;
          if (lose) {
            lose = false;
            res.destroy();
            return;
          }
          res
            .writeHead(202, {
              "Content-Type": "application/json",
              Connection: "close",
            })
            .end(
              JSON.stringify(
                episodeFixture.filter((e) => value.episodeIds.includes(e.id)),
              ),
            );
        } catch {
          rejected.push("PUT");
          res.writeHead(409, { Connection: "close" }).end();
        }
      });
      return;
    }
    if (
      allowWrites &&
      req.method === "POST" &&
      u.pathname === "/api/v3/" + native &&
      !u.search &&
      req.headers["x-api-key"] === keyValue &&
      req.headers.host === identity + ":" + relay.address().port
    ) {
      let data = "";
      req.setEncoding("utf8");
      req.on("data", (chunk) => {
        data += chunk;
        if (data.length > 4096) req.destroy();
      });
      req.on("end", () => {
        try {
          const value = JSON.parse(data),
            candidate = media.find((row) => row[idKey] === value[idKey]);
          if (
            !candidate ||
            registered.has(value[idKey]) ||
            value[idKey] === 42000 ||
            value.rootFolderPath !== "/fixture/private/path" ||
            value.qualityProfileId !== 11 ||
            value.title !== candidate.title ||
            (!film &&
              (value.monitored !== false ||
                value.monitorNewItems !== "none" ||
                value.addOptions?.searchForMissingEpisodes !== false))
          )
            throw Error("unexpected synthetic payload");
          const response = { ...value, id: 500 + writes.length };
          writes.push(value);
          registered.set(value[idKey], response);
          if (lose) {
            lose = false;
            res.destroy();
            return;
          }
          res
            .writeHead(201, {
              "Content-Type": "application/json",
              Connection: "close",
            })
            .end(JSON.stringify(response));
        } catch {
          rejected.push("POST");
          res.writeHead(409, { Connection: "close" }).end();
        }
      });
      return;
    }
    let body;
    if (u.pathname === "/api/v3/system/status" && !u.search)
      body = { appName: film ? "Radarr" : "Sonarr", version };
    else if (
      allowGrab &&
      u.pathname === "/api/v3/release" &&
      u.search === (film ? "?movieId=7" : "?episodeId=92")
    )
      body = grabResults;
    else if (
      allowGrab &&
      u.pathname === "/api/v3/queue" &&
      u.search ===
        "?page=1&pageSize=25&" + (film ? "movieIds=7" : "seriesIds=7")
    ) {
      if (grabEvidenceBlocked) {
        res.writeHead(503, { Connection: "close" }).end();
        return;
      }
      body = { page: 1, pageSize: 25, totalRecords: 0, records: [] };
    } else if (
      allowGrab &&
      u.pathname === "/api/v3/history" &&
      u.search ===
        "?page=1&pageSize=25&sortKey=date&sortDirection=descending&" +
          (film
            ? "includeMovie=true&movieIds=7"
            : "includeSeries=true&includeEpisode=true&seriesIds=7&episodeId=92")
    )
      body = { page: 1, pageSize: 25, totalRecords: 0, records: [] };
    else if (
      allowTargeted &&
      u.pathname === "/api/v3/wanted/missing" &&
      u.search ===
        "?page=1&pageSize=25&monitored=true" +
          (film ? "" : "&includeSeries=true")
    )
      body = {
        page: 1,
        pageSize: 25,
        totalRecords: 1,
        records: [
          film ? targetMovie : { ...episodeFixture[1], series: seriesFixture },
        ],
      };
    else if (
      allowTargeted &&
      u.pathname === "/api/v3/wanted/cutoff" &&
      u.search ===
        "?page=1&pageSize=25&monitored=true" +
          (film ? "" : "&includeSeries=true")
    )
      body = { page: 1, pageSize: 25, totalRecords: 0, records: [] };
    else if (
      allowTargeted &&
      u.pathname === "/api/v3/wanted/missing" &&
      u.search ===
        "?page=1&pageSize=25&monitored=false" +
          (film ? "" : "&includeSeries=true")
    )
      body = { page: 1, pageSize: 25, totalRecords: 0, records: [] };
    else if (
      allowTargeted &&
      u.pathname === "/api/v3/queue" &&
      u.search === "?page=1&pageSize=25"
    )
      body = { page: 1, pageSize: 25, totalRecords: 0, records: [] };
    else if (
      allowTargeted &&
      film &&
      u.pathname === "/api/v3/movie/7" &&
      !u.search
    )
      body = targetMovie;
    else if (
      allowTargeted &&
      film &&
      u.pathname === "/api/v3/movie" &&
      !u.search
    )
      body = [targetMovie];
    else if (
      allowNamedFilmGoals &&
      film &&
      u.pathname === "/api/v3/movie" &&
      !u.search
    )
      body = namedMovies;
    else if (
      allowNamedFilmGoals &&
      film &&
      /^\/api\/v3\/movie\/(7|8)$/u.test(u.pathname) &&
      !u.search
    )
      body = namedMovies.find(
        (m) => m.id === Number(u.pathname.split("/").at(-1)),
      );
    else if (
      allowNamedFilmGoals &&
      film &&
      u.pathname === "/api/v3/movie" &&
      u.searchParams.size === 1 &&
      u.searchParams.has("tmdbId")
    )
      body = namedMovies.filter(
        (m) => m.tmdbId === Number(u.searchParams.get("tmdbId")),
      );
    else if (
      allowNamedFilmGoals &&
      film &&
      u.pathname === "/api/v3/collection" &&
      (!u.search || u.search === "?tmdbId=777")
    )
      body = [namedCollection];
    else if (
      allowSeriesGoals &&
      !film &&
      u.pathname === "/api/v3/series/7" &&
      !u.search
    )
      body = seriesFixture;
    else if (
      allowSeriesGoals &&
      !film &&
      u.pathname === "/api/v3/series" &&
      !u.search
    )
      body =
        allowSeriesAggregates && !aggregateMembershipChanged
          ? [seriesFixture, emptySeriesFixture]
          : [seriesFixture];
    else if (
      allowSeriesAggregates &&
      !film &&
      u.pathname === "/api/v3/series/8" &&
      !u.search &&
      !aggregateMembershipChanged
    )
      body = emptySeriesFixture;
    else if (
      allowSeriesAggregates &&
      !film &&
      u.pathname === "/api/v3/episode" &&
      u.search === "?seriesId=8" &&
      !aggregateMembershipChanged
    )
      body = [];
    else if (
      allowSeriesAggregates &&
      !film &&
      u.pathname === "/api/v3/series" &&
      u.searchParams.size === 1 &&
      u.searchParams.has("tvdbId")
    )
      body = [
        seriesFixture,
        ...(!aggregateMembershipChanged ? [emptySeriesFixture] : []),
      ].filter((v) => v.tvdbId === Number(u.searchParams.get("tvdbId")));
    else if (
      allowSeriesGoals &&
      !film &&
      u.pathname === "/api/v3/episode" &&
      u.search === "?seriesId=7"
    )
      body = episodeFixture;
    else if (
      allowSeriesGoals &&
      !film &&
      u.pathname === "/api/v3/episodefile/701" &&
      !u.search
    )
      body = {
        id: 701,
        seriesId: 7,
        seasonNumber: 1,
        size: 512,
        quality: { quality: { id: 5, name: "Fixture HD", resolution: 1080 } },
        customFormatScore: 5,
      };
    else if (
      allowTargeted &&
      !film &&
      u.pathname === "/api/v3/series/7" &&
      !u.search
    )
      body = seriesFixture;
    else if (
      allowTargeted &&
      !film &&
      u.pathname === "/api/v3/series" &&
      !u.search
    )
      body = [seriesFixture];
    else if (
      allowTargeted &&
      !film &&
      u.pathname === "/api/v3/episode" &&
      u.search === "?seriesId=7"
    )
      body = episodeFixture;
    else if (
      allowMonitoring &&
      !film &&
      u.pathname === "/api/v3/series/7" &&
      !u.search
    )
      body = seriesFixture;
    else if (
      allowMonitoring &&
      !film &&
      u.pathname === "/api/v3/series" &&
      !u.search
    )
      body = [seriesFixture];
    else if (
      allowMonitoring &&
      !film &&
      u.pathname === "/api/v3/episode" &&
      u.search === "?seriesId=7"
    )
      body = episodeFixture;
    else if (
      releaseReview &&
      !film &&
      u.pathname === "/api/v3/series" &&
      !u.search
    )
      body = [
        {
          ...media[0],
          id: 7,
          tvdbId: 42000,
          title: "Fictional series 01",
          monitored: true,
          qualityProfileId: 11,
          statistics: {
            episodeFileCount: 1,
            episodeCount: 2,
            totalEpisodeCount: 2,
          },
        },
      ];
    else if (
      releaseReview &&
      !film &&
      u.pathname === "/api/v3/episode" &&
      u.search === "?seriesId=7"
    )
      body = [
        {
          id: 91,
          seriesId: 7,
          seasonNumber: 1,
          episodeNumber: 1,
          title: "Fictional episode",
          hasFile: true,
          episodeFileId: 701,
          monitored: true,
        },
        {
          id: 92,
          seriesId: 7,
          seasonNumber: 1,
          episodeNumber: 2,
          title: "Second synthetic episode",
          hasFile: false,
          monitored: true,
        },
      ];
    else if (
      releaseReview &&
      !film &&
      u.pathname === "/api/v3/episodefile/701" &&
      !u.search
    )
      body = {
        id: 701,
        seriesId: 7,
        seasonNumber: 1,
        size: 512,
        quality: { quality: { id: 5, name: "Fixture HD", resolution: 1080 } },
        customFormatScore: 5,
      };
    else if (
      releaseReview &&
      !film &&
      u.pathname === "/api/v3/release" &&
      u.search === "?episodeId=91"
    )
      body = Array.from({ length: 3 }, (_, i) => ({
        approved: i !== 2,
        rejected: i === 2,
        temporarilyRejected: false,
        downloadAllowed: i !== 2,
        mappedSeriesId: 7,
        mappedSeasonNumber: 1,
        mappedEpisodeNumbers: i === 1 ? [1, 2] : [1],
        fullSeason: i === 1,
        title: [
          "Fictional episode release",
          "Fictional broad pack",
          "Fictional rejected release",
        ][i],
        quality: { quality: { id: 5, name: "Fixture HD", resolution: 1080 } },
        size: 1024 * (i + 1),
        protocol: "torrent",
        age: 2,
        customFormatScore: i,
        indexer: "Synthetic indexer",
        guid: "fictional-series-guid-" + i,
        downloadUrl: "https://fixture.invalid/private-url",
        rejections: i === 2 ? ["Sample"] : [],
      }));
    else if (
      u.pathname === "/api/v3/" + native + "/lookup" &&
      u.searchParams.size === 1
    ) {
      const term = u.searchParams.get("term");
      if (term === "Fictional metadata " + kind) body = media;
      else if (term?.startsWith(external + ":"))
        body = media.filter(
          (x) => x[idKey] === Number(term.slice(external.length + 1)),
        );
    } else if (
      u.pathname === "/api/v3/" + native &&
      u.searchParams.size === 1 &&
      u.searchParams.has(idKey)
    ) {
      const i = Number(u.searchParams.get(idKey));
      if (media.some((x) => x[idKey] === i))
        body = registered.has(i)
          ? [registered.get(i)]
          : i === 42000
            ? [
                {
                  ...media[0],
                  id: 7,
                  monitored: true,
                  qualityProfileId: 11,
                  hasFile: true,
                },
              ]
            : [];
    } else if (u.pathname === "/api/v3/qualityprofile" && !u.search)
      body = [
        {
          id: 11,
          name: profileLabel,
          ...(allowTargeted || allowSeriesGoals || allowNamedFilmGoals
            ? {
                cutoff: allowSeriesGoals ? 5 : 3,
                upgradeAllowed: true,
                items: [
                  {
                    id: 0,
                    name: null,
                    quality: {
                      id: allowSeriesGoals ? 5 : 3,
                      name: "HDTV-1080p",
                    },
                    allowed: true,
                    items: [],
                  },
                ],
                minFormatScore: 0,
                cutoffFormatScore: 0,
                minUpgradeFormatScore: 0,
                formatItems: [],
              }
            : {}),
        },
      ];
    else if (u.pathname === "/api/v3/rootfolder" && !u.search)
      body = [{ id: 12, path: "/fixture/private/path" }];
    else if (u.pathname === "/api/v3/tag" && !u.search)
      body = [{ id: 13, label: "Fixture tag" }];
    if (
      body === undefined ||
      req.method !== "GET" ||
      req.headers["x-api-key"] !== keyValue ||
      req.headers.host !== identity + ":" + relay.address().port
    ) {
      rejected.push(req.method);
      res.writeHead(403, { Connection: "close" }).end();
      return;
    }
    hits.push(req.url);
    res
      .writeHead(200, {
        "Content-Type": "application/json",
        Connection: "close",
      })
      .end(JSON.stringify(body));
  }).listen(0, "127.0.0.1");
  await once(relay, "listening");
  cleanup.push(async () => {
    relay.closeAllConnections();
    await new Promise((resolve) => relay.close(resolve));
  });
  const port = relay.address().port,
    verified = createLocalVerifiedArrChannel(ca),
    verifiedWrite = film
      ? createLocalVerifiedMovieAdditionChannel(ca)
      : createLocalVerifiedSeriesAdditionChannel(ca);
  return {
    url: "https://" + identity + ":" + port + "/",
    hits,
    rejected,
    writes,
    monitorWrites,
    policyWrites,
    connectSeriesPolicy: (target, signal) =>
      connectFixtureMonitoring(
        createLocalVerifiedSeriesMonitoringPolicyChannel(ca),
        logicalAddress,
        port,
        identity,
        target,
        signal,
      ),
    connectSeasonPolicy: (target, signal) =>
      connectFixtureMonitoring(
        createLocalVerifiedSeasonMonitoringPolicyChannel(ca),
        logicalAddress,
        port,
        identity,
        target,
        signal,
      ),
    searchWrites,
    grabWrites,
    changeFilmCollectionMembership() {
      if (!allowNamedFilmGoals || !film)
        throw Error("film membership fixture unavailable");
      namedCollection.movies.pop();
    },
    changeAggregateSeriesMembership() {
      if (!allowSeriesAggregates || film) throw Error("aggregate fixture");
      aggregateMembershipChanged = true;
    },
    changeSeriesMembership() {
      if (!allowSeriesGoals || film || episodeFixture.length !== 2)
        throw Error("fixture membership unavailable");
      episodeFixture.push({
        ...episodeFixture[1],
        id: 93,
        tvdbId: 42093,
        episodeNumber: 3,
        title: "New synthetic episode",
      });
      seriesFixture.statistics.episodeCount = 3;
      seriesFixture.statistics.totalEpisodeCount = 3;
    },
    setGrabEvidenceBlocked(value) {
      grabEvidenceBlocked = value;
    },
    connectGrab: (target, signal) =>
      connectFixtureMonitoring(
        createLocalVerifiedReleaseGrabChannel(ca),
        logicalAddress,
        port,
        identity,
        target,
        signal,
      ),
    connectSearch: (target, signal) =>
      connectFixtureMonitoring(
        createLocalVerifiedTargetedSearchChannel(ca),
        logicalAddress,
        port,
        identity,
        target,
        signal,
      ),
    connectMonitor: (target, signal) =>
      connectFixtureMonitoring(
        createLocalVerifiedEpisodeMonitoringChannel(ca),
        logicalAddress,
        port,
        identity,
        target,
        signal,
      ),
    changeProfile(label) {
      profileLabel = label;
    },
    loseNextResponse() {
      lose = true;
    },
    async connectWrite(target, signal) {
      if (
        !allowWrites ||
        target.address !== logicalAddress ||
        target.port !== port ||
        target.identity !== identity ||
        !target.secure
      )
        throw Error("Unexpected synthetic write route");
      const channel = await verifiedWrite(
        { ...target, address: "127.0.0.1" },
        signal,
      );
      return {
        ...channel,
        peer() {
          const observed = channel.peer();
          if (
            observed.address !== "127.0.0.1" ||
            observed.port !== port ||
            !observed.tls?.authorized ||
            observed.tls.identity !== identity
          )
            throw Error("Unverified synthetic write TLS peer");
          return { ...observed, address: logicalAddress };
        },
      };
    },
    async connect(target, signal) {
      if (
        target.address !== logicalAddress ||
        target.port !== port ||
        target.identity !== identity ||
        !target.secure
      )
        throw Error("Unexpected synthetic metadata route");
      const channel = await verified(
        { ...target, address: "127.0.0.1" },
        signal,
      );
      return {
        ...channel,
        peer() {
          const observed = channel.peer();
          if (
            observed.address !== "127.0.0.1" ||
            observed.port !== port ||
            !observed.tls?.authorized ||
            observed.tls.identity !== identity
          )
            throw Error("Unverified synthetic metadata TLS peer");
          return { ...observed, address: logicalAddress };
        },
      };
    },
  };
}

async function openBusinessCatalogueRelay(
  cleanup,
  allowMonitoring = false,
  allowGroupMonitoring = false,
) {
  const identity = "radarr.fixture.invalid",
    logicalAddress = "192.168.10.2";
  const { key, cert, ca } = await makeFixtureCertificate(
    identity,
    "ArrPilot Business Catalogue Fixture CA",
  );
  const hits = [],
    rejected = [];
  const monitorWrites = [];
  let failed = false,
    releaseHold = null;
  const movies = Array.from({ length: 21 }, (_, i) => ({
    id: 7 + i,
    tmdbId: 42000 + i,
    title: "Fictional film " + String(i + 1).padStart(2, "0"),
    year: 2020 + (i % 5),
    monitored: true,
    qualityProfileId: 11,
    hasFile: true,
    movieFileId: 700 + i,
    movieFile: {
      id: 700 + i,
      movieId: 7 + i,
      size: 1024 * (i + 1),
      quality: { quality: { id: 5, name: "Fixture HD", resolution: 1080 } },
      customFormatScore: 20,
    },
    path: "/fixture/private/path",
    rootFolderPath: "/fixture/private",
    minimumAvailability: "released",
    tags: [],
    ...(i === 0 ? { digitalRelease: "2027-01-02T00:00:00Z" } : {}),
  }));
  const history = Array.from({ length: 26 }, (_, i) => ({
    id: 900 + i,
    eventType:
      i % 3 === 0
        ? "downloadFailed"
        : i % 3 === 1
          ? "downloadFolderImported"
          : "grabbed",
    date: new Date(Date.UTC(2027, 0, 1, 1, 0) - i * 60000).toISOString(),
    movieId: movies[i % movies.length].id,
    movie: {
      id: movies[i % movies.length].id,
      title: movies[i % movies.length].title,
    },
    quality: { quality: { resolution: 1080 } },
    sourceTitle: "/fixture/private/history/path",
    downloadId: "fixture-private-transfer-" + i,
  }));
  const historyPath =
    /^\/api\/v3\/history\?page=(1|2)&pageSize=25&sortKey=date&sortDirection=descending&includeMovie=true(?:&eventType=(1|3|4|6|7|8|9))?$/u;
  const relay = edgeServer({ key, cert, minVersion: "TLSv1.2" }, (req, res) => {
    if (
      allowMonitoring &&
      req.method === "PUT" &&
      req.url === "/api/v3/movie/editor" &&
      req.headers["x-api-key"] === "fixture-source-key" &&
      req.headers.host === identity + ":" + relay.address().port
    ) {
      let data = "";
      req.setEncoding("utf8");
      req.on("data", (chunk) => {
        data += chunk;
        if (data.length > 4096) req.destroy();
      });
      req.on("end", () => {
        try {
          const value = JSON.parse(data);
          if (
            Object.keys(value).length !== 3 ||
            !Array.isArray(value.movieIds) ||
            value.movieIds.length !== 1 ||
            !(
              value.movieIds[0] === 7 ||
              (allowGroupMonitoring && value.movieIds[0] === 8)
            ) ||
            typeof value.monitored !== "boolean" ||
            value.moveFiles !== false
          )
            throw Error("invalid synthetic monitoring command");
          monitorWrites.push(value);
          const movie = movies.find((m) => m.id === value.movieIds[0]);
          movie.monitored = value.monitored;
          res
            .writeHead(200, {
              "Content-Type": "application/json",
              Connection: "close",
            })
            .end(JSON.stringify([movie]));
        } catch {
          rejected.push("PUT");
          res.writeHead(409, { Connection: "close" }).end();
        }
      });
      return;
    }
    const allowed =
      req.method === "GET" &&
      (historyPath.test(req.url) ||
        [
          "/api/v3/system/status",
          "/api/v3/movie",
          "/api/v3/qualityprofile",
          "/api/v3/queue?page=1&pageSize=25",
          "/api/v3/release?movieId=7",
        ].includes(req.url) ||
        (allowMonitoring &&
          (req.url === "/api/v3/movie?tmdbId=42000" ||
            (allowGroupMonitoring &&
              req.url === "/api/v3/movie?tmdbId=42001"))) ||
        movies.some(
          (m) =>
            req.url === `/api/v3/movie/${m.id}` ||
            req.url === `/api/v3/moviefile/${m.movieFileId}`,
        )) &&
      req.headers["x-api-key"] === "fixture-source-key" &&
      req.headers.host === identity + ":" + relay.address().port;
    if (!allowed) {
      rejected.push(req.method);
      res.writeHead(403, { Connection: "close" }).end();
      return;
    }
    hits.push(req.url);
    if (failed && req.url === "/api/v3/movie") {
      res.writeHead(503, { Connection: "close" }).end();
      return;
    }
    const historyRequest = historyPath.exec(req.url);
    const historyRows = historyRequest
      ? history.filter(
          (row) =>
            !historyRequest[2] ||
            row.eventType ===
              {
                1: "grabbed",
                3: "downloadFolderImported",
                4: "downloadFailed",
                6: "movieFileDeleted",
                7: "movieFolderImported",
                8: "movieFileRenamed",
                9: "downloadIgnored",
              }[historyRequest[2]],
        )
      : [];
    const body = historyRequest
      ? {
          page: Number(historyRequest[1]),
          pageSize: 25,
          totalRecords: historyRows.length,
          records: historyRows.slice(
            (Number(historyRequest[1]) - 1) * 25,
            Number(historyRequest[1]) * 25,
          ),
        }
      : allowMonitoring && req.url === "/api/v3/movie?tmdbId=42000"
        ? [movies[0]]
        : allowGroupMonitoring && req.url === "/api/v3/movie?tmdbId=42001"
          ? [movies[1]]
          : req.url === "/api/v3/release?movieId=7"
            ? Array.from({ length: 12 }, (_, i) => ({
                approved: i < 11,
                rejected: i === 11,
                temporarilyRejected: false,
                downloadAllowed: i < 11,
                mappedMovieId: 7,
                tmdbId: 42000,
                title: "Fictional release " + String(i + 1).padStart(2, "0"),
                quality: {
                  quality: { id: 5, name: "Fixture HD", resolution: 1080 },
                },
                size: 1024 * (i + 1),
                protocol: "torrent",
                age: 2,
                customFormatScore: i,
                indexer: "Synthetic indexer",
                guid: "private-fixture-guid-" + i,
                downloadUrl: "https://fixture.invalid/private-url",
                rejections: i === 11 ? ["Sample"] : [],
              }))
            : req.url === "/api/v3/system/status"
              ? { appName: "Radarr", version: "7.0.3.10918" }
              : req.url === "/api/v3/queue?page=1&pageSize=25"
                ? {
                    page: 1,
                    pageSize: 25,
                    totalRecords: 1,
                    records: [
                      {
                        id: 100,
                        title: "Fictional transfer",
                        status: "downloading",
                        trackedDownloadState: "downloading",
                        size: 1000,
                        sizeleft: 250,
                        protocol: "torrent",
                      },
                    ],
                  }
                : req.url === "/api/v3/qualityprofile"
                  ? [
                      {
                        id: 11,
                        name: "Fixture profile",
                        cutoff: 5,
                        upgradeAllowed: true,
                        items: [
                          {
                            id: 0,
                            name: null,
                            quality: { id: 5, name: "Fixture HD" },
                            allowed: true,
                            items: [],
                          },
                        ],
                        minFormatScore: -10,
                        cutoffFormatScore: 0,
                        minUpgradeFormatScore: 0,
                        formatItems: [],
                      },
                    ]
                  : (movies.find((m) => req.url === `/api/v3/movie/${m.id}`) ??
                    movies.find(
                      (m) => req.url === `/api/v3/moviefile/${m.movieFileId}`,
                    )?.movieFile ??
                    movies);
    const reply = () => {
      if (!res.destroyed)
        res
          .writeHead(200, {
            "Content-Type": "application/json",
            Connection: "close",
          })
          .end(JSON.stringify(body));
    };
    if (releaseHold && req.url === "/api/v3/release?movieId=7") {
      const current = releaseHold;
      releaseHold = null;
      current.arrived(reply);
    } else reply();
  }).listen(0, "127.0.0.1");
  await once(relay, "listening");
  cleanup.push(async () => {
    relay.closeAllConnections();
    await new Promise((resolve) => relay.close(resolve));
  });
  const port = relay.address().port,
    verified = createLocalVerifiedArrChannel(ca);
  return {
    url: "https://" + identity + ":" + port + "/",
    hits,
    rejected,
    monitorWrites,
    connectMonitor: (target, signal) =>
      connectFixtureMonitoring(
        createLocalVerifiedMovieMonitoringChannel(ca),
        logicalAddress,
        port,
        identity,
        target,
        signal,
      ),
    failCatalogue() {
      failed = true;
    },
    restoreCatalogue() {
      failed = false;
    },
    holdNextRelease() {
      if (releaseHold) throw Error("Synthetic release already held");
      return new Promise((resolve) => {
        releaseHold = { arrived: resolve };
      });
    },
    async connect(target, signal) {
      if (
        target.address !== logicalAddress ||
        target.port !== port ||
        target.identity !== identity ||
        !target.secure
      )
        throw Error("Unexpected synthetic Arr route");
      const channel = await verified(
        { ...target, address: "127.0.0.1" },
        signal,
      );
      return {
        ...channel,
        peer() {
          const observed = channel.peer();
          if (
            observed.address !== "127.0.0.1" ||
            observed.port !== port ||
            !observed.tls?.authorized ||
            observed.tls.identity !== identity
          )
            throw Error("Unverified synthetic TLS peer");
          return { ...observed, address: logicalAddress };
        },
      };
    },
  };
}

async function startFixture(
  production = false,
  resetMode = false,
  recoveryMode = false,
  sessionMode = false,
  extendedMode = false,
  passwordChangeMode = false,
  passkeyMode = false,
  webRecoveryMode = false,
  mfaPolicyMode = false,
  missingFactorResetMode = false,
  adminWebMode = false,
  customRoleMode = false,
) {
  // Only the production policy test performs a separate administrator
  // recovery-code sign-in. Browser owner-only scenarios need no extra proof.
  const nativeAdditionMode =
    customRoleMode === "source-context-native-addition";
  const metadataMode =
    customRoleMode === "source-context-metadata" || nativeAdditionMode;
  const releaseReviewMode = customRoleMode === "source-context-release-review";
  const groupMonitoringMode =
    customRoleMode === "source-context-group-monitoring";
  const policyMonitoringMode =
    customRoleMode === "source-context-policy-monitoring";
  const monitoringMode =
    customRoleMode === "source-context-native-monitoring" ||
    groupMonitoringMode ||
    policyMonitoringMode;
  const schedulerMode = customRoleMode === "source-context-scheduler";
  const goalScheduleMode = customRoleMode === "source-context-goal-schedule";
  const goalSeriesAggregateSchedulerMode =
    customRoleMode === "source-context-goal-series-aggregate-scheduler";
  const goalSeriesAggregateMode =
    customRoleMode === "source-context-goal-series-aggregates" ||
    goalSeriesAggregateSchedulerMode;
  let aggregateGoalCycle;
  const goalNamedSeriesScheduleMode =
    customRoleMode === "source-context-goal-named-series-schedule";
  const goalSeriesMode =
    customRoleMode === "source-context-goal-series" ||
    goalNamedSeriesScheduleMode ||
    goalSeriesAggregateMode;
  const goalFilmReferenceMode =
    customRoleMode === "source-context-goal-film-references";
  const goalGroupScheduleMode =
    customRoleMode === "source-context-goal-group-schedule";
  const goalGroupMode =
    customRoleMode === "source-context-goal-group" || goalGroupScheduleMode;
  const targetedMode =
    customRoleMode === "source-context-targeted-search" || schedulerMode;
  const grabMode = customRoleMode === "source-context-native-release-grab";
  const wantedPreferenceMode =
    customRoleMode === "source-context-wanted-preferences";
  const catalogueMode =
    metadataMode ||
    releaseReviewMode ||
    monitoringMode ||
    targetedMode ||
    grabMode ||
    wantedPreferenceMode ||
    goalScheduleMode ||
    goalGroupMode ||
    goalSeriesMode ||
    goalFilmReferenceMode ||
    customRoleMode === "source-context-catalogue" ||
    customRoleMode === "source-context-observations" ||
    customRoleMode === "source-context-receipts";
  const adminRecoveryMode = (production && mfaPolicyMode) || adminWebMode;
  const cleanup = [];
  const root = await mkdtemp(
    join(tmpdir(), "arrpilot-web-invitation-browser-"),
  );
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  let edge, backend, admitted;
  const close = async () => {
    if (edge) {
      edge.closeAllConnections();
      await new Promise((resolve) => edge.close(resolve));
    }
    if (backend) {
      backend.closeAllConnections();
      await new Promise((resolve) => backend.close(resolve));
    }
    await admitted?.close();
    for (const action of cleanup.reverse()) await action();
  };
  try {
    const catalogueRelay =
      production && catalogueMode
        ? goalFilmReferenceMode
          ? await openMetadataRelay(
              cleanup,
              "radarr",
              false,
              false,
              false,
              false,
              false,
              false,
              false,
              false,
              true,
            )
          : targetedMode || wantedPreferenceMode || grabMode
            ? await openMetadataRelay(
                cleanup,
                "radarr",
                false,
                false,
                false,
                true,
                grabMode,
              )
            : metadataMode
              ? await openMetadataRelay(cleanup, "radarr", nativeAdditionMode)
              : await openBusinessCatalogueRelay(
                  cleanup,
                  monitoringMode,
                  groupMonitoringMode,
                )
        : null;
    const seriesMetadataRelay =
      production &&
      (metadataMode ||
        releaseReviewMode ||
        monitoringMode ||
        targetedMode ||
        grabMode ||
        goalSeriesMode)
        ? await openMetadataRelay(
            cleanup,
            "sonarr",
            nativeAdditionMode,
            releaseReviewMode,
            monitoringMode,
            targetedMode || grabMode,
            grabMode,
            groupMonitoringMode,
            policyMonitoringMode,
            goalSeriesMode,
            false,
            goalSeriesAggregateMode,
          )
        : null;
    const seed = await localPreviewFixture(
      { after: (work) => cleanup.push(work) },
      {
        initializeSettings: true,
        previousSessionLifetimeMs: sessionMode ? 300000 : 60000,
        previousSessionId: sessionMode
          ? fixtureAdminSessionId
          : "prior-preview-session",
        factorAgeMs: adminRecoveryMode ? 90000 : 1000,
      },
    );
    const owner = seed.withDb(
      (db) =>
        db
          .prepare("SELECT email_normalized FROM user_accounts WHERE id=?")
          .get(seed.adminId).email_normalized,
    );
    const vault = await loadExternalSecretEnvelope(
      seed.env,
      "installation-v1",
      { privateFile: true },
    );
    if (resetMode || recoveryMode) {
      const hash = await hashPassword(oldPassword);
      const bytes = Buffer.alloc(20, 43);
      try {
        const envelope = vault.seal(bytes, {
          purpose: "totp",
          ownerId: resetTarget,
          recordId: "fixture-reset-factor",
        });
        if (!envelope) throw Error("fixture factor");
        seed.withDb((db) => {
          const now = Date.now();
          db.prepare(
            "INSERT INTO user_accounts VALUES(?,?,1,'observer',CURRENT_TIMESTAMP)",
          ).run(resetTarget, address);
          db.prepare(
            "INSERT INTO account_password_credentials VALUES(?,?,?)",
          ).run(resetTarget, hash, now - 30000);
          if (!missingFactorResetMode)
            db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,?)").run(
              "fixture-reset-factor",
              resetTarget,
              envelope,
              now - 60000,
              now - 30000,
              0,
            );
          db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
            sessionMode ? fixtureOtherSessionId : "fixture-reset-session",
            resetTarget,
            Buffer.alloc(32, 8),
            now - 1000,
            now,
            now + (sessionMode ? 300000 : 60000),
          );
          if (
            !insertSessionAssuranceWithinWriter(
              db,
              sessionMode ? fixtureOtherSessionId : "fixture-reset-session",
              resetTarget,
              missingFactorResetMode ? "password-only" : "mfa",
            )
          )
            throw Error("fixture observer evidence");
        });
      } finally {
        bytes.fill(0);
      }
    }
    let adminBackupCode;
    if (adminRecoveryMode) {
      const prior = Date.now() - 60000;
      const codes = await generateRecoveryCodesOffline(
        seed.file,
        owner,
        seed.password,
        localPreviewFixtureCode(Math.floor(prior / 30000)),
        vault.open,
        new globalThis.AbortController().signal,
        () => prior,
      );
      if (!codes || codes.length !== 10) throw Error("fixture admin recovery");
      adminBackupCode = codes[0];
    }
    let backupCode, backupCodes;

    if (recoveryMode) {
      const prior = Date.now() - 30000;
      const codes = passwordChangeMode
        ? await generateRecoveryCodesOffline(
            seed.file,
            address,
            oldPassword,
            resetCode(prior),
            vault.open,
            new globalThis.AbortController().signal,
            () => prior,
          )
        : await generateOfflineRecoveryCodes(
            seed.file,
            address,
            oldPassword,
            resetCode(),
            vault.open,
            new globalThis.AbortController().signal,
          );
      if (!codes || codes.length !== 10)
        throw Error("fixture recovery codes unavailable");
      backupCode = codes[0];
      backupCodes = codes;
    }
    // The setup-only operator proof uses the same fixed clock as its TOTP.
    // Password verification can otherwise straddle the synthetic prior slot.
    // Production browser/session clocks are unchanged.
    const operatorNow = Date.now() - 30000;
    const local = recoveryMode
      ? null
      : await openOfflineAccountAdministration(
          seed.file,
          new globalThis.AbortController().signal,
          adminRecoveryMode ? () => operatorNow : Date.now,
        );
    let invitation;
    try {
      if (local) {
        if (
          !(await local.begin(
            owner,
            seed.password,
            adminRecoveryMode
              ? localPreviewFixtureCode(Math.floor(operatorNow / 30000))
              : localPreviewFixtureCode(),
            vault.open,
          ))
        )
          throw Error("fixture operator unavailable");
        invitation = resetMode
          ? await local.issuePasswordReset(address)
          : await local.issueInvitation(address, "observer");
        if (!invitation) throw Error("fixture invitation unavailable");
      }
    } finally {
      await local?.close();
    }
    if (customRoleMode) {
      const target = "fixture-custom-role-target",
        source = "arr-11111111-1111-4111-8111-111111111111",
        hash = await hashPassword("A fictitious role target password");
      seed.withDb((db) => {
        db.exec("BEGIN IMMEDIATE");
        const now = Date.now();
        if (
          !insertCustomRoleDefinitionWithinWriter(
            db,
            "custom:family",
            [
              "library:read",
              "media:search",
              ...(nativeAdditionMode
                ? ["media:add", "series:add"]
                : metadataMode
                  ? []
                  : ["media:add"]),
              ...(catalogueMode && !metadataMode
                ? [
                    "quality:read",
                    "statistics:read",
                    "downloads:read",
                    "calendar:read",
                    "preferences:read",
                    "preferences:write",
                    ...(releaseReviewMode ? ["releases:search"] : []),
                    ...(targetedMode
                      ? ["releases:search", "downloads:write"]
                      : []),
                    ...(grabMode ? ["releases:search", "release:grab"] : []),
                    ...(monitoringMode
                      ? ["movie:monitor", "series:monitor"]
                      : []),
                    ...(customRoleMode === "source-context-observations"
                      ? ["health:read", "history:read", "diagnostics:read"]
                      : []),
                    ...(customRoleMode === "source-context-receipts"
                      ? ["health:read", "history:read", "supervision:read"]
                      : []),
                  ]
                : []),
            ],
            now - 1000,
          )
        )
          throw Error("custom role fixture");
        db.prepare(
          "INSERT INTO user_accounts VALUES(?,?,1,'custom:family',CURRENT_TIMESTAMP)",
        ).run(target, "custom-family@fixture.invalid");
        db.prepare(
          "INSERT INTO account_password_credentials VALUES(?,?,?)",
        ).run(target, hash, now - 1000);
        if (nativeAdditionMode || monitoringMode || targetedMode || grabMode) {
          const material = Buffer.alloc(20, 43),
            factor = "fixture-native-addition-factor";
          try {
            db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,?)").run(
              factor,
              target,
              vault.seal(material, {
                purpose: "totp",
                ownerId: target,
                recordId: factor,
              }),
              now - 60000,
              now - 30000,
              0,
            );
          } finally {
            material.fill(0);
          }
        }
        db.prepare("INSERT INTO arr_instances VALUES(?,?,?,1)").run(
          source,
          "radarr",
          "Fixture Radarr",
        );
        db.prepare(
          "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
        ).run(
          source,
          catalogueRelay?.url ?? "https://radarr.fixture.invalid/",
          vault.seal(Buffer.from("fixture-source-key"), {
            purpose: "arr-api-key",
            ownerId: "arrpilot-instance",
            recordId: source,
          }),
          "192.168.10.2",
          "7.0.3.10918",
          now - 1000,
          "a0000000-0000-4000-8000-000000000001",
        );
        if (customRoleMode === "source-context-observations") {
          const activation = "a0000000-0000-4000-8000-000000000001";
          db.prepare(
            "INSERT INTO arr_health_observations(instance_id,activation_id,observed_at_ms,slot,state,latency_ms) VALUES(?,?,?,?,?,?)",
          ).run(
            source,
            activation,
            now,
            Math.floor(now / 60000),
            "degraded",
            250,
          );
          db.prepare(
            "INSERT INTO arr_health_alerts(id,instance_id,activation_id,code,opened_at_ms,last_seen_ms,closed_at_ms,resolution) VALUES(?,?,?,?,?,?,NULL,NULL)",
          ).run(
            "a4444444-4444-4444-8444-444444444444",
            source,
            activation,
            "native-health-warning",
            now,
            now,
          );
        }
        db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,'read')").run(
          seed.adminId,
          source,
        );
        if (customRoleMode === "native")
          db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,'write')").run(
            target,
            source,
          );
        if (customRoleMode === "source-context" || catalogueMode) {
          db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,?)").run(
            target,
            source,
            nativeAdditionMode || monitoringMode || targetedMode || grabMode
              ? "write"
              : "read",
          );
          const foreign = "arr-22222222-2222-4222-8222-222222222222";
          db.prepare("INSERT INTO arr_instances VALUES(?,?,?,1)").run(
            foreign,
            "sonarr",
            "Hidden Fixture Sonarr",
          );
          db.prepare(
            "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
          ).run(
            foreign,
            "https://sonarr.fixture.invalid/",
            vault.seal(Buffer.from("fixture-foreign-key"), {
              purpose: "arr-api-key",
              ownerId: "arrpilot-instance",
              recordId: foreign,
            }),
            "192.168.10.3",
            "4.0.13.2932",
            now - 1000,
            "a0000000-0000-4000-8000-000000000002",
          );
        }
        if (
          (metadataMode ||
            releaseReviewMode ||
            monitoringMode ||
            targetedMode ||
            grabMode ||
            goalSeriesMode) &&
          seriesMetadataRelay
        ) {
          const series = "arr-33333333-3333-4333-8333-333333333333";
          db.prepare("INSERT INTO arr_instances VALUES(?,?,?,1)").run(
            series,
            "sonarr",
            "Fixture Sonarr",
          );
          db.prepare(
            "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
          ).run(
            series,
            seriesMetadataRelay.url,
            vault.seal(Buffer.from("fixture-series-key"), {
              purpose: "arr-api-key",
              ownerId: "arrpilot-instance",
              recordId: series,
            }),
            "192.168.10.4",
            "4.0.20.3014",
            now - 1000,
            "a0000000-0000-4000-8000-000000000003",
          );
          db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,?)").run(
            target,
            series,
            nativeAdditionMode || monitoringMode || targetedMode || grabMode
              ? "write"
              : "read",
          );
          db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,?)").run(
            seed.adminId,
            series,
            targetedMode ? "read" : "write",
          );
        }
        if (customRoleMode === "source-context-receipts") {
          const activation = "a0000000-0000-4000-8000-000000000001";
          for (const [owner, num] of [
            [target, 22],
            [seed.adminId, 1],
          ]) {
            const epoch = randomUUID();
            db.prepare(
              "INSERT INTO arr_release_grab_grants VALUES(?,?,?,?,?)",
            ).run(owner, source, activation, epoch, now - 3000);
            for (let i = 1; i <= num; i++) {
              const id = randomUUID(),
                at = now - 2000 + i,
                movie = owner === target ? i : 999;
              db.prepare(
                "INSERT INTO arr_command_intents(id,creator_id,instance_id,operation,channel,target_kind,media_id,item_id,tmdb_id,state,reason,created_at_ms,updated_at_ms,source_activation_id,release_grab_write_epoch) VALUES(?,?,?,'release-grab',?,'film',?,?,?,'cancelled-before-dispatch','actor-cancelled',?,?,?,?)",
              ).run(
                id,
                owner,
                source,
                i % 2 ? "web" : "mcp",
                movie,
                movie,
                movie + 100,
                at,
                at + 1,
                activation,
                epoch,
              );
              db.prepare(
                "INSERT INTO arr_command_events(command_id,observed_at_ms,state,reason,origin) VALUES(?,?,'reserved','confirmed-intent','actor'),(?,?,'cancelled-before-dispatch','actor-cancelled','actor')",
              ).run(id, at, id, at + 1);
            }
            db.prepare(
              "DELETE FROM arr_release_grab_grants WHERE user_id=? AND instance_id=?",
            ).run(owner, source);
          }
          db.prepare(
            "INSERT INTO arr_notification_preferences VALUES(?,?,'health','individual')",
          ).run(target, source);
          for (let i = 0; i < 31; i++) {
            const id = randomUUID();
            db.prepare(
              "INSERT INTO arr_notification_events VALUES(?,?,?,?,?,?,?,?,?,?)",
            ).run(
              id,
              "fixture-notice-" + i,
              source,
              activation,
              "health",
              "native-health-warning",
              "opened",
              "warning",
              now - 1000 + i,
              null,
            );
            if (i === 0)
              db.prepare(
                "INSERT INTO arr_notification_reads VALUES(?,?,?)",
              ).run(target, id, now);
          }
          db.prepare(
            "INSERT INTO arr_download_notification_preferences VALUES(?,?,'internal','individual',?)",
          ).run(target, source, now - 3000);
          db.prepare(
            "INSERT INTO arr_notification_events VALUES(?,?,?,?,?,?,?,?,?,?)",
          ).run(
            randomUUID(),
            "fixture-download",
            source,
            activation,
            "download",
            "download-queue-blocked",
            "opened",
            "warning",
            now - 500,
            null,
          );
          const calendarId = randomUUID();
          db.prepare(
            "INSERT INTO arr_calendar_notification_preferences VALUES(?,?,'calendar-date-changed','internal','individual',?)",
          ).run(target, source, now - 3000);
          db.prepare(
            "INSERT INTO arr_notification_events VALUES(?,?,?,?,?,?,?,?,?,?)",
          ).run(
            calendarId,
            "fixture-calendar",
            source,
            activation,
            "calendar",
            "calendar-date-changed",
            "available",
            "info",
            now - 400,
            null,
          );
          db.prepare(
            "INSERT INTO arr_calendar_notification_details VALUES(?,'movie',1,NULL,NULL,NULL,'Film de démonstration','digital','2027-01-08','2027-01-12')",
          ).run(calendarId);
        }
        db.exec("COMMIT");
      });
    }
    const data = join(root, "data"),
      backups = join(root, "backups"),
      file = join(data, "arrpilot.sqlite");
    await mkdir(data, { mode: 0o700 });
    await mkdir(backups, { mode: 0o700 });
    seed.withDb((db) => db.exec("PRAGMA wal_checkpoint(TRUNCATE)"));
    await copyFile(seed.file, file);
    await chmod(file, 0o600);
    const { key, cert, ca } = production
      ? await makeFixtureCertificate(hostname)
      : passkeyMode
        ? await makeFixtureCertificate("localhost")
        : await makeLoopbackMcpFixtureCertificate();
    const targets = [];
    edge = edgeServer({ key, cert }, (req, res) => {
      if (!backend) return res.writeHead(503).end();
      // Only paths (never sensitive request bodies or headers) are collected.
      targets.push(req.url);
      const outgoing = backendRequest(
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
            "x-forwarded-for": "192.0.2.10",
          },
        },
        (reply) => {
          res.writeHead(reply.statusCode, reply.headers);
          reply.pipe(res);
        },
      );
      outgoing.on("error", () => {
        if (!res.headersSent) res.writeHead(503).end();
      });
      req.pipe(outgoing);
    }).listen(0, "127.0.0.1");
    await once(edge, "listening");
    const origin =
      "https://" +
      (production ? hostname : passkeyMode ? "localhost" : "127.0.0.1") +
      ":" +
      edge.address().port;
    const contextApproval = join(root, "fixture-source-context.json");
    if (production && (customRoleMode === "source-context" || catalogueMode)) {
      const pin = (draftId, baseUrl, address, key) => ({
        draftId,
        baseUrl,
        address,
        keySha256: createHash("sha256").update(key).digest("hex"),
      });
      await writeFile(
        contextApproval,
        JSON.stringify({
          version: 1,
          sources: [
            pin(
              "arr-11111111-1111-4111-8111-111111111111",
              catalogueRelay?.url ?? "https://radarr.fixture.invalid/",
              "192.168.10.2",
              "fixture-source-key",
            ),
            pin(
              "arr-22222222-2222-4222-8222-222222222222",
              "https://sonarr.fixture.invalid/",
              "192.168.10.3",
              "fixture-foreign-key",
            ),
            ...(seriesMetadataRelay
              ? [
                  pin(
                    "arr-33333333-3333-4333-8333-333333333333",
                    seriesMetadataRelay.url,
                    "192.168.10.4",
                    "fixture-series-key",
                  ),
                ]
              : []),
          ],
        }),
        { mode: 0o600 },
      );
    }
    if (production)
      admitted = await assembleProductionWebRuntime(
        {
          ARRPILOT_RUNTIME_MODE: "production",
          ARRPILOT_PUBLIC_URL: origin,
          ARRPILOT_BIND_IP: "127.0.0.1",
          ARRPILOT_PORT: "8080",
          ARRPILOT_TRUST_PROXY: "127.0.0.1",
          ARRPILOT_DATA_PATH: data,
          ARRPILOT_BACKUP_PATH: backups,
          ARRPILOT_ENCRYPTION_KEY_FILE: seed.env.ARRPILOT_ENCRYPTION_KEY_FILE,
          ARRPILOT_SESSION_SECRET: "cd".repeat(32),
          ...(nativeAdditionMode
            ? { ARRPILOT_PRODUCTION_NATIVE_ADDITIONS: "1" }
            : {}),
          ...(monitoringMode
            ? { ARRPILOT_PRODUCTION_NATIVE_MONITORING: "1" }
            : {}),
          ...(groupMonitoringMode
            ? { ARRPILOT_PRODUCTION_GROUP_MONITORING: "1" }
            : {}),
          ...(policyMonitoringMode
            ? { ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY: "1" }
            : {}),
          ...(targetedMode ? { ARRPILOT_PRODUCTION_TARGETED_SEARCH: "1" } : {}),
          ...(schedulerMode ? { ARRPILOT_PRODUCTION_SCHEDULER: "1" } : {}),
          ...(goalScheduleMode ||
          goalGroupScheduleMode ||
          goalNamedSeriesScheduleMode ||
          goalSeriesAggregateSchedulerMode
            ? { ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER: "1" }
            : {}),
          ...(goalNamedSeriesScheduleMode || goalSeriesAggregateSchedulerMode
            ? { ARRPILOT_PRODUCTION_QUALITY_GOAL_NAMED_SCHEDULER: "1" }
            : {}),
          ...(goalFilmReferenceMode
            ? { ARRPILOT_PRODUCTION_QUALITY_GOAL_FILM_REFERENCES: "1" }
            : {}),
          ...(goalSeriesAggregateSchedulerMode
            ? {
                ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATE_SCHEDULER:
                  "1",
              }
            : {}),
          ...(goalSeriesAggregateMode
            ? { ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATES: "1" }
            : {}),
          ...(goalSeriesMode
            ? { ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES: "1" }
            : {}),
          ...(goalGroupMode
            ? { ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS: "1" }
            : {}),
          ...(goalGroupScheduleMode
            ? { ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUP_SCHEDULER: "1" }
            : {}),
          ...(grabMode ? { ARRPILOT_PRODUCTION_RELEASE_GRAB: "1" } : {}),
          ...(customRoleMode === "source-context" || catalogueMode
            ? { ARRPILOT_SOURCE_APPROVAL_FILE: contextApproval }
            : {}),
        },
        undefined,
        catalogueRelay
          ? {
              ...(goalSeriesAggregateSchedulerMode
                ? {
                    scheduleQualityGoals(cycle, interval) {
                      if (interval !== 60000)
                        throw Error("unexpected scheduler interval");
                      aggregateGoalCycle = () =>
                        cycle(globalThis.AbortSignal.timeout(90000));
                      return {
                        async close() {},
                        available: () => true,
                        snapshot: () => ({}),
                      };
                    },
                  }
                : {}),
              ...(nativeAdditionMode
                ? {
                    connectPrivateMovieAddition: catalogueRelay.connectWrite,
                    connectPrivateSeriesAddition:
                      seriesMetadataRelay.connectWrite,
                  }
                : {}),
              ...(monitoringMode
                ? {
                    connectPrivateMovieMonitoring:
                      catalogueRelay.connectMonitor,
                    connectPrivateEpisodeMonitoring:
                      seriesMetadataRelay.connectMonitor,
                  }
                : {}),
              ...(policyMonitoringMode
                ? {
                    connectPrivateSeriesMonitoringPolicy:
                      seriesMetadataRelay.connectSeriesPolicy,
                    connectPrivateSeasonMonitoringPolicy:
                      seriesMetadataRelay.connectSeasonPolicy,
                  }
                : {}),
              ...(targetedMode
                ? {
                    connectPrivateTargetedSearch: (target, signal) =>
                      target.address === "192.168.10.4"
                        ? seriesMetadataRelay.connectSearch(target, signal)
                        : catalogueRelay.connectSearch(target, signal),
                  }
                : {}),
              ...(grabMode
                ? {
                    connectPrivateReleaseGrab: (target, signal) =>
                      target.address === "192.168.10.4"
                        ? seriesMetadataRelay.connectGrab(target, signal)
                        : catalogueRelay.connectGrab(target, signal),
                  }
                : {}),
              connectPrivateArrRead: (target, signal) =>
                target.address === "192.168.10.4" && seriesMetadataRelay
                  ? seriesMetadataRelay.connect(target, signal)
                  : catalogueRelay.connect(target, signal),
            }
          : {},
      );
    else {
      // The browser fixture uses HTTPS loopback so it never needs DNS or an
      // external proxy. The production-only DNS/installation admission is
      // exercised separately by the trusted real TLS request test below.
      const lease = await acquireStartupDatabase(file);
      if (lease.status !== "verified")
        throw Error("fixture startup lease unavailable");
      const queue = createBoundedSerialOperationQueue();
      const enrollment = createWebInvitationEnrollment(
        lease,
        vault,
        (operation) => queue.run(null, operation),
      );
      const cookieBindingKey = createSecretKey(Buffer.alloc(32, 11));
      const edgeOptions = {
        origin,
        proxyAddresses: ["127.0.0.1"],
        cookieBindingKey,
      };
      const route = createWebInvitationRoutes(edgeOptions, enrollment);
      const reset = createWebPasswordReset(lease, vault.open, (operation) =>
        queue.run(null, operation),
      );
      const resetRoute = createWebPasswordResetRoutes(edgeOptions, reset);

      const login = createPrivateWebLogin(
        lease,
        vault.open,
        {},
        mfaPolicyMode ? vault : undefined,
      );
      const accountAdmin = adminWebMode
        ? createWebAccountAdministration(lease, vault.open, (op) =>
            queue.run(null, op),
          )
        : null;
      const roleAdmin = customRoleMode
        ? createWebCustomRoleAdministration(lease, vault.open, (op) =>
            queue.run(null, op),
          )
        : null;
      const firstFactor = mfaPolicyMode
        ? createFirstFactorManagement(lease, vault, (op) => queue.run(null, op))
        : null;
      const lifecycle = mfaPolicyMode
        ? createOwnMfaLifecycle(lease, vault.open, (op) => queue.run(null, op))
        : null;
      const page = sessionMode ? await loadLocalWebPreviewBundle() : null;
      const issued = new Set();
      const change = passwordChangeMode
        ? createWebPasswordChange(lease, vault.open, (operation) =>
            queue.run(null, operation),
          )
        : null;
      const webRecovery = webRecoveryMode
        ? createWebRecoveryCodeManagement(lease, vault.open, (op) =>
            queue.run(null, op),
          )
        : null;
      const rp = passkeyMode ? await createPasskeyRelyingParty(origin) : null;
      const passkeys = rp
        ? createWebPasskeyManagement(lease, vault.open, rp, (operation) =>
            queue.run(null, operation),
          )
        : null;
      const web = createLocalWebLoginRoutes({
        port: 8080,
        trustedEdge: edgeOptions,
        login: passkeys
          ? {
              ...login,
              beginPasskeyBrowser: (peer, token) =>
                login.beginPasskeyBrowser(peer, token, rp),
            }
          : login,
        resolveSession: sessionMode
          ? async (token) => {
              const session = await resolveWebSession(
                token,
                lease.readWebSession,
              );
              if (session) issued.add(token);
              else issued.delete(token);
              return session;
            }
          : async () => null,
        revokeSession: async () => false,
        ...(sessionMode
          ? {
              isSessionIssued: (token) => issued.has(token),
              readLocalWebSessions: lease.readLocalWebSessions,
              ...(adminWebMode
                ? {
                    readLocalAccountDirectory: lease.readLocalAccountDirectory,
                    webAccountAdministration: {
                      read: (actor, digest) =>
                        lease.readWebAdminInvitations(actor, digest),
                      mutate: (...args) => accountAdmin.mutate(...args),
                    },
                  }
                : {}),
              ...(customRoleMode
                ? {
                    webCustomRoleAdministration: {
                      read: (actor, digest, page) =>
                        lease.readWebRoleAdministrationSnapshot(
                          actor,
                          digest,
                          page,
                        ),
                      mutate: (...args) => roleAdmin.mutate(...args),
                    },
                  }
                : {}),
              ...(mfaPolicyMode
                ? {
                    ownMfaLifecycle: {
                      read: (actor, digest) =>
                        lease.readOwnMfaView(actor, digest),
                      begin: (...args) => firstFactor.begin(...args),
                      confirm: async (...args) => {
                        const ok = await firstFactor.confirm(...args);
                        if (ok) issued.clear();
                        return ok;
                      },
                      cancel: (...args) => firstFactor.cancel(...args),
                      remove: async (...args) => {
                        const ok = await lifecycle.remove(...args);
                        if (ok) issued.clear();
                        return ok;
                      },
                      changePassword: async (...args) => {
                        const ok = await lifecycle.changePassword(...args);
                        if (ok) issued.clear();
                        return ok;
                      },
                    },
                  }
                : {}),
              ...(webRecoveryMode
                ? {
                    webRecoveryCodeManagement: {
                      count: (actor, digest) =>
                        lease.countOwnWebRecoveryCodes(actor, digest),
                      generate: (...args) => webRecovery.generate(...args),
                    },
                  }
                : {}),
              ...(passkeyMode
                ? {
                    passkeyManagement: {
                      list: (actor, digest) =>
                        lease.listOwnWebPasskeys(actor, digest),
                      begin: (...args) => passkeys.begin(...args),
                      cancel: (...args) => passkeys.cancel(...args),
                      complete: async (...args) => {
                        const accepted = await passkeys.complete(...args);
                        if (accepted) issued.clear();
                        return accepted;
                      },
                      revoke: async (...args) => {
                        const accepted = await passkeys.revoke(...args);
                        if (accepted) issued.clear();
                        return accepted;
                      },
                    },
                  }
                : {}),
              ...(passwordChangeMode
                ? { changeOwnWebPassword: (...args) => change.change(...args) }
                : {}),
              ...(extendedMode
                ? {
                    touchLocalWebSession: lease.touchLocalWebSession,
                    readSessionCookieLifetime: async (token) => {
                      const digest = readWebSessionDigest(token);
                      if (!digest) return null;
                      try {
                        const state = await lease.readWebSession(digest);
                        if (!state) return null;
                        const remaining = Number(
                          (state.absoluteExpiresAtMs - BigInt(Date.now())) /
                            1000n,
                        );
                        return remaining > 0 && remaining <= 30 * 86400
                          ? remaining
                          : null;
                      } finally {
                        digest.fill(0);
                      }
                    },
                  }
                : {}),
              revokeLocalWebSessions: async (...args) => {
                const result = await lease.revokeLocalWebSessions(...args);
                if (result?.changed) issued.clear();
                return result;
              },
              page: {
                ...page,
                html: page.html.replace(
                  "data-packaged-preview>",
                  extendedMode
                    ? passwordChangeMode
                      ? "data-packaged-preview data-private-web-sessions data-private-web-session-activity data-private-web-password-change" +
                        (passkeyMode ? " data-private-web-passkeys" : "") +
                        (mfaPolicyMode ? " data-private-own-mfa" : "") +
                        (webRecoveryMode
                          ? " data-private-web-recovery-codes"
                          : "") +
                        (adminWebMode
                          ? " data-private-account-directory"
                          : "") +
                        (customRoleMode
                          ? " data-private-custom-role-admin"
                          : "") +
                        ">"
                      : "data-packaged-preview data-private-web-sessions data-private-web-session-activity>"
                    : "data-packaged-preview data-private-web-sessions>",
                ),
              },
            }
          : {}),
      });
      admitted = {
        async handler(req, res) {
          if (!(await route(req, res)) && !(await resetRoute(req, res)))
            await web(req, res);
        },
        async close() {
          try {
            accountAdmin?.close();
            firstFactor?.close();
            lifecycle?.close();
            webRecovery?.close();
            passkeys?.close();
            change?.close();
            reset.close();
            await enrollment.close();
            await queue.close();
            await login.close();
          } finally {
            await lease.release();
          }
        },
      };
    }
    backend = backendServer(
      (req, res) => void admitted.handler(req, res),
    ).listen(0, "127.0.0.1");
    await once(backend, "listening");
    const withDb = (fn) => {
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        return fn(db);
      } finally {
        db.close();
      }
    };

    const send = (path, body, cookie, overrides = {}) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      return new Promise((resolve, reject) => {
        const req = edgeRequest(
          {
            host: "127.0.0.1",
            port: edge.address().port,
            ...(production
              ? { servername: hostname }
              : passkeyMode
                ? { servername: "localhost" }
                : {}),
            ca,
            headers: {
              Host: new globalThis.URL(origin).host,
              ...(payload
                ? {
                    "Content-Type": "application/json",
                    "Content-Length": Buffer.byteLength(payload),
                    Origin: origin,
                    "Sec-Fetch-Site": "same-origin",
                  }
                : {}),
              ...(cookie ? { Cookie: cookie } : {}),
              ...overrides,
            },
            path,
            method: payload ? "POST" : "GET",
          },
          (res) => {
            let result = "";
            res.setEncoding("utf8");
            res.on("data", (part) => {
              result += part;
            });
            res.on("end", () =>
              resolve({
                status: res.statusCode,
                body: result,
                cookies: res.headers["set-cookie"] ?? [],
                headers: res.headers,
              }),
            );
          },
        );
        // The metadata route has a bounded 12s lookup / 25s preparation
        // budget in production. Its synthetic HTTP bridge must not cut off
        // that already-qualified budget at the unrelated 5s fixture default.
        const metadataReview =
          metadataMode &&
          path === "/api/v1/local/active-arr-review" &&
          [
            "radarr-lookup",
            "sonarr-lookup",
            "radarr-prepare-addition",
            "sonarr-prepare-addition",
          ].includes(body?.review);
        const nativeReview =
          nativeAdditionMode &&
          path === "/api/v1/local/active-arr-connections" &&
          typeof body?.action === "string" &&
          /^(movie|series)-addition-(?:prepare|confirm|receipt|reconcile)$/u.test(
            body.action,
          );
        // The verified monitoring operation has a 25s observation/admission cycle;
        // the synthetic bridge must not cut off that existing product deadline.
        const monitorReview =
          monitoringMode &&
          path === "/api/v1/local/active-arr-connections" &&
          typeof body?.action === "string" &&
          (/^(movie|episode)-monitoring-(?:inspect|prepare|confirm|receipt|reconcile|batch-prepare|batch-confirm|batch-cancel|batch-receipts)$/u.test(
            body.action,
          ) ||
            (policyMonitoringMode &&
              /^(series|season)-policy-(?:inspect|prepare|confirm|receipt|reconcile|history|undo-prepare|undo-confirm)$/u.test(
                body.action,
              )));
        // Named series create/refresh re-sample exact membership and each
        // episode within the product's existing 25s observation budget.
        const goalSeriesObservation =
          (goalSeriesMode || goalFilmReferenceMode) &&
          path === "/api/v1/local/active-arr-connections" &&
          [
            "quality-goal-preview-group",
            "quality-goal-create",
            "quality-goal-refresh",
          ].includes(body?.action);
        req.setTimeout(
          goalSeriesObservation
            ? 30000
            : nativeReview ||
                monitorReview ||
                ((targetedMode || wantedPreferenceMode) &&
                  (body?.review === "wanted" ||
                    body?.action === "targeted-search-execute" ||
                    body?.action === "preference-read" ||
                    body?.action === "preference-save"))
              ? 60000
              : metadataReview
                ? 30000
                : (releaseReviewMode || grabMode) &&
                    (body?.review === "releases" ||
                      body?.action === "release-grab-execute")
                  ? 100000
                  : 5000,
          () => req.destroy(Error("Fixture deadline")),
        );
        req.on("error", reject);
        req.end(payload);
      });
    };
    const probe = await send(
      recoveryMode ? "/login" : resetMode ? "/password-reset" : "/invitation",
    );
    if (probe.status !== 200)
      throw Error("Fixture TLS edge returned " + probe.status);
    return {
      origin,
      invite: invitation?.token,
      adminId: seed.adminId,
      adminEmail: seed.email,
      adminPassword: seed.password,
      adminBackupCode,
      backupCodes,
      backupCode,
      targets,
      catalogueRelay,
      seriesMetadataRelay,
      aggregateGoalCycle,
      withDb,
      close,
      send,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

test("production admission consumes a single-use invitation through a real certificate-verified HTTPS edge", async () => {
  const f = await startFixture(true);
  try {
    const rejected = await f.send(
      "/api/v1/invitation/begin",
      { token: f.invite },
      undefined,
      { Origin: "https://other.invalid" },
    );
    expect(rejected.status).toBe(403);
    const start = await f.send("/api/v1/invitation/begin", { token: f.invite });
    expect(start.status).toBe(200);
    expect(JSON.parse(start.body)).toEqual({
      email: address,
      role: "observer",
      canSkipFactor: true,
    });
    const cookie = start.cookies[0].split(";")[0];
    const staged = await f.send(
      "/api/v1/invitation/password",
      { password },
      cookie,
    );
    expect(staged.status).toBe(200);
    const key = new globalThis.URL(
      JSON.parse(staged.body).setupUri,
    ).searchParams.get("secret");
    expect(key).toMatch(/^[A-Z2-7]{32}$/u);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM user_accounts WHERE email_normalized=?",
            )
            .get(address).n,
      ),
    ).toBe(0);
    const confirmed = await f.send(
      "/api/v1/invitation/confirm",
      { code: codeFor(key) },
      cookie,
    );
    expect(confirmed.status).toBe(204);
    expect(confirmed.cookies).toEqual([
      "__Host-arrpilot-invitation=; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=0",
    ]);
    expect(
      (await f.send("/api/v1/invitation/begin", { token: f.invite })).status,
    ).toBe(400);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM user_accounts WHERE email_normalized=?",
            )
            .get(address).n,
      ),
    ).toBe(1);
    expect(f.targets.every((target) => !target.includes(f.invite))).toBe(true);
  } finally {
    await f.close();
  }
});

for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale, () => {
    test.use({ locale });
    test("recipient completes a real imported invitation over local HTTPS without a session or source grant", async ({
      page,
      context,
    }) => {
      const f = await startFixture();
      try {
        const fr = locale.startsWith("fr");
        const external = [];
        page.on("request", (request) => {
          if (!request.url().startsWith(f.origin + "/"))
            external.push(new globalThis.URL(request.url()).origin);
        });
        const r = await page.goto(f.origin + "/invitation#" + f.invite);
        expect(r.status()).toBe(200);
        expect(r.headers()["cache-control"]).toBe("no-store");
        expect(r.headers()["referrer-policy"]).toBe("no-referrer");
        await expect(page.getByRole("heading")).toHaveText(
          fr ? "Invitation ArrPilot" : "ArrPilot invitation",
        );
        await expect(page.locator("#recipient")).toHaveText(address);
        await expect(page.locator("#recipient-role")).toHaveText(
          fr ? "Observateur" : "Observer",
        );
        expect(page.url()).toBe(f.origin + "/invitation");
        expect(f.targets.every((target) => !target.includes(f.invite))).toBe(
          true,
        );
        expect(
          await page.locator("body").evaluate((el) => el.scrollWidth),
        ).toBeLessThanOrEqual(page.viewportSize().width);
        let cookies = await context.cookies(f.origin);
        const challenge = cookies.find(
          (cookie) => cookie.name === "__Host-arrpilot-invitation",
        );
        expect(challenge?.secure).toBe(true);
        expect(challenge?.httpOnly).toBe(true);
        expect(challenge?.sameSite).toBe("Strict");
        expect(
          cookies.some((cookie) => cookie.name === "__Host-arrpilot-session"),
        ).toBe(false);
        await page.locator("#password").fill(password);
        await page.locator("#repeat").fill(password);
        await page.locator("#next-label").click();
        await expect(page.locator("#seed")).toBeVisible();
        const key = await page.locator("#seed").inputValue();
        expect(key).toMatch(/^[A-Z2-7]{32}$/u);
        await expect(page.locator("#password")).toHaveValue("");
        expect(
          f.withDb(
            (db) =>
              db
                .prepare(
                  "SELECT count(*) AS n FROM user_accounts WHERE email_normalized=?",
                )
                .get(address).n,
          ),
        ).toBe(0);
        await page.locator("#code").fill(codeFor(key));
        await page.locator("#finish-label").click();
        await expect(page.locator("#status")).toHaveText(
          fr
            ? "Compte créé. Connecte-toi avec ton mot de passe et un nouveau code de vérification."
            : "Account created. Sign in with your password and a fresh verification code.",
        );
        await expect(page.locator("#seed")).toHaveValue("");
        await expect(page.locator("#code")).toHaveValue("");
        cookies = await context.cookies(f.origin);
        expect(
          cookies.some(
            (cookie) =>
              cookie.name === "__Host-arrpilot-invitation" ||
              cookie.name === "__Host-arrpilot-session",
          ),
        ).toBe(false);
        const account = f.withDb((db) =>
          db
            .prepare(
              "SELECT u.role_key,u.is_active,f.confirmed_at_ms,f.secret_envelope,(SELECT count(*) FROM arr_instance_grants g WHERE g.user_id=u.id) AS grants,(SELECT count(*) FROM web_sessions s WHERE s.user_id=u.id) AS sessions FROM user_accounts u JOIN totp_factors f ON u.id=f.user_id WHERE u.email_normalized=?",
            )
            .get(address),
        );
        expect(account).toMatchObject({
          role_key: "observer",
          is_active: 1,
          confirmed_at_ms: expect.any(Number),
          grants: 0,
          sessions: 0,
        });
        expect(account.secret_envelope).not.toContain(key);
        expect(
          f.withDb(
            (db) =>
              db
                .prepare(
                  "SELECT count(*) AS n FROM offline_account_invitations",
                )
                .get().n,
          ),
        ).toBe(0);
        await page.locator("#login-label").click();
        await expect(page).toHaveURL(f.origin + "/login");
        await page.goto(f.origin + "/invitation#" + f.invite);
        await expect(page.locator("#status")).toHaveText(
          fr
            ? "Invitation indisponible ou expirée. Demande un nouveau lien à l’administrateur."
            : "Invitation unavailable or expired. Ask the administrator for a new link.",
        );
        expect(f.targets.every((target) => !target.includes(f.invite))).toBe(
          true,
        );
        expect(external).toEqual([]);
      } finally {
        await f.close();
      }
    });
  });
}

test("production admission consumes a reset link and revokes existing sessions over verified HTTPS", async () => {
  const f = await startFixture(true, true);
  try {
    const body = {
      token: f.invite,
      password: resetPassword,
      code: resetCode(),
    };
    expect(
      (
        await f.send("/api/v1/password-reset", body, undefined, {
          Origin: "https://other.invalid",
        })
      ).status,
    ).toBe(403);
    const success = await f.send("/api/v1/password-reset", body);
    expect(success.status).toBe(204);
    expect(success.cookies).toEqual([]);
    expect((await f.send("/api/v1/password-reset", body)).status).toBe(400);
    const credential = f.withDb((db) =>
      db
        .prepare(
          "SELECT c.password_hash,s.revoked_at_ms FROM account_password_credentials c JOIN web_sessions s ON s.user_id=c.user_id WHERE c.user_id=?",
        )
        .get(resetTarget),
    );
    expect(credential.revoked_at_ms).toBeGreaterThan(0);
    expect(await verifyPassword(resetPassword, credential.password_hash)).toBe(
      true,
    );
    expect(
      f.withDb(
        (db) =>
          db.prepare("SELECT count(*) AS n FROM password_reset_links").get().n,
      ),
    ).toBe(0);
    expect(f.targets.every((target) => !target.includes(f.invite))).toBe(true);
  } finally {
    await f.close();
  }
});
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " reset", () => {
    test.use({ locale });
    test("recipient resets their password using one link and existing authenticator over local HTTPS", async ({
      page,
      context,
    }) => {
      const f = await startFixture(false, true);
      try {
        const fr = locale.startsWith("fr");
        const external = [];
        page.on("request", (request) => {
          if (!request.url().startsWith(f.origin + "/"))
            external.push(new globalThis.URL(request.url()).origin);
        });
        const r = await page.goto(f.origin + "/password-reset#" + f.invite);
        expect(r.status()).toBe(200);
        expect(r.headers()["cache-control"]).toBe("no-store");
        expect(r.headers()["referrer-policy"]).toBe("no-referrer");
        await expect(page.getByRole("heading")).toHaveText(
          fr ? "Réinitialiser le mot de passe" : "Reset password",
        );
        await expect(page.locator("#password")).toBeVisible();
        expect(page.url()).toBe(f.origin + "/password-reset");
        expect(
          await page.locator("body").evaluate((el) => el.scrollWidth),
        ).toBeLessThanOrEqual(page.viewportSize().width);
        await page.locator("#password").fill(resetPassword);
        await page.locator("#repeat").fill(resetPassword);
        await page.locator("#code").fill(resetCode());
        await page.locator("#confirm-label").click();
        await expect(page.locator("#status")).toHaveText(
          fr
            ? "Mot de passe réinitialisé. Tes anciennes sessions et autorisations MCP sont révoquées. Connecte-toi avec ton nouveau mot de passe et un nouveau code."
            : "Password reset. Your old sessions and MCP grants have been revoked. Sign in with your new password and a fresh code.",
        );
        await expect(page.locator("#password")).toHaveValue("");
        await expect(page.locator("#code")).toHaveValue("");
        expect(
          (await context.cookies(f.origin)).some(
            (cookie) => cookie.name === "__Host-arrpilot-session",
          ),
        ).toBe(false);
        const account = f.withDb((db) =>
          db
            .prepare(
              "SELECT c.password_hash,s.revoked_at_ms,f.confirmed_at_ms FROM account_password_credentials c JOIN web_sessions s ON s.user_id=c.user_id JOIN totp_factors f ON f.user_id=c.user_id WHERE c.user_id=?",
            )
            .get(resetTarget),
        );
        expect(account.revoked_at_ms).toBeGreaterThan(0);
        expect(account.confirmed_at_ms).toBeGreaterThan(0);
        expect(await verifyPassword(resetPassword, account.password_hash)).toBe(
          true,
        );
        expect(
          f.withDb(
            (db) =>
              db.prepare("SELECT count(*) AS n FROM password_reset_links").get()
                .n,
          ),
        ).toBe(0);
        expect(
          f.withDb(
            (db) =>
              db
                .prepare(
                  "SELECT count(*) AS n FROM arr_account_security_notifications WHERE user_id=? AND code='password-reset-link'",
                )
                .get(resetTarget).n,
          ),
        ).toBe(1);
        await page.locator("#login-label").click();
        await expect(page).toHaveURL(f.origin + "/login");
        await page.goto(f.origin + "/password-reset#" + f.invite);
        await page.locator("#password").fill(password);
        await page.locator("#repeat").fill(password);
        await page.locator("#code").fill(resetCode());
        await page.locator("#confirm-label").click();
        await expect(page.locator("#status")).toHaveText(
          fr
            ? "Lien ou preuve indisponible. Rouvre ton lien ou demande un nouveau lien à l’administrateur."
            : "The link or proof is unavailable. Reopen your link or ask the administrator for another.",
        );
        expect(f.targets.every((target) => !target.includes(f.invite))).toBe(
          true,
        );
        expect(external).toEqual([]);
      } finally {
        await f.close();
      }
    });
  });
}

test("production login consumes a recovery code only after current password proof, over certificate-verified HTTPS", async () => {
  const f = await startFixture(true, false, true);
  try {
    const code = f.backupCode;
    expect(code).toMatch(/^arc1_[A-Za-z0-9_-]{22}$/u);
    expect((await f.send("/api/v1/demo/login/recovery", { code })).status).toBe(
      401,
    );
    const pw = await f.send("/api/v1/demo/login/password", {
      email: address,
      password: oldPassword,
    });
    expect(pw.status).toBe(204);
    const challenge = pw.cookies[0].split(";")[0];
    expect(
      (
        await f.send("/api/v1/demo/login/recovery", { code }, challenge, {
          Origin: "https://another.invalid",
        })
      ).status,
    ).toBe(403);
    const before = f.withDb(
      (db) =>
        db
          .prepare(
            "SELECT last_accepted_step FROM totp_factors WHERE user_id=?",
          )
          .get(resetTarget).last_accepted_step,
    );
    const complete = await f.send(
      "/api/v1/demo/login/recovery",
      { code },
      challenge,
    );
    expect(complete.status).toBe(204);
    const session = complete.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    expect(
      (await f.send("/api/v1/demo/session", undefined, session)).status,
    ).toBe(204);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM account_recovery_codes WHERE user_id=?",
            )
            .get(resetTarget).n,
      ),
    ).toBe(9);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT last_accepted_step FROM totp_factors WHERE user_id=?",
            )
            .get(resetTarget).last_accepted_step,
      ),
    ).toBe(before);
    const fresh = await f.send("/api/v1/demo/login/password", {
      email: address,
      password: oldPassword,
    });
    expect(fresh.status).toBe(204);
    expect(
      (
        await f.send(
          "/api/v1/demo/login/recovery",
          { code },
          fresh.cookies[0].split(";")[0],
        )
      ).status,
    ).toBe(401);
    expect(f.targets.every((target) => !target.includes(code))).toBe(true);
  } finally {
    await f.close();
  }
});
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " recovery", () => {
    test.use({ locale });
    test("recipient signs in from recovery-code control without changing the existing authenticator", async ({
      page,
      context,
    }) => {
      const f = await startFixture(false, false, true);
      try {
        const fr = locale.startsWith("fr"),
          code = f.backupCode;
        const external = [];
        page.on("request", (request) => {
          if (!request.url().startsWith(f.origin + "/"))
            external.push(new globalThis.URL(request.url()).origin);
        });
        const r = await page.goto(f.origin + "/login");
        expect(r.status()).toBe(200);
        await page.locator("#email").fill(address);
        await page.locator("#password").fill(oldPassword);
        await page.locator('button[type="submit"]').click();
        await expect(page.locator("#recovery-choice")).toHaveText(
          fr ? "Utiliser un code de secours" : "Use a recovery code",
        );
        await expect(page.locator("#recovery-choice")).toBeVisible();
        await page.locator("#recovery-choice").click();
        await expect(page.locator("#factor-label")).toHaveText(
          fr ? "Code de secours à usage unique" : "Single-use recovery code",
        );
        await page.locator("#code").fill(code);
        const result = page.waitForResponse(
          (res) => res.url() === f.origin + "/api/v1/demo/login/recovery",
        );
        await page.locator('button[type="submit"]').click();
        expect((await result).status()).toBe(204);
        await expect
          .poll(async () =>
            (await context.cookies(f.origin)).some(
              (cookie) =>
                cookie.name === "__Host-arrpilot-session" &&
                cookie.httpOnly &&
                cookie.secure,
            ),
          )
          .toBe(true);
        expect(
          f.withDb(
            (db) =>
              db
                .prepare(
                  "SELECT count(*) AS n FROM account_recovery_codes WHERE user_id=?",
                )
                .get(resetTarget).n,
          ),
        ).toBe(9);
        expect(
          f.withDb(
            (db) =>
              db
                .prepare(
                  "SELECT count(*) AS n FROM arr_account_security_notifications WHERE user_id=? AND code='recovery-code-used'",
                )
                .get(resetTarget).n,
          ),
        ).toBe(1);
        expect(f.targets.every((target) => !target.includes(code))).toBe(true);
        expect(external).toEqual([]);
      } finally {
        await f.close();
      }
    });
  });
}

test("production Web session list and revocation are owner-only over verified HTTPS", async () => {
  const f = await startFixture(true, false, true, true);
  try {
    const signIn = async (code) => {
      const p = await f.send("/api/v1/demo/login/password", {
        email: address,
        password: oldPassword,
      });
      expect(p.status).toBe(204);
      const r = await f.send(
        "/api/v1/demo/login/recovery",
        { code },
        p.cookies[0].split(";")[0],
      );
      expect(r.status).toBe(204);
      return r.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0];
    };
    const a = await signIn(f.backupCodes[0]);
    const b = await signIn(f.backupCodes[1]);
    const path = "/api/v1/private/web-sessions",
      revoke = path + "/revoke";
    expect((await f.send(path)).status).toBe(401);
    const listed = await f.send(path + "?page=1", undefined, a);
    expect(listed.status).toBe(200);
    expect(listed.body).not.toMatch(
      /token|digest|password|fixture-existing-recipient/iu,
    );
    const info = JSON.parse(listed.body);
    expect(info.total).toBe(3);
    expect(info.items[0].current).toBe(true);
    expect(info.items.some((i) => i.id === fixtureAdminSessionId)).toBe(false);
    const bList = JSON.parse((await f.send(path, undefined, b)).body);
    const bId = bList.items[0].id;
    expect(
      (
        await f.send(revoke, { id: bId }, a, {
          Origin: "https://another.invalid",
        })
      ).status,
    ).toBe(403);
    expect(
      JSON.parse((await f.send(revoke, { id: fixtureAdminSessionId }, a)).body),
    ).toEqual({ current: false, changed: 0 });
    expect(JSON.parse((await f.send(revoke, { id: bId }, a)).body)).toEqual({
      current: false,
      changed: 1,
    });
    expect((await f.send(path, undefined, b)).status).toBe(401);
    expect((await f.send(path, undefined, a)).status).toBe(200);
    const global = await f.send(revoke, { all: true }, a);
    expect(global.status).toBe(200);
    expect(JSON.parse(global.body)).toEqual({ current: true, changed: 2 });
    expect(
      global.cookies.some(
        (c) =>
          c.startsWith("__Host-arrpilot-session=") && c.includes("Max-Age=0"),
      ),
    ).toBe(true);
    expect((await f.send(path, undefined, a)).status).toBe(401);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare("SELECT revoked_at_ms FROM web_sessions WHERE id=?")
            .get(fixtureAdminSessionId).revoked_at_ms,
      ),
    ).toBeNull();
  } finally {
    await f.close();
  }
});
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " Web sessions", () => {
    test.use({ locale });
    test("owner can review and revoke sessions using the actual Web panel", async ({
      page,
      context,
    }) => {
      const f = await startFixture(false, false, true, true);
      try {
        const fr = locale.startsWith("fr");
        await page.goto(f.origin + "/login");
        await page.locator("#email").fill(address);
        await page.locator("#password").fill(oldPassword);
        await page.locator('button[type="submit"]').click();
        await page.locator("#recovery-choice").click();
        await page.locator("#code").fill(f.backupCode);
        const login = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/demo/login/recovery",
        );
        await page.locator('button[type="submit"]').click();
        expect((await login).status()).toBe(204);
        const panel = page.locator(
          'section[aria-labelledby="web-session-title"]',
        );
        await expect(panel).toBeVisible();
        // Packaged preview intentionally defaults to French independently of
        // browser language; exercise the real language selector for English.
        await page
          .getByRole("combobox", { name: /Langue|Language/u })
          .selectOption(fr ? "fr" : "en");
        await expect(
          panel.getByText(fr ? "Session actuelle" : "Current session", {
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          panel.getByText(fr ? "Autre session" : "Other session", {
            exact: true,
          }),
        ).toBeVisible();
        await panel
          .getByRole("button", {
            name: fr ? "Fermer cette session" : "Revoke this session",
          })
          .click();
        await panel
          .getByRole("button", {
            name: fr ? "Confirmer" : "Confirm",
            exact: true,
          })
          .click();
        await expect(
          panel.getByText(fr ? "Autre session" : "Other session", {
            exact: true,
          }),
        ).toHaveCount(0);
        await panel
          .getByRole("button", {
            name: fr ? "Fermer toutes mes sessions" : "Revoke all my sessions",
          })
          .click();
        await panel
          .getByRole("button", {
            name: fr ? "Confirmer" : "Confirm",
            exact: true,
          })
          .click();
        await expect(page).toHaveURL(f.origin + "/login");
        expect(
          (await context.cookies(f.origin)).some(
            (c) => c.name === "__Host-arrpilot-session",
          ),
        ).toBe(false);
        expect(
          f.withDb(
            (db) =>
              db
                .prepare(
                  "SELECT count(*) AS n FROM web_sessions WHERE user_id=? AND revoked_at_ms IS NULL",
                )
                .get(resetTarget).n,
          ),
        ).toBe(0);
      } finally {
        await f.close();
      }
    });
  });
}

test("production prolonged session is bound to the password proof and explicit same-origin activity over verified HTTPS", async () => {
  const f = await startFixture(true, false, true, true, true);
  try {
    const path = "/api/v1/demo/login/",
      activity = "/api/v1/private/web-session/activity";
    const p0 = await f.send(path + "password", {
      email: address,
      password: oldPassword,
      prolonged: "true",
    });
    expect(p0.status).toBe(400);
    const p = await f.send(path + "password", {
      email: address,
      password: oldPassword,
      prolonged: true,
    });
    expect(p.status).toBe(204);
    const challenge = p.cookies[0].split(";")[0];
    const bad = await f.send(
      path + "recovery",
      { code: f.backupCodes[0], prolonged: false },
      challenge,
    );
    expect(bad.status).toBe(400);
    const r = await f.send(
      path + "recovery",
      { code: f.backupCodes[0] },
      challenge,
    );
    expect(r.status).toBe(204);
    const cookie = r.cookies.find((c) =>
      c.startsWith("__Host-arrpilot-session="),
    );
    const maxAge = Number(/Max-Age=(\d+)/u.exec(cookie)?.[1]);
    expect(maxAge).toBeGreaterThan(29 * 86400);
    expect(maxAge).toBeLessThanOrEqual(30 * 86400);
    const token = cookie.split(";")[0];
    const read = () =>
      f.withDb((db) =>
        db
          .prepare(
            "SELECT created_at_ms,last_activity_at_ms,absolute_expires_at_ms FROM web_sessions WHERE user_id=? ORDER BY created_at_ms DESC LIMIT 1",
          )
          .get(resetTarget),
      );
    const before = read();
    expect(before.absolute_expires_at_ms - before.created_at_ms).toBe(
      30 * 86400000,
    );
    expect(
      (await f.send(activity, {}, token, { Origin: "https://another.invalid" }))
        .status,
    ).toBe(403);
    expect((await f.send(activity, {})).status).toBe(401);
    expect((await f.send(activity, {}, token)).status).toBe(204);
    expect(read().absolute_expires_at_ms).toBe(before.absolute_expires_at_ms);
    const p2 = await f.send(path + "password", {
      email: address,
      password: oldPassword,
    });
    const r2 = await f.send(
      path + "recovery",
      { code: f.backupCodes[1] },
      p2.cookies[0].split(";")[0],
    );
    expect(r2.status).toBe(204);
    const standardAge = Number(
      /Max-Age=(\d+)/u.exec(
        r2.cookies.find((c) => c.startsWith("__Host-arrpilot-session=")),
      )?.[1],
    );
    expect(standardAge).toBeGreaterThan(23 * 3600);
    expect(standardAge).toBeLessThanOrEqual(86400);
  } finally {
    await f.close();
  }
});
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " prolonged session", () => {
    test.use({ locale });
    test("prolonged login checkbox and explicit foreground activity use real browser cookies", async ({
      page,
      context,
    }) => {
      const f = await startFixture(false, false, true, true, true);
      try {
        const fr = locale.startsWith("fr");
        await page.goto(f.origin + "/login");
        const box = page.getByRole("checkbox", {
          name: fr ? /Rester connecté/u : /Stay signed in/u,
        });
        await expect(box).toBeVisible();
        await expect(box).not.toBeChecked();
        await box.check();
        await page.locator("#email").fill(address);
        await page.locator("#password").fill(oldPassword);
        await page.locator('button[type="submit"]').click();
        await page.locator("#recovery-choice").click();
        await page.locator("#code").fill(f.backupCode);
        const login = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/demo/login/recovery",
        );
        await page.locator('button[type="submit"]').click();
        expect((await login).status()).toBe(204);
        await expect(
          page.locator('section[aria-labelledby="web-session-title"]'),
        ).toBeVisible();
        const c = (await context.cookies(f.origin)).find(
          (c) => c.name === "__Host-arrpilot-session",
        );
        expect(c.httpOnly && c.secure).toBe(true);
        expect(c.expires - Math.floor(Date.now() / 1000)).toBeGreaterThan(
          29 * 86400,
        );
        const foreground = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/private/web-session/activity",
        );
        await page.getByRole("combobox", { name: /Langue|Language/u }).click();
        expect((await foreground).status()).toBe(204);
        expect(
          f.targets.filter((t) => t === "/api/v1/private/web-session/activity"),
        ).toHaveLength(1);
      } finally {
        await f.close();
      }
    });
  });
}

test("production owner changes password only with current password and fresh MFA over verified HTTPS", async () => {
  const f = await startFixture(true, false, true, true, true, true);
  try {
    const path = "/api/v1/demo/login/";
    const p = await f.send(path + "password", {
      email: address,
      password: oldPassword,
    });
    const r = await f.send(
      path + "recovery",
      { code: f.backupCode },
      p.cookies[0].split(";")[0],
    );
    expect(r.status).toBe(204);
    const session = r.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const endpoint = "/api/v1/private/account/password";
    const change = {
      current: oldPassword,
      next: resetPassword,
      repeat: resetPassword,
      code: resetCode(),
    };
    expect((await f.send(endpoint, change)).status).toBe(401);
    expect(
      (
        await f.send(endpoint, change, session, {
          Origin: "https://wrong.invalid",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await f.send(
          endpoint,
          { ...change, current: "Incorrect fixture password" },
          session,
        )
      ).status,
    ).toBe(401);
    const consumedCode = resetCode();
    const result = await f.send(
      endpoint,
      { ...change, code: consumedCode },
      session,
    );
    expect(result.status).toBe(204);
    expect(result.cookies.every((c) => c.includes("Max-Age=0"))).toBe(true);
    expect(
      (await f.send("/api/v1/private/web-sessions", undefined, session)).status,
    ).toBe(401);
    expect(
      (
        await f.send(path + "password", {
          email: address,
          password: oldPassword,
        })
      ).status,
    ).toBe(401);
    const next = await f.send(path + "password", {
      email: address,
      password: resetPassword,
    });
    expect(next.status).toBe(204);
    // The consumed step cannot authenticate the newly accepted password.
    // The following fresh step is tested deterministically in the DB proof registry;
    // the production clock must not accept a future TOTP step.
    const logged = await f.send(
      path + "totp",
      { code: consumedCode },
      next.cookies[0].split(";")[0],
    );
    expect(logged.status).toBe(401);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM arr_account_security_notifications WHERE user_id=? AND code='password-changed-web'",
            )
            .get(resetTarget).n,
      ),
    ).toBe(1);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM account_recovery_codes WHERE user_id=?",
            )
            .get(resetTarget).n,
      ),
    ).toBe(0);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare("SELECT revoked_at_ms FROM web_sessions WHERE id=?")
            .get(fixtureAdminSessionId).revoked_at_ms,
      ),
    ).toBeNull();
  } finally {
    await f.close();
  }
});
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " Web password change", () => {
    test.use({ locale });
    test("account holder changes password through real Web security form and is signed out", async ({
      page,
      context,
    }) => {
      const f = await startFixture(false, false, true, true, true, true);
      try {
        const fr = locale.startsWith("fr");
        await page.goto(f.origin + "/login");
        await page.locator("#email").fill(address);
        await page.locator("#password").fill(oldPassword);
        await page.locator('button[type="submit"]').click();
        await page.locator("#recovery-choice").click();
        await page.locator("#code").fill(f.backupCode);
        const login = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/demo/login/recovery",
        );
        await page.locator('button[type="submit"]').click();
        expect((await login).status()).toBe(204);
        const panel = page.locator(
          'section[aria-labelledby="own-password-title"]',
        );
        await expect(panel).toBeVisible();
        await page
          .getByRole("combobox", { name: /Langue|Language/u })
          .selectOption(fr ? "fr" : "en");
        await expect(panel.getByRole("heading")).toHaveText(
          fr ? "Changer mon mot de passe" : "Change my password",
        );
        await panel.locator('[name="current"]').fill(oldPassword);
        await panel.locator('[name="next"]').fill(resetPassword);
        await panel.locator('[name="repeat"]').fill(resetPassword);
        await panel.locator('[name="code"]').fill(resetCode());
        const changed = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/private/account/password",
        );
        await panel
          .getByRole("button", {
            name: fr ? "Changer et me déconnecter" : "Change and sign out",
          })
          .click();
        expect((await changed).status()).toBe(204);
        await expect(page).toHaveURL(f.origin + "/login");
        expect(
          (await context.cookies(f.origin)).some(
            (c) => c.name === "__Host-arrpilot-session",
          ),
        ).toBe(false);
        const row = f.withDb((db) =>
          db
            .prepare(
              "SELECT password_hash FROM account_password_credentials WHERE user_id=?",
            )
            .get(resetTarget),
        );
        expect(await verifyPassword(resetPassword, row.password_hash)).toBe(
          true,
        );
        expect(await verifyPassword(oldPassword, row.password_hash)).toBe(
          false,
        );
      } finally {
        await f.close();
      }
    });
  });
}

test("production owner enrolls a passkey after fresh password and TOTP and signs in with a real signed assertion over HTTPS", async () => {
  const f = await startFixture(true, false, true, true, true, true, true);
  try {
    const path = "/api/v1/demo/login/",
      endpoint = "/api/v1/private/account/passkeys";
    const authenticator = fixtureAuthenticator(
      f.origin,
      new globalThis.URL(f.origin).hostname,
    );
    const p = await f.send(path + "password", {
      email: address,
      password: oldPassword,
    });
    const challenge = p.cookies[0].split(";")[0];
    const r = await f.send(
      path + "recovery",
      { code: f.backupCode },
      challenge,
    );
    expect(r.status).toBe(204);
    const session = r.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const proof = { password: oldPassword, code: resetCode() };
    expect((await f.send(endpoint + "/begin", proof)).status).toBe(401);
    expect(
      (
        await f.send(endpoint + "/begin", proof, session, {
          Origin: "https://wrong.invalid",
        })
      ).status,
    ).toBe(403);
    const prepared = await f.send(endpoint + "/begin", proof, session);
    expect(prepared.status).toBe(200);
    const { token, options } = JSON.parse(prepared.body);
    expect(options.rp.id).toBe(new globalThis.URL(f.origin).hostname);
    const reg = authenticator.registration(options.challenge);
    const done = await f.send(
      endpoint + "/complete",
      { token, response: reg },
      session,
    );
    expect(done.status).toBe(204);
    expect(done.cookies.every((c) => c.includes("Max-Age=0"))).toBe(true);
    expect((await f.send(endpoint, undefined, session)).status).toBe(401);
    expect((await f.send(path + "passkey/options", {})).status).toBe(401);
    const next = await f.send(path + "password", {
      email: address,
      password: oldPassword,
    });
    const cookie = next.cookies[0].split(";")[0];
    const begin = await f.send(path + "passkey/options", {}, cookie);
    expect(begin.status).toBe(200);
    const opts = JSON.parse(begin.body);
    const assertion = authenticator.assertion(opts.challenge, 1);
    const login = await f.send(path + "passkey", assertion, cookie);
    expect(login.status).toBe(204);
    expect((await f.send(path + "passkey", assertion, cookie)).status).toBe(
      401,
    );
    const fresh = login.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const list = await f.send(endpoint, undefined, fresh);
    expect(list.status).toBe(200);
    const listed = JSON.parse(list.body).items;
    expect(listed).toHaveLength(1);
    expect(listed[0].lastUsedAtMs).toBeGreaterThan(0);
    expect(list.body).not.toContain(authenticator.id);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM account_passkey_credentials WHERE user_id=?",
            )
            .get(resetTarget).n,
      ),
    ).toBe(1);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare("SELECT revoked_at_ms FROM web_sessions WHERE id=?")
            .get(fixtureAdminSessionId).revoked_at_ms,
      ),
    ).toBeNull();
  } finally {
    await f.close();
  }
});
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " Web passkeys", () => {
    test.use({ locale });
    test("virtual authenticator registers and signs in through the real Web UI", async ({
      page,
      context,
    }) => {
      const f = await startFixture(false, false, true, true, true, true, true);
      const cdp = await context.newCDPSession(page);
      let authenticatorId;
      try {
        await cdp.send("WebAuthn.enable");
        ({ authenticatorId } = await cdp.send(
          "WebAuthn.addVirtualAuthenticator",
          {
            options: {
              protocol: "ctap2",
              transport: "usb",
              hasResidentKey: true,
              hasUserVerification: true,
              isUserVerified: true,
              automaticPresenceSimulation: true,
            },
          },
        ));
        const fr = locale.startsWith("fr");
        await page.goto(f.origin + "/login");
        await page.locator("#email").fill(address);
        await page.locator("#password").fill(oldPassword);
        await page.locator('button[type="submit"]').click();
        await page.locator("#recovery-choice").click();
        await page.locator("#code").fill(f.backupCode);
        await page.locator('button[type="submit"]').click();
        const panel = page.locator(
          'section[aria-labelledby="own-passkeys-title"]',
        );
        await expect(panel).toBeVisible();
        await page
          .getByRole("combobox", { name: /Langue|Language/u })
          .selectOption(fr ? "fr" : "en");
        await panel
          .getByRole("button", {
            name: fr ? "Ajouter une clé d’accès" : "Add a passkey",
          })
          .click();
        await panel.locator('[name="password"]').fill(oldPassword);
        await panel.locator('[name="code"]').fill(resetCode());
        const registered = page.waitForResponse(
          (r) =>
            r.url() === f.origin + "/api/v1/private/account/passkeys/complete",
        );
        await panel
          .getByRole("button", {
            name: fr ? "Enregistrer la clé" : "Register passkey",
          })
          .click();
        expect((await registered).status()).toBe(204);
        await expect(page).toHaveURL(f.origin + "/login");
        expect(
          (await context.cookies(f.origin)).some(
            (c) => c.name === "__Host-arrpilot-session",
          ),
        ).toBe(false);
        await page.locator("#email").fill(address);
        await page.locator("#password").fill(oldPassword);
        await page.locator('button[type="submit"]').click();
        await expect(page.locator("#code")).toBeVisible();
        const authenticated = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/demo/login/passkey",
        );
        await page.locator("#passkey-choice").click();
        expect((await authenticated).status()).toBe(204);
        await expect(panel).toBeVisible();
        await expect(
          panel.getByRole("button", {
            name: /Révoquer cette clé|Revoke this passkey/u,
          }),
        ).toHaveCount(1);
        expect(
          (await cdp.send("WebAuthn.getCredentials", { authenticatorId }))
            .credentials,
        ).toHaveLength(1);
      } finally {
        if (authenticatorId)
          await cdp.send("WebAuthn.removeVirtualAuthenticator", {
            authenticatorId,
          });
        await cdp.detach();
        await f.close();
      }
    });
  });
}
test("production owner regenerates one-time recovery codes over verified HTTPS and old set cannot sign in", async () => {
  const f = await startFixture(
    true,
    false,
    true,
    true,
    true,
    true,
    false,
    true,
  );
  try {
    const path = "/api/v1/demo/login/",
      endpoint = "/api/v1/private/account/recovery-codes";
    const p = await f.send(path + "password", {
      email: address,
      password: oldPassword,
    });
    const oldChallenge = p.cookies[0].split(";")[0];
    const logged = await f.send(
      path + "recovery",
      { code: f.backupCode },
      oldChallenge,
    );
    expect(logged.status).toBe(204);
    const session = logged.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const before = await f.send(endpoint, undefined, session);
    expect(JSON.parse(before.body)).toEqual({ remaining: 9 });
    expect(before.body).not.toContain(f.backupCodes[1]);
    const proof = { password: oldPassword, code: resetCode(), confirmed: true };
    expect((await f.send(endpoint + "/generate", proof)).status).toBe(401);
    expect(
      (
        await f.send(
          endpoint + "/generate",
          { ...proof, confirmed: false },
          session,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await f.send(endpoint + "/generate", proof, session, {
          Origin: "https://wrong.invalid",
        })
      ).status,
    ).toBe(403);
    const generated = await f.send(endpoint + "/generate", proof, session);
    expect(generated.status).toBe(200);
    expect(generated.headers["cache-control"]).toBe("no-store");
    const { codes } = JSON.parse(generated.body);
    expect(codes).toHaveLength(10);
    expect(codes.every((c) => !f.backupCodes.includes(c))).toBe(true);
    expect((await f.send(endpoint + "/generate", proof, session)).status).toBe(
      401,
    );
    const after = await f.send(endpoint, undefined, session);
    expect(after.status).toBe(200);
    expect(JSON.parse(after.body)).toEqual({ remaining: 10 });
    expect(after.body).not.toContain(codes[0]);
    const fresh = await f.send(path + "password", {
      email: address,
      password: oldPassword,
    });
    const challenge = fresh.cookies[0].split(";")[0];
    expect(
      (await f.send(path + "recovery", { code: f.backupCodes[1] }, challenge))
        .status,
    ).toBe(401);
    const accepted = await f.send(
      path + "recovery",
      { code: codes[0] },
      challenge,
    );
    expect(accepted.status).toBe(204);
    expect(
      JSON.parse((await f.send(endpoint, undefined, session)).body),
    ).toEqual({ remaining: 9 });
    expect(
      f.withDb(
        (db) =>
          db
            .prepare("SELECT revoked_at_ms FROM web_sessions WHERE id=?")
            .get(fixtureAdminSessionId).revoked_at_ms,
      ),
    ).toBeNull();
  } finally {
    await f.close();
  }
});
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " Web recovery code management", () => {
    test.use({ locale });
    test("owner regenerates recovery codes once through Web UI and uses a new code in another session", async ({
      page,
      context,
    }) => {
      const f = await startFixture(
        false,
        false,
        true,
        true,
        true,
        true,
        false,
        true,
      );
      try {
        const fr = locale.startsWith("fr");
        const login = async (code) => {
          await page.goto(f.origin + "/login");
          await page.locator("#email").fill(address);
          await page.locator("#password").fill(oldPassword);
          await page.locator('button[type="submit"]').click();
          await page.locator("#recovery-choice").click();
          await page.locator("#code").fill(code);
          await page.locator('button[type="submit"]').click();
        };
        await login(f.backupCode);
        const panel = page.locator(
          'section[aria-labelledby="own-recovery-codes-title"]',
        );
        await expect(panel).toBeVisible();
        await page
          .getByRole("combobox", { name: /Langue|Language/u })
          .selectOption(fr ? "fr" : "en");
        await expect(panel.locator("strong")).toHaveText("9");
        await panel
          .getByRole("button", {
            name: fr ? "Générer dix nouveaux codes" : "Generate ten new codes",
          })
          .click();
        await panel.locator('[name="password"]').fill(oldPassword);
        await panel.locator('[name="code"]').fill(resetCode());
        await panel.locator('[name="confirmed"]').check();
        const generation = page.waitForResponse(
          (r) =>
            r.url() ===
            f.origin + "/api/v1/private/account/recovery-codes/generate",
        );
        await panel
          .getByRole("button", {
            name: fr ? "Confirmer le renouvellement" : "Confirm regeneration",
          })
          .click();
        expect((await generation).status()).toBe(200);
        const list = panel.locator("ol code");
        await expect(list).toHaveCount(10);
        const newCode = await list.first().textContent();
        expect(newCode).toMatch(/^arc1_/u);
        await panel
          .getByRole("button", {
            name: fr
              ? "J’ai conservé mes codes, masquer"
              : "I have saved my codes, hide them",
          })
          .click();
        await expect(list).toHaveCount(0);
        await page.reload();
        await expect(panel.locator("strong")).toHaveText("10");
        await expect(list).toHaveCount(0);
        // Independent browser authentication, without logging any code or
        // using it as a locator in snapshots.
        await context.clearCookies();
        await login(newCode);
        await expect(panel.locator("strong")).toHaveText("9");
      } finally {
        await f.close();
      }
    });
  });
}

test("administrator policy allows an invited observer to choose password-only and tightening immediately revokes the session over verified HTTPS", async () => {
  // The new authenticator's confirmation step is consumed. This new scenario
  // deliberately waits for a genuinely fresh 30-second step, not a bypass.
  test.setTimeout(65000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
  );
  try {
    const invitation = "/api/v1/invitation/",
      login = "/api/v1/demo/login/",
      policy = "/api/v1/private/admin/mfa-policy";
    const admitted = await f.send(invitation + "begin", { token: f.invite });
    expect(admitted.status).toBe(200);
    expect(JSON.parse(admitted.body)).toEqual({
      email: address,
      role: "observer",
      canSkipFactor: true,
    });
    const inviteCookie = admitted.cookies[0].split(";")[0];
    const created = await f.send(
      invitation + "password",
      { password, withoutMfa: true },
      inviteCookie,
    );
    expect(created.status).toBe(200);
    expect(JSON.parse(created.body)).toEqual({ completed: true });
    expect(created.cookies.every((c) => c.includes("Max-Age=0"))).toBe(true);
    const identity = f.withDb((db) =>
      db
        .prepare(
          "SELECT u.id,count(f.id) AS factors FROM user_accounts u LEFT JOIN totp_factors f ON f.user_id=u.id WHERE u.email_normalized=? GROUP BY u.id",
        )
        .get(address),
    );
    expect(identity?.factors).toBe(0);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare("SELECT count(*) AS n FROM web_sessions WHERE user_id=?")
            .get(identity.id).n,
      ),
    ).toBe(0);
    const proof = await f.send(login + "password", {
      email: address,
      password,
    });
    expect(proof.status).toBe(204);
    expect(proof.headers["x-arrpilot-password-only"]).toBe("allowed");
    const challenge = proof.cookies[0].split(";")[0];
    expect(
      (
        await f.send(login + "password-only", {}, challenge, {
          Origin: "https://other.invalid",
        })
      ).status,
    ).toBe(403);
    const signed = await f.send(login + "password-only", {}, challenge);
    expect(signed.status).toBe(204);
    const session = signed.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    expect(
      (await f.send("/api/v1/private/web-sessions", undefined, session)).status,
    ).toBe(200);
    expect((await f.send(policy, undefined, session)).status).toBe(403);
    const admin = await f.send(login + "password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    expect(admin.status).toBe(204);
    expect(admin.headers["x-arrpilot-password-only"]).toBeUndefined();
    const adminChallenge = admin.cookies[0].split(";")[0];
    expect(
      (await f.send(login + "password-only", {}, adminChallenge)).status,
    ).toBe(401);
    const strong = await f.send(
      login + "recovery",
      { code: f.adminBackupCode },
      adminChallenge,
    );
    expect(strong.status).toBe(204);
    const adminCookie = strong.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const read = await f.send(policy, undefined, adminCookie);
    expect(read.status).toBe(200);
    const current = JSON.parse(read.body);
    expect(current.mode).toBe("administrator");
    const changed = await f.send(
      policy + "/change",
      {
        next: "all",
        revision: current.revision,
        password: f.adminPassword,
        code: localPreviewFixtureCode(),
        confirmed: true,
      },
      adminCookie,
    );
    expect(changed.status).toBe(200);
    expect(JSON.parse(changed.body)).toMatchObject({
      mode: "all",
      revokedSessions: 1,
    });
    expect(
      (await f.send("/api/v1/private/web-sessions", undefined, session)).status,
    ).toBe(401);
    const after = await f.send(login + "password", {
      email: address,
      password,
    });
    expect(after.status).toBe(204);
    expect(after.headers["x-arrpilot-password-only"]).toBeUndefined();
    expect(after.headers["x-arrpilot-enrollment"]).toBe("enrollment-required");
    expect(
      (
        await f.send(
          login + "password-only",
          {},
          after.cookies[0].split(";")[0],
        )
      ).status,
    ).toBe(401);
    const enrollmentCookie = after.cookies[0].split(";")[0];
    expect(
      (
        await f.send(login + "enroll/begin", {}, enrollmentCookie, {
          Origin: "https://other.invalid",
        })
      ).status,
    ).toBe(403);
    const begin = await f.send(login + "enroll/begin", {}, enrollmentCookie);
    expect(begin.status).toBe(200);
    const setup = JSON.parse(begin.body).setupUri;
    const secret = new globalThis.URL(setup).searchParams.get("secret");
    expect(secret).toMatch(/^[A-Z2-7]{32}$/u);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM web_sessions WHERE user_id=? AND revoked_at_ms IS NULL",
            )
            .get(identity.id).n,
      ),
    ).toBe(0);
    const confirmedAt = Date.now();
    const completed = await f.send(
      login + "enroll/confirm",
      { code: codeFor(secret, confirmedAt) },
      enrollmentCookie,
    );
    expect(completed.status).toBe(204);
    expect(completed.cookies.every((c) => c.includes("Max-Age=0"))).toBe(true);
    expect(
      completed.cookies.some((c) => c.startsWith("__Host-arrpilot-session=")),
    ).toBe(false);
    expect(
      (
        await f.send(
          login + "enroll/confirm",
          { code: codeFor(secret, confirmedAt) },
          enrollmentCookie,
        )
      ).status,
    ).toBe(401);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM web_sessions WHERE user_id=? AND revoked_at_ms IS NULL",
            )
            .get(identity.id).n,
      ),
    ).toBe(0);
    const relogin = await f.send(login + "password", {
      email: address,
      password,
    });
    expect(relogin.status).toBe(204);
    expect(relogin.headers["x-arrpilot-enrollment"]).toBeUndefined();
    // Confirmation consumed this step. Wait for the next physical clock
    // boundary; the production verifier still rejects future/replayed codes.
    const remaining = Math.max(
      0,
      (Math.floor(confirmedAt / 30000) + 1) * 30000 - Date.now() + 350,
    );
    if (remaining > 0)
      await new Promise((resolve) => globalThis.setTimeout(resolve, remaining));
    const verified = await f.send(
      login + "totp",
      { code: codeFor(secret) },
      relogin.cookies[0].split(";")[0],
    );
    expect(verified.status).toBe(204);
  } finally {
    await f.close();
  }
});

async function openWeakMfaBrowser(locale, page) {
  const f = await startFixture(
    false,
    false,
    false,
    true,
    true,
    true,
    true,
    false,
    true,
  );
  try {
    const fr = locale.startsWith("fr"),
      login = "/api/v1/demo/login/",
      invitation = "/api/v1/invitation/",
      password = "A fictional invited account password",
      newPassword = "A different fictional invited account password";
    const invitationAdmitted = await f.send(invitation + "begin", {
      token: f.invite,
    });
    expect(invitationAdmitted.status).toBe(200);
    expect(
      (
        await f.send(
          invitation + "password",
          { password, withoutMfa: true },
          invitationAdmitted.cookies[0].split(";")[0],
        )
      ).status,
    ).toBe(200);
    const signIn = async (p) => {
      await page.goto(f.origin + "/login");
      await page.locator("#email").fill(address);
      await page.locator("#password").fill(p);
      await page.locator('button[type="submit"]').click();
      await expect(page.locator("#password-only-choice")).toBeVisible();
      const session = page.waitForResponse(
        (r) => r.url() === f.origin + login + "password-only",
      );
      await page.locator("#password-only-choice").click();
      expect((await session).status()).toBe(204);
    };
    await signIn(password);
    const panel = page.locator('section[aria-labelledby="own-mfa-title"]'),
      pwd = page.locator('section[aria-labelledby="own-password-title"]');
    await expect(panel).toBeVisible();
    await page
      .getByRole("combobox", { name: /Langue|Language/u })
      .selectOption(fr ? "fr" : "en");
    await expect(panel.getByRole("heading")).toHaveText(
      fr ? "Sécurité de mon compte" : "My account security",
    );
    await expect(
      page.locator('section[aria-labelledby="own-passkeys-title"]'),
    ).toHaveCount(0);
    await expect(pwd.locator('[name="code"]')).toHaveCount(0);
    return { f, fr, password, newPassword, panel, pwd, signIn };
  } catch (e) {
    await f.close();
    throw e;
  }
}
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " optional MFA owner lifecycle", () => {
    test.use({ locale });
    test("password-only invited user changes password and signs in with the new password from the Web security panel", async ({
      page,
      context,
    }) => {
      const { f, fr, password, newPassword, panel, pwd, signIn } =
        await openWeakMfaBrowser(locale, page);
      try {
        await pwd.locator('[name="current"]').fill(password);
        await pwd.locator('[name="next"]').fill(newPassword);
        await pwd.locator('[name="repeat"]').fill(newPassword);
        const changed = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/private/account/mfa/password",
        );
        await pwd
          .getByRole("button", {
            name: fr ? "Changer et me déconnecter" : "Change and sign out",
          })
          .click();
        expect((await changed).status()).toBe(204);
        await expect(page).toHaveURL(f.origin + "/login");
        expect(
          (await context.cookies(f.origin)).some(
            (c) => c.name === "__Host-arrpilot-session",
          ),
        ).toBe(false);
        await signIn(newPassword);
        await expect(panel).toBeVisible();
      } finally {
        await f.close();
      }
    });
    test("password-only invited user enrolls first factor from the Web security panel", async ({
      page,
      context,
    }) => {
      const { f, fr, password, panel } = await openWeakMfaBrowser(locale, page);
      try {
        await panel.locator('[name="password"]').fill(password);
        await panel
          .getByRole("button", {
            name: fr
              ? "Activer la double authentification"
              : "Enable two-factor authentication",
          })
          .click();
        const secretElement = panel.locator(".setup-secret");
        await expect(secretElement).toBeVisible();
        const secret = new globalThis.URL(
          await secretElement.textContent(),
        ).searchParams.get("secret");
        expect(secret).toMatch(/^[A-Z2-7]{32}$/u);
        await panel.locator('[name="code"]').fill(codeFor(secret));
        const confirmed = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/private/account/mfa/confirm",
        );
        await panel
          .getByRole("button", {
            name: fr
              ? "Confirmer et me reconnecter"
              : "Confirm and sign in again",
          })
          .click();
        expect((await confirmed).status()).toBe(204);
        await expect(page).toHaveURL(f.origin + "/login");
        expect(
          (await context.cookies(f.origin)).some(
            (c) => c.name === "__Host-arrpilot-session",
          ),
        ).toBe(false);
        const evidence = f.withDb(
          (db) =>
            db
              .prepare(
                "SELECT count(*) AS n FROM totp_factors f JOIN user_accounts u ON u.id=f.user_id WHERE u.email_normalized=? AND f.confirmed_at_ms IS NOT NULL",
              )
              .get(address).n,
        );
        expect(evidence).toBe(1);
      } finally {
        await f.close();
      }
    });
  });
}

test("production password reset link for an unenrolled account is one-shot and no session is created over verified HTTPS", async () => {
  const f = await startFixture(
    true,
    true,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
  );
  try {
    const body = { token: f.invite, password: resetPassword, code: "" };
    expect(
      (await f.send("/api/v1/password-reset", { ...body, code: "123456" }))
        .status,
    ).toBe(400);
    const r = await f.send("/api/v1/password-reset", body);
    expect(r.status).toBe(204);
    expect(r.cookies).toEqual([]);
    expect((await f.send("/api/v1/password-reset", body)).status).toBe(400);
    const state = f.withDb((db) =>
      db
        .prepare(
          "SELECT c.password_hash,s.revoked_at_ms FROM account_password_credentials c JOIN web_sessions s ON s.user_id=c.user_id WHERE c.user_id=?",
        )
        .get(resetTarget),
    );
    expect(state.revoked_at_ms).toBeGreaterThan(0);
    expect(await verifyPassword(resetPassword, state.password_hash)).toBe(true);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare("SELECT count(*) AS n FROM totp_factors WHERE user_id=?")
            .get(resetTarget).n,
      ),
    ).toBe(0);
  } finally {
    await f.close();
  }
});
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " reset without enrolled factor", () => {
    test.use({ locale });
    test("unenrolled recipient resets with an explicitly blank code from the Web form", async ({
      page,
      context,
    }) => {
      const f = await startFixture(
        false,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        true,
      );
      try {
        const fr = locale.startsWith("fr");
        await page.goto(f.origin + "/password-reset#" + f.invite);
        await page.locator("#password").fill(resetPassword);
        await page.locator("#repeat").fill(resetPassword);
        await expect(page.locator("#code")).toHaveValue("");
        const result = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/password-reset",
        );
        await page.locator("#confirm-label").click();
        expect((await result).status()).toBe(204);
        await expect(page.locator("#status")).toContainText(
          fr
            ? "inscris un authentificateur si nécessaire"
            : "enroll an authenticator if required",
        );
        expect(
          (await context.cookies(f.origin)).some(
            (c) => c.name === "__Host-arrpilot-session",
          ),
        ).toBe(false);
        expect(
          f.withDb(
            (db) =>
              db.prepare("SELECT count(*) AS n FROM password_reset_links").get()
                .n,
          ),
        ).toBe(0);
      } finally {
        await f.close();
      }
    });
  });
}

async function openProductionAdminAccountFixture() {
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
  );
  try {
    const login = "/api/v1/demo/login/";
    const admin = await f.send(login + "password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    expect(admin.status).toBe(204);
    const signed = await f.send(
      login + "recovery",
      { code: f.adminBackupCode },
      admin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const endpoint = "/api/v1/private/admin/accounts";
    const command = (command, overrides) => ({
      command,
      password: f.adminPassword,
      code: localPreviewFixtureCode(),
      confirmed: true,
      ...overrides,
    });
    return { f, login, cookie, endpoint, command };
  } catch (e) {
    await f.close();
    throw e;
  }
}
test("production Web administrator issues a private invitation once and recipient redeems it through HTTPS", async () => {
  const { f, cookie, endpoint, command } =
    await openProductionAdminAccountFixture();
  try {
    const email = "web-invited@fixture.invalid",
      mutation = command({ action: "invite", email, role: "observer" });
    expect((await f.send(endpoint + "/invitations")).status).toBe(401);
    expect(
      (
        await f.send(endpoint + "/command", mutation, cookie, {
          Origin: "https://other.invalid",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await f.send(
          endpoint + "/command",
          { ...mutation, actor: "foreign" },
          cookie,
        )
      ).status,
    ).toBe(400);
    const issued = await f.send(endpoint + "/command", mutation, cookie);
    expect(issued.status).toBe(200);
    expect(issued.headers["cache-control"]).toBe("no-store");
    const result = JSON.parse(issued.body);
    expect(result.kind).toBe("issued");
    expect(result.token).toMatch(/^ari1_/u);
    const listed = await f.send(endpoint + "/invitations", undefined, cookie);
    expect(listed.status).toBe(200);
    expect(listed.body).not.toContain(result.token);
    expect(JSON.parse(listed.body).items).toContainEqual({
      invitationId: expect.any(String),
      email,
      role: "observer",
      expiresAtMs: result.expiresAtMs,
    });
    expect((await f.send(endpoint + "/command", mutation, cookie)).status).toBe(
      401,
    );
    const admitted = await f.send("/api/v1/invitation/begin", {
      token: result.token,
    });
    expect(admitted.status).toBe(200);
    expect(JSON.parse(admitted.body)).toEqual({
      email,
      role: "observer",
      canSkipFactor: true,
    });
    const redeemed = await f.send(
      "/api/v1/invitation/password",
      { password, withoutMfa: true },
      admitted.cookies[0].split(";")[0],
    );
    expect(redeemed.status).toBe(200);
    expect(
      (await f.send("/api/v1/invitation/begin", { token: result.token }))
        .status,
    ).toBe(400);
  } finally {
    await f.close();
  }
});
test("production Web administrator cancels only the exact pending invitation", async () => {
  const { f, cookie, endpoint, command } =
    await openProductionAdminAccountFixture();
  try {
    const list = JSON.parse(
      (await f.send(endpoint + "/invitations", undefined, cookie)).body,
    ).items;
    const pending = list.find((row) => row.email === address);
    expect(pending).toBeTruthy();
    expect(
      (
        await f.send(
          endpoint + "/command",
          command({
            action: "cancel-invitation",
            email: address,
            invitationId: "a0000000-0000-4000-8000-000000000001",
          }),
          cookie,
        )
      ).status,
    ).toBe(401);
    const result = await f.send(
      endpoint + "/command",
      command({
        action: "cancel-invitation",
        email: address,
        invitationId: pending.invitationId,
      }),
      cookie,
    );
    expect(result.status).toBe(200);
    expect(JSON.parse(result.body)).toEqual({ kind: "cancelled" });
    expect(
      JSON.parse(
        (await f.send(endpoint + "/invitations", undefined, cookie)).body,
      ).items,
    ).toEqual([]);
    expect(
      (await f.send("/api/v1/invitation/begin", { token: f.invite })).status,
    ).toBe(400);
  } finally {
    await f.close();
  }
});
test("production Web administrator deactivates an invited observer and revokes its live session", async () => {
  const { f, login, cookie, endpoint, command } =
    await openProductionAdminAccountFixture();
  try {
    const first = await f.send("/api/v1/invitation/begin", { token: f.invite });
    expect(first.status).toBe(200);
    expect(
      (
        await f.send(
          "/api/v1/invitation/password",
          { password, withoutMfa: true },
          first.cookies[0].split(";")[0],
        )
      ).status,
    ).toBe(200);
    const start = await f.send(login + "password", {
      email: address,
      password,
    });
    expect(start.status).toBe(204);
    const session = await f.send(
      login + "password-only",
      {},
      start.cookies[0].split(";")[0],
    );
    expect(session.status).toBe(204);
    const observer = session.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    expect(
      (await f.send(endpoint + "/invitations", undefined, observer)).status,
    ).toBe(403);
    expect(
      (
        await f.send(
          endpoint + "/command",
          command({
            action: "disable",
            email: f.adminEmail,
            role: "administrator",
          }),
          observer,
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await f.send(
          endpoint + "/command",
          command({
            action: "disable",
            email: f.adminEmail,
            role: "administrator",
          }),
          cookie,
        )
      ).status,
    ).toBe(401);
    expect(
      (await f.send("/api/v1/private/web-sessions", undefined, observer))
        .status,
    ).toBe(200);
    const result = await f.send(
      endpoint + "/command",
      command({ action: "disable", email: address, role: "observer" }),
      cookie,
    );
    expect(result.status).toBe(200);
    expect(JSON.parse(result.body)).toEqual({ kind: "disabled" });
    expect(
      (await f.send("/api/v1/private/web-sessions", undefined, observer))
        .status,
    ).toBe(401);
    expect(
      (await f.send(endpoint + "/invitations", undefined, cookie)).status,
    ).toBe(200);
    expect(
      f.withDb((db) =>
        db
          .prepare(
            "SELECT is_active AS active FROM user_accounts WHERE email_normalized=?",
          )
          .get(address),
      ).active,
    ).toBe(0);
  } finally {
    await f.close();
  }
});

for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " Web administrator invitation", () => {
    test.use({ locale });
    test("actual Web panel issues and hides a private invitation over HTTPS loopback", async ({
      page,
    }) => {
      const f = await startFixture(
        false,
        false,
        false,
        true,
        true,
        true,
        true,
        false,
        true,
        false,
        true,
      );
      try {
        const fr = locale.startsWith("fr");
        await page.goto(f.origin + "/login");
        await page.locator("#email").fill(f.adminEmail);
        await page.locator("#password").fill(f.adminPassword);
        await page.locator('button[type="submit"]').click();
        await page.locator("#recovery-choice").click();
        await page.locator("#code").fill(f.adminBackupCode);
        const signed = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/demo/login/recovery",
        );
        await page.locator('button[type="submit"]').click();
        expect((await signed).status()).toBe(204);
        await page
          .getByRole("combobox", { name: /Langue|Language/u })
          .selectOption(fr ? "fr" : "en");
        await page
          .getByRole("button", { name: "Instances", exact: true })
          .click();
        const panel = page.getByRole("region", {
          name: fr ? "Actions administrateur" : "Administrator actions",
        });
        await expect(panel).toBeVisible();
        const email = "ui-invited@fixture.invalid";
        await panel
          .getByLabel(fr ? "Adresse e-mail à inviter" : "Email to invite")
          .fill(email);
        await panel
          .getByLabel(fr ? "Rôle à attribuer" : "Role to assign")
          .selectOption("observer");
        await panel
          .getByRole("button", {
            name: fr ? "Préparer l’action" : "Review action",
          })
          .click();
        await expect(panel.getByText(email, { exact: true })).toBeVisible();
        await panel
          .getByLabel(
            fr ? "Mot de passe administrateur" : "Administrator password",
          )
          .fill(f.adminPassword);
        await panel
          .getByLabel(fr ? "Code MFA actuel" : "Current MFA code")
          .fill(localPreviewFixtureCode());
        await panel
          .getByLabel(
            fr
              ? "Je confirme cette action précise."
              : "I confirm this exact action.",
          )
          .check();
        const issued = page.waitForResponse(
          (r) =>
            r.url() === f.origin + "/api/v1/private/admin/accounts/command",
        );
        await panel
          .getByRole("button", {
            name: fr ? "Confirmer l’action" : "Confirm action",
          })
          .click();
        expect((await issued).status()).toBe(200);
        const link = panel.getByLabel(
          fr ? "Lien d’invitation" : "Invitation link",
        );
        await expect(link).toBeVisible();
        const value = await link.inputValue();
        expect(value).toMatch(/\/invitation#ari1_/u);
        expect(
          await page.evaluate(() => JSON.stringify(globalThis.localStorage)),
        ).not.toContain(value);
        expect(
          await page.evaluate(() => JSON.stringify(globalThis.sessionStorage)),
        ).not.toContain(value);
        await panel
          .getByRole("button", { name: fr ? "Masquer le lien" : "Hide link" })
          .click();
        await expect(link).toHaveCount(0);
        const admitted = await f.send("/api/v1/invitation/begin", {
          token: new globalThis.URL(value).hash.slice(1),
        });
        expect(admitted.status).toBe(200);
        expect(JSON.parse(admitted.body).email).toBe(email);
      } finally {
        await f.close();
      }
    });
  });
}

test.describe("Web administrator lifecycle controls", () => {
  async function activePanel(f, page) {
    await page.goto(f.origin + "/login");
    await page.locator("#email").fill(f.adminEmail);
    await page.locator("#password").fill(f.adminPassword);
    await page.locator('button[type="submit"]').click();
    await page.locator("#recovery-choice").click();
    await page.locator("#code").fill(f.adminBackupCode);
    const signed = page.waitForResponse(
      (r) => r.url() === f.origin + "/api/v1/demo/login/recovery",
    );
    await page.locator('button[type="submit"]').click();
    expect((await signed).status()).toBe(204);
    await page.getByRole("button", { name: "Instances", exact: true }).click();
    const panel = page.getByRole("region", { name: "Actions administrateur" });
    await expect(panel).toBeVisible();
    return panel;
  }
  async function confirmAction(f, panel, page) {
    await panel.getByLabel("Mot de passe administrateur").fill(f.adminPassword);
    await panel.getByLabel("Code MFA actuel").fill(localPreviewFixtureCode());
    await panel.getByLabel("Je confirme cette action précise.").check();
    const committed = page.waitForResponse(
      (r) => r.url() === f.origin + "/api/v1/private/admin/accounts/command",
    );
    await panel.getByRole("button", { name: "Confirmer l’action" }).click();
    expect((await committed).status()).toBe(200);
  }
  test("actual Web panel cancels an exact invitation after confirmation", async ({
    page,
  }) => {
    const f = await startFixture(
      false,
      false,
      false,
      true,
      true,
      true,
      true,
      false,
      true,
      false,
      true,
    );
    try {
      const panel = await activePanel(f, page);
      await panel
        .getByLabel("Action sur les comptes")
        .selectOption("cancel-invitation");
      await panel
        .getByLabel("Invitation à annuler")
        .selectOption({ label: address + " · Observateur" });
      await panel.getByRole("button", { name: "Préparer l’action" }).click();
      await confirmAction(f, panel, page);
      await expect(panel.getByText("Invitation annulée.")).toBeVisible();
      expect(
        (await f.send("/api/v1/invitation/begin", { token: f.invite })).status,
      ).toBe(400);
    } finally {
      await f.close();
    }
  });
  test("actual Web panel disables another account and refreshes the directory", async ({
    page,
  }) => {
    const f = await startFixture(
      false,
      false,
      false,
      true,
      true,
      true,
      true,
      false,
      true,
      false,
      true,
    );
    try {
      const start = await f.send("/api/v1/invitation/begin", {
        token: f.invite,
      });
      expect(start.status).toBe(200);
      expect(
        (
          await f.send(
            "/api/v1/invitation/password",
            { password, withoutMfa: true },
            start.cookies[0].split(";")[0],
          )
        ).status,
      ).toBe(200);
      const panel = await activePanel(f, page);
      await panel.getByLabel("Action sur les comptes").selectOption("disable");
      const target = panel.getByLabel("Compte à désactiver");
      expect(await target.locator("option").allTextContents()).not.toContain(
        f.adminEmail,
      );
      await target.selectOption(address);
      await panel.getByRole("button", { name: "Préparer l’action" }).click();
      await confirmAction(f, panel, page);
      const row = page
        .getByRole("region", { name: "Comptes utilisateurs" })
        .getByRole("listitem")
        .filter({ hasText: address });
      await expect(row.getByText(/Désactivé/u)).toBeVisible();
    } finally {
      await f.close();
    }
  });
});

for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " custom source role administration", () => {
    test.use({ locale });
    test("custom role source grant review and fresh administrator proof", async ({
      page,
    }) => {
      const f = await startFixture(
        false,
        false,
        false,
        true,
        true,
        true,
        true,
        false,
        true,
        false,
        true,
        true,
      );
      try {
        const fr = locale.startsWith("fr");
        await page.goto(f.origin + "/login");
        await page.locator("#email").fill(f.adminEmail);
        await page.locator("#password").fill(f.adminPassword);
        await page.locator('button[type="submit"]').click();
        await page.locator("#recovery-choice").click();
        await page.locator("#code").fill(f.adminBackupCode);
        const signed = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/demo/login/recovery",
        );
        await page.locator('button[type="submit"]').click();
        expect((await signed).status()).toBe(204);
        await page
          .getByRole("combobox", { name: /Langue|Language/u })
          .selectOption(fr ? "fr" : "en");
        await page
          .getByRole("button", { name: "Instances", exact: true })
          .click();
        const panel = page.getByRole("region", {
          name: fr ? "Rôles personnalisés" : "Custom roles",
        });
        await expect(panel).toBeVisible();
        await panel
          .getByLabel(fr ? "Compte concerné" : "Target account")
          .selectOption("custom-family@fixture.invalid");
        await panel
          .getByLabel(fr ? "Instance concernée" : "Target instance")
          .selectOption("arr-11111111-1111-4111-8111-111111111111");
        await expect(
          panel.getByText(
            fr ? "Accès actuel : Aucun accès" : "Current access: No access",
          ),
        ).toBeVisible();
        await panel
          .getByLabel(fr ? "Nouvel accès" : "New access")
          .selectOption("read");
        await panel
          .getByRole("button", {
            name: fr
              ? "Préparer le changement d’accès"
              : "Review access change",
          })
          .click();
        await expect(
          panel.getByText(/custom-family@fixture.invalid · Fixture Radarr/u),
        ).toBeVisible();
        await panel
          .getByLabel(fr ? "Mot de passe actuel" : "Current password")
          .fill(f.adminPassword);
        await panel
          .getByLabel(fr ? "Code TOTP" : "TOTP code")
          .fill(localPreviewFixtureCode());
        await panel
          .getByLabel(fr ? "Je confirme cette action" : "I confirm this action")
          .check();
        const changed = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/private/admin/roles/command",
        );
        await panel
          .getByRole("button", {
            name: fr ? "Confirmer" : "Confirm",
            exact: true,
          })
          .click();
        expect((await changed).status()).toBe(200);
        await expect(
          panel.getByText(
            fr ? "Accès actuel : Lecture" : "Current access: Read",
          ),
        ).toBeVisible();
        expect(
          f.withDb(
            (db) =>
              db
                .prepare(
                  "SELECT level FROM arr_instance_grants WHERE user_id='fixture-custom-role-target'",
                )
                .get()?.level,
          ),
        ).toBe("read");
        expect(
          f.withDb((db) =>
            db
              .prepare(
                "SELECT before_level,after_level FROM custom_source_grant_events",
              )
              .get(),
          ),
        ).toEqual({ before_level: "none", after_level: "read" });
        expect(
          await page.evaluate(() => JSON.stringify(globalThis.sessionStorage)),
        ).not.toContain(f.adminPassword);
      } finally {
        await f.close();
      }
    });
  });
}

for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " custom native approval administration", () => {
    test.use({ locale });
    test("custom native approval uses a separate exact administrator review", async ({
      page,
    }) => {
      const f = await startFixture(
        false,
        false,
        false,
        true,
        true,
        true,
        true,
        false,
        true,
        false,
        true,
        "native",
      );
      try {
        const fr = locale.startsWith("fr");
        await page.goto(f.origin + "/login");
        await page.locator("#email").fill(f.adminEmail);
        await page.locator("#password").fill(f.adminPassword);
        await page.locator('button[type="submit"]').click();
        await page.locator("#recovery-choice").click();
        await page.locator("#code").fill(f.adminBackupCode);
        const signed = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/demo/login/recovery",
        );
        await page.locator('button[type="submit"]').click();
        expect((await signed).status()).toBe(204);
        await page
          .getByRole("combobox", { name: /Langue|Language/u })
          .selectOption(fr ? "fr" : "en");
        await page
          .getByRole("button", { name: "Instances", exact: true })
          .click();
        const panel = page.getByRole("region", {
          name: fr ? "Rôles personnalisés" : "Custom roles",
        });
        await expect(panel).toBeVisible();
        await panel
          .getByLabel(fr ? "Compte concerné" : "Target account")
          .selectOption("custom-family@fixture.invalid");
        await panel
          .getByLabel(fr ? "Instance concernée" : "Target instance")
          .selectOption("arr-11111111-1111-4111-8111-111111111111");
        const approvals = panel.getByRole("region", {
          name: fr ? "Approbations natives" : "Native approvals",
        });
        await expect(
          approvals.getByText(
            fr ? "Ajout de films · Non approuvé" : "Add movies · Not approved",
          ),
        ).toBeVisible();
        await approvals
          .getByRole("button", {
            name: fr ? "Préparer l’approbation" : "Review approval",
          })
          .click();
        await expect(
          panel.getByText(/custom-family@fixture.invalid · Fixture Radarr/u),
        ).toBeVisible();
        await panel
          .getByLabel(fr ? "Mot de passe actuel" : "Current password")
          .fill(f.adminPassword);
        await panel
          .getByLabel(fr ? "Code TOTP" : "TOTP code")
          .fill(localPreviewFixtureCode());
        await panel
          .getByLabel(fr ? "Je confirme cette action" : "I confirm this action")
          .check();
        const changed = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/private/admin/roles/command",
        );
        await panel
          .getByRole("button", {
            name: fr ? "Confirmer" : "Confirm",
            exact: true,
          })
          .click();
        expect((await changed).status()).toBe(200);
        await expect(
          approvals.getByText(
            fr ? "Ajout de films · Approuvé" : "Add movies · Approved",
          ),
        ).toBeVisible();
        expect(
          f.withDb((db) =>
            db
              .prepare(
                "SELECT operation,enabled FROM custom_native_approval_events",
              )
              .get(),
          ),
        ).toEqual({ operation: "movie-addition", enabled: 1 });
        expect(
          f.withDb(
            (db) =>
              db
                .prepare("SELECT count(*) AS n FROM arr_movie_addition_intents")
                .get()?.n,
          ),
        ).toBe(0);
      } finally {
        await f.close();
      }
    });
  });
}

test("production verified HTTPS admits only the reviewed custom native approval, without dispatch", async () => {
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "native",
  );
  try {
    const begin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    expect(begin.status).toBe(204);
    const signed = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const endpoint = "/api/v1/private/admin/roles";
    expect((await f.send(endpoint + "?page=1")).status).toBe(401);
    const view = await f.send(endpoint + "?page=1", undefined, cookie);
    expect(view.status).toBe(200);
    const data = JSON.parse(view.body),
      target = data.targets.find(
        (a) => a.email === "custom-family@fixture.invalid",
      ),
      source = data.sources.find(
        (s) => s.id === "arr-11111111-1111-4111-8111-111111111111",
      ),
      grant = target.grants.find((g) => g.sourceId === source.id),
      native = target.nativeApprovals.find(
        (n) => n.sourceId === source.id && n.operation === "movie-addition",
      );
    const command = {
      action: "native-approval",
      email: target.email,
      expectedRoleKey: target.roleKey,
      expectedRoleRevision: target.roleRevision,
      expectedAssignmentRevision: target.assignmentRevision,
      sourceId: source.id,
      sourceRevision: source.revision,
      expectedGrantRevision: grant.revision,
      operation: native.operation,
      expectedEpoch: native.epoch,
      expectedApprovalRevision: native.revision,
      enable: true,
    };
    const proof = {
      command,
      password: f.adminPassword,
      code: localPreviewFixtureCode(),
      confirmed: true,
    };
    expect(
      (
        await f.send(endpoint + "/command", proof, cookie, {
          Origin: "https://other.invalid",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await f.send(
          endpoint + "/command",
          { ...proof, command: { ...command, expectedAssignmentRevision: 99 } },
          cookie,
        )
      ).status,
    ).toBe(401);
    const changed = await f.send(endpoint + "/command", proof, cookie);
    expect(changed.status).toBe(200);
    expect(JSON.parse(changed.body)).toEqual({
      kind: "native-approval-changed",
    });
    expect(
      f.withDb((db) =>
        db
          .prepare(
            "SELECT operation,enabled FROM custom_native_approval_events",
          )
          .get(),
      ),
    ).toEqual({ operation: "movie-addition", enabled: 1 });
    expect(
      f.withDb(
        (db) =>
          db
            .prepare("SELECT count(*) AS n FROM arr_movie_addition_intents")
            .get()?.n,
      ),
    ).toBe(0);
  } finally {
    await f.close();
  }
});

// The synthetic production hostname cannot be directly resolved from every
// managed Chromium namespace. Route only its exact origin through the existing
// certificate-verified loopback HTTPS fixture, preserving status/body/headers
// and the browser's actual cookie, Origin and CSRF. Do not mock server responses.
async function bridgeProductionBrowser(page, f) {
  await page.route(f.origin + "/**", async (route) => {
    const request = route.request(),
      url = new globalThis.URL(request.url());
    if (url.origin !== f.origin || !["GET", "POST"].includes(request.method()))
      return route.abort();
    try {
      const browserHeaders = await request.allHeaders();
      const overrides = {};
      for (const key of [
        "origin",
        "sec-fetch-site",
        "x-arrpilot-csrf",
        "accept-language",
        "referer",
      ])
        if (browserHeaders[key]) overrides[key] = browserHeaders[key];
      const r = await f.send(
        url.pathname + url.search,
        request.method() === "POST" ? request.postDataJSON() : undefined,
        browserHeaders.cookie,
        overrides,
      );
      const headers = {};
      for (const [key, value] of Object.entries(r.headers))
        if (
          typeof value === "string" &&
          ![
            "content-length",
            "transfer-encoding",
            "connection",
            "content-encoding",
          ].includes(key)
        )
          headers[key] = value;
      await route.fulfill({ status: r.status, headers, body: r.body });
    } catch {
      // An aborted StrictMode request may disconnect while the TLS fixture
      // is responding. Propagate a network failure to the page, not an
      // unhandled route exception. The visible-flow assertions remain strict.
      await route.abort().catch(() => {});
    }
  });
}

test("production custom user obtains only business source context, never administrator drafts or foreign source", async ({
  page,
}) => {
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context",
  );
  try {
    const endpoint = "/api/v1/local/active-arr-connections";
    const source = "arr-11111111-1111-4111-8111-111111111111",
      foreign = "arr-22222222-2222-4222-8222-222222222222";
    expect((await f.send(endpoint)).status).toBe(401);
    const begin = await f.send("/api/v1/demo/login/password", {
      email: "custom-family@fixture.invalid",
      password: "A fictitious role target password",
    });
    expect(begin.status).toBe(204);
    expect(begin.headers["x-arrpilot-password-only"]).toBe("allowed");
    const signed = await f.send(
      "/api/v1/demo/login/password-only",
      {},
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const context = await f.send(endpoint, undefined, cookie);
    expect(context.status).toBe(200);
    const result = JSON.parse(context.body);
    expect(result.items.map((item) => item.id)).toEqual([source]);
    expect(context.body).not.toContain(foreign);
    expect(context.body).not.toContain("fixture-source-key");
    expect(typeof result.csrf).toBe("string");
    expect(
      (await f.send("/api/v1/private/account-security", undefined, cookie))
        .status,
    ).toBe(200);

    expect(result.capabilities).toEqual({
      administrator: false,
      configured: true,
      sources: true,
      catalogue: false,
      metadataSearch: true,
      releaseSearch: false,
      nativeMovieMonitoring: false,
      nativeEpisodeMonitoring: false,
      nativeGroupMonitoring: false,
      wantedReview: false,
      wantedPreferences: false,
      wantedPreferencesWrite: false,
      nativeTargetedSearch: false,
      nativeReleaseGrab: false,
      nativeMovieAddition: false,
      nativeSeriesAddition: false,
      statistics: false,
      queue: false,
      history: false,
      journal: false,
      notificationsHealth: false,
      notificationsDownload: false,
      notificationsCalendar: false,
      diagnostics: false,
      incidents: false,
      calendar: false,
      watch: false,
      taste: false,
      lists: false,
      goals: false,
      goalsWrite: false,
    });
    const split = cookie.indexOf("=");
    await page.context().addCookies([
      {
        name: cookie.slice(0, split),
        value: cookie.slice(split + 1),
        url: f.origin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    await expect(
      page.getByRole("region", { name: "Instances autorisées" }),
    ).toBeVisible();
    await expect(
      page.getByText("Fixture Radarr", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Hidden Fixture Sonarr", { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Instances", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Films", exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/Maquette P1|catalogue fictif/u)).toHaveCount(
      0,
    );
    await page
      .getByRole("combobox", { name: /Langue|Language/u })
      .selectOption("en");
    await expect(
      page.getByRole("region", { name: "Authorized instances" }),
    ).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
    ).toBeLessThanOrEqual(390);

    expect(
      (await f.send("/api/v1/demo/instance-drafts", undefined, cookie)).status,
    ).toBe(403);
    expect(
      (await f.send("/api/v1/private/admin/roles?page=1", undefined, cookie))
        .status,
    ).toBe(403);
    const call = (input) =>
      f.send(endpoint, input, cookie, { "X-ArrPilot-Csrf": result.csrf });
    expect(
      JSON.parse(
        (
          await call({
            action: "watch-read",
            draftId: source,
            target: { kind: "film", canonicalId: 1 },
          })
        ).body,
      ),
    ).toEqual({ state: "denied" });
    expect(
      JSON.parse((await call({ action: "read", draftId: source })).body),
    ).toEqual({ state: "denied" });
    expect(
      JSON.parse((await call({ action: "read", draftId: foreign })).body),
    ).toEqual({ state: "denied" });
    expect((await f.send(endpoint, { action: "list" }, cookie)).status).toBe(
      403,
    );
    expect(
      JSON.parse(
        (
          await call({
            action: "grouped-calendar",
            query: {
              sources: [{ source, kind: "radarr" }],
              window: { from: "2027-01-01", to: "2027-01-14" },
            },
          })
        ).body,
      ),
    ).toEqual({ state: "denied" });
    expect(
      (
        await f.send(
          "/api/v1/local/active-arr-review",
          {
            action: "review",
            review: "queue",
            draftId: source,
            query: { source, page: 1 },
          },
          cookie,
          { "X-ArrPilot-Csrf": result.csrf },
        )
      ).status,
    ).toBe(404);

    const adminBegin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const adminSigned = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      adminBegin.cookies[0].split(";")[0],
    );
    expect(adminSigned.status).toBe(204);
    const adminCookie = adminSigned.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const roleEndpoint = "/api/v1/private/admin/roles";
    const view = await f.send(roleEndpoint + "?page=1", undefined, adminCookie);
    expect(view.status).toBe(200);
    const data = JSON.parse(view.body),
      target = data.targets.find(
        (a) => a.email === "custom-family@fixture.invalid",
      ),
      pinned = data.sources.find((s) => s.id === source),
      grant = target.grants.find((g) => g.sourceId === source);
    const revoked = await f.send(
      roleEndpoint + "/command",
      {
        command: {
          action: "source-grant",
          email: target.email,
          expectedRoleKey: target.roleKey,
          expectedRoleRevision: target.roleRevision,
          expectedAssignmentRevision: target.assignmentRevision,
          sourceId: source,
          sourceRevision: pinned.revision,
          expectedLevel: grant.level,
          expectedGrantRevision: grant.revision,
          level: "none",
        },
        password: f.adminPassword,
        code: localPreviewFixtureCode(),
        confirmed: true,
      },
      adminCookie,
    );
    expect(revoked.status).toBe(200);
    const after = await f.send(endpoint, undefined, cookie);
    expect(after.status).toBe(200);
    expect(JSON.parse(after.body).items).toEqual([]);
    const personal = await f.send(
      "/api/v1/private/account-security",
      undefined,
      cookie,
    );
    expect(personal.status).toBe(200);
    expect(Array.isArray(JSON.parse(personal.body).items)).toBe(true);
    expect(personal.body).not.toContain("custom-family@fixture.invalid");

    await page
      .getByRole("region", { name: "Authorized instances" })
      .getByRole("button", { name: "Refresh" })
      .click();
    await expect(page.getByText("No accessible instances.")).toBeVisible();
    await expect(page.getByText("Fixture Radarr", { exact: true })).toHaveCount(
      0,
    );
  } finally {
    await f.close();
  }
});

test("production role-approved catalogue reads synthetic TLS Arr responses and clears results after permission revocation", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-catalogue",
  );
  try {
    const begin = await f.send("/api/v1/demo/login/password", {
      email: "custom-family@fixture.invalid",
      password: "A fictitious role target password",
    });
    const signed = await f.send(
      "/api/v1/demo/login/password-only",
      {},
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0],
      split = cookie.indexOf("=");
    await page.context().addCookies([
      {
        name: cookie.slice(0, split),
        value: cookie.slice(split + 1),
        url: f.origin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    const endpoint = "/api/v1/local/active-arr-connections",
      source = "arr-11111111-1111-4111-8111-111111111111",
      foreign = "arr-22222222-2222-4222-8222-222222222222";
    const context = await f.send(endpoint, undefined, cookie);
    const body = JSON.parse(context.body);
    expect(body.items.map((item) => item.id)).toEqual([source]);
    expect(body.capabilities).toMatchObject({
      catalogue: true,
      metadataSearch: true,
      nativeMovieAddition: false,
      nativeSeriesAddition: false,
      statistics: true,
      queue: true,
      calendar: true,
      watch: true,
      taste: true,
      lists: true,
      goals: true,
      goalsWrite: true,
      administrator: false,
    });
    const call = (input) =>
      f.send(endpoint, input, cookie, { "X-ArrPilot-Csrf": body.csrf });
    const relay = f.catalogueRelay;
    expect(relay.hits).toEqual([]);
    const forbidden = await call({
      action: "library-search",
      query: { sources: [foreign], kind: "series", pageSize: 20 },
    });
    expect(JSON.parse(forbidden.body)).toEqual({ state: "denied" });
    expect(relay.hits).toEqual([]);
    for (const selection of [
      { source: foreign, kind: "sonarr" },
      { source, kind: "sonarr" },
    ]) {
      const bad = await call({
        action: "grouped-calendar",
        query: {
          sources: [selection],
          window: { from: "2027-01-01", to: "2027-01-14" },
          page: 1,
        },
      });
      expect(JSON.parse(bad.body)).toEqual({ state: "denied" });
    }
    expect(relay.hits).toEqual([]);

    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    await expect(
      page
        .getByRole("region", { name: "Instances autorisées" })
        .getByText("Fixture Radarr", { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await page.getByRole("button", { name: "Films", exact: true }).click();
    await expect(page.getByRole("region", { name: "Films" })).toBeVisible();
    await page.getByRole("button", { name: "Consulter", exact: true }).click();
    await expect(
      page.getByText("Fictional film 01", { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      page.getByText("Fictional film 21", { exact: true }),
    ).toHaveCount(0);
    expect(relay.hits).toEqual(["/api/v3/system/status", "/api/v3/movie"]);
    await page
      .getByRole("button", { name: "Page suivante", exact: true })
      .click();
    await expect(
      page.getByText("Fictional film 21", { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      page.getByText("Fictional film 01", { exact: true }),
    ).toHaveCount(0);
    expect(relay.hits).toEqual([
      "/api/v3/system/status",
      "/api/v3/movie",
      "/api/v3/system/status",
      "/api/v3/movie",
    ]);
    expect(await page.locator("body").innerText()).not.toContain(
      "/fixture/private/path",
    );
    const watch = page.getByRole("group", {
      name: "Statut personnel de Fictional film 21",
    });
    await watch
      .getByRole("button", { name: "Statut personnel", exact: true })
      .click();
    await expect(watch.getByText("Statut actuel: Non renseigné")).toBeVisible({
      timeout: 15000,
    });
    await watch.getByLabel("Nouveau statut").selectOption("watched");
    page.once("dialog", (dialog) => dialog.accept());
    await watch.getByRole("button", { name: "Enregistrer le statut" }).click();
    await expect(watch.getByText("Statut personnel enregistré.")).toBeVisible({
      timeout: 15000,
    });
    await expect(watch.getByText("Statut actuel: Vu")).toBeVisible();
    const watchTarget = { kind: "film", canonicalId: 42020 };
    const stale = await call({
      action: "watch-save",
      draftId: source,
      target: watchTarget,
      status: "abandoned",
      expectedVersion: 0,
      confirmedByUser: true,
    });
    expect(JSON.parse(stale.body)).toEqual({
      state: "watch-save",
      result: { state: "conflict" },
    });
    const deniedWatch = await call({
      action: "watch-read",
      draftId: foreign,
      target: watchTarget,
    });
    expect(JSON.parse(deniedWatch.body)).toEqual({ state: "denied" });
    // Owner declarations never dispatch a native Arr mutation.
    expect(
      relay.hits.every(
        (hit) => hit === "/api/v3/system/status" || hit === "/api/v3/movie",
      ),
    ).toBe(true);

    await page
      .getByRole("button", { name: "Vue d’ensemble", exact: true })
      .click();
    const taste = page.getByRole("region", {
      name: "Préférences personnelles",
    });
    const beforeTaste = relay.hits.length;
    await taste
      .getByRole("button", { name: "Consulter mes préférences" })
      .click();
    await expect(taste.getByLabel("Genres favoris")).toBeEnabled({
      timeout: 15000,
    });
    await taste
      .getByLabel("Genres favoris")
      .selectOption(["fantasy", "science-fiction"]);
    await taste.getByLabel("Genres exclus").selectOption(["horror"]);
    await taste.getByLabel("Note minimale sur 10 (facultative)").fill("7.5");
    await taste.getByLabel("Séries terminées uniquement").check();
    page.once("dialog", (dialog) => dialog.accept());
    await taste
      .getByRole("button", { name: "Enregistrer mes préférences" })
      .click();
    await expect(taste.getByText("Préférences enregistrées.")).toBeVisible({
      timeout: 15000,
    });
    await expect(taste.getByLabel("Genres favoris")).toHaveValues([
      "fantasy",
      "science-fiction",
    ]);
    expect(relay.hits).toHaveLength(beforeTaste);
    const originalViewport = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
    ).toBeLessThanOrEqual(390);
    const tasteAudit = await new AxeBuilder({ page })
      .include(".business-taste")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(tasteAudit.violations.map((v) => v.id)).toEqual([]);
    if (originalViewport) await page.setViewportSize(originalViewport);
    const oldTaste = await call({
      action: "taste-save",
      draftId: source,
      expectedVersion: 0,
      preference: {
        likedGenres: [],
        excludedGenres: [],
        minimumRatingTenths: null,
        endedSeriesOnly: false,
      },
      confirmedByUser: true,
    });
    expect(JSON.parse(oldTaste.body)).toEqual({
      state: "taste-save",
      result: { state: "conflict" },
    });
    const statistics = page.getByRole("region", {
      name: "Statistiques de la médiathèque",
    });
    await statistics
      .getByRole("button", { name: "Consulter les statistiques" })
      .click();
    await expect(statistics.locator("dl")).toContainText("21", {
      timeout: 15000,
    });
    await expect(
      statistics.getByText("Copies signalées", { exact: true }),
    ).toBeVisible();

    await page
      .getByRole("button", { name: "File d’attente", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Consulter la file", exact: true })
      .click();
    await expect(
      page.getByText("Fictional transfer", { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    expect(relay.hits).toContain("/api/v3/queue?page=1&pageSize=25");

    await page.getByRole("button", { name: "Agenda", exact: true }).click();
    const calendar = page.getByRole("region", { name: "Agenda" });
    await calendar.getByLabel("Du", { exact: true }).fill("2027-01-01");
    await calendar.getByLabel("Au", { exact: true }).fill("2027-01-14");
    await calendar
      .getByRole("button", { name: "Consulter le calendrier", exact: true })
      .click();
    await expect(
      calendar.getByText("Fictional film 01", { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      calendar.getByText("Sortie numérique", { exact: true }),
    ).toBeVisible();
    relay.failCatalogue();
    const unavailable = await call({
      action: "grouped-calendar",
      query: {
        sources: [{ source, kind: "radarr" }],
        window: { from: "2027-01-01", to: "2027-01-14" },
        page: 1,
      },
    });
    expect(JSON.parse(unavailable.body)).toMatchObject({
      state: "grouped-calendar",
      result: { state: "unavailable", groups: [], totalMatches: 0 },
    });
    relay.restoreCatalogue();
    const beforeRevoke = relay.hits.length;
    expect(beforeRevoke).toBeGreaterThan(4);

    // Revoke the actual account/source grant while the agenda is displayed.
    const adminBegin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const adminSigned = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      adminBegin.cookies[0].split(";")[0],
    );
    const adminCookie = adminSigned.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const ownerContext = JSON.parse(
      (await f.send(endpoint, undefined, adminCookie)).body,
    );
    const ownerRead = await f.send(
      endpoint,
      { action: "watch-read", draftId: source, target: watchTarget },
      adminCookie,
      { "X-ArrPilot-Csrf": ownerContext.csrf },
    );
    expect(JSON.parse(ownerRead.body)).toMatchObject({
      state: "watch-read",
      result: { state: "visible", entry: { status: "unknown", version: 0 } },
    });
    const ownerTaste = await f.send(
      endpoint,
      { action: "taste-read", draftId: source },
      adminCookie,
      { "X-ArrPilot-Csrf": ownerContext.csrf },
    );
    expect(JSON.parse(ownerTaste.body)).toMatchObject({
      state: "taste-read",
      result: {
        state: "visible",
        preference: { version: 0, likedGenres: [], excludedGenres: [] },
      },
    });
    const roleEndpoint = "/api/v1/private/admin/roles";
    const view = JSON.parse(
      (await f.send(roleEndpoint + "?page=1", undefined, adminCookie)).body,
    );
    const target = view.targets.find(
        (a) => a.email === "custom-family@fixture.invalid",
      ),
      pinned = view.sources.find((s) => s.id === source),
      grant = target.grants.find((g) => g.sourceId === source);
    const revoked = await f.send(
      roleEndpoint + "/command",
      {
        command: {
          action: "source-grant",
          email: target.email,
          expectedRoleKey: target.roleKey,
          expectedRoleRevision: target.roleRevision,
          expectedAssignmentRevision: target.assignmentRevision,
          sourceId: source,
          sourceRevision: pinned.revision,
          expectedLevel: grant.level,
          expectedGrantRevision: grant.revision,
          level: "none",
        },
        password: f.adminPassword,
        code: localPreviewFixtureCode(),
        confirmed: true,
      },
      adminCookie,
    );
    expect(revoked.status).toBe(200);
    const deny = await call({
      action: "library-search",
      query: { sources: [source], kind: "film", pageSize: 20 },
    });
    expect(JSON.parse(deny.body)).toEqual({ state: "denied" });
    const grouped = await call({
      action: "grouped-calendar",
      query: {
        sources: [{ source, kind: "radarr" }],
        window: { from: "2027-01-01", to: "2027-01-14" },
        page: 1,
      },
    });
    expect(JSON.parse(grouped.body)).toEqual({ state: "denied" });
    const tasteDenied = await call({ action: "taste-read", draftId: source });
    expect(JSON.parse(tasteDenied.body)).toEqual({ state: "denied" });
    expect(relay.hits).toHaveLength(beforeRevoke);
    // Session still has catalogue capability, but its source selection is gone.
    await page
      .getByRole("button", { name: "Vue d’ensemble", exact: true })
      .click();
    await page
      .getByRole("region", { name: "Instances autorisées" })
      .getByRole("button", { name: "Actualiser" })
      .click();
    await expect(page.getByText("Aucune instance accessible.")).toBeVisible();
    await expect(
      page.getByText("Fictional film 21", { exact: true }),
    ).toHaveCount(0);
  } finally {
    await f.close();
  }
});

test("production personal lists and film quality goals are source-gated and locally versioned", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-catalogue",
  );
  try {
    const begin = await f.send("/api/v1/demo/login/password", {
      email: "custom-family@fixture.invalid",
      password: "A fictitious role target password",
    });
    const signed = await f.send(
      "/api/v1/demo/login/password-only",
      {},
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0],
      split = cookie.indexOf("=");
    const endpoint = "/api/v1/local/active-arr-connections",
      source = "arr-11111111-1111-4111-8111-111111111111",
      foreign = "arr-22222222-2222-4222-8222-222222222222";
    const context = JSON.parse(
      (await f.send(endpoint, undefined, cookie)).body,
    );
    expect(context.capabilities).toMatchObject({
      lists: true,
      goals: true,
      goalsWrite: true,
    });
    const call = async (input) => {
      const r = await f
        .send(endpoint, input, cookie, {
          "X-ArrPilot-Csrf": context.csrf,
        })
        .catch((error) => {
          throw new Error(`Fixture call ${input.action} failed`, {
            cause: error,
          });
        });
      return { status: r.status, body: r.body ? JSON.parse(r.body) : null };
    };
    const listRead = (operation) =>
      call({ action: "lists-read", draftId: source, operation });
    const listWrite = (operation) =>
      call({
        action: "lists-save",
        draftId: source,
        confirmedByUser: true,
        operation,
      });
    expect(
      (await listRead({ action: "list", page: 1 })).body.result,
    ).toMatchObject({ canCreate: true, total: 0 });
    expect(
      (
        await call({
          action: "lists-read",
          draftId: foreign,
          operation: { action: "list", page: 1 },
        })
      ).body,
    ).toEqual({ state: "denied" });
    const created = (
      await listWrite({
        action: "create",
        name: "Fixture lists",
        kind: "custom",
      })
    ).body.result;
    expect(created.state).toBe("saved");
    const listId = created.list.id;
    const item = { kind: "film", canonicalId: 42000 };
    expect(
      (
        await listWrite({
          action: "add-item",
          listId,
          expectedVersion: 1,
          reference: item,
          title: "Fictional film 01",
        })
      ).body.result,
    ).toMatchObject({ state: "saved", list: { version: 2 } });
    expect(
      (
        await listWrite({
          action: "rename",
          listId,
          expectedVersion: 1,
          name: "Stale",
        })
      ).body.result.state,
    ).toBe("conflict");
    expect(
      (await listRead({ action: "read", listId, page: 1 })).body.result,
    ).toMatchObject({
      state: "visible",
      list: { version: 2 },
      items: [{ ...item, title: "Fictional film 01", position: 1 }],
      recipients: [],
    });
    expect(
      (
        await listWrite({
          action: "share",
          listId,
          expectedVersion: 2,
          recipientId: "admin",
        })
      ).status,
    ).toBe(404);
    const goalTarget = {
      source,
      target: { kind: "film", movieId: 7, tmdbId: 42000 },
    };
    const goal = (action, query) =>
      call({ action: `quality-goal-${action}`, query });
    expect(
      (await goal("list", { sources: [source], page: 1 })).body.result,
    ).toMatchObject({ state: "listed", canEdit: true, total: 0 });
    expect(
      (
        await goal("create", {
          criterion: "configured-quality-cutoff",
          dueOn: null,
          targets: [{ ...goalTarget, source: foreign }],
          confirmedByUser: true,
        })
      ).body,
    ).toEqual({ state: "denied" });
    const g = (
      await goal("create", {
        criterion: "configured-quality-and-format-target",
        dueOn: null,
        targets: [goalTarget],
        confirmedByUser: true,
      })
    ).body.result;
    expect(g.state).toBe("created");
    expect(
      (await goal("read", { goalId: g.goalId, sources: [source] })).body.result,
    ).toMatchObject({
      state: "visible",
      goal: {
        canEdit: true,
        version: 1,
        criterion: "configured-quality-and-format-target",
        targets: [goalTarget],
      },
    });
    expect(
      (
        await goal("refresh", {
          goalId: g.goalId,
          sources: [source],
          expectedVersion: 1,
          confirmedByUser: true,
        })
      ).body.result,
    ).toMatchObject({
      state: "visible",
      goal: { progress: { met: 1, total: 1 }, recommendation: "observed-met" },
    });
    expect(
      (
        await goal("manage", {
          goalId: g.goalId,
          sources: [source],
          expectedVersion: 1,
          action: "pause",
          confirmedByUser: true,
        })
      ).body.result,
    ).toMatchObject({ state: "updated", version: 2 });
    expect(
      (
        await goal("manage", {
          goalId: g.goalId,
          sources: [source],
          expectedVersion: 2,
          action: "resume",
          confirmedByUser: true,
        })
      ).body.result,
    ).toMatchObject({ state: "updated", version: 3 });
    await page.context().addCookies([
      {
        name: cookie.slice(0, split),
        value: cookie.slice(split + 1),
        url: f.origin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    page.on("dialog", (d) => d.accept());
    const lists = page.getByRole("region", { name: "Listes personnelles" });
    await lists.getByRole("button", { name: "Consulter mes listes" }).click();
    await lists.getByRole("button", { name: "Ouvrir: Fixture lists" }).click();
    await expect(
      lists.getByText("1. Fictional film 01", { exact: true }),
    ).toBeVisible();
    await lists.getByRole("button", { name: "Retirer de la liste" }).click();
    await expect(
      lists.getByText("Aucune liste ou référence à afficher.", { exact: true }),
    ).toBeVisible();
    const goals = page.getByRole("region", {
      name: "Objectifs qualité personnels",
    });
    await goals
      .getByRole("button", { name: "Consulter mes objectifs" })
      .click();
    await expect(
      goals.getByText("Film (TMDb 42000)", { exact: true }),
    ).toBeVisible();
    await goals.getByRole("button", { name: "Supprimer l’objectif" }).click();
    await expect(
      goals.getByText("Aucun objectif de film pour cette instance.", {
        exact: true,
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Films", exact: true }).click();
    await page.getByRole("button", { name: "Consulter", exact: true }).click();
    const add = page.getByRole("group", {
      name: "Ajouter à une liste: Fictional film 01",
    });
    await add
      .getByRole("button", { name: "Ajouter à une liste", exact: true })
      .click();
    await add.getByLabel("Choisir une liste").selectOption(listId);
    await add
      .getByRole("button", { name: "Ajouter à une liste", exact: true })
      .last()
      .click();
    await expect(add.getByText("Modification enregistrée.")).toBeVisible();
    const create = page.getByRole("group", {
      name: "Créer un objectif qualité: Fictional film 01",
    });
    await create
      .getByRole("button", { name: "Créer un objectif qualité", exact: true })
      .click();
    await create
      .getByLabel("Critère qualité")
      .selectOption("configured-quality-cutoff");
    await create
      .getByRole("button", { name: "Créer un objectif qualité", exact: true })
      .last()
      .click();
    await expect(
      create.getByText("Objectif de film créé et vérifié."),
    ).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
    ).toBeLessThanOrEqual(390);
    const audit = await new AxeBuilder({ page })
      .include(".business-list-control")
      .include(".business-goal-control")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(audit.violations.map((v) => v.id)).toEqual([]);
    const otherItem = { kind: "film", canonicalId: 42001 };
    const added = (
      await listWrite({
        action: "add-item",
        listId,
        expectedVersion: 4,
        reference: otherItem,
        title: "Fictional film 02",
      })
    ).body.result;
    expect(added).toMatchObject({ state: "saved", list: { version: 5 } });
    expect(
      (
        await listWrite({
          action: "move-item",
          listId,
          expectedVersion: 5,
          reference: otherItem,
          position: 1,
        })
      ).body.result,
    ).toMatchObject({ state: "saved", list: { version: 6 } });
    expect(
      (
        await listWrite({
          action: "rename",
          listId,
          expectedVersion: 6,
          name: "Renamed fixture",
        })
      ).body.result,
    ).toMatchObject({ state: "saved", list: { version: 7 } });
    expect(
      (await listRead({ action: "read", listId, page: 1 })).body.result,
    ).toMatchObject({
      state: "visible",
      list: { name: "Renamed fixture", version: 7 },
      items: [
        { ...otherItem, position: 1 },
        { ...item, position: 2 },
      ],
    });
    const adminBegin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const adminSigned = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      adminBegin.cookies[0].split(";")[0],
    );
    const adminCookie = adminSigned.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const adminContext = JSON.parse(
      (await f.send(endpoint, undefined, adminCookie)).body,
    );
    const ownerList = await f.send(
      endpoint,
      {
        action: "lists-read",
        draftId: source,
        operation: { action: "list", page: 1 },
      },
      adminCookie,
      { "X-ArrPilot-Csrf": adminContext.csrf },
    );
    expect(JSON.parse(ownerList.body)).toMatchObject({
      state: "lists-read",
      result: { total: 0 },
    });
    const ownerGoal = await f.send(
      endpoint,
      { action: "quality-goal-list", query: { sources: [source], page: 1 } },
      adminCookie,
      { "X-ArrPilot-Csrf": adminContext.csrf },
    );
    expect(JSON.parse(ownerGoal.body)).toMatchObject({
      state: "quality-goal",
      result: { total: 0 },
    });
    expect(
      (await listWrite({ action: "delete", listId, expectedVersion: 7 })).body
        .result,
    ).toMatchObject({ state: "deleted", listId });
    const roleEndpoint = "/api/v1/private/admin/roles";
    const view = JSON.parse(
        (await f.send(roleEndpoint + "?page=1", undefined, adminCookie)).body,
      ),
      target = view.targets.find(
        (a) => a.email === "custom-family@fixture.invalid",
      ),
      pinned = view.sources.find((s) => s.id === source),
      grant = target.grants.find((g) => g.sourceId === source);
    const revoked = await f.send(
      roleEndpoint + "/command",
      {
        command: {
          action: "source-grant",
          email: target.email,
          expectedRoleKey: target.roleKey,
          expectedRoleRevision: target.roleRevision,
          expectedAssignmentRevision: target.assignmentRevision,
          sourceId: source,
          sourceRevision: pinned.revision,
          expectedLevel: grant.level,
          expectedGrantRevision: grant.revision,
          level: "none",
        },
        password: f.adminPassword,
        code: localPreviewFixtureCode(),
        confirmed: true,
      },
      adminCookie,
    );
    expect(revoked.status).toBe(200);
    const before = f.catalogueRelay.hits.length;
    expect((await listRead({ action: "list", page: 1 })).body).toEqual({
      state: "denied",
    });
    expect((await goal("list", { sources: [source], page: 1 })).body).toEqual({
      state: "denied",
    });
    expect(f.catalogueRelay.hits).toHaveLength(before);
    expect(f.catalogueRelay.rejected).toEqual([]);
  } finally {
    await f.close();
  }
});

test("production history and stored diagnostics respect current source proof and explain uncertainty", async ({
  page,
}) => {
  test.setTimeout(120000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-observations",
  );
  try {
    const begin = await f.send("/api/v1/demo/login/password", {
      email: "custom-family@fixture.invalid",
      password: "A fictitious role target password",
    });
    const signed = await f.send(
      "/api/v1/demo/login/password-only",
      {},
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0],
      split = cookie.indexOf("="),
      source = "arr-11111111-1111-4111-8111-111111111111",
      foreign = "arr-22222222-2222-4222-8222-222222222222",
      endpoint = "/api/v1/local/active-arr-connections",
      review = "/api/v1/local/active-arr-review";
    const context = JSON.parse(
      (await f.send(endpoint, undefined, cookie)).body,
    );
    expect(context.capabilities).toMatchObject({
      history: true,
      diagnostics: true,
      incidents: true,
      administrator: false,
    });
    const call = (path, input) =>
      f.send(path, input, cookie, { "X-ArrPilot-Csrf": context.csrf });
    const relay = f.catalogueRelay;
    const diag = await call(endpoint, {
      action: "source-diagnostics",
      draftId: source,
    });
    expect(diag.status).toBe(200);
    const findings = JSON.parse(diag.body).result;
    expect(findings).toMatchObject({
      source,
      evidenceState: "partial",
      basis: "stored-observations-only",
    });
    expect(findings.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "source-degraded",
          certainty: "reported",
        }),
        expect.objectContaining({
          code: "native-health-warning",
          severity: "warning",
        }),
        expect.objectContaining({
          code: "downloads-missing",
          certainty: "unknown",
        }),
      ]),
    );
    const incidents = await call(endpoint, {
      action: "source-incidents",
      draftId: source,
      days: 30,
    });
    expect(JSON.parse(incidents.body).result).toMatchObject({
      source,
      total: 1,
      incidents: [{ code: "native-health-warning", status: "open" }],
    });
    expect(relay.hits).toEqual([]);
    for (const action of ["source-diagnostics", "source-incidents"])
      expect(
        JSON.parse((await call(endpoint, { action, draftId: foreign })).body),
      ).toEqual({ state: "denied" });
    const deniedHistory = await call(review, {
      action: "review",
      review: "history",
      draftId: foreign,
      query: { source: foreign, page: 1 },
    });
    expect(deniedHistory.status).toBe(404);
    expect(relay.hits).toEqual([]);
    const observed = await call(review, {
      action: "review",
      review: "history",
      draftId: source,
      query: { source, page: 1 },
    });
    const data = JSON.parse(observed.body);
    expect(data).toMatchObject({
      state: "observed",
      kind: "radarr",
      page: 1,
      totalRecords: 26,
      nextPage: 2,
      fileEvidence: "not-checked",
      receiptCorrelation: "not-established",
    });
    expect(data.rows).toHaveLength(25);
    expect(observed.body).not.toContain("/fixture/private/history/path");
    expect(observed.body).not.toContain("fixture-private-transfer-");
    await page.context().addCookies([
      {
        name: cookie.slice(0, split),
        value: cookie.slice(split + 1),
        url: f.origin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    const diagPanel = page.getByRole("region", {
      name: "Diagnostic de l’instance",
    });
    await diagPanel
      .getByRole("button", { name: "Consulter le diagnostic" })
      .click();
    await expect(
      diagPanel.getByText("Avertissement natif Arr", { exact: true }),
    ).toBeVisible();
    await expect(
      diagPanel.getByText(
        "Observations partielles ou anciennes : conclusions limitées.",
      ),
    ).toBeVisible();
    const incidentPanel = page.getByRole("region", {
      name: "Incidents de l’instance",
    });
    await incidentPanel.getByLabel("Période observée").selectOption("7");
    await incidentPanel
      .getByRole("button", { name: "Consulter les incidents" })
      .click();
    await expect(
      incidentPanel.getByText("Avertissement natif Arr", { exact: true }),
    ).toBeVisible();
    await expect(incidentPanel.getByText(/Ouverts : 1/u)).toBeVisible();
    const historyPanel = page.getByRole("region", {
      name: "Historique des téléchargements",
    });
    await historyPanel
      .getByRole("button", { name: "Consulter l’historique" })
      .click();
    await expect(
      historyPanel.getByText("Événements sur cette page : 25"),
    ).toBeVisible();
    await historyPanel.getByRole("button", { name: "Page suivante" }).click();
    await expect(
      historyPanel.getByText("Événements sur cette page : 1"),
    ).toBeVisible();
    await historyPanel
      .getByLabel("Filtrer par événement")
      .selectOption("failure-recorded");
    await historyPanel
      .getByRole("button", { name: "Consulter l’historique" })
      .click();
    await expect(
      historyPanel.getByText("Événements sur cette page : 9"),
    ).toBeVisible();
    await expect(
      historyPanel.getByText("Échec signalé · 1080p", { exact: true }),
    ).toHaveCount(9);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
    ).toBeLessThanOrEqual(390);
    const audit = await new AxeBuilder({ page })
      .include(".business-observations")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(audit.violations.map((v) => v.id)).toEqual([]);
    const adminBegin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const adminSigned = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      adminBegin.cookies[0].split(";")[0],
    );
    const adminCookie = adminSigned.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const roleEndpoint = "/api/v1/private/admin/roles",
      view = JSON.parse(
        (await f.send(roleEndpoint + "?page=1", undefined, adminCookie)).body,
      ),
      target = view.targets.find(
        (a) => a.email === "custom-family@fixture.invalid",
      ),
      pinned = view.sources.find((s) => s.id === source),
      grant = target.grants.find((g) => g.sourceId === source);
    const revoked = await f.send(
      roleEndpoint + "/command",
      {
        command: {
          action: "source-grant",
          email: target.email,
          expectedRoleKey: target.roleKey,
          expectedRoleRevision: target.roleRevision,
          expectedAssignmentRevision: target.assignmentRevision,
          sourceId: source,
          sourceRevision: pinned.revision,
          expectedLevel: grant.level,
          expectedGrantRevision: grant.revision,
          level: "none",
        },
        password: f.adminPassword,
        code: localPreviewFixtureCode(),
        confirmed: true,
      },
      adminCookie,
    );
    expect(revoked.status).toBe(200);
    const before = relay.hits.length;
    for (const action of ["source-diagnostics", "source-incidents"])
      expect(
        JSON.parse((await call(endpoint, { action, draftId: source })).body),
      ).toEqual({ state: "denied" });
    expect(
      (
        await call(review, {
          action: "review",
          review: "history",
          draftId: source,
          query: { source, page: 1 },
        })
      ).status,
    ).toBe(404);
    expect(relay.hits).toHaveLength(before);
    expect(relay.rejected).toEqual([]);
    await page
      .getByRole("region", { name: "Instances autorisées" })
      .getByRole("button", { name: "Actualiser" })
      .click();
    await expect(page.getByText("Aucune instance accessible.")).toBeVisible();
    await expect(historyPanel).toHaveCount(0);
    await expect(diagPanel).toHaveCount(0);
    await expect(incidentPanel).toHaveCount(0);
  } finally {
    await f.close();
  }
});

test("production owner command receipts and scoped internal notifications are read only and private", async ({
  page,
}) => {
  test.setTimeout(120000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-receipts",
  );
  try {
    const begin = await f.send("/api/v1/demo/login/password", {
      email: "custom-family@fixture.invalid",
      password: "A fictitious role target password",
    });
    const signed = await f.send(
      "/api/v1/demo/login/password-only",
      {},
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0],
      split = cookie.indexOf("=");
    const source = "arr-11111111-1111-4111-8111-111111111111",
      foreign = "arr-22222222-2222-4222-8222-222222222222";
    const endpoint = "/api/v1/local/active-arr-connections";
    const context = JSON.parse(
      (await f.send(endpoint, undefined, cookie)).body,
    );
    expect(context.capabilities).toMatchObject({
      journal: true,
      notificationsHealth: true,
      notificationsDownload: true,
      notificationsCalendar: true,
      administrator: false,
    });
    const call = (input) =>
      f.send(endpoint, input, cookie, { "X-ArrPilot-Csrf": context.csrf });
    const ledger = JSON.parse(
      (await call({ action: "journal", draftId: source, summaryDays: 30 }))
        .body,
    );
    expect(ledger).toMatchObject({
      state: "journal",
      summary: {
        total: 22,
        sourceBindings: { "current-activation": 22, changed: 0, unknown: 0 },
      },
    });
    expect(ledger.receipts).toHaveLength(20);
    expect(ledger.receipts.map((r) => r.target.movieId)).not.toContain(999);
    expect(
      ledger.receipts.every(
        (r) =>
          r.transfer === "not-checked" &&
          r.file === "not-checked" &&
          r.state === "cancelled-before-dispatch",
      ),
    ).toBe(true);
    expect(
      JSON.parse(
        (await call({ action: "journal", draftId: source, after: ledger.next }))
          .body,
      ).receipts,
    ).toHaveLength(2);
    expect(
      JSON.parse((await call({ action: "journal", draftId: foreign })).body),
    ).toEqual({ state: "denied" });
    const notice = JSON.parse(
      (
        await call({
          action: "source-notification-inbox",
          draftId: source,
          category: "health",
          days: 7,
          page: 1,
        })
      ).body,
    );
    expect(notice.result).toMatchObject({
      category: "health",
      unread: 30,
      nextPage: 2,
    });
    expect(notice.result.items).toHaveLength(30);
    expect(
      JSON.parse(
        (
          await call({
            action: "source-notification-inbox",
            draftId: foreign,
            category: "health",
            days: 7,
            page: 1,
          })
        ).body,
      ),
    ).toEqual({ state: "denied" });
    const invalidCategory = await call({
      action: "source-notification-inbox",
      draftId: source,
      category: "system",
      days: 7,
      page: 1,
    });
    expect(invalidCategory.status).toBe(400);
    expect(invalidCategory.body).toBe("");
    expect(f.catalogueRelay.hits).toEqual([]);
    await page.context().addCookies([
      {
        name: cookie.slice(0, split),
        value: cookie.slice(split + 1),
        url: f.origin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    const journal = page.getByRole("region", {
      name: "Journal de mes commandes",
    });
    await journal
      .getByRole("button", { name: "Consulter mes commandes" })
      .click();
    await expect(
      journal
        .getByRole("listitem")
        .getByText("Demande de téléchargement", { exact: true }),
    ).toHaveCount(20);
    await expect(
      journal.getByText(/30 derniers jours : 22 reçus/u),
    ).toBeVisible();
    await journal.getByRole("button", { name: "Page suivante" }).click();
    await expect(
      journal
        .getByRole("listitem")
        .getByText("Demande de téléchargement", { exact: true }),
    ).toHaveCount(2);
    await journal
      .getByLabel("Type de commande")
      .selectOption("targeted-search");
    await journal
      .getByRole("button", { name: "Consulter mes commandes" })
      .click();
    await expect(journal.getByText("Aucun reçu sur cette page.")).toBeVisible();
    const notifications = page.getByRole("region", {
      name: "Notifications internes",
    });
    await notifications
      .getByRole("button", { name: "Consulter les notifications" })
      .click();
    await expect(
      notifications.getByText("Avertissement natif Arr", { exact: true }),
    ).toHaveCount(30);
    await expect(
      notifications.getByText("Non lues sur la période : 30"),
    ).toBeVisible();
    await notifications.getByRole("button", { name: "Page suivante" }).click();
    await expect(
      notifications.getByText("Avertissement natif Arr", { exact: true }),
    ).toHaveCount(1);
    await expect(notifications.getByText(/· Lue/u)).toBeVisible();
    await notifications.getByLabel("Catégorie").selectOption("download");
    await notifications
      .getByRole("button", { name: "Consulter les notifications" })
      .click();
    await expect(
      notifications.getByText("Transfert bloqué signalé", { exact: true }),
    ).toBeVisible();
    await expect(
      notifications.getByText("Non lues sur la période : 1"),
    ).toBeVisible();
    await expect(
      notifications.getByText("Avertissement natif Arr", { exact: true }),
    ).toHaveCount(0);
    await notifications.getByLabel("Catégorie").selectOption("calendar");
    await notifications
      .getByRole("button", { name: "Consulter les notifications" })
      .click();
    await expect(
      notifications.getByText("Date modifiée", { exact: true }),
    ).toBeVisible();
    await expect(
      notifications.getByText("Film de démonstration", { exact: true }),
    ).toBeVisible();
    await expect(
      notifications.getByText("2027-01-08 → 2027-01-12", { exact: true }),
    ).toBeVisible();
    await expect(
      notifications.getByText("Transfert bloqué signalé", { exact: true }),
    ).toHaveCount(0);
    await journal.getByLabel("Type de commande").selectOption("");
    await journal
      .getByRole("button", { name: "Consulter mes commandes" })
      .click();
    await expect(journal.getByRole("listitem")).toHaveCount(20);
    expect(f.catalogueRelay.hits).toEqual([]);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
    ).toBeLessThanOrEqual(390);
    const audit = await new AxeBuilder({ page })
      .include(".business-observations")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(audit.violations.map((v) => v.id)).toEqual([]);
    const adminBegin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const adminSigned = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      adminBegin.cookies[0].split(";")[0],
    );
    const adminCookie = adminSigned.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const roleEndpoint = "/api/v1/private/admin/roles",
      view = JSON.parse(
        (await f.send(roleEndpoint + "?page=1", undefined, adminCookie)).body,
      );
    const target = view.targets.find(
        (a) => a.email === "custom-family@fixture.invalid",
      ),
      pinned = view.sources.find((s) => s.id === source),
      grant = target.grants.find((g) => g.sourceId === source);
    const revoked = await f.send(
      roleEndpoint + "/command",
      {
        command: {
          action: "source-grant",
          email: target.email,
          expectedRoleKey: target.roleKey,
          expectedRoleRevision: target.roleRevision,
          expectedAssignmentRevision: target.assignmentRevision,
          sourceId: source,
          sourceRevision: pinned.revision,
          expectedLevel: grant.level,
          expectedGrantRevision: grant.revision,
          level: "none",
        },
        password: f.adminPassword,
        code: localPreviewFixtureCode(),
        confirmed: true,
      },
      adminCookie,
    );
    expect(revoked.status).toBe(200);
    expect(
      JSON.parse((await call({ action: "journal", draftId: source })).body),
    ).toEqual({ state: "denied" });
    expect(
      JSON.parse(
        (
          await call({
            action: "source-notification-inbox",
            draftId: source,
            category: "health",
            days: 7,
            page: 1,
          })
        ).body,
      ),
    ).toEqual({ state: "denied" });
    await page
      .getByRole("region", { name: "Instances autorisées" })
      .getByRole("button", { name: "Actualiser" })
      .click();
    await expect(page.getByText("Aucune instance accessible.")).toBeVisible();
    await expect(journal).toHaveCount(0);
    await expect(notifications).toHaveCount(0);
    expect(f.catalogueRelay.hits).toEqual([]);
    expect(f.catalogueRelay.rejected).toEqual([]);
  } finally {
    await f.close();
  }
});

test("production metadata review searches pinned Radarr and Sonarr and previews exact addition without native writes", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-metadata",
  );
  try {
    const begin = await f.send("/api/v1/demo/login/password", {
      email: "custom-family@fixture.invalid",
      password: "A fictitious role target password",
    });
    const signed = await f.send(
      "/api/v1/demo/login/password-only",
      {},
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0],
      split = cookie.indexOf("=");
    await page.context().addCookies([
      {
        name: cookie.slice(0, split),
        value: cookie.slice(split + 1),
        url: f.origin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    const endpoint = "/api/v1/local/active-arr-connections",
      review = "/api/v1/local/active-arr-review";
    const source = "arr-11111111-1111-4111-8111-111111111111",
      foreign = "arr-22222222-2222-4222-8222-222222222222",
      series = "arr-33333333-3333-4333-8333-333333333333";
    const context = JSON.parse(
      (await f.send(endpoint, undefined, cookie)).body,
    );
    expect(context.capabilities).toMatchObject({
      catalogue: false,
      metadataSearch: true,
      nativeMovieAddition: false,
      nativeSeriesAddition: false,
      administrator: false,
    });
    expect(context.items.map((x) => x.id).sort()).toEqual([source, series]);
    const call = (draftId, kind, query) =>
      f.send(
        review,
        {
          action: "review",
          review: kind,
          draftId,
          query: { source: draftId, ...query },
        },
        cookie,
        { "X-ArrPilot-Csrf": context.csrf },
      );
    const denied = await call(foreign, "sonarr-lookup", {
      query: { mode: "title", title: "Fictional metadata sonarr" },
      page: 1,
      pageSize: 10,
    });
    expect(denied.status).toBe(404);
    expect(f.catalogueRelay.hits).toEqual([]);
    expect(f.seriesMetadataRelay.hits).toEqual([]);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    await page.getByRole("button", { name: "Films", exact: true }).click();
    const meta = page.getByRole("region", {
      name: "Rechercher de nouveaux médias",
    });
    await expect(meta).toBeVisible();
    await meta
      .getByLabel("Titre", { exact: true })
      .fill("Fictional metadata radarr");
    expect(f.catalogueRelay.hits).toEqual([]);
    await meta.getByRole("button", { name: "Rechercher", exact: true }).click();
    await expect(
      meta.getByText("Fictional metadata radarr 01", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    const lookups = () =>
      f.catalogueRelay.hits.filter((x) => x.includes("/lookup?")).length;
    expect(lookups()).toBe(1);
    await meta
      .getByText("Métadonnées: Fictional metadata radarr 01", { exact: true })
      .click();
    await expect(
      meta.getByText(/Synthetic synopsis for a metadata test/u).first(),
    ).toBeVisible();
    await meta
      .getByText("Métadonnées: Fictional metadata radarr 01", { exact: true })
      .click();
    await meta
      .getByRole("button", { name: "Page suivante", exact: true })
      .click();
    await expect(
      meta.getByText("Fictional metadata radarr 11", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    expect(lookups()).toBe(1);
    await meta
      .getByRole("button", { name: "Page précédente", exact: true })
      .click();
    await expect(
      meta.getByText("Fictional metadata radarr 01", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    await meta
      .getByRole("button", {
        name: "Vérifier la présence: Fictional metadata radarr 01",
      })
      .click();
    await expect(meta.getByText(/Enregistré dans cette instance/u)).toBeVisible(
      { timeout: 30000 },
    );
    expect(lookups()).toBe(1);
    await meta
      .getByRole("button", {
        name: "Préparer l’ajout: Fictional metadata radarr 01",
      })
      .click();
    await expect(
      meta.getByText(/Déjà enregistré : aucun changement/u),
    ).toBeVisible({ timeout: 30000 });
    await meta
      .getByRole("button", {
        name: "Préparer l’ajout: Fictional metadata radarr 02",
      })
      .click();
    await expect(
      meta.getByRole("combobox", { name: "Profil qualité", exact: true }),
    ).toBeVisible({ timeout: 30000 });
    await meta
      .getByRole("combobox", { name: "Profil qualité", exact: true })
      .selectOption("11");
    await meta
      .getByRole("combobox", {
        name: "Dossier (libellé uniquement)",
        exact: true,
      })
      .selectOption("12");
    await meta.getByRole("checkbox", { name: "Fixture tag" }).check();
    await meta
      .getByRole("combobox", { name: "Mode de surveillance", exact: true })
      .selectOption("automatic-search");
    await meta
      .getByRole("button", { name: "Vérifier le plan", exact: true })
      .click();
    await expect(
      meta.getByRole("heading", { name: "Plan consultatif" }),
    ).toBeVisible({ timeout: 30000 });
    await expect(
      meta.getByText(/Recherche automatique prévue: Oui/u),
    ).toBeVisible();
    await expect(
      meta.getByText("/fixture/private/path", { exact: true }),
    ).toHaveCount(0);
    await meta
      .getByRole("combobox", { name: "Mode de surveillance", exact: true })
      .selectOption("manual-later");
    await expect(
      meta.getByRole("heading", { name: "Plan consultatif" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Séries", exact: true }).click();
    await meta
      .getByLabel("Titre", { exact: true })
      .fill("Fictional metadata sonarr");
    await meta.getByRole("button", { name: "Rechercher", exact: true }).click();
    await expect(
      meta.getByText("Fictional metadata sonarr 01", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    await meta
      .getByRole("button", {
        name: "Préparer l’ajout: Fictional metadata sonarr 02",
      })
      .click();
    await meta
      .getByRole("combobox", { name: "Profil qualité", exact: true })
      .selectOption("11", { timeout: 30000 });
    await meta
      .getByRole("combobox", {
        name: "Dossier (libellé uniquement)",
        exact: true,
      })
      .selectOption("12");
    await meta
      .getByRole("combobox", { name: "Mode de surveillance", exact: true })
      .selectOption("monitor-only");
    await meta
      .getByRole("combobox", { name: "Saisons à surveiller", exact: true })
      .selectOption("all");
    await meta
      .getByRole("button", { name: "Vérifier le plan", exact: true })
      .click();
    await expect(
      meta.getByRole("heading", { name: "Plan consultatif" }),
    ).toBeVisible({ timeout: 30000 });
    await expect(meta.getByText(/Saisons sélectionnées: 1, 2/u)).toBeVisible();
    expect(f.catalogueRelay.rejected).toEqual([]);
    expect(f.seriesMetadataRelay.rejected).toEqual([]);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
    ).toBeLessThanOrEqual(390);
    const axe = await new AxeBuilder({ page })
      .include(".business-metadata-results")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
    const forbidden = await f.send(
      endpoint,
      { action: "movie-addition-confirm", draftId: source, query: {} },
      cookie,
      { "X-ArrPilot-Csrf": context.csrf },
    );
    expect(forbidden.status).toBeGreaterThanOrEqual(400);
    const validButDisabled = await f.send(
      endpoint,
      {
        action: "movie-addition-prepare",
        draftId: source,
        query: {
          source,
          tmdbId: 42001,
          selection: {
            profileId: 11,
            folderId: 12,
            tagIds: [],
            minimumAvailability: "released",
            mode: "unmonitored",
          },
        },
      },
      cookie,
      { "X-ArrPilot-Csrf": context.csrf },
    );
    expect(validButDisabled.status).toBe(404);
    // A cached page is useful only to the same live source and role proof.
    const first = await call(series, "sonarr-lookup", {
      query: { mode: "title", title: "Fictional metadata sonarr" },
      page: 1,
      pageSize: 10,
    });
    expect(first.status).toBe(200);
    const cached = JSON.parse(first.body).pagination.sessionId;
    const before = f.seriesMetadataRelay.hits.length;
    expect(
      (
        await call(series, "sonarr-lookup", {
          query: { mode: "title", title: "different title" },
          page: 2,
          pageSize: 10,
          sessionId: cached,
        })
      ).status,
    ).toBe(404);
    expect(f.seriesMetadataRelay.hits).toHaveLength(before);
    const adminBegin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const adminSigned = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      adminBegin.cookies[0].split(";")[0],
    );
    expect(adminSigned.status).toBe(204);
    const adminCookie = adminSigned.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const roleEndpoint = "/api/v1/private/admin/roles",
      view = JSON.parse(
        (await f.send(roleEndpoint + "?page=1", undefined, adminCookie)).body,
      );
    const target = view.targets.find(
        (a) => a.email === "custom-family@fixture.invalid",
      ),
      pinned = view.sources.find((s) => s.id === series),
      grant = target.grants.find((g) => g.sourceId === series);
    const revoked = await f.send(
      roleEndpoint + "/command",
      {
        command: {
          action: "source-grant",
          email: target.email,
          expectedRoleKey: target.roleKey,
          expectedRoleRevision: target.roleRevision,
          expectedAssignmentRevision: target.assignmentRevision,
          sourceId: series,
          sourceRevision: pinned.revision,
          expectedLevel: grant.level,
          expectedGrantRevision: grant.revision,
          level: "none",
        },
        password: f.adminPassword,
        code: localPreviewFixtureCode(),
        confirmed: true,
      },
      adminCookie,
    );
    expect(revoked.status).toBe(200);
    const after = await call(series, "sonarr-lookup", {
      query: { mode: "title", title: "Fictional metadata sonarr" },
      page: 2,
      pageSize: 10,
      sessionId: cached,
    });
    expect([401, 404]).toContain(after.status);
    expect(f.seriesMetadataRelay.hits).toHaveLength(before);
    await expect(
      meta.getByText("Fictional metadata sonarr 01", { exact: true }),
    ).toHaveCount(0, { timeout: 30000 });
  } finally {
    await f.close();
  }
});

test("production opt-in native addition requires separate operator approval, exact human confirmation and owner receipt", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-native-addition",
  );
  try {
    const endpoint = "/api/v1/local/active-arr-connections",
      adminEndpoint = "/api/v1/private/admin/roles";
    const movie = "arr-11111111-1111-4111-8111-111111111111",
      series = "arr-33333333-3333-4333-8333-333333333333";
    const sessionCookie = (r) =>
      r.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0];
    const adminBegin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const adminSigned = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      adminBegin.cookies[0].split(";")[0],
    );
    expect(adminSigned.status).toBe(204);
    const adminCookie = sessionCookie(adminSigned),
      split = adminCookie.indexOf("=");
    const context = JSON.parse(
      (await f.send(endpoint, undefined, adminCookie)).body,
    );
    expect(context.capabilities).toMatchObject({
      administrator: true,
      nativeMovieAddition: true,
      nativeSeriesAddition: true,
    });
    const filmSelection = {
      profileId: 11,
      folderId: 12,
      tagIds: [13],
      minimumAvailability: "released",
      mode: "unmonitored",
    };
    const req = (cookie, csrf, action, source, query) =>
      f.send(
        endpoint,
        { action, draftId: source, ...(query ? { query } : {}) },
        cookie,
        { "X-ArrPilot-Csrf": csrf },
      );
    expect(
      JSON.parse(
        (
          await req(
            adminCookie,
            context.csrf,
            "movie-addition-availability",
            movie,
          )
        ).body,
      ),
    ).toMatchObject({
      state: "native-addition-availability",
      available: false,
      canManage: true,
      enabled: false,
    });
    expect(
      JSON.parse(
        (
          await req(
            adminCookie,
            context.csrf,
            "movie-addition-prepare",
            movie,
            { source: movie, tmdbId: 42001, selection: filmSelection },
          )
        ).body,
      ),
    ).toEqual({ state: "not-submitted" });
    expect(f.catalogueRelay.writes).toEqual([]);
    await page.context().addCookies([
      {
        name: adminCookie.slice(0, split),
        value: adminCookie.slice(split + 1),
        url: f.origin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    await page.getByRole("button", { name: "Films", exact: true }).click();
    const meta = page.getByRole("region", {
      name: "Rechercher de nouveaux médias",
    });
    await meta
      .getByLabel("Titre", { exact: true })
      .fill("Fictional metadata radarr");
    await meta.getByRole("button", { name: "Rechercher", exact: true }).click();
    await meta
      .getByRole("button", {
        name: "Préparer l’ajout: Fictional metadata radarr 02",
      })
      .click({ timeout: 30000 });
    await meta
      .getByRole("combobox", { name: "Profil qualité", exact: true })
      .selectOption("11");
    await meta
      .getByRole("combobox", {
        name: "Dossier (libellé uniquement)",
        exact: true,
      })
      .selectOption("12");
    await meta.getByRole("checkbox", { name: "Fixture tag" }).check();
    await meta
      .getByRole("button", { name: "Vérifier le plan", exact: true })
      .click();
    const native = meta.getByRole("region", { name: "Ajout natif explicite" });
    await expect(native).toBeVisible({ timeout: 30000 });
    await native
      .getByRole("button", { name: "Vérifier l’autorisation d’ajout" })
      .click();
    await native
      .getByRole("button", { name: "Préparer l’autorisation d’ajout" })
      .click({ timeout: 30000 });
    expect(f.catalogueRelay.writes).toEqual([]);
    await native
      .getByRole("button", { name: "Confirmer l’autorisation locale" })
      .click();
    await expect(
      native.getByRole("button", { name: "Vérifier l’autorisation d’ajout" }),
    ).toBeEnabled({ timeout: 30000 });
    await native
      .getByRole("button", { name: "Vérifier l’autorisation d’ajout" })
      .click();
    await native
      .getByRole("button", { name: "Préparer la confirmation d’ajout" })
      .click({ timeout: 30000 });
    await expect(
      native.getByRole("heading", { name: /Confirmation requise/u }),
    ).toBeVisible({ timeout: 45000 });
    expect(f.catalogueRelay.writes).toEqual([]);
    await native
      .getByRole("button", { name: "Confirmer l’ajout dans Arr" })
      .click();
    await expect(native.getByText(/Ajout accepté par Arr/u)).toBeVisible({
      timeout: 60000,
    });
    expect(f.catalogueRelay.writes).toHaveLength(1);
    expect(f.catalogueRelay.writes[0]).toMatchObject({
      tmdbId: 42001,
      monitored: false,
      addOptions: { searchForMovie: false },
    });
    await native.getByRole("button", { name: "Consulter le reçu" }).click();
    await expect(native.getByText(/Ajout accepté par Arr/u)).toBeVisible();
    expect(f.catalogueRelay.writes).toHaveLength(1);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
    ).toBeLessThanOrEqual(390);
    const audit = await new AxeBuilder({ page })
      .include(".business-native-addition")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(audit.violations.map((v) => v.id)).toEqual([]);
    // Custom role has source write rights and series:add but no separate
    // approval until the administrator explicitly confirms this exact target.
    const begin = await f.send("/api/v1/demo/login/password", {
      email: "custom-family@fixture.invalid",
      password: "A fictitious role target password",
    });
    const signed = await f.send(
      "/api/v1/demo/login/totp",
      { code: resetCode() },
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const customCookie = sessionCookie(signed),
      custom = JSON.parse(
        (await f.send(endpoint, undefined, customCookie)).body,
      );
    expect(custom.capabilities).toMatchObject({
      administrator: false,
      nativeMovieAddition: true,
      nativeSeriesAddition: true,
    });
    const selection = {
      profileId: 11,
      folderId: 12,
      tagIds: [],
      seriesType: "standard",
      seasonFolder: true,
      mode: "unmonitored",
      seasonSelection: { kind: "none" },
      includeSpecials: false,
      futureSeasons: false,
    };
    expect(
      JSON.parse(
        (
          await req(
            customCookie,
            custom.csrf,
            "series-addition-prepare",
            series,
            { source: series, tvdbId: 42002, selection },
          )
        ).body,
      ),
    ).toEqual({ state: "not-submitted" });
    const view = JSON.parse(
      (await f.send(adminEndpoint + "?page=1", undefined, adminCookie)).body,
    );
    const target = view.targets.find(
        (a) => a.email === "custom-family@fixture.invalid",
      ),
      pinned = view.sources.find((s) => s.id === series),
      grant = target.grants.find((g) => g.sourceId === series),
      approval = target.nativeApprovals.find(
        (a) => a.sourceId === series && a.operation === "series-addition",
      );
    const approved = await f.send(
      adminEndpoint + "/command",
      {
        command: {
          action: "native-approval",
          email: target.email,
          expectedRoleKey: target.roleKey,
          expectedRoleRevision: target.roleRevision,
          expectedAssignmentRevision: target.assignmentRevision,
          sourceId: series,
          sourceRevision: pinned.revision,
          expectedGrantRevision: grant.revision,
          operation: approval.operation,
          expectedEpoch: approval.epoch,
          expectedApprovalRevision: approval.revision,
          enable: true,
        },
        password: f.adminPassword,
        code: localPreviewFixtureCode(),
        confirmed: true,
      },
      adminCookie,
    );
    expect(approved.status).toBe(200);
    expect(f.seriesMetadataRelay.writes).toEqual([]);
    const current = JSON.parse(
      (await f.send(endpoint, undefined, customCookie)).body,
    );
    const bad = await req(
      customCookie,
      current.csrf,
      "series-addition-prepare",
      series,
      {
        source: series,
        tvdbId: 42002,
        selection: {
          ...selection,
          mode: "monitor-only",
          seasonSelection: { kind: "all" },
        },
      },
    );
    expect(JSON.parse(bad.body)).toEqual({ state: "not-submitted" });
    const review = JSON.parse(
      (
        await req(
          customCookie,
          current.csrf,
          "series-addition-prepare",
          series,
          { source: series, tvdbId: 42002, selection },
        )
      ).body,
    );
    expect(review).toMatchObject({
      state: "series-addition-review",
      tvdbId: 42002,
      authorization: "confirmation-required",
    });
    expect(f.seriesMetadataRelay.writes).toEqual([]);
    const other = await req(
      adminCookie,
      context.csrf,
      "series-addition-confirm",
      series,
      { source: series, proof: review.proof },
    );
    expect(JSON.parse(other.body)).toEqual({ state: "not-submitted" });
    const confirmed = JSON.parse(
      (
        await req(
          customCookie,
          current.csrf,
          "series-addition-confirm",
          series,
          { source: series, proof: review.proof },
        )
      ).body,
    );
    expect(confirmed).toMatchObject({
      state: "journal-result",
      result: {
        receipt: {
          state: "accepted",
          tvdbId: 42002,
          searchRequested: false,
          download: "not-verified",
        },
      },
    });
    expect(f.seriesMetadataRelay.writes).toHaveLength(1);
    const duplicate = await req(
      customCookie,
      current.csrf,
      "series-addition-confirm",
      series,
      { source: series, proof: review.proof },
    );
    expect(duplicate.status).toBe(200);
    expect(f.seriesMetadataRelay.writes).toHaveLength(1);
    const plan = (id) =>
      req(customCookie, current.csrf, "series-addition-prepare", series, {
        source: series,
        tvdbId: id,
        selection,
      });
    const drift = JSON.parse((await plan(42003)).body);
    expect(drift).toMatchObject({
      state: "series-addition-review",
      tvdbId: 42003,
    });
    f.seriesMetadataRelay.changeProfile("Changed profile");
    expect(
      JSON.parse(
        (
          await req(
            customCookie,
            current.csrf,
            "series-addition-confirm",
            series,
            { source: series, proof: drift.proof },
          )
        ).body,
      ),
    ).toEqual({ state: "not-submitted" });
    expect(f.seriesMetadataRelay.writes).toHaveLength(1);
    f.seriesMetadataRelay.changeProfile("Fixture profile");
    const lost = JSON.parse((await plan(42004)).body);
    expect(lost).toMatchObject({
      state: "series-addition-review",
      tvdbId: 42004,
    });
    f.seriesMetadataRelay.loseNextResponse();
    const unknown = JSON.parse(
      (
        await req(
          customCookie,
          current.csrf,
          "series-addition-confirm",
          series,
          { source: series, proof: lost.proof },
        )
      ).body,
    );
    expect(unknown).toMatchObject({
      state: "journal-result",
      result: {
        receipt: {
          state: "outcome-unknown",
          tvdbId: 42004,
          download: "not-verified",
        },
      },
    });
    expect(f.seriesMetadataRelay.writes).toHaveLength(2);
    const beforeForeign = f.seriesMetadataRelay.hits.length;
    expect(
      JSON.parse(
        (
          await req(
            adminCookie,
            context.csrf,
            "series-addition-reconcile",
            series,
            { source: series, operationId: lost.proof },
          )
        ).body,
      ),
    ).toEqual({ state: "not-submitted" });
    expect(f.seriesMetadataRelay.hits).toHaveLength(beforeForeign);
    const observed = JSON.parse(
      (
        await req(
          customCookie,
          current.csrf,
          "series-addition-reconcile",
          series,
          { source: series, operationId: lost.proof },
        )
      ).body,
    );
    expect(observed).toMatchObject({
      state: "series-addition-receipt",
      receipt: {
        state: "registration-observed",
        tvdbId: 42004,
        download: "not-verified",
      },
    });
    expect(f.seriesMetadataRelay.writes).toHaveLength(2);
    expect(f.catalogueRelay.rejected).toEqual([]);
    expect(f.seriesMetadataRelay.rejected).toEqual([]);
  } finally {
    await f.close();
  }
});

test("production Web release review is explicit, consultative and bound to the exact authorized movie", async ({
  page,
}) => {
  test.setTimeout(120000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-release-review",
  );
  try {
    const source = "arr-11111111-1111-4111-8111-111111111111",
      foreign = "arr-22222222-2222-4222-8222-222222222222";
    const begin = await f.send("/api/v1/demo/login/password", {
      email: "custom-family@fixture.invalid",
      password: "A fictitious role target password",
    });
    const signed = await f.send(
      "/api/v1/demo/login/password-only",
      {},
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0],
      split = cookie.indexOf("=");
    const context = JSON.parse(
      (await f.send("/api/v1/local/active-arr-connections", undefined, cookie))
        .body,
    );
    expect(context.capabilities.releaseSearch).toBe(true);
    const endpoint = "/api/v1/local/active-arr-review";
    const query = {
      source,
      target: { kind: "film", movieId: 7, tmdbId: 42000 },
    };
    const req = (q, draftId = source) =>
      f.send(
        endpoint,
        { action: "review", review: "releases", draftId, query: q },
        cookie,
        { "X-ArrPilot-Csrf": context.csrf },
      );
    const forbidden = await req({ ...query, source: foreign }, foreign);
    if (forbidden.status < 400)
      expect(JSON.parse(forbidden.body)).toEqual({ state: "denied" });
    else expect([400, 403, 404]).toContain(forbidden.status);
    const bad = await req({
      ...query,
      sessionId: "11111111-1111-4111-8111-111111111111",
      prepareRank: 1,
    });
    expect(bad.status).toBeGreaterThanOrEqual(400);
    expect(f.catalogueRelay.hits).toEqual([]);
    await page.context().addCookies([
      {
        name: cookie.slice(0, split),
        value: cookie.slice(split + 1),
        url: f.origin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    await page.getByRole("button", { name: "Films", exact: true }).click();
    await page.getByRole("button", { name: "Consulter", exact: true }).click();
    await expect(
      page.getByText("Fictional film 01", { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    const region = page.getByRole("region", {
      name: "Comparer les versions disponibles: Fictional film 01",
    });
    await region
      .getByRole("button", { name: "Comparer les versions disponibles" })
      .click();
    expect(
      f.catalogueRelay.hits.filter((p) => p.includes("/release?")),
    ).toEqual([]);
    const releaseResponse = page.waitForResponse((r) =>
      r.url().endsWith("/api/v1/local/active-arr-review"),
    );
    await region
      .getByRole("button", { name: "Rechercher les versions" })
      .click();
    const response = await releaseResponse;
    expect(response.ok()).toBe(true);
    const observed = await response.json();
    expect(observed).toMatchObject({ status: "observed", compatible: 11 });
    await expect(region.getByText(/Fictional release 01/u)).toBeVisible({
      timeout: 30000,
    });
    await expect(region.getByText(/Fictional release 12/u)).toHaveCount(0);
    await region
      .getByRole("checkbox", {
        name: "Sélectionner pour comparer #1",
        exact: true,
      })
      .check();
    await region
      .getByRole("checkbox", {
        name: "Sélectionner pour comparer #2",
        exact: true,
      })
      .check();
    await expect(
      region.getByRole("region", { name: "Comparaison des deux résultats" }),
    ).toBeVisible();
    await region
      .getByRole("listitem")
      .filter({ hasText: "Fictional release 01" })
      .getByRole("button", { name: "Comparer avec le fichier déclaré" })
      .click();
    await expect(
      region.getByRole("region", { name: "Fichier déclaré par Arr" }),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      region
        .getByRole("region", { name: "Fichier déclaré par Arr" })
        .getByText("Fixture HD", { exact: true }),
    ).toBeVisible();
    await region.getByRole("button", { name: "Page suivante" }).click();
    await expect(region.getByText(/Fictional release 11/u)).toBeVisible({
      timeout: 15000,
    });
    await region.getByLabel("Filtre").selectOption("rejected");
    await expect(region.getByText(/Fictional release 12/u)).toBeVisible({
      timeout: 15000,
    });
    await expect(
      region.getByText("Refusée par Arr", { exact: true }),
    ).toBeVisible();
    expect(
      f.catalogueRelay.hits.filter((p) => p.includes("/release?")),
    ).toEqual(["/api/v3/release?movieId=7"]);
    expect(await page.locator("body").innerText()).not.toContain(
      "private-fixture-guid",
    );
    expect(await page.locator("body").innerText()).not.toContain(
      "https://fixture.invalid/private-url",
    );
    expect(f.catalogueRelay.rejected).toEqual([]);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
    ).toBeLessThanOrEqual(390);
    const audit = await new AxeBuilder({ page })
      .include(".business-release-review")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(audit.violations.map((v) => v.id)).toEqual([]);
    const adminBegin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const adminSigned = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      adminBegin.cookies[0].split(";")[0],
    );
    expect(adminSigned.status).toBe(204);
    const adminCookie = adminSigned.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const roleEndpoint = "/api/v1/private/admin/roles";
    const view = JSON.parse(
      (await f.send(roleEndpoint + "?page=1", undefined, adminCookie)).body,
    );
    const target = view.targets.find(
        (a) => a.email === "custom-family@fixture.invalid",
      ),
      pinned = view.sources.find((s) => s.id === source),
      grant = target.grants.find((g) => g.sourceId === source);
    const arrived = f.catalogueRelay.holdNextRelease();
    const pending = req(query);
    const resume = await Promise.race([
      arrived,
      new Promise((_, reject) =>
        globalThis
          .setTimeout(
            () => reject(Error("Synthetic release request not received")),
            15000,
          )
          .unref(),
      ),
    ]);
    try {
      const revoked = await f.send(
        roleEndpoint + "/command",
        {
          command: {
            action: "source-grant",
            email: target.email,
            expectedRoleKey: target.roleKey,
            expectedRoleRevision: target.roleRevision,
            expectedAssignmentRevision: target.assignmentRevision,
            sourceId: source,
            sourceRevision: pinned.revision,
            expectedLevel: grant.level,
            expectedGrantRevision: grant.revision,
            level: "none",
          },
          password: f.adminPassword,
          code: localPreviewFixtureCode(),
          confirmed: true,
        },
        adminCookie,
      );
      expect(revoked.status).toBe(200);
    } finally {
      resume();
    }
    const after = await pending;
    if (after.status < 400)
      expect(JSON.parse(after.body)).not.toHaveProperty("rows");
    const count = f.catalogueRelay.hits.length;
    const cached = await req({ ...query, sessionId: observed.sessionId });
    if (cached.status < 400)
      expect(JSON.parse(cached.body)).not.toHaveProperty("rows");
    expect(f.catalogueRelay.hits).toHaveLength(count);
    await expect(region).toHaveCount(0, { timeout: 15000 });
    await expect(
      page.getByText("Aucune instance de ce type disponible.", { exact: true }),
    ).toBeVisible();
  } finally {
    await f.close();
  }
});

test("production Web release review keeps an exact Sonarr episode distinct from broader packs and foreign sessions", async ({
  page,
}) => {
  test.setTimeout(120000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-release-review",
  );
  try {
    const source = "arr-33333333-3333-4333-8333-333333333333";
    const begin = await f.send("/api/v1/demo/login/password", {
      email: "custom-family@fixture.invalid",
      password: "A fictitious role target password",
    });
    const signed = await f.send(
      "/api/v1/demo/login/password-only",
      {},
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0],
      split = cookie.indexOf("=");
    const context = JSON.parse(
      (await f.send("/api/v1/local/active-arr-connections", undefined, cookie))
        .body,
    );
    expect(context.capabilities.releaseSearch).toBe(true);
    expect(context.items.map((s) => s.id)).toContain(source);
    const endpoint = "/api/v1/local/active-arr-review";
    const query = {
      source,
      target: {
        kind: "episode",
        seriesId: 7,
        seasonNumber: 1,
        episodeNumber: 1,
      },
    };
    const req = (q) =>
      f.send(
        endpoint,
        { action: "review", review: "releases", draftId: source, query: q },
        cookie,
        { "X-ArrPilot-Csrf": context.csrf },
      );
    const missing = await req({
      ...query,
      target: { ...query.target, episodeNumber: 99 },
    });
    expect(JSON.parse(missing.body)).toEqual({ status: "unavailable" });
    expect(
      f.seriesMetadataRelay.hits.filter((p) => p.includes("/release?")),
    ).toEqual([]);
    const unowned = await req({
      ...query,
      sessionId: "11111111-1111-4111-8111-111111111111",
    });
    expect(JSON.parse(unowned.body)).toEqual({ status: "unavailable" });
    expect(
      f.seriesMetadataRelay.hits.filter((p) => p.includes("/release?")),
    ).toEqual([]);
    await page.context().addCookies([
      {
        name: cookie.slice(0, split),
        value: cookie.slice(split + 1),
        url: f.origin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    await page.getByRole("button", { name: "Séries", exact: true }).click();
    await page.getByRole("button", { name: "Consulter", exact: true }).click();
    await expect(
      page.getByText("Fictional series 01", { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    const region = page.getByRole("region", {
      name: "Comparer les versions disponibles: Fictional series 01",
    });
    await region
      .getByRole("button", { name: "Comparer les versions disponibles" })
      .click();
    await region.getByLabel("Saison", { exact: true }).fill("1");
    await region.getByLabel("Épisode", { exact: true }).fill("1");
    await region
      .getByRole("button", { name: "Rechercher les versions" })
      .click();
    await expect(region.getByText(/Fictional episode release/u)).toBeVisible({
      timeout: 30000,
    });
    await expect(region.getByText(/Fictional broad pack/u)).toHaveCount(0);
    await region.getByLabel("Filtre").selectOption("pack");
    await expect(region.getByText(/Fictional broad pack/u)).toBeVisible();
    await expect(
      region.getByText(/Pack : couvre plus que l’épisode sélectionné/u),
    ).toBeVisible();
    await region.getByLabel("Filtre").selectOption("rejected");
    await expect(region.getByText(/Fictional rejected release/u)).toBeVisible();
    expect(
      f.seriesMetadataRelay.hits.filter((p) => p.includes("/release?")),
    ).toEqual(["/api/v3/release?episodeId=91"]);
    expect(f.seriesMetadataRelay.rejected).toEqual([]);
    expect(f.seriesMetadataRelay.writes).toEqual([]);
    expect(await page.locator("body").innerText()).not.toContain(
      "fictional-series-guid",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
    ).toBeLessThanOrEqual(390);
    const audit = await new AxeBuilder({ page })
      .include(".business-release-review")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(audit.violations.map((v) => v.id)).toEqual([]);
  } finally {
    await f.close();
  }
});

test("production Web release review denies an otherwise authorized catalogue reader without release permission", async () => {
  test.setTimeout(60000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-catalogue",
  );
  try {
    const source = "arr-11111111-1111-4111-8111-111111111111";
    const begin = await f.send("/api/v1/demo/login/password", {
      email: "custom-family@fixture.invalid",
      password: "A fictitious role target password",
    });
    const signed = await f.send(
      "/api/v1/demo/login/password-only",
      {},
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const context = JSON.parse(
      (await f.send("/api/v1/local/active-arr-connections", undefined, cookie))
        .body,
    );
    expect(context.capabilities).toMatchObject({
      catalogue: true,
      releaseSearch: false,
    });
    const result = await f.send(
      "/api/v1/local/active-arr-review",
      {
        action: "review",
        review: "releases",
        draftId: source,
        query: { source, target: { kind: "film", movieId: 7, tmdbId: 42000 } },
      },
      cookie,
      { "X-ArrPilot-Csrf": context.csrf },
    );
    if (result.status < 400)
      expect(JSON.parse(result.body)).toEqual({ state: "denied" });
    else expect([400, 403, 404]).toContain(result.status);
    expect(f.catalogueRelay.hits).toEqual([]);
  } finally {
    await f.close();
  }
});

test("production singleton monitoring requires independent source approval, exact human confirmation and owner observation", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-native-monitoring",
  );
  try {
    const movie = "arr-11111111-1111-4111-8111-111111111111",
      series = "arr-33333333-3333-4333-8333-333333333333",
      endpoint = "/api/v1/local/active-arr-connections";
    const sessionCookie = (r) =>
      r.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0];
    const adminBegin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const adminSigned = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      adminBegin.cookies[0].split(";")[0],
    );
    expect(adminSigned.status).toBe(204);
    const adminCookie = sessionCookie(adminSigned),
      admin = JSON.parse((await f.send(endpoint, undefined, adminCookie)).body);
    const req = (cookie, csrf, action, source, query) =>
      f.send(
        endpoint,
        { action, draftId: source, ...(query ? { query } : {}) },
        cookie,
        { "X-ArrPilot-Csrf": csrf },
      );
    expect(admin.capabilities).toMatchObject({
      nativeMovieMonitoring: true,
      nativeEpisodeMonitoring: true,
      nativeMovieAddition: false,
      nativeSeriesAddition: false,
    });
    expect(
      JSON.parse(
        (
          await req(
            adminCookie,
            admin.csrf,
            "movie-monitoring-prepare",
            movie,
            {
              source: movie,
              nativeMovieId: 7,
              tmdbId: 42000,
              monitored: false,
            },
          )
        ).body,
      ),
    ).toEqual({ state: "not-submitted" });
    expect(f.catalogueRelay.monitorWrites).toEqual([]);
    const setCookie = async (cookie) => {
      const split = cookie.indexOf("=");
      await page.context().addCookies([
        {
          name: cookie.slice(0, split),
          value: cookie.slice(split + 1),
          url: f.origin,
          httpOnly: true,
          secure: true,
          sameSite: "Lax",
        },
      ]);
    };
    await setCookie(adminCookie);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    await page.getByRole("button", { name: "Films", exact: true }).click();
    await page.getByRole("button", { name: "Consulter", exact: true }).click();
    const region = page.getByRole("region", {
      name: "Surveillance exacte: Fictional film 01",
    });
    await region
      .getByRole("button", { name: "Surveillance exacte", exact: true })
      .click({ timeout: 15000 });
    await region
      .getByRole("button", { name: "Vérifier l’autorisation" })
      .click();
    await region
      .getByRole("button", { name: "Préparer l’autorisation" })
      .click({ timeout: 30000 });
    expect(f.catalogueRelay.monitorWrites).toEqual([]);
    await region
      .getByRole("button", { name: "Confirmer l’autorisation locale" })
      .click();
    await region
      .getByRole("button", { name: "Vérifier la surveillance actuelle" })
      .click();
    await expect(
      region.getByText(
        "Surveillance configurée: Oui · Surveillance effective: Oui",
        { exact: true },
      ),
    ).toBeVisible({ timeout: 30000 });
    await region
      .getByRole("button", { name: "Préparer l’arrêt de la surveillance" })
      .click();
    await expect(
      region.getByRole("region", { name: "Confirmation requise" }),
    ).toBeVisible({ timeout: 30000 });
    expect(f.catalogueRelay.monitorWrites).toEqual([]);
    const movieDispatched = page.waitForResponse(
      (r) =>
        r.url().endsWith(endpoint) &&
        r.request().postDataJSON()?.action === "movie-monitoring-confirm",
    );
    await region
      .getByRole("button", { name: "Confirmer la modification dans Arr" })
      .click();
    const movieResult = await (await movieDispatched).json();
    expect(movieResult).toMatchObject({
      state: "journal-result",
      result: {
        receipt: {
          state: expect.stringMatching(/^(reported|change-observed)$/u),
        },
      },
    });
    if (movieResult.result.receipt.state === "reported") {
      await expect(region.getByText(/Changement signalé par Arr/u)).toBeVisible(
        { timeout: 30000 },
      );
      await region
        .getByRole("button", { name: "Observer le changement sans renvoyer" })
        .click();
    }
    await expect(region.getByText(/Changement observé/u)).toBeVisible({
      timeout: 30000,
    });
    expect(f.catalogueRelay.monitorWrites).toEqual([
      { movieIds: [7], monitored: false, moveFiles: false },
    ]);
    await region.getByRole("button", { name: "Consulter le reçu" }).click();
    await expect(region.getByText(/Changement observé/u)).toBeVisible({
      timeout: 30000,
    });
    expect(f.catalogueRelay.monitorWrites).toHaveLength(1);
    // Custom role's independent source approval is still absent.
    const begin = await f.send("/api/v1/demo/login/password", {
      email: "custom-family@fixture.invalid",
      password: "A fictitious role target password",
    });
    const signed = await f.send(
      "/api/v1/demo/login/totp",
      { code: resetCode() },
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const customCookie = sessionCookie(signed),
      custom = JSON.parse(
        (await f.send(endpoint, undefined, customCookie)).body,
      );
    expect(custom.capabilities).toMatchObject({
      administrator: false,
      nativeMovieMonitoring: true,
      nativeEpisodeMonitoring: true,
    });
    const selection = {
      source: series,
      seriesId: 7,
      tvdbId: 42000,
      operation: "remove-only",
      includeSpecials: false,
      positions: [{ seasonNumber: 1, episodeNumber: 1 }],
    };
    expect(
      JSON.parse(
        (
          await req(
            customCookie,
            custom.csrf,
            "episode-monitoring-prepare",
            series,
            selection,
          )
        ).body,
      ),
    ).toEqual({ state: "not-submitted" });
    const roleEndpoint = "/api/v1/private/admin/roles";
    const view = JSON.parse(
      (await f.send(roleEndpoint + "?page=1", undefined, adminCookie)).body,
    );
    const target = view.targets.find(
        (a) => a.email === "custom-family@fixture.invalid",
      ),
      pinned = view.sources.find((s) => s.id === series),
      grant = target.grants.find((g) => g.sourceId === series),
      approval = target.nativeApprovals.find(
        (a) => a.sourceId === series && a.operation === "episode-monitoring",
      );
    const approved = await f.send(
      roleEndpoint + "/command",
      {
        command: {
          action: "native-approval",
          email: target.email,
          expectedRoleKey: target.roleKey,
          expectedRoleRevision: target.roleRevision,
          expectedAssignmentRevision: target.assignmentRevision,
          sourceId: series,
          sourceRevision: pinned.revision,
          expectedGrantRevision: grant.revision,
          operation: approval.operation,
          expectedEpoch: approval.epoch,
          expectedApprovalRevision: approval.revision,
          enable: true,
        },
        password: f.adminPassword,
        code: localPreviewFixtureCode(),
        confirmed: true,
      },
      adminCookie,
    );
    expect(approved.status).toBe(200);
    const bad = await req(
      customCookie,
      custom.csrf,
      "episode-monitoring-prepare",
      series,
      {
        ...selection,
        positions: [
          ...selection.positions,
          { seasonNumber: 1, episodeNumber: 2 },
        ],
      },
    );
    expect(bad.status).toBeGreaterThanOrEqual(400);
    expect(f.seriesMetadataRelay.monitorWrites).toEqual([]);
    await setCookie(customCookie);
    await page.goto(f.origin + "/");
    await page.getByRole("button", { name: "Séries", exact: true }).click();
    await page.getByRole("button", { name: "Consulter", exact: true }).click();
    const sonarr = page.getByRole("region", {
      name: "Surveillance exacte: Fictional series 01",
    });
    await sonarr
      .getByRole("button", { name: "Surveillance exacte", exact: true })
      .click({ timeout: 15000 });
    await sonarr
      .getByRole("button", { name: "Vérifier la surveillance actuelle" })
      .click();
    await expect(sonarr.getByText(/La série est désactivée/u)).toBeVisible({
      timeout: 30000,
    });
    await sonarr
      .getByRole("combobox", { name: "Épisode exact", exact: true })
      .selectOption({ label: "S1 E1" }, { timeout: 10000 });
    await expect(
      sonarr.getByText(
        "Surveillance configurée: Oui · Surveillance effective: Non",
        { exact: true },
      ),
    ).toBeVisible();
    const prepared = page.waitForResponse(
      (r) =>
        r.url().endsWith(endpoint) &&
        r.request().postDataJSON()?.action === "episode-monitoring-prepare",
    );
    await sonarr
      .getByRole("button", { name: "Préparer l’arrêt de la surveillance" })
      .click();
    const review = await (await prepared).json();
    expect(review).toMatchObject({
      state: "episode-monitoring-review",
      seriesActivationRequested: false,
      searchRequested: false,
      seasonFlagsChanged: false,
      futurePolicyChanged: false,
    });
    await expect(
      sonarr.getByRole("region", { name: "Confirmation requise" }),
    ).toBeVisible();
    expect(
      JSON.parse(
        (
          await req(
            adminCookie,
            admin.csrf,
            "episode-monitoring-confirm",
            series,
            { source: series, proof: review.proof },
          )
        ).body,
      ),
    ).toEqual({ state: "not-submitted" });
    expect(f.seriesMetadataRelay.monitorWrites).toEqual([]);
    f.seriesMetadataRelay.loseNextResponse();
    const dispatched = page.waitForResponse(
      (r) =>
        r.url().endsWith(endpoint) &&
        r.request().postDataJSON()?.action === "episode-monitoring-confirm",
    );
    await sonarr
      .getByRole("button", { name: "Confirmer la modification dans Arr" })
      .click();
    expect(await (await dispatched).json()).toMatchObject({
      state: "journal-result",
      result: { receipt: { state: "outcome-unknown" } },
    });
    await expect(
      sonarr.getByText("Résultat en attente ou incertain", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    expect(f.seriesMetadataRelay.monitorWrites).toEqual([
      { episodeIds: [91], monitored: false },
    ]);
    await sonarr
      .getByRole("button", { name: "Observer le changement sans renvoyer" })
      .click();
    await expect(sonarr.getByText(/Changement observé/u)).toBeVisible({
      timeout: 30000,
    });
    await req(customCookie, custom.csrf, "episode-monitoring-confirm", series, {
      source: series,
      proof: review.proof,
    });
    expect(f.seriesMetadataRelay.monitorWrites).toHaveLength(1);
    expect(f.catalogueRelay.rejected).toEqual([]);
    expect(f.seriesMetadataRelay.rejected).toEqual([]);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
    ).toBeLessThanOrEqual(390);
    const audit = await new AxeBuilder({ page })
      .include(".business-native-monitor")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(audit.violations.map((v) => v.id)).toEqual([]);
  } finally {
    await f.close();
  }
});

test("production targeted singleton search requires exact review and separate confirmed launch", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-targeted-search",
  );
  try {
    const movie = "arr-11111111-1111-4111-8111-111111111111",
      series = "arr-33333333-3333-4333-8333-333333333333";
    const endpoint = "/api/v1/local/active-arr-connections",
      reviewEndpoint = "/api/v1/local/active-arr-review";
    const sessionCookie = (r) =>
      r.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0];
    const adminBegin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const adminSigned = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      adminBegin.cookies[0].split(";")[0],
    );
    expect(adminSigned.status).toBe(204);
    const adminCookie = sessionCookie(adminSigned),
      admin = JSON.parse((await f.send(endpoint, undefined, adminCookie)).body);
    expect(admin.capabilities).toMatchObject({
      administrator: true,
      wantedReview: true,
      nativeTargetedSearch: true,
      nativeMovieMonitoring: false,
      nativeMovieAddition: false,
    });
    const request = (cookie, csrf, body, review = false) =>
      f.send(review ? reviewEndpoint : endpoint, body, cookie, {
        "X-ArrPilot-Csrf": csrf,
      });
    const targeted = (source, target) => ({
      source,
      mode: "missing",
      monitored: true,
      page: 1,
      triage: true,
      selection: [target],
      targetedSearch: { stage: "prepare" },
    });
    const film = { kind: "film", movieId: 7, tmdbId: 42000 };
    const ep = {
      kind: "episode",
      seriesId: 7,
      episodeId: 92,
      seasonNumber: 1,
      episodeNumber: 2,
    };
    const q = targeted(movie, film);
    const body = (draftId, query) => ({
      action: "review",
      review: "wanted",
      draftId,
      query,
    });
    const setCookie = async (cookie) => {
      const i = cookie.indexOf("=");
      await page.context().addCookies([
        {
          name: cookie.slice(0, i),
          value: cookie.slice(i + 1),
          url: f.origin,
          httpOnly: true,
          secure: true,
          sameSite: "Lax",
        },
      ]);
    };
    const enable = async (source) => {
      const prepare = await request(adminCookie, admin.csrf, {
        action: "targeted-access-prepare",
        draftId: source,
        enable: true,
      });
      const p = JSON.parse(prepare.body);
      expect(p.state).toBe("targeted-access-preview");
      const confirm = await request(adminCookie, admin.csrf, {
        action: "targeted-access-confirm",
        draftId: source,
        enable: true,
        proof: p.proof,
      });
      expect(JSON.parse(confirm.body)).toEqual({
        state: "targeted-access-changed",
        enabled: true,
      });
    };
    const beforeGrant = await request(
      adminCookie,
      admin.csrf,
      body(movie, q),
      true,
    );
    expect(beforeGrant.status).toBe(404);
    expect(f.catalogueRelay.searchWrites).toEqual([]);
    await setCookie(adminCookie);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    await page.getByRole("button", { name: "Films", exact: true }).click();
    const panel = page.locator("section.business-wanted");
    await panel.getByRole("button", { name: "Consulter les contenus" }).click();
    await expect(
      panel.getByText("Fictional missing film", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    await panel
      .getByRole("button", { name: "Vérifier l’autorisation de recherche" })
      .click();
    await panel
      .getByRole("button", { name: "Préparer l’autorisation", exact: true })
      .click({ timeout: 30000 });
    await panel
      .getByRole("button", { name: "Confirmer l’autorisation locale" })
      .click();
    await expect(
      panel.getByText("Autorisation active", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    expect(f.catalogueRelay.searchWrites).toEqual([]);
    await panel.getByRole("button", { name: "Consulter les contenus" }).click();
    await panel
      .getByRole("button", { name: "Préparer la recherche automatique" })
      .click({ timeout: 30000 });
    await expect(
      panel.getByText(/Cible exacte: Fictional missing film/u),
    ).toBeVisible({ timeout: 30000 });
    expect(f.catalogueRelay.searchWrites).toEqual([]);
    await panel
      .getByRole("button", {
        name: "Confirmer le plan (aucun lancement)",
        exact: true,
      })
      .click();
    const launch = panel.getByRole("button", {
      name: "Lancer la recherche automatique dans Arr",
    });
    await expect(launch).toBeVisible({ timeout: 30000 });
    expect(f.catalogueRelay.searchWrites).toEqual([]);
    const launchResponse = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url().endsWith(endpoint) &&
        r.request().postDataJSON()?.action === "targeted-search-execute",
    );
    await launch.click();
    const sent = (await launchResponse).request().postDataJSON();
    await expect(
      panel.getByText("Commande acceptée par Arr, transfert non vérifié.", {
        exact: true,
      }),
    ).toBeVisible({ timeout: 30000 });
    expect(f.catalogueRelay.searchWrites).toEqual([
      { name: "MoviesSearch", movieIds: [7] },
    ]);
    await request(adminCookie, admin.csrf, sent);
    expect(f.catalogueRelay.searchWrites).toHaveLength(1);
    // Custom role has per-source grant but no native approval until the admin approves.
    const begin = await f.send("/api/v1/demo/login/password", {
      email: "custom-family@fixture.invalid",
      password: "A fictitious role target password",
    });
    const signed = await f.send(
      "/api/v1/demo/login/totp",
      { code: resetCode() },
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const customCookie = sessionCookie(signed),
      custom = JSON.parse(
        (await f.send(endpoint, undefined, customCookie)).body,
      );
    expect(custom.capabilities).toMatchObject({
      administrator: false,
      wantedReview: true,
      nativeTargetedSearch: true,
    });
    const epQuery = targeted(series, ep);
    const before = await request(
      customCookie,
      custom.csrf,
      body(series, epQuery),
      true,
    );
    expect(before.status).toBe(404);
    expect(f.seriesMetadataRelay.searchWrites).toEqual([]);
    await enable(series);
    const roleEndpoint = "/api/v1/private/admin/roles";
    const view = JSON.parse(
      (await f.send(roleEndpoint + "?page=1", undefined, adminCookie)).body,
    );
    const target = view.targets.find(
        (a) => a.email === "custom-family@fixture.invalid",
      ),
      pinned = view.sources.find((s) => s.id === series);
    const grant = target.grants.find((g) => g.sourceId === series),
      approval = target.nativeApprovals.find(
        (a) => a.sourceId === series && a.operation === "targeted-search",
      );
    expect(approval).toBeTruthy();
    const approved = await f.send(
      roleEndpoint + "/command",
      {
        command: {
          action: "native-approval",
          email: target.email,
          expectedRoleKey: target.roleKey,
          expectedRoleRevision: target.roleRevision,
          expectedAssignmentRevision: target.assignmentRevision,
          sourceId: series,
          sourceRevision: pinned.revision,
          expectedGrantRevision: grant.revision,
          operation: approval.operation,
          expectedEpoch: approval.epoch,
          expectedApprovalRevision: approval.revision,
          enable: true,
        },
        password: f.adminPassword,
        code: localPreviewFixtureCode(),
        confirmed: true,
      },
      adminCookie,
    );
    expect(approved.status).toBe(200);
    await setCookie(customCookie);
    await page.reload();
    await page.getByRole("button", { name: "Séries", exact: true }).click();
    await panel.getByRole("button", { name: "Consulter les contenus" }).click();
    await expect(panel.getByText(/Second synthetic episode/u)).toBeVisible({
      timeout: 30000,
    });
    await expect(
      panel.getByRole("button", {
        name: "Vérifier l’autorisation de recherche",
      }),
    ).toHaveCount(0);
    await panel
      .getByRole("button", { name: "Préparer la recherche automatique" })
      .click();
    await panel
      .getByRole("button", {
        name: "Confirmer le plan (aucun lancement)",
        exact: true,
      })
      .click({ timeout: 30000 });
    await expect(launch).toBeVisible({ timeout: 30000 });
    expect(f.seriesMetadataRelay.searchWrites).toEqual([]);
    f.seriesMetadataRelay.loseNextResponse();
    const customLaunchResponse = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url().endsWith(endpoint) &&
        r.request().postDataJSON()?.action === "targeted-search-execute",
    );
    await launch.click();
    const customSent = (await customLaunchResponse).request().postDataJSON();
    await expect(
      panel.getByText("Issue incertaine ou en attente.", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    expect(f.seriesMetadataRelay.searchWrites).toEqual([
      { name: "EpisodeSearch", episodeIds: [92] },
    ]);
    await request(customCookie, custom.csrf, customSent);
    await request(adminCookie, admin.csrf, customSent);
    expect(f.seriesMetadataRelay.searchWrites).toHaveLength(1);
    expect(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
    ).toBe(true);
    const a11y = await new AxeBuilder({ page })
      .include("section.business-wanted")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(a11y.violations).toEqual([]);
  } finally {
    await f.close();
  }
});

test("production wanted personal preferences are exact owner-local CAS writes and filters never change Arr", async ({
  page,
}) => {
  test.setTimeout(150000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-wanted-preferences",
  );
  try {
    const source = "arr-11111111-1111-4111-8111-111111111111",
      foreign = "arr-22222222-2222-4222-8222-222222222222";
    const target = { kind: "film", movieId: 7, tmdbId: 42000 },
      endpoint = "/api/v1/local/active-arr-connections",
      pref = "/api/v1/local/personal-media-preference";
    const sessionCookie = (r) =>
      r.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0];
    const begin = await f.send("/api/v1/demo/login/password", {
      email: "custom-family@fixture.invalid",
      password: "A fictitious role target password",
    });
    const signed = await f.send(
      "/api/v1/demo/login/password-only",
      {},
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = sessionCookie(signed),
      context = JSON.parse((await f.send(endpoint, undefined, cookie)).body);
    expect(context.capabilities).toMatchObject({
      wantedReview: true,
      wantedPreferences: true,
      wantedPreferencesWrite: true,
      nativeTargetedSearch: false,
      nativeReleaseGrab: false,
    });
    const split = cookie.indexOf("=");
    await page.context().addCookies([
      {
        name: cookie.slice(0, split),
        value: cookie.slice(split + 1),
        url: f.origin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    await page.getByRole("button", { name: "Films", exact: true }).click();
    const panel = page.locator("section.business-wanted");
    const call = (c, x, body) =>
      f.send(pref, body, c, { "X-ArrPilot-Csrf": x });
    await panel
      .getByRole("button", {
        name: "Consulter les quatre compteurs de l’instance",
      })
      .click();
    const counts = panel.getByRole("region", {
      name: "Consulter les quatre compteurs de l’instance",
    });
    await expect(counts.getByText(/Manquants · Surveillés: 1/u)).toBeVisible({
      timeout: 30000,
    });
    await expect(
      counts.getByText(/Qualité cible non atteinte · Non surveillés: Inconnu/u),
    ).toBeVisible();

    const row = panel
      .getByRole("listitem")
      .filter({ hasText: "Fictional missing film" });
    await expect(
      row.getByText("Normale · Aucune", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    await expect(
      panel.getByRole("button", { name: "Préparer la recherche automatique" }),
    ).toHaveCount(0);
    await row
      .getByRole("button", { name: "Consulter la préférence personnelle" })
      .click();
    const form = row.getByRole("region", { name: "Préférence personnelle" });
    await form
      .getByRole("combobox", { name: "Priorité", exact: true })
      .selectOption("high", { timeout: 30000 });
    await form
      .getByRole("combobox", { name: "Exclusion", exact: true })
      .selectOption("ignored");
    await form
      .getByLabel("Raison facultative")
      .fill("Personal synthetic reason");
    await form
      .getByRole("button", { name: "Enregistrer ma préférence" })
      .click();
    await expect(row.getByText("Haute · Ignorer", { exact: true })).toBeVisible(
      { timeout: 30000 },
    );
    await panel
      .getByRole("combobox", { name: "Priorité personnelle", exact: true })
      .selectOption("low");
    await expect(row).toHaveCount(0);
    await expect(
      panel.getByText("Aucun résultat pour les filtres locaux.", {
        exact: true,
      }),
    ).toBeVisible();
    await panel
      .getByRole("combobox", { name: "Priorité personnelle", exact: true })
      .selectOption("high");
    await expect(row).toBeVisible();
    const stale = await call(cookie, context.csrf, {
      action: "preference-save",
      source,
      target,
      expectedVersion: 0,
      preference: {
        priority: "low",
        exclusion: "none",
        untilMs: null,
        reason: null,
      },
    });
    expect(JSON.parse(stale.body)).toEqual({ state: "conflict" });
    const ownerRead = await call(cookie, context.csrf, {
      action: "preference-read",
      source,
      target,
    });
    expect(JSON.parse(ownerRead.body)).toMatchObject({
      state: "visible",
      preference: {
        version: 1,
        priority: "high",
        exclusion: "ignored",
        reason: "Personal synthetic reason",
      },
    });
    const adminBegin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const adminSigned = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      adminBegin.cookies[0].split(";")[0],
    );
    expect(adminSigned.status).toBe(204);
    const adminCookie = sessionCookie(adminSigned),
      admin = JSON.parse((await f.send(endpoint, undefined, adminCookie)).body);
    const other = await call(adminCookie, admin.csrf, {
      action: "preference-read",
      source,
      target,
    });
    expect(JSON.parse(other.body)).toMatchObject({
      state: "visible",
      preference: {
        version: 0,
        priority: "normal",
        exclusion: "none",
        reason: null,
      },
    });
    const hidden = await call(cookie, context.csrf, {
      action: "preference-read",
      source: foreign,
      target,
    });
    expect(hidden.body).not.toContain("Personal synthetic reason");
    // Clear reversible exclusion and confirm no native action or target substitution.
    await row
      .getByRole("button", { name: "Consulter la préférence personnelle" })
      .click();
    await form
      .getByRole("combobox", { name: "Exclusion", exact: true })
      .selectOption("none", { timeout: 30000 });
    await form.getByLabel("Raison facultative").fill("");
    await form
      .getByRole("button", { name: "Enregistrer ma préférence" })
      .click();
    await expect(row.getByText("Haute · Aucune", { exact: true })).toBeVisible({
      timeout: 30000,
    });
    await expect(
      panel.getByText(/Préférence personnelle enregistrée/u),
    ).toBeVisible();
    const cleared = await call(cookie, context.csrf, {
      action: "preference-read",
      source,
      target,
    });
    expect(JSON.parse(cleared.body)).toMatchObject({
      state: "visible",
      preference: { version: 2, exclusion: "none", reason: null },
    });
    await row
      .getByRole("button", { name: "Consulter la préférence personnelle" })
      .click();
    await form
      .getByRole("combobox", { name: "Exclusion", exact: true })
      .selectOption("deferred", { timeout: 30000 });
    const future = new Date(Date.now() + 48 * 3600000);
    const localFuture = new Date(
      future.getTime() - future.getTimezoneOffset() * 60000,
    )
      .toISOString()
      .slice(0, 16);
    await form.getByLabel("Différer jusqu’au (heure locale)").fill(localFuture);
    await form
      .getByRole("button", { name: "Enregistrer ma préférence" })
      .click();
    await expect(
      row.getByText("Haute · Différer", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    const deferred = JSON.parse(
      (
        await call(cookie, context.csrf, {
          action: "preference-read",
          source,
          target,
        })
      ).body,
    );
    expect(deferred).toMatchObject({
      state: "visible",
      preference: {
        version: 3,
        exclusion: "deferred",
        expired: false,
        effectiveExclusion: "deferred",
      },
    });
    expect(deferred.preference.untilMs).toBeGreaterThan(Date.now());
    expect(f.catalogueRelay.searchWrites).toEqual([]);
    expect(f.catalogueRelay.writes).toEqual([]);
    const audit = await new AxeBuilder({ page })
      .include("section.business-wanted")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(audit.violations).toEqual([]);
    expect(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
    ).toBe(true);
    const roleEndpoint = "/api/v1/private/admin/roles";
    const view = JSON.parse(
      (await f.send(roleEndpoint + "?page=1", undefined, adminCookie)).body,
    );
    const owner = view.targets.find(
        (a) => a.email === "custom-family@fixture.invalid",
      ),
      pinned = view.sources.find((s) => s.id === source),
      grant = owner.grants.find((g) => g.sourceId === source);
    const grantRevoked = await f.send(
      roleEndpoint + "/command",
      {
        command: {
          action: "source-grant",
          email: owner.email,
          expectedRoleKey: owner.roleKey,
          expectedRoleRevision: owner.roleRevision,
          expectedAssignmentRevision: owner.assignmentRevision,
          sourceId: source,
          sourceRevision: pinned.revision,
          expectedLevel: grant.level,
          expectedGrantRevision: grant.revision,
          level: "none",
        },
        password: f.adminPassword,
        code: localPreviewFixtureCode(),
        confirmed: true,
      },
      adminCookie,
    );
    expect(grantRevoked.status).toBe(200);
    const revoked = await call(cookie, context.csrf, {
      action: "preference-save",
      source,
      target,
      expectedVersion: 3,
      preference: {
        priority: "low",
        exclusion: "ignored",
        untilMs: null,
        reason: null,
      },
    });
    expect(revoked.body).not.toContain('"state":"saved"');
    expect(f.catalogueRelay.searchWrites).toEqual([]);
  } finally {
    await f.close();
  }
});

test("production exact release grab requires independent approval, complete empty evidence and separate native confirmation", async ({
  page,
}) => {
  test.setTimeout(240000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-native-release-grab",
  );
  try {
    const series = "arr-33333333-3333-4333-8333-333333333333";
    const endpoint = "/api/v1/local/active-arr-connections",
      review = "/api/v1/local/active-arr-review";
    const sessionCookie = (r) =>
      r.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0];
    const adminBegin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const adminSigned = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      adminBegin.cookies[0].split(";")[0],
    );
    expect(adminSigned.status).toBe(204);
    const adminCookie = sessionCookie(adminSigned),
      admin = JSON.parse((await f.send(endpoint, undefined, adminCookie)).body);
    expect(admin.capabilities).toMatchObject({
      administrator: true,
      releaseSearch: true,
      nativeReleaseGrab: true,
      nativeTargetedSearch: false,
      nativeMovieAddition: false,
    });
    const call = (cookie, csrf, body, read = false) =>
      f.send(read ? review : endpoint, body, cookie, {
        "X-ArrPilot-Csrf": csrf,
      });
    const setCookie = async (cookie) => {
      const split = cookie.indexOf("=");
      await page.context().addCookies([
        {
          name: cookie.slice(0, split),
          value: cookie.slice(split + 1),
          url: f.origin,
          httpOnly: true,
          secure: true,
          sameSite: "Lax",
        },
      ]);
    };
    await setCookie(adminCookie);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    await page.getByRole("button", { name: "Films", exact: true }).click();
    await page.getByRole("button", { name: "Consulter", exact: true }).click();
    const releaseRegion = page.getByRole("region", {
      name: "Comparer les versions disponibles: Fictional missing film",
    });
    await releaseRegion
      .getByRole("button", {
        name: "Comparer les versions disponibles",
        exact: true,
      })
      .click({ timeout: 30000 });
    // The existing consultation button is separate from the release panel toggle.
    await releaseRegion
      .getByRole("button", { name: "Rechercher les versions", exact: true })
      .click({ timeout: 30000 });
    const panel = releaseRegion.getByRole("region", {
      name: "Télécharger une release précise",
    });
    await expect(panel).toBeVisible({ timeout: 30000 });
    await panel
      .getByRole("button", {
        name: "Vérifier l’autorisation de téléchargement",
      })
      .click();
    await panel
      .getByRole("button", {
        name: "Préparer l’autorisation de téléchargement",
        exact: true,
      })
      .click({ timeout: 30000 });
    await panel
      .getByRole("button", { name: "Confirmer l’autorisation locale" })
      .click();
    await expect(
      panel.getByText("Autorisation de téléchargement active", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    const choose = panel.getByRole("combobox", {
      name: "Release compatible exacte",
      exact: true,
    });
    await choose.selectOption("1");
    await panel
      .getByRole("button", { name: "Revalider la release sélectionnée" })
      .click();
    await expect(
      panel.getByText(/Identité de la release revérifiée/u),
    ).toBeVisible({ timeout: 40000 });
    expect(f.catalogueRelay.grabWrites).toEqual([]);
    f.catalogueRelay.setGrabEvidenceBlocked(true);
    const blockedReply = page.waitForResponse(
      (r) =>
        r.url().endsWith(review) &&
        !!r.request().postDataJSON()?.query?.confirmPreparationRef,
    );
    await panel
      .getByRole("button", {
        name: "Enregistrer le choix (aucun téléchargement)",
        exact: true,
      })
      .click();
    const blockedResponse = await blockedReply;
    expect([200, 409, 422, 503]).toContain(blockedResponse.status());
    await expect(
      panel.getByText(/Vérification insuffisante|Action non disponible/u),
    ).toBeVisible({ timeout: 40000 });
    await expect(
      panel.getByRole("button", { name: "Demander le téléchargement à Arr" }),
    ).toHaveCount(0);
    expect(f.catalogueRelay.grabWrites).toEqual([]);
    await panel.getByRole("button", { name: "Annuler la sélection" }).click();
    f.catalogueRelay.setGrabEvidenceBlocked(false);
    await panel
      .getByRole("button", { name: "Revalider la release sélectionnée" })
      .click();
    await panel
      .getByRole("button", {
        name: "Enregistrer le choix (aucun téléchargement)",
        exact: true,
      })
      .click({ timeout: 40000 });
    const launch = panel.getByRole("button", {
      name: "Demander le téléchargement à Arr",
    });
    await expect(launch).toBeVisible({ timeout: 40000 });
    expect(f.catalogueRelay.grabWrites).toEqual([]);
    const reply = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url().endsWith(endpoint) &&
        r.request().postDataJSON()?.action === "release-grab-execute",
    );
    await launch.click();
    const sent = (await reply).request().postDataJSON();
    await expect(
      panel.getByText(
        "Demande acceptée par Arr. Transfert et fichier non vérifiés.",
        { exact: true },
      ),
    ).toBeVisible({ timeout: 40000 });
    expect(f.catalogueRelay.grabWrites).toEqual([
      { guid: "synthetic-radarr-release-guid-0", indexerId: 21 },
    ]);
    await call(adminCookie, admin.csrf, sent);
    expect(f.catalogueRelay.grabWrites).toHaveLength(1);
    // Exact role grant for a second independently authenticated user on another source.
    const begin = await f.send("/api/v1/demo/login/password", {
      email: "custom-family@fixture.invalid",
      password: "A fictitious role target password",
    });
    const signed = await f.send(
      "/api/v1/demo/login/totp",
      { code: resetCode() },
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const customCookie = sessionCookie(signed),
      custom = JSON.parse(
        (await f.send(endpoint, undefined, customCookie)).body,
      );
    expect(custom.capabilities).toMatchObject({
      administrator: false,
      releaseSearch: true,
      nativeReleaseGrab: true,
    });
    const roleEndpoint = "/api/v1/private/admin/roles";
    const view = JSON.parse(
      (await f.send(roleEndpoint + "?page=1", undefined, adminCookie)).body,
    );
    const target = view.targets.find(
        (a) => a.email === "custom-family@fixture.invalid",
      ),
      pinned = view.sources.find((s) => s.id === series);
    const grant = target.grants.find((g) => g.sourceId === series),
      approval = target.nativeApprovals.find(
        (a) => a.sourceId === series && a.operation === "release-grab",
      );
    expect(approval).toBeTruthy();
    const approved = await f.send(
      roleEndpoint + "/command",
      {
        command: {
          action: "native-approval",
          email: target.email,
          expectedRoleKey: target.roleKey,
          expectedRoleRevision: target.roleRevision,
          expectedAssignmentRevision: target.assignmentRevision,
          sourceId: series,
          sourceRevision: pinned.revision,
          expectedGrantRevision: grant.revision,
          operation: approval.operation,
          expectedEpoch: approval.epoch,
          expectedApprovalRevision: approval.revision,
          enable: true,
        },
        password: f.adminPassword,
        code: localPreviewFixtureCode(),
        confirmed: true,
      },
      adminCookie,
    );
    expect(approved.status).toBe(200);
    // End the previous actor page before changing the authenticated session.
    await page.goto("about:blank");
    await setCookie(customCookie);
    await page.goto(f.origin + "/");
    await page.getByRole("button", { name: "Séries", exact: true }).click();
    await page.getByRole("button", { name: "Consulter", exact: true }).click();
    const episodeRegion = page.getByRole("region", {
      name: "Comparer les versions disponibles: Fictional series 01",
    });
    await episodeRegion
      .getByRole("button", {
        name: "Comparer les versions disponibles",
        exact: true,
      })
      .click({ timeout: 30000 });
    await episodeRegion
      .getByRole("spinbutton", { name: "Épisode", exact: true })
      .fill("2");
    await episodeRegion
      .getByRole("button", { name: "Rechercher les versions", exact: true })
      .click();
    const epPanel = episodeRegion.getByRole("region", {
      name: "Télécharger une release précise",
    });
    await expect(
      epPanel.getByRole("combobox", { name: "Release compatible exacte" }),
    ).toBeVisible({ timeout: 30000 });
    await expect(
      epPanel.getByRole("button", {
        name: "Vérifier l’autorisation de téléchargement",
      }),
    ).toHaveCount(0);
    const options = epPanel
      .getByRole("combobox", { name: "Release compatible exacte" })
      .getByRole("option");
    await expect(options).toHaveCount(2); // Placeholder and the exact compatible release, not the rejected row or pack.
    await epPanel
      .getByRole("combobox", { name: "Release compatible exacte" })
      .selectOption("1");
    await epPanel
      .getByRole("button", { name: "Revalider la release sélectionnée" })
      .click();
    await epPanel
      .getByRole("button", {
        name: "Enregistrer le choix (aucun téléchargement)",
        exact: true,
      })
      .click({ timeout: 40000 });
    const epLaunch = epPanel.getByRole("button", {
      name: "Demander le téléchargement à Arr",
    });
    await expect(epLaunch).toBeVisible({ timeout: 40000 });
    expect(f.seriesMetadataRelay.grabWrites).toEqual([]);
    f.seriesMetadataRelay.loseNextResponse();
    const eReply = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url().endsWith(endpoint) &&
        r.request().postDataJSON()?.action === "release-grab-execute",
    );
    await epLaunch.click();
    const customSent = (await eReply).request().postDataJSON();
    await expect(
      epPanel.getByText(
        "Résultat incertain ou déjà soumis ; ne pas relancer.",
        { exact: true },
      ),
    ).toBeVisible({ timeout: 40000 });
    expect(f.seriesMetadataRelay.grabWrites).toEqual([
      { guid: "synthetic-sonarr-release-guid-0", indexerId: 21 },
    ]);
    await call(customCookie, custom.csrf, customSent);
    await call(adminCookie, admin.csrf, customSent);
    expect(f.seriesMetadataRelay.grabWrites).toHaveLength(1);
    expect(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
    ).toBe(true);
    const audit = await new AxeBuilder({ page })
      .include("section.business-release-grab")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(audit.violations).toEqual([]);
  } finally {
    await f.close();
  }
});

test("production grouped exact monitoring requires separate opt-in, source-bound review and independent native approval", async ({
  page,
}) => {
  test.setTimeout(240000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-group-monitoring",
  );
  try {
    const movie = "arr-11111111-1111-4111-8111-111111111111",
      series = "arr-33333333-3333-4333-8333-333333333333";
    const endpoint = "/api/v1/local/active-arr-connections";
    const sessionCookie = (r) =>
      r.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0];
    const begin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const signed = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const adminCookie = sessionCookie(signed),
      admin = JSON.parse((await f.send(endpoint, undefined, adminCookie)).body);
    expect(admin.capabilities).toMatchObject({
      nativeGroupMonitoring: true,
      nativeMovieMonitoring: true,
      nativeEpisodeMonitoring: true,
    });
    const call = (cookie, csrf, body) =>
      f.send(endpoint, body, cookie, { "X-ArrPilot-Csrf": csrf });
    const plan = {
      items: [
        { source: movie, nativeMovieId: 7, tmdbId: 42000, monitored: false },
        { source: movie, nativeMovieId: 8, tmdbId: 42001, monitored: false },
      ],
    };
    const denied = await call(adminCookie, admin.csrf, {
      action: "movie-monitoring-batch-prepare",
      draftId: movie,
      query: plan,
    });
    expect(f.catalogueRelay.monitorWrites).toEqual([]);
    if (denied.status === 200) {
      const refusal = JSON.parse(denied.body);
      if (refusal.state === "batch-review")
        expect(refusal).toMatchObject({
          confirmable: false,
          entries: [{ outcome: "refused" }, { outcome: "refused" }],
        });
      else expect(refusal).toEqual({ state: "not-submitted" });
    } else expect([400, 403, 404]).toContain(denied.status);
    const setCookie = async (cookie) => {
      const split = cookie.indexOf("=");
      await page.context().addCookies([
        {
          name: cookie.slice(0, split),
          value: cookie.slice(split + 1),
          url: f.origin,
          httpOnly: true,
          secure: true,
          sameSite: "Lax",
        },
      ]);
    };
    await setCookie(adminCookie);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    await page.getByRole("button", { name: "Films", exact: true }).click();
    await page.getByRole("button", { name: "Consulter", exact: true }).click();
    const single = page.getByRole("region", {
      name: "Surveillance exacte: Fictional film 01",
    });
    await single
      .getByRole("button", { name: "Surveillance exacte", exact: true })
      .click();
    await single
      .getByRole("button", { name: "Vérifier l’autorisation" })
      .click();
    await single
      .getByRole("button", { name: "Préparer l’autorisation" })
      .click();
    await single
      .getByRole("button", { name: "Confirmer l’autorisation locale" })
      .click();
    const group = page.getByRole("region", {
      name: "Surveillance groupée des films",
    });
    await group
      .getByRole("button", { name: "Surveillance groupée des films" })
      .click();
    await group.getByRole("checkbox", { name: /Fictional film 01/u }).check();
    await group.getByRole("checkbox", { name: /Fictional film 02/u }).check();
    await group
      .getByRole("button", { name: "Préparer l’arrêt des films sélectionnés" })
      .click();
    const review = group.getByRole("region", {
      name: "Vérifier le plan groupé",
    });
    await expect(review).toBeVisible({ timeout: 60000 });
    await expect(review.getByText(/Prêt/u)).toHaveCount(2);
    expect(f.catalogueRelay.monitorWrites).toEqual([]);
    const dispatch = page.waitForResponse(
      (r) =>
        r.url().endsWith(endpoint) &&
        r.request().postDataJSON()?.action === "movie-monitoring-batch-confirm",
    );
    await review
      .getByRole("button", { name: "Confirmer les changements dans Arr" })
      .click();
    const response = await dispatch,
      submitted = response.request().postDataJSON(),
      result = await response.json();
    expect(result).toMatchObject({
      state: "batch-result",
      entries: [{ outcome: "change-observed" }, { outcome: "change-observed" }],
    });
    expect(f.catalogueRelay.monitorWrites).toEqual([
      { movieIds: [7], monitored: false, moveFiles: false },
      { movieIds: [8], monitored: false, moveFiles: false },
    ]);
    await call(adminCookie, admin.csrf, submitted);
    await call(adminCookie, admin.csrf, { ...submitted, draftId: series });
    expect(f.catalogueRelay.monitorWrites).toHaveLength(2);
    const receipts = page.waitForResponse(
      (r) =>
        r.url().endsWith(endpoint) &&
        r.request().postDataJSON()?.action ===
          "movie-monitoring-batch-receipts",
    );
    await group.getByRole("button", { name: "Consulter les reçus" }).click();
    expect(await (await receipts).json()).toMatchObject({
      state: "batch-receipts",
      entries: [
        { state: "visible", receipt: { state: "change-observed" } },
        { state: "visible", receipt: { state: "change-observed" } },
      ],
    });
    await expect(group.getByText(/Changement observé/u)).toHaveCount(2);
    // Custom role's own separate source approval, never inherited from administrator.
    const cb = await f.send("/api/v1/demo/login/password", {
      email: "custom-family@fixture.invalid",
      password: "A fictitious role target password",
    });
    const cs = await f.send(
      "/api/v1/demo/login/totp",
      { code: resetCode() },
      cb.cookies[0].split(";")[0],
    );
    expect(cs.status).toBe(204);
    const customCookie = sessionCookie(cs),
      custom = JSON.parse(
        (await f.send(endpoint, undefined, customCookie)).body,
      );
    expect(custom.capabilities).toMatchObject({
      administrator: false,
      nativeGroupMonitoring: true,
      nativeEpisodeMonitoring: true,
    });
    const epPlan = {
      source: series,
      seriesId: 7,
      tvdbId: 42000,
      operation: "remove-only",
      includeSpecials: false,
      positions: [
        { seasonNumber: 1, episodeNumber: 1 },
        { seasonNumber: 1, episodeNumber: 2 },
      ],
    };
    const pre = await call(customCookie, custom.csrf, {
      action: "episode-monitoring-prepare",
      draftId: series,
      query: epPlan,
    });
    expect(JSON.parse(pre.body)).toEqual({ state: "not-submitted" });
    expect(f.seriesMetadataRelay.monitorWrites).toEqual([]);
    const roleEndpoint = "/api/v1/private/admin/roles",
      view = JSON.parse(
        (await f.send(roleEndpoint + "?page=1", undefined, adminCookie)).body,
      );
    const target = view.targets.find(
        (a) => a.email === "custom-family@fixture.invalid",
      ),
      pinned = view.sources.find((s) => s.id === series);
    const grant = target.grants.find((g) => g.sourceId === series),
      approval = target.nativeApprovals.find(
        (a) => a.sourceId === series && a.operation === "episode-monitoring",
      );
    const approved = await f.send(
      roleEndpoint + "/command",
      {
        command: {
          action: "native-approval",
          email: target.email,
          expectedRoleKey: target.roleKey,
          expectedRoleRevision: target.roleRevision,
          expectedAssignmentRevision: target.assignmentRevision,
          sourceId: series,
          sourceRevision: pinned.revision,
          expectedGrantRevision: grant.revision,
          operation: approval.operation,
          expectedEpoch: approval.epoch,
          expectedApprovalRevision: approval.revision,
          enable: true,
        },
        password: f.adminPassword,
        code: localPreviewFixtureCode(),
        confirmed: true,
      },
      adminCookie,
    );
    expect(approved.status).toBe(200);
    await page.goto("about:blank");
    await setCookie(customCookie);
    await page.goto(f.origin + "/");
    await page.getByRole("button", { name: "Séries", exact: true }).click();
    await page.getByRole("button", { name: "Consulter", exact: true }).click();
    const ep = page.getByRole("region", {
      name: "Surveillance exacte: Fictional series 01",
    });
    await ep
      .getByRole("button", { name: "Surveillance exacte", exact: true })
      .click();
    await ep
      .getByRole("button", { name: "Vérifier la surveillance actuelle" })
      .click();
    await ep
      .getByRole("button", { name: "Sélection groupée d’épisodes" })
      .click();
    await ep.getByRole("checkbox", { name: /S1 E1/u }).check();
    await ep.getByRole("checkbox", { name: /S1 E2/u }).check();
    await ep.getByRole("button", { name: "Préparer l’arrêt groupé" }).click();
    const epReview = ep.getByRole("region", { name: "Confirmation requise" });
    await expect(epReview.getByText(/S1 E1/u)).toBeVisible({ timeout: 30000 });
    await expect(epReview.getByText(/S1 E2/u)).toBeVisible();
    expect(f.seriesMetadataRelay.monitorWrites).toEqual([]);
    const epDispatch = page.waitForResponse(
      (r) =>
        r.url().endsWith(endpoint) &&
        r.request().postDataJSON()?.action === "episode-monitoring-confirm",
    );
    await epReview
      .getByRole("button", { name: "Confirmer la modification dans Arr" })
      .click();
    const epResponse = await epDispatch,
      epSent = epResponse.request().postDataJSON();
    expect(await epResponse.json()).toMatchObject({
      state: "journal-result",
      result: {
        receipt: {
          state: expect.stringMatching(/^(reported|change-observed)$/u),
        },
      },
    });
    expect(f.seriesMetadataRelay.monitorWrites).toEqual([
      { episodeIds: [91, 92], monitored: false },
    ]);
    await call(customCookie, custom.csrf, epSent);
    expect(f.seriesMetadataRelay.monitorWrites).toHaveLength(1);
    expect(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
    ).toBe(true);
    const audit = await new AxeBuilder({ page })
      .include("section.business-native-monitor")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(audit.violations).toEqual([]);
  } finally {
    await f.close();
  }
});

test("production Sonarr global future and season policies use separate permissions and exact confirmed native flags", async ({
  page,
}) => {
  test.setTimeout(240000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-policy-monitoring",
  );
  try {
    const endpoint = "/api/v1/local/active-arr-connections";
    const first = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const sign = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      first.cookies[0].split(";")[0],
    );
    expect(sign.status).toBe(204);
    const cookie = sign.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0],
      split = cookie.indexOf("=");
    const context = JSON.parse(
      (await f.send(endpoint, undefined, cookie)).body,
    );
    expect(context.capabilities.nativePolicyMonitoring).toBe(true);
    await page.context().addCookies([
      {
        name: cookie.slice(0, split),
        value: cookie.slice(split + 1),
        url: f.origin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    await page.getByRole("button", { name: "Séries", exact: true }).click();
    await page.getByRole("button", { name: "Consulter", exact: true }).click();
    const panel = page.getByRole("region", {
      name: "Politiques de surveillance: Fictional series 01",
    });
    await panel
      .getByRole("button", { name: /Série, saisons et futures saisons/ })
      .click();
    const click = (name) =>
      panel.getByRole("button", { name, exact: true }).click();
    const relay = f.seriesMetadataRelay;
    async function permission() {
      await click("Vérifier l’autorisation indépendante");
      await click("Préparer l’autorisation");
      await click("Confirmer l’autorisation locale");
      await click("Vérifier l’autorisation indépendante");
      await expect(
        panel.getByRole("status").filter({ hasText: "Autorisée" }),
      ).toBeVisible();
    }
    async function set(activate) {
      await click("Inspecter l’état exact");
      await click(
        activate ? "Préparer l’activation" : "Préparer la désactivation",
      );
      await expect(
        panel.getByText("Confirmation explicite requise", { exact: true }),
      ).toBeVisible();
      const observedResponse = page.waitForResponse(
        (r) =>
          r.url().endsWith(endpoint) &&
          r.request().postDataJSON()?.action?.endsWith("policy-confirm"),
        { timeout: 60000 },
      );
      await click("Confirmer la modification dans Arr");
      const response = await observedResponse;
      const raw = await response.json();
      expect(
        raw,
        JSON.stringify({
          status: response.status(),
          result: raw,
          writes: relay.policyWrites,
          rejected: relay.rejected,
        }),
      ).toMatchObject({
        state: "journal-result",
        result: {
          receipt: {
            state: expect.stringMatching(/^(reported|change-observed)$/),
          },
        },
      });
      await expect(
        panel.getByRole("button", { name: "Consulter le reçu", exact: true }),
      ).toBeVisible();
      await expect(
        panel.getByText(
          /Changement signalé par Arr|Changement observé, sans preuve causale/,
        ),
      ).toBeVisible();
    }
    await permission();
    expect(relay.policyWrites).toEqual([]);
    await set(true);
    expect(relay.policyWrites).toEqual([
      {
        method: "PUT",
        path: "/api/v3/series/editor",
        value: { seriesIds: [7], monitored: true, moveFiles: false },
      },
    ]);
    await panel.getByLabel("Périmètre").selectOption("future-seasons");
    await set(true);
    expect(relay.policyWrites[1]).toEqual({
      method: "PUT",
      path: "/api/v3/series/editor",
      value: { seriesIds: [7], monitorNewItems: "all", moveFiles: false },
    });
    await panel.getByLabel("Périmètre").selectOption("season");
    await permission();
    await set(false);
    expect(relay.policyWrites[2]).toEqual({
      method: "POST",
      path: "/api/v3/seasonpass",
      value: {
        series: [{ id: 7, seasons: [{ seasonNumber: 1, monitored: false }] }],
      },
    });
    await click("Préparer l’annulation du drapeau");
    await expect(
      panel.getByText("Confirmation explicite requise", { exact: true }),
    ).toBeVisible();
    expect(relay.policyWrites).toHaveLength(3);
    const undoResponse = page.waitForResponse(
      (r) =>
        r.url().endsWith(endpoint) &&
        r.request().postDataJSON()?.action === "season-policy-undo-confirm",
      { timeout: 60000 },
    );
    await click("Confirmer la modification dans Arr");
    const undoResult = await (await undoResponse).json();
    expect(
      undoResult,
      JSON.stringify({
        result: undoResult,
        writes: relay.policyWrites,
        rejected: relay.rejected,
      }),
    ).toMatchObject({
      state: "journal-result",
      result: {
        receipt: {
          state: expect.stringMatching(/^(reported|change-observed)$/),
        },
      },
    });
    await expect(
      panel.getByText(
        /Changement signalé par Arr|Changement observé, sans preuve causale/,
      ),
    ).toBeVisible();
    expect(relay.policyWrites[3]).toEqual({
      method: "POST",
      path: "/api/v3/seasonpass",
      value: {
        series: [{ id: 7, seasons: [{ seasonNumber: 1, monitored: true }] }],
      },
    });
    expect(relay.monitorWrites).toEqual([]);
    expect(relay.searchWrites).toEqual([]);
    expect(relay.rejected).toEqual([]);
    expect(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.window.innerWidth,
      ),
    ).toBe(true);
    const accessibility = await new AxeBuilder({ page })
      .include("section.business-native-monitor")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);
  } finally {
    await f.close();
  }
});

test("production policy API exact review and receipt with isolated native TLS", async () => {
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-policy-monitoring",
  );
  try {
    const endpoint = "/api/v1/local/active-arr-connections",
      source = "arr-33333333-3333-4333-8333-333333333333";
    const first = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const sign = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      first.cookies[0].split(";")[0],
    );
    expect(sign.status).toBe(204);
    const cookie = sign.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const context = JSON.parse(
      (await f.send(endpoint, undefined, cookie)).body,
    );
    const call = async (action, parts = {}) => {
      const response = await f.send(
        endpoint,
        { action, draftId: source, ...parts },
        cookie,
        { "X-ArrPilot-Csrf": context.csrf },
      );
      expect(response.status, response.body).toBe(200);
      return JSON.parse(response.body);
    };
    const exact = { source, seriesId: 7, tvdbId: 42000 };
    expect(
      await call("series-policy-prepare", {
        query: { ...exact, change: { kind: "series", monitored: true } },
      }),
    ).toEqual({ state: "not-submitted" });
    expect(f.seriesMetadataRelay.policyWrites).toEqual([]);
    const access = await call("series-policy-access-prepare", { enable: true });
    expect(access.state).toBe("series-policy-access-preview");
    expect(
      await call("series-policy-access-confirm", {
        enable: true,
        proof: access.proof,
      }),
    ).toMatchObject({ state: "series-policy-access-changed", enabled: true });
    const preview = await call("series-policy-prepare", {
      query: {
        source,
        seriesId: 7,
        tvdbId: 42000,
        change: { kind: "series", monitored: true },
      },
    });
    expect(preview.state).toBe("series-policy-review");
    expect(f.seriesMetadataRelay.policyWrites).toEqual([]);
    const result = await call("series-policy-confirm", {
      query: { source, proof: preview.proof },
    });
    expect(
      result,
      JSON.stringify({
        result,
        writes: f.seriesMetadataRelay.policyWrites,
        rejected: f.seriesMetadataRelay.rejected,
        hits: f.seriesMetadataRelay.hits.slice(-10),
      }),
    ).toMatchObject({
      state: "journal-result",
      result: {
        receipt: {
          state: expect.stringMatching(/^(reported|change-observed)$/),
        },
      },
    });
    expect(f.seriesMetadataRelay.policyWrites).toHaveLength(1);
    const next = await call("series-policy-prepare", {
      query: { ...exact, change: { kind: "series", monitored: false } },
    });
    expect(next.state).toBe("series-policy-review");
    f.seriesMetadataRelay.loseNextResponse();
    const uncertain = await call("series-policy-confirm", {
      query: { source, proof: next.proof },
    });
    expect(uncertain).toMatchObject({
      state: "journal-result",
      result: {
        receipt: { state: "outcome-unknown", operationId: next.proof },
      },
    });
    expect(f.seriesMetadataRelay.policyWrites).toHaveLength(2);
    await call("series-policy-confirm", {
      query: { source, proof: next.proof },
    });
    expect(f.seriesMetadataRelay.policyWrites).toHaveLength(2);
    const resolved = await call("series-policy-reconcile", {
      query: { source, operationId: next.proof },
    });
    expect(resolved).toMatchObject({
      state: "series-policy-receipt",
      receipt: { state: "change-observed", operationId: next.proof },
    });
    expect(f.seriesMetadataRelay.policyWrites).toHaveLength(2);
    const revoke = await call("series-policy-access-prepare", {
      enable: false,
    });
    expect(revoke.state).toBe("series-policy-access-preview");
    expect(
      await call("series-policy-access-confirm", {
        enable: false,
        proof: revoke.proof,
      }),
    ).toMatchObject({ state: "series-policy-access-changed", enabled: false });
    expect(
      await call("series-policy-prepare", {
        query: { ...exact, change: { kind: "series", monitored: true } },
      }),
    ).toEqual({ state: "not-submitted" });
    expect(f.seriesMetadataRelay.policyWrites).toHaveLength(2);
  } finally {
    await f.close();
  }
});

test("production scheduled search Web draft and separate rule confirmation desktop and mobile", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-scheduler",
  );
  try {
    const source = "arr-11111111-1111-4111-8111-111111111111",
      path = "/api/v1/local/active-arr-connections";
    const begin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const signed = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0],
      i = cookie.indexOf("=");
    const context = JSON.parse((await f.send(path, undefined, cookie)).body);
    expect(context.capabilities).toMatchObject({
      administrator: true,
      scheduler: true,
      nativeTargetedSearch: true,
    });
    const action = (body) =>
      f.send(path, { draftId: source, ...body }, cookie, {
        "X-ArrPilot-Csrf": context.csrf,
      });
    const prepare = JSON.parse(
      (await action({ action: "targeted-access-prepare", enable: true })).body,
    );
    expect(prepare.state).toBe("targeted-access-preview");
    const grant = JSON.parse(
      (
        await action({
          action: "targeted-access-confirm",
          enable: true,
          proof: prepare.proof,
        })
      ).body,
    );
    expect(grant.state).toBe("targeted-access-changed");
    await page.context().addCookies([
      {
        name: cookie.slice(0, i),
        value: cookie.slice(i + 1),
        url: f.origin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    await page.getByRole("button", { name: "Films", exact: true }).click();
    const wanted = page.locator("section.business-wanted");
    await wanted
      .getByRole("button", { name: "Consulter les contenus" })
      .click();
    await expect(
      wanted.getByText("Fictional missing film", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    // Panel's heading identifies the scheduler; use its own form controls.
    const select = wanted.getByRole("checkbox", {
      name: /Fictional missing film/,
    });
    await select.check();
    const preparedResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(path) &&
        response.request().postDataJSON()?.action === "scheduled-draft-prepare",
    );
    await wanted
      .getByRole("button", { name: "Préparer un brouillon désactivé" })
      .click();
    const prepared = await preparedResponse;
    expect(prepared.status()).toBe(200);
    expect(await prepared.json()).toMatchObject({
      state: "scheduled-draft-preview",
    });
    await expect(
      wanted.getByRole("button", {
        name: "Enregistrer le brouillon (aucun lancement)",
      }),
    ).toBeVisible({ timeout: 30000 });
    expect(f.catalogueRelay.searchWrites).toEqual([]);
    await wanted
      .getByRole("button", {
        name: "Enregistrer le brouillon (aucun lancement)",
      })
      .click();
    await expect(
      wanted.getByText("Brouillon enregistré, aucune recherche lancée."),
    ).toBeVisible({ timeout: 30000 });
    await wanted.getByRole("button", { name: "Préparer l’activation" }).click();
    await expect(
      wanted.getByRole("button", {
        name: "Autoriser les recherches planifiées",
      }),
    ).toBeVisible({ timeout: 30000 });
    expect(f.catalogueRelay.searchWrites).toEqual([]);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
    ).toBeLessThanOrEqual(390);
    await wanted
      .getByRole("button", { name: "Autoriser les recherches planifiées" })
      .click();
    await expect(
      wanted.getByText(
        "Règle autorisée. Aucune commande immédiate n’a été demandée.",
      ),
    ).toBeVisible({ timeout: 30000 });
    expect(f.catalogueRelay.searchWrites).toEqual([]);
    await wanted.getByRole("button", { name: "Arrêter la règle" }).click();
    await expect(wanted.getByText("Règle arrêtée.")).toBeVisible({
      timeout: 30000,
    });
    expect(f.catalogueRelay.searchWrites).toEqual([]);
  } finally {
    await f.close();
  }
});

test("production personal goal schedule explicit Web consent desktop and mobile", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-goal-schedule",
  );
  try {
    const source = "arr-11111111-1111-4111-8111-111111111111",
      path = "/api/v1/local/active-arr-connections";
    const begin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const signed = await f.send(
      "/api/v1/demo/login/recovery",
      {
        code: f.adminBackupCode,
      },
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0],
      i = cookie.indexOf("=");
    const context = JSON.parse((await f.send(path, undefined, cookie)).body);
    expect(context.capabilities).toMatchObject({
      administrator: true,
      goalsWrite: true,
      qualityGoalScheduler: true,
    });
    const created = await f.send(
      path,
      {
        action: "quality-goal-create",
        query: {
          criterion: "declared-file",
          dueOn: null,
          confirmedByUser: true,
          targets: [
            { source, target: { kind: "film", movieId: 7, tmdbId: 42000 } },
          ],
        },
      },
      cookie,
      { "X-ArrPilot-Csrf": context.csrf },
    );
    expect(created.status).toBe(200);
    expect(JSON.parse(created.body).result).toMatchObject({ state: "created" });
    await page.context().addCookies([
      {
        name: cookie.slice(0, i),
        value: cookie.slice(i + 1),
        url: f.origin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    const goals = page.getByRole("region", {
      name: "Objectifs qualité personnels",
    });
    await goals
      .getByRole("button", { name: "Consulter mes objectifs" })
      .click();
    const controls = goals.getByRole("region", {
      name: "Évaluation planifiée",
    });
    await controls
      .getByRole("button", { name: "Consulter la planification" })
      .click();
    await expect(
      controls.getByText("Aucune planification active", { exact: true }),
    ).toBeVisible();
    const hits = f.catalogueRelay.hits.length;
    page.once("dialog", (d) => d.dismiss());
    await controls.getByRole("button", { name: "Chaque jour" }).click();
    await expect(
      controls.getByText("Aucune planification active", { exact: true }),
    ).toBeVisible();
    page.on("dialog", (d) => d.accept());
    const changed = (mode) =>
      page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response.url().endsWith(path) &&
          response.request().postDataJSON()?.action ===
            "quality-goal-configure-schedule" &&
          response.request().postDataJSON()?.query?.mode === mode,
      );
    const first = changed("daily");
    await controls.getByRole("button", { name: "Chaque jour" }).click();
    expect(await (await first).json()).toMatchObject({
      result: {
        state: "configured",
        schedule: { version: 1, intervalDays: 1, status: "enabled" },
      },
    });
    await expect(controls.getByText(/Prochaine évaluation/)).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
    ).toBeLessThanOrEqual(390);
    const weekly = changed("weekly");
    await controls.getByRole("button", { name: "Chaque semaine" }).click();
    expect(await (await weekly).json()).toMatchObject({
      result: {
        state: "configured",
        schedule: { version: 2, intervalDays: 7, status: "enabled" },
      },
    });
    await expect(controls.getByText(/Prochaine évaluation/)).toBeVisible();
    const stop = changed("off");
    await controls.getByRole("button", { name: "Désactiver" }).click();
    expect(await (await stop).json()).toMatchObject({
      result: {
        state: "configured",
        schedule: { version: 3, status: "disabled", nextDueAtMs: null },
      },
    });
    await expect(
      controls.getByText("désactivée", { exact: true }),
    ).toBeVisible();
    expect(f.catalogueRelay.hits).toHaveLength(hits);
    expect(f.catalogueRelay.rejected).toEqual([]);
  } finally {
    await f.close();
  }
});

test("production selected film group goal confirms exact catalogue selection desktop and mobile", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-goal-group",
  );
  try {
    const begin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const signed = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0],
      i = cookie.indexOf("=");
    await page.context().addCookies([
      {
        name: cookie.slice(0, i),
        value: cookie.slice(i + 1),
        url: f.origin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    await page.getByRole("button", { name: "Films", exact: true }).click();
    await page.getByRole("button", { name: "Consulter", exact: true }).click();
    const group = page.getByRole("region", {
      name: "Objectif pour plusieurs films",
    });
    await group.getByRole("checkbox", { name: "Fictional film 01" }).check();
    await group.getByRole("checkbox", { name: "Fictional film 02" }).check();
    await group.getByRole("button", { name: "Vérifier la sélection" }).click();
    await expect(
      group.getByText("Fictional film 01 · TMDb 42000"),
    ).toBeVisible();
    await expect(
      group.getByText("Fictional film 02 · TMDb 42001"),
    ).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
    ).toBeLessThanOrEqual(390);
    page.on("dialog", (d) => d.accept());
    const responseFor = (action) =>
      page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response.url().endsWith("/api/v1/local/active-arr-connections") &&
          response.request().postDataJSON()?.action === action,
      );
    const creation = responseFor("quality-goal-create"),
      reread = responseFor("quality-goal-read");
    await group
      .getByRole("button", { name: "Créer l’objectif groupé" })
      .click();
    const saved = await (await creation).json();
    expect(saved).toMatchObject({
      state: "quality-goal",
      result: { state: "created", version: 1 },
    });
    expect(await (await reread).json()).toMatchObject({
      state: "quality-goal",
      result: {
        state: "visible",
        goal: {
          id: saved.result.goalId,
          targets: [
            {
              source: "arr-11111111-1111-4111-8111-111111111111",
              target: { kind: "film", movieId: 7, tmdbId: 42000 },
            },
            {
              source: "arr-11111111-1111-4111-8111-111111111111",
              target: { kind: "film", movieId: 8, tmdbId: 42001 },
            },
          ],
        },
      },
    });
    await expect(
      group.getByText("Objectif groupé créé et vérifié."),
    ).toBeVisible();
    expect(f.catalogueRelay.rejected).toEqual([]);
  } finally {
    await f.close();
  }
});

test("production selected group schedule requires exact independent Web confirmation desktop and mobile", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-goal-group-schedule",
  );
  try {
    const source = "arr-11111111-1111-4111-8111-111111111111",
      path = "/api/v1/local/active-arr-connections";
    const begin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const signed = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0],
      i = cookie.indexOf("=");
    const context = JSON.parse((await f.send(path, undefined, cookie)).body);
    expect(context.capabilities).toMatchObject({
      qualityGoalGroups: true,
      qualityGoalGroupScheduler: true,
      qualityGoalScheduler: true,
    });
    const created = await f.send(
      path,
      {
        action: "quality-goal-create",
        query: {
          criterion: "declared-file",
          dueOn: null,
          confirmedByUser: true,
          targets: [
            { source, target: { kind: "film", movieId: 7, tmdbId: 42000 } },
            { source, target: { kind: "film", movieId: 8, tmdbId: 42001 } },
          ],
        },
      },
      cookie,
      { "X-ArrPilot-Csrf": context.csrf },
    );
    expect(JSON.parse(created.body).result.state).toBe("created");
    await page.context().addCookies([
      {
        name: cookie.slice(0, i),
        value: cookie.slice(i + 1),
        url: f.origin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    const goals = page.getByRole("region", {
      name: "Objectifs qualité personnels",
    });
    await goals
      .getByRole("button", { name: "Consulter mes objectifs" })
      .click();
    await expect(
      goals.getByText("2 films sélectionnés", { exact: true }),
    ).toBeVisible();
    const controls = goals.getByRole("region", {
      name: "Évaluation planifiée",
    });
    await controls
      .getByRole("button", { name: "Consulter la planification" })
      .click();
    await expect(
      controls.getByText("Aucune planification active", { exact: true }),
    ).toBeVisible();
    const before = f.catalogueRelay.hits.length;
    page.on("dialog", async (d) => {
      expect(d.message()).toMatch(/42000.*42001/);
      await d.accept();
    });
    const response = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url().endsWith(path) &&
        r.request().postDataJSON()?.action ===
          "quality-goal-configure-schedule",
    );
    await controls.getByRole("button", { name: "Chaque jour" }).click();
    expect(await (await response).json()).toMatchObject({
      result: {
        state: "configured",
        schedule: { version: 1, status: "enabled", intervalDays: 1 },
      },
    });
    await expect(controls.getByText(/Prochaine évaluation/)).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
    ).toBeLessThanOrEqual(390);
    expect(f.catalogueRelay.hits).toHaveLength(before);
    expect(f.catalogueRelay.rejected).toEqual([]);
  } finally {
    await f.close();
  }
});

for (const scheduled of [false, true])
  test(
    "production named Sonarr goal " +
      (scheduled ? "with schedule " : "") +
      "reviews exact episodes with no Arr writes and detects membership drift desktop and mobile",
    async ({ page }) => {
      test.setTimeout(180000);
      const f = await startFixture(
        true,
        false,
        false,
        true,
        true,
        false,
        false,
        false,
        true,
        false,
        false,
        scheduled
          ? "source-context-goal-named-series-schedule"
          : "source-context-goal-series",
      );
      try {
        const source = "arr-33333333-3333-4333-8333-333333333333",
          path = "/api/v1/local/active-arr-connections";
        const begin = await f.send("/api/v1/demo/login/password", {
          email: f.adminEmail,
          password: f.adminPassword,
        });
        const signed = await f.send(
          "/api/v1/demo/login/recovery",
          { code: f.adminBackupCode },
          begin.cookies[0].split(";")[0],
        );
        expect(signed.status).toBe(204);
        const cookie = signed.cookies
            .find((c) => c.startsWith("__Host-arrpilot-session="))
            .split(";")[0],
          i = cookie.indexOf("=");
        const info = JSON.parse((await f.send(path, undefined, cookie)).body);
        expect(info.capabilities).toMatchObject({ qualityGoalSeries: true });
        expect(info.capabilities.qualityGoalGroups).toBeUndefined();
        expect(info.capabilities.qualityGoalScheduler).toBe(
          scheduled ? true : undefined,
        );
        expect(info.capabilities.qualityGoalNamedScheduler).toBe(
          scheduled ? true : undefined,
        );
        expect(info.capabilities.qualityGoalGroupScheduler).toBeUndefined();
        await page.context().addCookies([
          {
            name: cookie.slice(0, i),
            value: cookie.slice(i + 1),
            url: f.origin,
            httpOnly: true,
            secure: true,
            sameSite: "Lax",
          },
        ]);
        await bridgeProductionBrowser(page, f);
        await page.goto(f.origin + "/");
        await page.getByRole("button", { name: "Séries", exact: true }).click();
        await page
          .getByRole("button", { name: "Consulter", exact: true })
          .click();
        const region = page.getByRole("region", {
          name: "Objectif pour une série: Fictional series 01",
        });
        await region
          .getByRole("button", { name: "Vérifier les épisodes de la série" })
          .click();
        await expect(
          region.getByText("Épisodes actuellement connus à observer: 2"),
        ).toBeVisible({ timeout: 30000 });
        await expect(region.getByText("S1E1", { exact: true })).toBeVisible();
        await expect(region.getByText("S1E2", { exact: true })).toBeVisible();
        await page.setViewportSize({ width: 390, height: 844 });
        expect(
          await page.evaluate(
            () => globalThis.document.documentElement.scrollWidth,
          ),
        ).toBeLessThanOrEqual(390);
        page.on("dialog", (d) => d.accept());
        const responseFor = (action) =>
          page.waitForResponse(
            (r) =>
              r.request().method() === "POST" &&
              r.url().endsWith(path) &&
              r.request().postDataJSON()?.action === action,
          );
        const create = responseFor("quality-goal-create"),
          reread = responseFor("quality-goal-read");
        await region
          .getByRole("button", { name: "Créer l’objectif de série" })
          .click();
        const saved = await (await create).json();
        expect(saved).toMatchObject({
          state: "quality-goal",
          result: { state: "created", version: 1 },
        });
        const opened = await (await reread).json();
        const exact = opened.result.goal;
        expect(exact).toMatchObject({
          group: {
            reference: {
              kind: "sonarr-series",
              source,
              seriesId: 7,
              tvdbId: 42000,
            },
            state: "reviewed",
          },
          targets: [
            {
              source,
              target: {
                kind: "episode",
                seriesId: 7,
                episodeId: 91,
                seasonNumber: 1,
                episodeNumber: 1,
              },
            },
            {
              source,
              target: {
                kind: "episode",
                seriesId: 7,
                episodeId: 92,
                seasonNumber: 1,
                episodeNumber: 2,
              },
            },
          ],
        });
        await expect(
          region.getByText("Objectif de série créé et vérifié."),
        ).toBeVisible();
        await page
          .getByRole("button", { name: "Vue d’ensemble", exact: true })
          .click();
        const goals = page.getByRole("region", {
          name: "Objectifs qualité personnels",
        });
        await goals
          .getByRole("combobox", { name: "Instance", exact: true })
          .selectOption(source);
        await goals
          .getByRole("button", { name: "Consulter mes objectifs" })
          .click();
        await expect(
          goals.getByText("Série TVDb 42000 · 2 épisodes"),
        ).toBeVisible();
        const read = async (action, query) =>
          JSON.parse(
            (
              await f.send(path, { action, query }, cookie, {
                "X-ArrPilot-Csrf": info.csrf,
              })
            ).body,
          );
        const query = {
          goalId: saved.result.goalId,
          sources: [source],
          expectedVersion: 1,
          confirmedByUser: true,
        };
        if (scheduled) {
          const controls = goals.getByRole("region", {
            name: "Évaluation planifiée",
          });
          await controls
            .getByRole("button", { name: "Consulter la planification" })
            .click();
          await expect(
            controls.getByText("Aucune planification active", { exact: true }),
          ).toBeVisible();
          const scheduledResponse = responseFor(
            "quality-goal-configure-schedule",
          );
          const dialogs = [];
          const rememberDialog = (d) => dialogs.push(d.message());
          page.on("dialog", rememberDialog);
          await controls.getByRole("button", { name: "Chaque jour" }).click();
          expect(await (await scheduledResponse).json()).toMatchObject({
            result: {
              state: "configured",
              schedule: { status: "enabled", intervalDays: 1 },
            },
          });
          page.off("dialog", rememberDialog);
          expect(
            dialogs.some((message) => /42000.*S1E1.*S1E2/s.test(message)),
          ).toBe(true);
          await expect(
            controls.getByText(/Prochaine évaluation/),
          ).toBeVisible();
        }
        const evaluated = await read("quality-goal-refresh", query);
        expect(evaluated).toMatchObject({
          result: {
            state: "visible",
            goal: { progress: { total: 2, met: 1, notMet: 1, unknown: 0 } },
          },
        });
        expect(
          f.seriesMetadataRelay.hits.filter(
            (x) => x === "/api/v3/episodefile/701",
          ).length,
        ).toBeGreaterThan(0);
        f.seriesMetadataRelay.changeSeriesMembership();
        const stale = await read("quality-goal-create", {
          group: exact.group.reference,
          targets: exact.targets,
          criterion: exact.criterion,
          dueOn: null,
          confirmedByUser: true,
        });
        expect(stale.state).toBe("denied");
        const drift = await read("quality-goal-refresh", query);
        expect(drift).toMatchObject({
          result: {
            state: "visible",
            goal: {
              group: { state: "review-required" },
              recommendation: "review-membership",
            },
          },
        });
        // A capabilities refresh intentionally clears the source workspace. Select
        // Sonarr again before reading its persisted membership-review state.
        await goals
          .getByRole("combobox", { name: "Instance", exact: true })
          .selectOption(source);
        await goals
          .getByRole("button", { name: "Consulter mes objectifs" })
          .click();
        await expect(
          goals.getByText(/La composition de la série a changé/),
        ).toBeVisible();
        expect(f.seriesMetadataRelay.rejected).toEqual([]);
        expect(f.seriesMetadataRelay.writes).toEqual([]);
        expect(f.seriesMetadataRelay.monitorWrites).toEqual([]);
        expect(f.seriesMetadataRelay.searchWrites).toEqual([]);
        expect(f.seriesMetadataRelay.grabWrites).toEqual([]);
      } finally {
        await f.close();
      }
    },
  );

test("production named Radarr collection, own list and instance objectives preserve exact film membership", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
    false,
    false,
    "source-context-goal-film-references",
  );
  try {
    const source = "arr-11111111-1111-4111-8111-111111111111",
      path = "/api/v1/local/active-arr-connections";
    const begin = await f.send("/api/v1/demo/login/password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    const signed = await f.send(
      "/api/v1/demo/login/recovery",
      { code: f.adminBackupCode },
      begin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0],
      i = cookie.indexOf("=");
    const info = JSON.parse((await f.send(path, undefined, cookie)).body);
    expect(info.capabilities).toMatchObject({
      qualityGoalFilmReferences: true,
    });
    expect(info.capabilities.qualityGoalSeries).toBeUndefined();
    const collectionDiscovery = await f.send(
      "/api/v1/local/active-arr-review",
      {
        action: "review",
        review: "radarr-collections",
        draftId: source,
        query: { source, selection: { mode: "known" } },
      },
      cookie,
      { "X-ArrPilot-Csrf": info.csrf },
    );
    expect(collectionDiscovery.status, collectionDiscovery.body).toBe(200);
    expect(JSON.parse(collectionDiscovery.body)).toMatchObject({
      state: "known",
      source,
      collections: [
        { nativeId: 3, tmdbId: 777, knownMemberCount: 2, registeredCount: 2 },
      ],
    });
    const call = async (input) =>
      JSON.parse(
        (await f.send(path, input, cookie, { "X-ArrPilot-Csrf": info.csrf }))
          .body,
      );
    const listWrite = (operation) =>
      call({
        action: "lists-save",
        draftId: source,
        confirmedByUser: true,
        operation,
      });
    const localList = (
      await listWrite({
        action: "create",
        name: "Fixture film list",
        kind: "custom",
      })
    ).result.list;
    for (const [index, canonicalId] of [42000, 42001].entries())
      expect(
        (
          await listWrite({
            action: "add-item",
            listId: localList.id,
            expectedVersion: index + 1,
            reference: { kind: "film", canonicalId },
            title: `Synthetic film ${index + 1}`,
          })
        ).result.state,
      ).toBe("saved");
    await page.context().addCookies([
      {
        name: cookie.slice(0, i),
        value: cookie.slice(i + 1),
        url: f.origin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    await bridgeProductionBrowser(page, f);
    await page.goto(f.origin + "/");
    const workspace = page.getByRole("region", {
      name: "Objectif par référence de films",
    });
    await workspace
      .getByLabel("Choisir une référence")
      .selectOption("radarr-personal-list");
    await workspace
      .getByRole("button", { name: "Lister les références" })
      .click();
    await workspace
      .getByRole("combobox", { name: "Liste personnelle de films" })
      .selectOption(localList.id);
    await workspace.getByRole("button", { name: "Vérifier les films" }).click();
    await expect(
      workspace.getByText("Films actuellement connus à observer: 2"),
    ).toBeVisible({ timeout: 30000 });
    await workspace.getByRole("button", { name: "Annuler" }).click();
    await workspace
      .getByLabel("Choisir une référence")
      .selectOption("radarr-instance");
    await workspace.getByRole("button", { name: "Vérifier les films" }).click();
    await expect(
      workspace.getByText("Films actuellement connus à observer: 2"),
    ).toBeVisible({ timeout: 30000 });
    await workspace.getByRole("button", { name: "Annuler" }).click();
    await workspace
      .getByLabel("Choisir une référence")
      .selectOption("radarr-collection");
    await workspace
      .getByRole("button", { name: "Lister les références" })
      .click();
    await workspace
      .getByRole("combobox", { name: "Collection Radarr" })
      .selectOption("3");
    await workspace.getByRole("button", { name: "Vérifier les films" }).click();
    await expect(
      workspace.getByText("Films actuellement connus à observer: 2"),
    ).toBeVisible({ timeout: 30000 });
    await expect(
      workspace.getByText("TMDb 42000", { exact: true }),
    ).toBeVisible();
    await expect(
      workspace.getByText("TMDb 42001", { exact: true }),
    ).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
    ).toBeLessThanOrEqual(390);
    page.on("dialog", (d) => d.accept());
    const saved = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url().endsWith(path) &&
        r.request().postDataJSON()?.action === "quality-goal-create",
    );
    await workspace
      .getByRole("button", { name: "Créer l’objectif référencé" })
      .click();
    const receipt = (await (await saved).json()).result;
    expect(receipt.state).toBe("created");
    await expect(
      workspace.getByText("Objectif référencé créé et vérifié."),
    ).toBeVisible({ timeout: 30000 });
    const targets = [7, 8].map((movieId, j) => ({
      source,
      target: { kind: "film", movieId, tmdbId: 42000 + j },
    }));
    const q = (action, query) =>
      call({ action: "quality-goal-" + action, query });
    for (const group of [
      { kind: "radarr-instance", source },
      { kind: "radarr-personal-list", source, listId: localList.id },
    ]) {
      const preview = (await q("preview-group", group)).result;
      expect(preview).toMatchObject({
        state: "observed",
        reference: group,
        targets,
        knownCount: 2,
      });
      const created = (
        await q("create", {
          group,
          targets,
          criterion: "declared-file",
          dueOn: null,
          confirmedByUser: true,
        })
      ).result;
      expect(created.state).toBe("created");
    }
    const query = {
      goalId: receipt.goalId,
      sources: [source],
      expectedVersion: 1,
      confirmedByUser: true,
    };
    expect(await q("refresh", query)).toMatchObject({
      result: {
        state: "visible",
        goal: { progress: { total: 2, notMet: 2, unknown: 0 } },
      },
    });
    f.catalogueRelay.changeFilmCollectionMembership();
    expect(await q("refresh", query)).toMatchObject({
      result: {
        state: "visible",
        goal: {
          group: { state: "review-required" },
          recommendation: "review-membership",
        },
      },
    });
    const goals = page.getByRole("region", {
      name: "Objectifs qualité personnels",
    });
    await goals
      .getByRole("button", { name: "Consulter mes objectifs" })
      .click();
    await expect(goals.getByText(/La composition a changé/)).toBeVisible();
    await expect(
      goals.getByText("Collection Radarr TMDb 777", { exact: true }),
    ).toBeVisible();
    await expect(
      goals
        .getByRole("strong")
        .filter({ hasText: /^Liste personnelle de films$/u }),
    ).toBeVisible();
    expect(f.catalogueRelay.rejected).toEqual([]);
    expect(f.catalogueRelay.writes).toEqual([]);
    expect(f.catalogueRelay.searchWrites).toEqual([]);
    expect(f.catalogueRelay.grabWrites).toEqual([]);
  } finally {
    await f.close();
  }
});

for (const scheduled of [false, true])
  test(
    "production named Sonarr aggregate references " +
      (scheduled ? "scheduled " : "") +
      "confirm complete manifest including empty series and detect drift",
    async ({ page }) => {
      test.setTimeout(240000);
      const f = await startFixture(
        true,
        false,
        false,
        true,
        true,
        false,
        false,
        false,
        true,
        false,
        false,
        scheduled
          ? "source-context-goal-series-aggregate-scheduler"
          : "source-context-goal-series-aggregates",
      );
      try {
        const source = "arr-33333333-3333-4333-8333-333333333333",
          path = "/api/v1/local/active-arr-connections";
        const begin = await f.send("/api/v1/demo/login/password", {
          email: f.adminEmail,
          password: f.adminPassword,
        });
        const signed = await f.send(
          "/api/v1/demo/login/recovery",
          { code: f.adminBackupCode },
          begin.cookies[0].split(";")[0],
        );
        expect(signed.status).toBe(204);
        const cookie = signed.cookies
            .find((c) => c.startsWith("__Host-arrpilot-session="))
            .split(";")[0],
          i = cookie.indexOf("=");
        const info = JSON.parse((await f.send(path, undefined, cookie)).body);
        expect(info.capabilities).toMatchObject({
          qualityGoalSeries: true,
          qualityGoalSeriesAggregates: true,
        });
        expect(info.capabilities.qualityGoalNamedScheduler).toBe(
          scheduled ? true : undefined,
        );
        expect(info.capabilities.qualityGoalSeriesAggregateScheduler).toBe(
          scheduled ? true : undefined,
        );
        const call = async (input) =>
          JSON.parse(
            (
              await f.send(path, input, cookie, {
                "X-ArrPilot-Csrf": info.csrf,
              })
            ).body,
          );
        const write = (operation) =>
          call({
            action: "lists-save",
            draftId: source,
            confirmedByUser: true,
            operation,
          });
        const list = (
          await write({
            action: "create",
            name: "Fixture series list",
            kind: "custom",
          })
        ).result.list;
        for (const [index, canonicalId] of [42000, 42001].entries())
          expect(
            (
              await write({
                action: "add-item",
                listId: list.id,
                expectedVersion: index + 1,
                reference: { kind: "series", canonicalId },
                title: `Synthetic series ${index + 1}`,
              })
            ).result.state,
          ).toBe("saved");
        await page.context().addCookies([
          {
            name: cookie.slice(0, i),
            value: cookie.slice(i + 1),
            url: f.origin,
            httpOnly: true,
            secure: true,
            sameSite: "Lax",
          },
        ]);
        await bridgeProductionBrowser(page, f);
        await page.goto(f.origin + "/");
        const goals = page.getByRole("region", {
          name: "Objectifs qualité personnels",
        });
        await goals
          .getByRole("combobox", { name: "Instance", exact: true })
          .selectOption(source);
        const region = goals.getByRole("region", {
          name: "Objectif par référence de séries",
        });
        await region
          .getByLabel("Choisir une référence")
          .selectOption("sonarr-personal-list");
        await region.getByRole("button", { name: "Lister mes listes" }).click();
        await region
          .getByRole("combobox", { name: "Liste personnelle", exact: true })
          .selectOption(list.id, { timeout: 30000 });
        const previewResponse = page.waitForResponse(
          (r) =>
            r.request().method() === "POST" &&
            r.url().endsWith(path) &&
            r.request().postDataJSON()?.action === "quality-goal-preview-group",
        );
        await region
          .getByRole("button", { name: "Vérifier la composition" })
          .click();
        const response = await previewResponse;
        const responseBody = await response.json();
        expect(
          responseBody,
          JSON.stringify({
            status: response.status(),
            hits: f.seriesMetadataRelay.hits,
            rejected: f.seriesMetadataRelay.rejected,
          }),
        ).toMatchObject({ result: { state: "observed", knownCount: 2 } });
        await expect(region.getByText("Séries confirmées: 2")).toBeVisible({
          timeout: 30000,
        });
        await expect(
          region.getByText("TVDb 42001 · Sonarr #8", { exact: true }),
        ).toBeVisible();
        await expect(
          region.getByText("Épisodes actuellement connus à observer: 2"),
        ).toBeVisible();
        await region.getByRole("button", { name: "Annuler" }).click();
        await region
          .getByLabel("Choisir une référence")
          .selectOption("sonarr-instance");
        await region
          .getByRole("button", { name: "Vérifier la composition" })
          .click();
        await expect(region.getByText("Séries confirmées: 2")).toBeVisible({
          timeout: 30000,
        });
        await page.setViewportSize({ width: 390, height: 844 });
        expect(
          await page.evaluate(
            () => globalThis.document.documentElement.scrollWidth,
          ),
        ).toBeLessThanOrEqual(390);
        page.on("dialog", (d) => d.accept());
        const saved = page.waitForResponse(
          (r) =>
            r.request().method() === "POST" &&
            r.url().endsWith(path) &&
            r.request().postDataJSON()?.action === "quality-goal-create",
        );
        await region
          .getByRole("button", { name: "Créer l’objectif référencé" })
          .click();
        const receipt = (await (await saved).json()).result;
        expect(receipt.state).toBe("created");
        await expect(
          region.getByText("Objectif référencé créé et vérifié."),
        ).toBeVisible({ timeout: 30000 });
        const q = (action, query) =>
          call({ action: "quality-goal-" + action, query });
        const group = { kind: "sonarr-personal-list", source, listId: list.id };
        const observed = (await q("preview-group", group)).result;
        expect(observed).toMatchObject({
          state: "observed",
          reference: {
            ...group,
            series: [
              { seriesId: 7, tvdbId: 42000 },
              { seriesId: 8, tvdbId: 42001 },
            ],
          },
          knownCount: 2,
        });
        const beforeListCreate = f.seriesMetadataRelay.hits.length;
        const createdResponse = await q("create", {
          group: observed.reference,
          targets: observed.targets,
          criterion: "declared-file",
          dueOn: null,
          confirmedByUser: true,
        });
        expect(
          createdResponse,
          JSON.stringify({
            hits: f.seriesMetadataRelay.hits.slice(beforeListCreate),
            rejected: f.seriesMetadataRelay.rejected,
          }),
        ).toMatchObject({ result: { state: "created" } });
        const query = {
          goalId: receipt.goalId,
          sources: [source],
          expectedVersion: 1,
          confirmedByUser: true,
        };
        if (scheduled) {
          await goals
            .getByRole("combobox", { name: "Instance", exact: true })
            .selectOption(source);
          await goals
            .getByRole("button", { name: "Consulter mes objectifs" })
            .click();
          const instanceGoal = goals
            .getByRole("listitem")
            .filter({ hasText: "Instance Sonarr · 2 épisodes" });
          const controls = instanceGoal.getByRole("region", {
            name: "Évaluation planifiée",
          });
          await controls
            .getByRole("button", { name: "Consulter la planification" })
            .click();
          await expect(
            controls.getByText("Aucune planification active", { exact: true }),
          ).toBeVisible();
          const dialogs = [],
            remember = (d) => dialogs.push(d.message());
          page.on("dialog", remember);
          const scheduleResponse = page.waitForResponse(
            (r) =>
              r.request().method() === "POST" &&
              r.url().endsWith(path) &&
              r.request().postDataJSON()?.action ===
                "quality-goal-configure-schedule",
          );
          await controls.getByRole("button", { name: "Chaque jour" }).click();
          const schedule = (await (await scheduleResponse).json()).result;
          expect(schedule).toMatchObject({
            state: "configured",
            schedule: { status: "enabled", intervalDays: 1 },
          });
          page.off("dialog", remember);
          expect(
            dialogs.some((message) =>
              /42000.*42001.*#7 S1E1.*#7 S1E2/s.test(message),
            ),
          ).toBe(true);
          const pq = { goalId: receipt.goalId, sources: [source] };
          const pref = (await q("notice-preference", pq)).result;
          expect(
            (
              await q("set-notice-preference", {
                ...pq,
                mode: "internal",
                expectedVersion: pref.preference.version,
                confirmedByUser: true,
              })
            ).result.preference.mode,
          ).toBe("internal");
          const RealDate = globalThis.Date,
            start = f.seriesMetadataRelay.hits.length;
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
            await f.aggregateGoalCycle();
            const hits = f.seriesMetadataRelay.hits.slice(start);
            expect(hits).toContain("/api/v3/series/8");
            expect(
              f.withDb((db) => ({
                ...db
                  .prepare(
                    "SELECT total,met,not_met FROM library_quality_goal_progress WHERE goal_id=?",
                  )
                  .get(receipt.goalId),
              })),
            ).toEqual({ total: 2, met: 1, not_met: 1 });
            const after = f.seriesMetadataRelay.hits.length;
            await f.aggregateGoalCycle();
            expect(f.seriesMetadataRelay.hits).toHaveLength(after);
            f.seriesMetadataRelay.changeAggregateSeriesMembership();
            now += 86400000;
            await f.aggregateGoalCycle();
            expect(
              f.withDb(
                (db) =>
                  db
                    .prepare(
                      "SELECT status FROM library_quality_goal_schedules WHERE goal_id=?",
                    )
                    .get(receipt.goalId).status,
              ),
            ).toBe("suspended");
            expect(
              f.withDb(
                (db) =>
                  db
                    .prepare(
                      "SELECT state FROM library_quality_goal_groups WHERE goal_id=?",
                    )
                    .get(receipt.goalId).state,
              ),
            ).toBe("review-required");
            expect(
              f.withDb(
                (db) =>
                  db
                    .prepare(
                      "SELECT count(*) AS n FROM library_quality_goal_notices WHERE goal_id=? AND code='group-changed'",
                    )
                    .get(receipt.goalId).n,
              ),
            ).toBe(1);
          } finally {
            globalThis.Date = RealDate;
          }
        } else {
          expect(await q("refresh", query)).toMatchObject({
            result: {
              state: "visible",
              goal: { progress: { total: 2, met: 1, notMet: 1 } },
            },
          });
          f.seriesMetadataRelay.changeAggregateSeriesMembership();
          expect(await q("refresh", query)).toMatchObject({
            result: {
              state: "visible",
              goal: {
                group: { state: "review-required" },
                recommendation: "review-membership",
              },
            },
          });
        }
        // The scheduled branch validated durable drift at the advanced fixture
        // clock. The real clock is now restored; do not make a UI request for
        // artificially future-dated evidence. The manual branch verifies UI.
        if (!scheduled) {
          await goals
            .getByRole("combobox", { name: "Instance", exact: true })
            .selectOption(source);
          await goals
            .getByRole("button", { name: "Consulter mes objectifs" })
            .click();
          await expect(
            goals.getByText(/La composition de la série a changé/),
          ).toBeVisible();
          await expect(
            goals.getByRole("region", { name: "Évaluation planifiée" }),
          ).toHaveCount(0);
        }
        expect(f.seriesMetadataRelay.rejected).toEqual([]);
        expect(f.seriesMetadataRelay.writes).toEqual([]);
        expect(f.seriesMetadataRelay.monitorWrites).toEqual([]);
        expect(f.seriesMetadataRelay.searchWrites).toEqual([]);
      } finally {
        await f.close();
      }
    },
  );
