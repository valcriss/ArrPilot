import { projectPrivateSonarrEpisodes } from "../dist/application/private-sonarr-episodes.js";
import {
  privateEpisodePageInput,
  projectPrivateEpisodePage,
} from "../dist/application/local-mcp-private-episode-page.js";
import { summarizePrivateSonarrSeasons } from "../dist/application/private-sonarr-season-coverage.js";
import { projectReleaseLifecycleHistory } from "../dist/application/private-release-lifecycle.js";
import { createReleaseEvidenceFingerprints } from "../dist/application/private-release-evidence-fingerprint.js";
import { projectReleaseEvidenceObservation } from "../dist/application/private-release-evidence-observation.js";
import {
  createPrivateReleasePages,
  privateReleaseSearchInput,
  projectPrivateReleaseObservation,
} from "../dist/application/private-arr-release-search.js";
import { createNativeReleaseCollisionRegistry } from "../dist/application/private-release-cache-collision.js";
import { assertNativeReleaseGrabWorkflow } from "./native-release-grab-workflow-proof.mjs";
import { assertNativeReleaseGroupWorkflow } from "./native-release-group-workflow-proof.mjs";
import { Buffer } from "node:buffer";
import { readExactSonarrRegistration } from "../dist/application/private-sonarr-series-preparation.js";
import { projectPrivateSonarrLookup } from "../dist/application/private-sonarr-title-lookup.js";
import { readExactRadarrRegistration } from "../dist/application/private-radarr-movie-preparation.js";
import {
  projectDownloadQueue,
  projectDownloadHistory,
} from "../dist/application/active-arr-download-collector.js";
import { projectPrivateQueue } from "../dist/application/private-arr-queue.js";
import { createServer as createHttpServer } from "node:http";
import { createArrWebhookHints } from "../dist/application/arr-webhook-hints.js";
import {
  createLocalArrWebhookRoute,
  arrWebhookPrefix,
} from "../dist/http/local-arr-webhook-route.js";
import { projectPrivateQualityProfiles } from "../dist/application/private-arr-quality-profile.js";
import { projectPrivateWanted } from "../dist/application/private-arr-wanted.js";
import {
  createLocalArrReadFixture,
  createLocalArrReleaseFixture,
  createLocalArrNativeHistoryFixture,
  createLocalArrRequestHistoryProof,
  createLocalRadarrMovieFileFixture,
  createLocalArrQueueFixture,
  createLocalSonarrEpisodeFixture,
} from "../dist/infrastructure/local-arr-read-fixture.js";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, createHash } from "node:crypto";
import { once } from "node:events";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { URL } from "node:url";
import {
  createLocalRadarrCollectionFixture,
  createLocalRadarrCollectionDetailFixture,
} from "../dist/infrastructure/local-arr-read-fixture.js";
import { projectPrivateRadarrCollections } from "../dist/application/private-radarr-collections.js";
import { projectDemoRadarrCollections } from "../dist/application/demo-radarr-collections.js";
import { createLocalArrStatusFixture } from "../dist/infrastructure/local-arr-status-fixture.js";
import { createLocalRadarrMoviesReader } from "../dist/infrastructure/local-radarr-movies-reader.js";
import { createLocalSonarrSeriesReader } from "../dist/infrastructure/local-sonarr-series-reader.js";
import { projectDemoArrQueue } from "../dist/application/demo-arr-queue.js";
import { projectDemoSonarrEpisodes } from "../dist/application/demo-sonarr-episodes.js";
import { projectDemoRadarrWorks } from "../dist/application/demo-work-projection.js";
import { projectDemoRadarrFile } from "../dist/application/demo-radarr-movie-file.js";
import { projectFixtureTitleCandidates } from "../dist/application/fixture-title-discovery.js";
import { createDisposableArrLookupContract } from "../dist/application/disposable-arr-lookup-contract.js";
import {
  createPrivateCatalogueSelection,
  projectPrivateCatalogueRows,
} from "../dist/application/private-arr-catalogue-selection.js";
import {
  startNativeReleaseFeedFixture,
  syntheticGrabNzb,
  syntheticGroupGrabNzbs,
} from "./native-release-feed-fixture.mjs";
import { projectReleaseGrabAcceptance } from "../dist/application/verified-release-grab-transport.js";
import { checkArrReadParity } from "./sonarr-read-parity.mjs";
import {
  seedSyntheticSeries,
  seedSyntheticMovie,
  seedSyntheticMovieCollection,
} from "./pinned-arr-catalogue-seeds.mjs";
import {
  projectPrivateHistory,
  resolveHistoryTransferAnchor,
  projectRelatedTransferHistory,
} from "../dist/application/private-arr-history.js";
import { assertTargetedSearchNativeContract } from "./targeted-search-native-proof.mjs";
import { assertPackagedNativeRead } from "./packaged-native-read-proof.mjs";
import { checkRadarrEmptyFileCatalogue } from "./radarr-file-read-proof.mjs";
import {
  checkArrReferenceLists,
  pinnedSonarrDefaultProfileNames,
  createArrReferenceReader,
} from "./arr-reference-read-proof.mjs";

async function requireIsolation() {
  const net = await readFile("/proc/net/dev", "utf8");
  const names = net
    .split("\n")
    .slice(2)
    .map((line) => line.split(":")[0].trim())
    .filter(Boolean);
  assert.deepEqual(
    names,
    ["lo"],
    "Compatibility runner must have only loopback",
  );
  const routes = await readFile("/proc/net/route", "utf8");
  assert.doesNotMatch(
    routes,
    /^\S+\s+00000000\s/m,
    "Default route is not allowed",
  );
  assert.ok(process.getuid() > 0, "Media server must not run as root");
}

async function unusedPort() {
  const probe = createServer();
  const ready = once(probe, "listening");
  probe.listen(0, "127.0.0.1");
  try {
    await ready;
    return probe.address().port;
  } finally {
    if (probe.listening) await new Promise((done) => probe.close(done));
  }
}

async function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  const force = globalThis.setTimeout(() => child.kill("SIGKILL"), 3000);
  try {
    await exited;
  } finally {
    globalThis.clearTimeout(force);
  }
}

async function waitForStatus(child, probe, version) {
  const deadline = Date.now() + 40_000;
  do {
    if (child.exitCode !== null || child.signalCode !== null) break;
    const result = await probe();
    if (result.state === "reachable") {
      assert.equal(result.version, version);
      return;
    }
    await delay(250);
  } while (Date.now() < deadline);
  throw new Error("Pinned media server did not become ready in isolation");
}

// Only fictional metadata, in the same disposable database as the known movie.
async function seedSyntheticFileMetadata(data, movie) {
  const relativePath = "Fictional-metadata-only.mkv";
  const path = join(data, "fictional-movie", relativePath);
  await assert.rejects(lstat(path), { code: "ENOENT" });
  const file = join(data, "radarr.db");
  const metadata = await lstat(file);
  assert.ok(
    metadata.isFile() &&
      metadata.nlink === 1 &&
      metadata.uid === process.getuid(),
  );
  using database = new DatabaseSync(file);
  database.exec("BEGIN IMMEDIATE");
  let fileId;
  try {
    assert.equal(
      database.prepare("SELECT COUNT(*) AS count FROM MovieFiles").get().count,
      0,
    );
    const persisted = database
      .prepare(
        "SELECT Path AS path, MovieFileId AS fileId FROM Movies WHERE Id = ?",
      )
      .get(movie.id);
    assert.deepEqual(
      { ...persisted },
      { path: join(data, "fictional-movie"), fileId: 0 },
    );
    const allowed = {
      MovieId: movie.id,
      Path: path,
      RelativePath: relativePath,
      Quality: JSON.stringify({
        quality: 7,
        revision: { version: 1, real: 0 },
      }),
      Size: 1024,
      DateAdded: "2024-01-03T00:00:00Z",
      Languages: "[]",
      IndexerFlags: 0,
    };
    const columns = new Set(
      database
        .prepare("PRAGMA table_info(MovieFiles)")
        .all()
        .map(({ name }) => name),
    );
    for (const required of [
      "MovieId",
      "RelativePath",
      "Quality",
      "Size",
      "DateAdded",
    ]) {
      assert.ok(
        columns.has(required),
        "Pinned Radarr file schema missing: " + required,
      );
    }
    const names = Object.keys(allowed).filter((name) => columns.has(name));
    const marks = names.map(() => "?").join(", ");
    const entry = database
      .prepare(
        "INSERT INTO MovieFiles (" +
          names.join(", ") +
          ") VALUES (" +
          marks +
          ")",
      )
      .run(...names.map((name) => allowed[name]));
    assert.equal(entry.changes, 1);
    const id = Number(entry.lastInsertRowid);
    assert.ok(Number.isSafeInteger(id) && id > 0);
    fileId = id;
    assert.equal(
      database
        .prepare(
          "UPDATE Movies SET MovieFileId = ? WHERE Id = ? AND MovieFileId = 0",
        )
        .run(id, movie.id).changes,
      1,
    );
    database.exec("COMMIT");
  } finally {
    if (database.isTransaction) database.exec("ROLLBACK");
  }
  return { path, fileId };
}

// Disposable Sonarr DB metadata only; no physical media is created.
async function seedSyntheticEpisodeFileMetadata(data, target) {
  const relativePath = "Fictional-metadata-only.mkv",
    path = join(data, "fictional-series", relativePath);
  await assert.rejects(lstat(path), { code: "ENOENT" });
  const file = join(data, "sonarr.db"),
    metadata = await lstat(file);
  assert.ok(
    metadata.isFile() &&
      metadata.nlink === 1 &&
      metadata.uid === process.getuid(),
  );
  using database = new DatabaseSync(file);
  database.exec("BEGIN IMMEDIATE");
  try {
    assert.equal(
      database.prepare("SELECT COUNT(*) AS count FROM EpisodeFiles").get()
        .count,
      0,
    );
    const episode = database
      .prepare(
        "SELECT SeriesId AS seriesId, SeasonNumber AS season, EpisodeNumber AS episode, EpisodeFileId AS fileId FROM Episodes WHERE Id=?",
      )
      .get(target.episodeId);
    assert.deepEqual(
      { ...episode },
      {
        seriesId: target.seriesId,
        season: target.seasonNumber,
        episode: target.episodeNumber,
        fileId: 0,
      },
    );
    const series = database
      .prepare("SELECT Path AS path FROM Series WHERE Id=?")
      .get(target.seriesId);
    assert.equal(series.path, join(data, "fictional-series"));
    const fields = {
      SeriesId: target.seriesId,
      SeasonNumber: target.seasonNumber,
      RelativePath: relativePath,
      Path: path,
      Quality: JSON.stringify({
        quality: 3,
        revision: { version: 1, real: 0 },
      }),
      Size: 1024,
      DateAdded: "2024-01-03T00:00:00Z",
      MediaInfo: JSON.stringify({
        width: 1920,
        height: 1080,
        videoFormat: "hevc",
        audioFormat: "dts",
        audioChannels: 6,
        audioChannelPositions: "5.1",
        audioStreamCount: 2,
        audioLanguages: ["fra", "eng"],
        subtitles: ["fra"],
      }),
      Languages: "[]",
      IndexerFlags: 0,
    };
    const columns = new Set(
      database
        .prepare("PRAGMA table_info(EpisodeFiles)")
        .all()
        .map(({ name }) => name),
    );
    for (const required of [
      "SeriesId",
      "SeasonNumber",
      "RelativePath",
      "Quality",
      "Size",
      "DateAdded",
      "MediaInfo",
    ])
      assert.ok(columns.has(required), "Missing fixture column " + required);
    const names = Object.keys(fields).filter((name) => columns.has(name));
    const inserted = database
      .prepare(
        "INSERT INTO EpisodeFiles (" +
          names.join(", ") +
          ") VALUES (" +
          names.map(() => "?").join(", ") +
          ")",
      )
      .run(...names.map((name) => fields[name]));
    assert.equal(inserted.changes, 1);
    const fileId = Number(inserted.lastInsertRowid);
    assert.ok(Number.isSafeInteger(fileId) && fileId > 0);
    assert.equal(
      database
        .prepare(
          "UPDATE Episodes SET EpisodeFileId=? WHERE Id=? AND EpisodeFileId=0",
        )
        .run(fileId, target.episodeId).changes,
      1,
    );
    database.exec("COMMIT");
    return { path, fileId };
  } finally {
    if (database.isTransaction) database.exec("ROLLBACK");
  }
}

const matrix = JSON.parse(
  await readFile(
    new URL("./arr-compatibility-matrix.json", import.meta.url),
    "utf8",
  ),
);
assert.equal(
  matrix.schemaVersion,
  1,
  "Unsupported compatibility matrix schema",
);
const pinned = {
  sonarr: matrix.adapters.sonarr.applicationVersion,
  radarr: matrix.adapters.radarr.applicationVersion,
};

async function seedNativeReleaseFeed(data, kind, feed) {
  assert.match(feed.origin, /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/u);
  const file = join(data, kind + ".db");
  const metadata = await lstat(file);
  assert.ok(
    metadata.isFile() &&
      metadata.nlink === 1 &&
      metadata.uid === process.getuid(),
  );
  using database = new DatabaseSync(file);
  database.exec("BEGIN IMMEDIATE");
  try {
    assert.equal(
      database.prepare("SELECT COUNT(*) AS count FROM Indexers").get().count,
      0,
    );
    assertNoTransferState(database);
    assert.equal(
      database
        .prepare(
          `INSERT INTO Indexers (Name, Implementation, Settings, ConfigContract,
       EnableRss, EnableAutomaticSearch, EnableInteractiveSearch, Priority, Tags, DownloadClientId)
       VALUES ('ArrPilot local metadata fixture', 'Newznab', ?, 'NewznabSettings', 0, 0, 1, 25, '[]', 0)`,
        )
        .run(
          JSON.stringify({
            baseUrl: feed.origin,
            apiPath: "/api",
            categories: [feed.category],
            animeCategories: [],
          }),
        ).changes,
      1,
    );
    database.exec("COMMIT");
  } finally {
    if (database.isTransaction) database.exec("ROLLBACK");
  }
}

function readReleaseMonitoring(database, kind) {
  const media = kind === "sonarr" ? "Series" : "Movies";
  return {
    items: database
      .prepare(
        `SELECT Id, Monitored, QualityProfileId FROM ${media} ORDER BY Id`,
      )
      .all(),
    ...(kind === "sonarr"
      ? {
          episodes: database
            .prepare("SELECT Id, Monitored FROM Episodes ORDER BY Id")
            .all(),
        }
      : {}),
  };
}
function assertNoTransferState(database) {
  for (const table of ["DownloadClients", "History"])
    assert.equal(
      database.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get().count,
      0,
      "Native release proof created unexpected transfer state",
    );
}

async function seedNativeHistory(data, target, total) {
  const film = target.kind === "film";
  const file = join(data, film ? "radarr.db" : "sonarr.db");
  const metadata = await lstat(file);
  assert.ok(
    metadata.isFile() &&
      metadata.nlink === 1 &&
      metadata.uid === process.getuid(),
  );
  using database = new DatabaseSync(file);
  database.exec("BEGIN IMMEDIATE");
  try {
    assertNativeHistoryOnly(database, total === 3 ? 0 : 3);
    const mediaIds = film
      ? [target.movieId]
      : [target.seriesId, target.episodeId];
    const insert = database.prepare(
      film
        ? "INSERT INTO History (MovieId, SourceTitle, Date, Quality, Data, EventType, DownloadId, Languages) VALUES (?, ?, ?, ?, ?, ?, ?, '[]')"
        : "INSERT INTO History (SeriesId, EpisodeId, SourceTitle, Date, Quality, Data, EventType, DownloadId, Languages) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]')",
    );
    const first = total === 3 ? 0 : 3;
    for (let i = first; i < total; i++)
      assert.equal(
        insert.run(
          ...mediaIds,
          "ArrPilot fictional native history",
          "2024-01-03T00:00:" + String(i).padStart(2, "0") + "Z",
          JSON.stringify({ quality: 7, revision: { version: 1, real: 0 } }),
          i === 0
            ? JSON.stringify({
                Protocol: "1",
                Guid: "arrpilot-fiction-reference",
                Indexer: "Synthetic fixture",
              })
            : "{}",
          [1, 3, 4][i % 3],
          i === 1
            ? "arrpilot-fixture-attempt-b"
            : i < 3
              ? "arrpilot-fixture-attempt-a"
              : null,
        ).changes,
        1,
      );
    database.exec("COMMIT");
  } finally {
    if (database.isTransaction) database.exec("ROLLBACK");
  }
}

function assertNativeHistoryOnly(database, expectedHistory) {
  assert.equal(
    database.prepare("SELECT COUNT(*) AS count FROM Indexers").get().count,
    0,
  );
  assert.equal(
    database.prepare("SELECT COUNT(*) AS count FROM DownloadClients").get()
      .count,
    0,
  );
  assert.equal(
    database.prepare("SELECT COUNT(*) AS count FROM History").get().count,
    expectedHistory,
  );
}

async function checkNativeReleaseRead(kind, catalogue, options, feed) {
  let target;
  if (kind === "sonarr") {
    const [series] = catalogue.series;
    const rows = await createLocalSonarrEpisodeFixture(
      series.id,
      (raw) => projectDemoSonarrEpisodes(series.id, raw),
      options,
    )();
    assert.equal(rows.length, 1);
    target = {
      kind: "episode",
      seriesId: series.id,
      episodeId: rows[0].nativeId,
      seasonNumber: rows[0].season,
      episodeNumber: rows[0].episode,
    };
  } else {
    target = {
      kind: "film",
      movieId: catalogue.movies[0].id,
      tmdbId: 2_000_000_003,
    };
  }
  const read = createLocalArrReleaseFixture(target, {
    ...options,
    timeoutMs: 12000,
  });
  const beforeDenial = feed.stats().searches;
  await assert.rejects(
    createLocalArrReleaseFixture(target, {
      ...options,
      key: "invalid-test-key-not-from-user",
    })(),
    { message: "Local fixture release search unavailable" },
  );
  assert.equal(feed.stats().searches, beforeDenial);
  const result = await read();
  assert.equal(
    result.status,
    "observed",
    "Expected one mapped native metadata row",
  );
  assert.equal(result.omitted, 0);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].scope, target.kind);
  assert.equal(result.rows[0].rank, 1);
  assert.equal(result.rows[0].sizeBytes, 125000000);
  const before = feed.stats();
  assert.ok(before.caps >= 1 && before.searches >= 1);
  assert.equal(before.refused, 0);
  assert.equal(before.downloads, 0);
  feed.change("empty");
  assert.deepEqual(await read(), { status: "empty", rows: [], omitted: 0 });
  assert.ok(
    feed.stats().searches > before.searches,
    "A new search must reach the fixture",
  );
  const beforeOutage = feed.stats();
  feed.change("outage");
  assert.deepEqual(await read(), { status: "empty", rows: [], omitted: 0 });
  assert.ok(
    feed.stats().outages > beforeOutage.outages,
    "The empty result must follow a proven upstream HTTP 503",
  );
  assert.equal(feed.stats().downloads, 0);
  const queue = await createLocalArrQueueFixture(
    kind === "sonarr" ? "Sonarr" : "Radarr",
    (raw) => projectDemoArrQueue(kind, raw),
    options,
  )();
  assert.equal(queue.size, 0);
  process.stdout.write(
    "Pinned " +
      kind +
      " native release read: one mapped fictional result, then empty; no download request or queue entry.\n",
  );
  process.stdout.write(
    "Pinned " +
      kind +
      " native release outage: upstream HTTP 503 returned the same empty result as an empty feed.\n",
  );
}

/** No real download client, credentials or Usenet connection. The native
 * blackhole writes just one tiny artificial NZB descriptor to a fresh temp
 * directory; its separate watch directory remains empty. Only loopback. */
async function configureSyntheticGrabBlackhole(data, port, key) {
  await requireIsolation();
  const folders = {
    nzbFolder: join(data, "fixture-nzb"),
    watchFolder: join(data, "fixture-watch"),
  };
  for (const folder of Object.values(folders))
    await mkdir(folder, { mode: 0o700 });
  const origin = "http://127.0.0.1:" + port + "/compat";
  const json = async (path, method, body, expected) => {
    assert.ok(
      path === "/api/v3/downloadclient/schema" ||
        path === "/api/v3/downloadclient",
    );
    const result = await globalThis.fetch(origin + path, {
      method,
      headers: { "X-Api-Key": key, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: "error",
      signal: globalThis.AbortSignal.timeout(6000),
    });
    assert.ok(
      expected.includes(result.status),
      "Synthetic blackhole setup HTTP " + result.status,
    );
    return result.json();
  };
  const existing = await json("/api/v3/downloadclient", "GET", null, [200]);
  assert.deepEqual(existing, []);
  const schemas = await json(
    "/api/v3/downloadclient/schema",
    "GET",
    null,
    [200],
  );
  const matching = schemas.filter(
    (s) => s.implementation === "UsenetBlackhole" && s.protocol === "usenet",
  );
  assert.equal(matching.length, 1);
  const schema = matching[0];
  const fields = schema.fields.map((field) =>
    Object.hasOwn(folders, field.name)
      ? { ...field, value: folders[field.name] }
      : field,
  );
  for (const name of Object.keys(folders))
    assert.equal(fields.filter((f) => f.name === name).length, 1);
  const client = await json(
    "/api/v3/downloadclient",
    "POST",
    {
      ...schema,
      name: "Synthetic descriptor blackhole",
      enable: true,
      priority: 1,
      removeCompletedDownloads: false,
      removeFailedDownloads: false,
      tags: [],
      fields,
    },
    [200, 201],
  );
  assert.ok(Number.isSafeInteger(client.id) && client.id > 0);
  assert.equal(client.implementation, "UsenetBlackhole");
  return folders;
}

async function assertSyntheticGrabState(
  database,
  kind,
  folders,
  expectedCount = 1,
  group = false,
) {
  assert.ok(group ? [1, 2].includes(expectedCount) : expectedCount === 1);
  assert.equal(
    database.prepare("SELECT COUNT(*) AS count FROM DownloadClients").get()
      .count,
    1,
  );
  // Only a native grabbed event may have been recorded; no import or media file.
  const history = database.prepare("SELECT EventType FROM History").all();
  assert.equal(history.length, expectedCount);
  assert.ok(history.every((row) => row.EventType === 1));
  const fileTable = kind === "sonarr" ? "EpisodeFiles" : "MovieFiles";
  assert.equal(
    database.prepare(`SELECT COUNT(*) AS count FROM "${fileTable}"`).get()
      .count,
    0,
  );
  const descriptors = await readdir(folders.nzbFolder);
  assert.equal(descriptors.length, expectedCount);
  const bytes = [];
  for (const name of descriptors) {
    assert.match(name, /\.nzb$/u);
    const metadata = await lstat(join(folders.nzbFolder, name));
    assert.ok(
      metadata.isFile() && metadata.nlink === 1 && metadata.size <= 1024,
    );
    bytes.push(await readFile(join(folders.nzbFolder, name), "utf8"));
  }
  assert.deepEqual(
    bytes.sort(),
    (group
      ? syntheticGroupGrabNzbs.slice(0, expectedCount)
      : [syntheticGrabNzb]
    ).sort(),
  );
  assert.deepEqual(await readdir(folders.watchFolder), []);
}

async function withVendor(kind, binary, version, run) {
  assert.equal(
    version,
    pinned[kind],
    "Synthetic seed requires a pinned schema",
  );
  await requireIsolation();
  const data = await mkdtemp(join(tmpdir(), "arrpilot-arr-compat-"));
  const key = randomBytes(16).toString("hex");
  let child;
  try {
    const port = await unusedPort();
    await writeFile(
      join(data, "config.xml"),
      `<Config>
      <BindAddress>127.0.0.1</BindAddress>
      <Port>${port}</Port>
      <UrlBase>/compat</UrlBase>
      <EnableSsl>False</EnableSsl>
      <LaunchBrowser>False</LaunchBrowser>
      <AnalyticsEnabled>False</AnalyticsEnabled>
      <AuthenticationMethod>Forms</AuthenticationMethod>
      <AuthenticationRequired>Enabled</AuthenticationRequired>
      <ApiKey>${key}</ApiKey>
    </Config>`,
      { mode: 0o600 },
    );

    async function startChild() {
      child = spawn(resolve(binary), ["-nobrowser", "-data=" + data], {
        cwd: data,
        env: {
          HOME: data,
          TMPDIR: data,
          PATH: "/usr/bin:/bin",
          LANG: "C.UTF-8",
        },
        stdio: "ignore",
      });
      await once(child, "spawn");
    }
    await startChild();
    const origin = "http://127.0.0.1:" + port;
    const probe = createLocalArrStatusFixture(
      kind === "sonarr" ? "Sonarr" : "Radarr",
      { port, key, basePath: "/compat", timeoutMs: 1000 },
    );
    await waitForStatus(child, probe, version);
    const path = kind === "sonarr" ? "series" : "movie";
    const denied = await globalThis.fetch(origin + "/compat/api/v3/" + path, {
      redirect: "manual",
      signal: globalThis.AbortSignal.timeout(1000),
    });
    assert.ok(
      [302, 401, 403].includes(denied.status),
      "Unauthenticated media read must be denied",
    );
    await denied.body?.cancel();
    const createReader =
      kind === "sonarr"
        ? createLocalSonarrSeriesReader
        : createLocalRadarrMoviesReader;
    const read = createReader({
      port,
      key,
      basePath: "/compat",
    });
    assert.deepEqual(
      await read(),
      kind === "sonarr" ? { series: [] } : { movies: [] },
      "Fresh isolated library must be empty",
    );
    async function stopForSeeding() {
      await stopChild(child);
      assert.ok(
        child.exitCode === 0 || child.signalCode === "SIGTERM",
        "Media server must exit normally or on SIGTERM before offline seeding",
      );
    }
    let releaseFeed;
    let releaseGrabFolders;
    let releaseGroupGrabCount;
    let releaseMonitoring;
    let historyRecords;
    await run({
      populateNativeHistory: async (target, total) => {
        assert.equal(releaseFeed, undefined);
        assert.equal(target.kind, kind === "sonarr" ? "episode" : "film");
        assert.ok(total === 3 || (total === 26 && historyRecords === 3));
        await stopForSeeding();
        await seedNativeHistory(data, target, total);
        historyRecords = total;
        await startChild();
        await waitForStatus(child, probe, version);
      },
      read,
      port,
      key,
      stop: () => stopChild(child),
      populate: async (
        feed,
        {
          destination = false,
          batch = false,
          collection = false,
          grabFixture = false,
          groupGrabCount,
        } = {},
      ) => {
        assert.equal(grabFixture, feed?.syntheticGrab === true);
        assert.equal(
          groupGrabCount !== undefined,
          feed?.syntheticGroupGrab === true,
        );
        assert.ok(!grabFixture || (destination && !batch && !collection));
        if (groupGrabCount !== undefined) {
          assert.ok(
            [1, 2].includes(groupGrabCount) &&
              destination &&
              batch &&
              !collection &&
              !grabFixture,
          );
          releaseGroupGrabCount = groupGrabCount;
        }
        await stopForSeeding();
        const expected = await (kind === "sonarr"
          ? seedSyntheticSeries(data, { batch })
          : seedSyntheticMovie(data, { batch }));
        if (collection) {
          assert.equal(kind, "radarr");
          assert.equal(batch, false);
          expected.collection = await seedSyntheticMovieCollection(data);
        }
        if (destination) {
          const folder = join(data, "empty-fictional-root");
          await mkdir(folder, { mode: 0o700 });
          const file = join(data, kind + ".db");
          const info = await lstat(file);
          assert.ok(
            info.isFile() && info.nlink === 1 && info.uid === process.getuid(),
          );
          using database = new DatabaseSync(file);
          assert.equal(
            database.prepare("SELECT COUNT(*) AS count FROM RootFolders").get()
              .count,
            0,
          );
          const inserted = database
            .prepare("INSERT INTO RootFolders (Path) VALUES (?)")
            .run(folder);
          assert.equal(inserted.changes, 1);
          expected.rootFolder = {
            id: Number(inserted.lastInsertRowid),
            path: folder,
          };
        }
        if (feed) {
          await seedNativeReleaseFeed(data, kind, feed);
          releaseFeed = feed;
          using database = new DatabaseSync(join(data, kind + ".db"), {
            readOnly: true,
          });
          releaseMonitoring = readReleaseMonitoring(database, kind);
        }
        await startChild();
        await waitForStatus(child, probe, version);
        if (grabFixture || groupGrabCount !== undefined)
          releaseGrabFolders = await configureSyntheticGrabBlackhole(
            data,
            port,
            key,
          );
        return expected;
      },
      addCurrentFileMetadata: async (target) => {
        assert.ok(
          releaseFeed,
          "Only isolated release fixture can declare file metadata",
        );
        assert.equal(target.kind, kind === "sonarr" ? "episode" : "film");
        await stopForSeeding();
        const { path, fileId } =
          kind === "sonarr"
            ? await seedSyntheticEpisodeFileMetadata(data, target)
            : await seedSyntheticFileMetadata(data, { id: target.movieId });
        await startChild();
        await waitForStatus(child, probe, version);
        await assert.rejects(lstat(path), { code: "ENOENT" });
        if (kind === "sonarr") {
          // Native 4.0.20.3014 emits flat MediaInfoResource fields, not per-track arrays.
          // Exercise the real exact embedded-file GET after the isolated seed, not a mock.
          const observed = await globalThis.fetch(
            "http://127.0.0.1:" +
              port +
              "/compat/api/v3/episode?seriesId=" +
              target.seriesId +
              "&includeEpisodeFile=true",
            {
              headers: { "X-Api-Key": key },
              redirect: "error",
              signal: globalThis.AbortSignal.timeout(6000),
            },
          );
          assert.equal(observed.status, 200);
          const raw = await observed.json();
          const project = projectPrivateSonarrEpisodes(
            target.seriesId,
            raw,
            true,
          );
          assert.ok(project);
          const episode = project.find(
            (r) =>
              r.seasonNumber === target.seasonNumber &&
              r.episodeNumber === target.episodeNumber,
          );
          assert.equal(episode.hasFile, true);
          assert.equal(episode.declaredFile.sizeBytes, 1024);
          assert.equal(episode.declaredFile.resolution, "1920x1080");
          assert.equal(episode.declaredFile.technical.videoCodec, "hevc");
          assert.equal(episode.declaredFile.technical.audioTracks, null);
          assert.deepEqual(episode.declaredFile.technical.subtitleLanguages, [
            "fra",
          ]);
          assert.deepEqual(episode.declaredFile.audioSummary, {
            codec: "dts",
            channels: 5.1,
            streamCount: 2,
            languages: ["fra", "eng"],
          });
          assert.equal(episode.declaredFile.quality.qualityId, 3);
          assert.doesNotMatch(
            JSON.stringify(project),
            /Fictional-metadata-only|fictional-series|episodeFileId/u,
          );
          const now = Date.now(),
            coverage = summarizePrivateSonarrSeasons(project, now);
          const query = privateEpisodePageInput.parse({
            source: "arr-12345678-1234-1234-1234-123456789abc",
            episodeRef: "eps_" + "a".repeat(43),
            includeFileDetails: true,
            fileFilter: {
              videoCodec: "hevc",
              reportedAudioCodec: "dts",
              reportedAudioLanguage: "fra",
              fileQualityId: 3,
              subtitleLanguage: "fra",
            },
          });
          const filter = projectPrivateEpisodePage(
            project,
            query,
            coverage,
            now,
          );
          assert.equal(filter.totalMatches, 1);
          assert.deepEqual(filter.rows[0], episode);
          const sameTrack = projectPrivateEpisodePage(
            project,
            {
              ...query,
              fileFilter: { audioCodec: "dts", audioLanguage: "fra" },
            },
            coverage,
            now,
          );
          assert.equal(sameTrack.totalMatches, 0);
          assert.ok(sameTrack.fileFilterSummary.unknown >= 1);
          process.stdout.write(
            "Verified exact native Sonarr embedded file and flat-audio filter: no invented same-track association or disk check.\n",
          );
        }
        return { fileId, sizeBytes: 1024 };
      },
      addFilmMetadata: async (movie) => {
        assert.equal(kind, "radarr");
        assert.equal(movie.hasFile, false);
        await stopForSeeding();
        const { path } = await seedSyntheticFileMetadata(data, movie);
        await startChild();
        await waitForStatus(child, probe, version);
        await assert.rejects(lstat(path), { code: "ENOENT" });
        return { movies: [{ ...movie, hasFile: true }] };
      },
    });
    if (releaseFeed) {
      await stopForSeeding();
      using database = new DatabaseSync(join(data, kind + ".db"), {
        readOnly: true,
      });
      if (releaseGrabFolders)
        await assertSyntheticGrabState(
          database,
          kind,
          releaseGrabFolders,
          releaseGroupGrabCount ?? 1,
          releaseGroupGrabCount !== undefined,
        );
      else assertNoTransferState(database);
      assert.deepEqual(
        readReleaseMonitoring(database, kind),
        releaseMonitoring,
        "Release proof changed native monitoring, registration or profile selection",
      );
      assert.equal(
        releaseFeed.stats().downloads,
        releaseGrabFolders ? (releaseGroupGrabCount ?? 1) : 0,
      );
    }
    if (historyRecords !== undefined) {
      await stopForSeeding();
      using database = new DatabaseSync(join(data, kind + ".db"), {
        readOnly: true,
      });
      assertNativeHistoryOnly(database, historyRecords);
    }
  } finally {
    try {
      if (child?.pid) await stopChild(child);
    } finally {
      await rm(data, { recursive: true, force: true });
    }
  }
}
/** Real pinned sender, one test message only, no provider creation.
 * Local isolated native config and receiver; no download client or user data. */
async function checkPinnedWebhookAuth(kind, binary, version) {
  await withVendor(kind, binary, version, async ({ port, key }) => {
    const sourceId = "arr-11111111-2222-4333-8444-555555555555",
      activationId = "11111111-2222-4333-8444-555555555555";
    const secret = randomBytes(32).toString("hex"),
      secretSha256 = createHash("sha256").update(secret).digest("hex");
    let received = 0,
      reconciled = 0,
      route;
    const hints = createArrWebhookHints({
      find: (id) => (id === sourceId ? { activationId, secretSha256 } : null),
      readBinding: async () => ({ sourceId, activationId, kind, version }),
      reconcile: async () => {
        reconciled++;
        return null;
      },
      publish: () => {
        throw Error("unexpected publication");
      },
    });
    const receiver = createHttpServer((q, s) => {
      received++;
      void route(q, s);
    });
    receiver.listen(0, "127.0.0.1");
    await once(receiver, "listening");
    const addr = receiver.address();
    assert.ok(addr && typeof addr !== "string");
    route = createLocalArrWebhookRoute(addr.port, hints);
    const origin = "http://127.0.0.1:" + port + "/compat/api/v3/notification";
    const call = (suffix, body) =>
      globalThis.fetch(origin + suffix, {
        method: body ? "POST" : "GET",
        headers: { "X-Api-Key": key, "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: "error",
        signal: globalThis.AbortSignal.timeout(10000),
      });
    try {
      const before = await call("");
      assert.equal(before.status, 200);
      const beforeRows = await before.json();
      const schema = await call("/schema");
      assert.equal(schema.status, 200);
      const provider = (await schema.json()).find(
        (v) => v.implementation === "Webhook",
      );
      assert.ok(provider);
      const config = (token) => ({
        ...provider,
        name: "ArrPilot isolated fixture",
        fields: provider.fields.map((f) =>
          f.name === "url"
            ? {
                ...f,
                value:
                  "http://127.0.0.1:" + addr.port + arrWebhookPrefix + sourceId,
              }
            : f.name === "headers"
              ? {
                  ...f,
                  value: [{ key: "X-ArrPilot-Webhook-Secret", value: token }],
                }
              : f,
        ),
      });
      assert.ok(provider.fields.some((f) => f.name === "headers"));
      const wrong = await call(
        "/test",
        config(randomBytes(32).toString("hex")),
      );
      assert.equal(wrong.status, 400);
      await wrong.body?.cancel();
      const valid = await call("/test", config(secret));
      assert.ok(
        valid.ok,
        "Native webhook test with custom header must succeed, HTTP " +
          valid.status,
      );
      await valid.body?.cancel();
      assert.equal(received, 2);
      assert.equal(reconciled, 0);
      const after = await call("");
      assert.equal(after.status, 200);
      assert.deepEqual(await after.json(), beforeRows);
      process.stdout.write(
        "Pinned " +
          kind +
          " native webhook Test proves custom header authentication, wrong secret refused, no persisted provider or reconciliation.\n",
      );
    } finally {
      receiver.close();
      receiver.closeAllConnections();
      await hints.close();
    }
  });
}
async function checkPinnedHistory(kind, binary, version) {
  await withVendor(
    kind,
    binary,
    version,
    async ({ port, key, populate, populateNativeHistory }) => {
      const options = { port, key, basePath: "/compat" };
      const catalogue = await populate(undefined, { batch: kind === "sonarr" });
      let target, foreign, cycleTarget;
      if (kind === "sonarr") {
        const [series] = catalogue.series;
        const rows = await createLocalSonarrEpisodeFixture(
          series.id,
          (raw) => projectDemoSonarrEpisodes(series.id, raw),
          options,
        )();
        assert.equal(rows.length, 2);
        target = {
          kind: "episode",
          seriesId: series.id,
          episodeId: rows[0].nativeId,
        };
        cycleTarget = {
          ...target,
          seasonNumber: rows[0].season,
          episodeNumber: rows[0].episode,
        };
        foreign = { ...target, episodeId: rows[1].nativeId };
        assert.notEqual(foreign.episodeId, target.episodeId);
      } else {
        target = { kind: "film", movieId: catalogue.movies[0].id };
        cycleTarget = { ...target, tmdbId: 2000000003 };
        foreign = { ...target, movieId: target.movieId + 1_000_000 };
      }
      // Direct native profile metadata uses the exact same projection as the
      // private TLS read; no local ranking, no profile edits.
      const nativeKindForQuality = kind === "sonarr" ? "Sonarr" : "Radarr";
      const qualityResponse = await globalThis.fetch(
        "http://127.0.0.1:" + port + "/compat/api/v3/qualityprofile",
        {
          headers: { "X-Api-Key": key },
          redirect: "error",
          signal: globalThis.AbortSignal.timeout(6000),
        },
      );
      assert.equal(qualityResponse.status, 200);
      const nativeProfiles = await qualityResponse.json();
      const profileInput = {
        source: "arr-12345678-1234-1234-1234-123456789abc",
      };
      const profileList = projectPrivateQualityProfiles(
        nativeKindForQuality,
        profileInput,
        nativeProfiles,
      );
      assert.equal(profileList.state, "observed");
      assert.ok(profileList.profiles.length > 0);
      const selectedProfile = profileList.profiles[0].id;
      const profileDetail = projectPrivateQualityProfiles(
        nativeKindForQuality,
        { ...profileInput, profileId: selectedProfile },
        nativeProfiles,
      );
      assert.equal(profileDetail.state, "observed");
      assert.equal(
        profileDetail.selected.state,
        "observed",
        kind +
          " selected native profile detail shape " +
          JSON.stringify(
            nativeProfiles
              .filter((p) => p.id === selectedProfile)
              .map((p) => ({
                id: p.id,
                cutoff: p.cutoff,
                items: p.items?.map((i) => ({
                  id: i.id,
                  quality: i.quality?.id,
                  allowed: i.allowed,
                  children: i.items?.map((j) => ({
                    id: j.id,
                    quality: j.quality?.id,
                    allowed: j.allowed,
                  })),
                })),
              })),
          ),
      );
      assert.equal(profileDetail.selected.profile.id, selectedProfile);
      assert.ok(profileDetail.selected.profile.orderedItems.length > 0);
      assert.equal(profileDetail.compliance, "not-evaluated");
      // Verify the exact pinned wanted API independently from the TLS relay.
      // No media file, client, feed or write exists in this isolated catalogue.
      for (const [mode, monitored, total] of [
        ["missing", true, kind === "sonarr" ? 2 : 1],
        ["missing", false, 0],
        ["cutoff", true, 0],
      ]) {
        const input = {
          source: "arr-12345678-1234-1234-1234-123456789abc",
          mode,
          monitored,
          page: 1,
        };
        const url =
          "http://127.0.0.1:" +
          port +
          "/compat/api/v3/wanted/" +
          mode +
          "?page=1&pageSize=25&monitored=" +
          monitored +
          (kind === "sonarr" ? "&includeSeries=true" : "");
        const response = await globalThis.fetch(url, {
          headers: { "X-Api-Key": key },
          redirect: "error",
          signal: globalThis.AbortSignal.timeout(6000),
        });
        assert.equal(
          response.status,
          200,
          kind + " native wanted " + mode + " monitored=" + monitored,
        );
        const raw = await response.json();
        const result = projectPrivateWanted(
          kind === "sonarr" ? "Sonarr" : "Radarr",
          input,
          raw,
        );
        assert.equal(
          result.state,
          "observed",
          kind +
            " native wanted " +
            mode +
            " shape " +
            JSON.stringify({
              page: raw.page,
              pageSize: raw.pageSize,
              totalRecords: raw.totalRecords,
              rows: Array.isArray(raw.records)
                ? raw.records.map((r) => ({
                    id: r.id,
                    seriesId: r.seriesId,
                    monitored: r.monitored,
                    hasFile: r.hasFile,
                    episodeFileId: r.episodeFileId,
                    movieFileId: r.movieFileId,
                    titleType: typeof r.title,
                    series: r.series
                      ? {
                          id: r.series.id,
                          monitored: r.series.monitored,
                          titleType: typeof r.series.title,
                        }
                      : null,
                  }))
                : null,
            }),
        );
        assert.equal(result.totalRecords, total);
        assert.equal(result.actionability, "not-established");
      }
      const limits = {
        receiptCorrelation: "not-established",
        fileEvidence: "not-checked",
      };
      const empty = { status: "empty", evidence: [], ...limits };
      const history = createLocalArrNativeHistoryFixture(target, options);
      assert.deepEqual(await history(), empty);
      await populateNativeHistory(target, 3);
      const snapshotKind = kind === "sonarr" ? "Sonarr" : "Radarr";
      const snapshotRead = async (path) => {
        const response = await globalThis.fetch(
          "http://127.0.0.1:" + port + "/compat" + path,
          {
            headers: { "X-Api-Key": key },
            redirect: "error",
            signal: globalThis.AbortSignal.timeout(6000),
          },
        );
        assert.equal(response.status, 200);
        return response.json();
      };
      const historySnapshotPath =
        "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&" +
        (kind === "sonarr"
          ? "includeSeries=true&includeEpisode=true"
          : "includeMovie=true");
      const queueSnapshot = projectDownloadQueue(
        kind,
        projectPrivateQueue(
          snapshotKind,
          1,
          await snapshotRead("/api/v3/queue?page=1&pageSize=25"),
        ),
      );
      assert.deepEqual(queueSnapshot, {
        total: 0,
        rows: 0,
        waiting: 0,
        downloading: 0,
        paused: 0,
        importing: 0,
        blocked: 0,
        failed: 0,
        other: 0,
        sizeKnown: 0,
        sizeBytes: null,
        remainingKnown: 0,
        remainingBytes: null,
      });
      const historySnapshot = () =>
        snapshotRead(historySnapshotPath).then((raw) =>
          projectDownloadHistory(
            kind,
            projectPrivateHistory(snapshotKind, 1, raw),
          ),
        );
      assert.deepEqual(await historySnapshot(), {
        total: 3,
        rows: 3,
        grabs: 1,
        imports: 1,
        failures: 1,
        other: 0,
        dated: 3,
      });

      assert.deepEqual(await history(), {
        status: "observed",
        evidence: ["grab-recorded", "import-recorded", "failure-recorded"],
        ...limits,
      });
      assert.deepEqual(
        await createLocalArrNativeHistoryFixture(foreign, options)(),
        empty,
      );
      await assert.rejects(
        createLocalArrNativeHistoryFixture(target, {
          ...options,
          key: "invalid-test-key-not-from-user",
        })(),
        { message: "Local native history unavailable" },
      );
      const proof = (downloadId, source = kind) =>
        createLocalArrRequestHistoryProof(
          { source, target, downloadId },
          kind,
          options,
        )();
      assert.deepEqual(await proof("arrpilot-fixture-attempt-a"), {
        status: "correlated",
        grabRecorded: true,
        importRecorded: false,
        failureRecorded: true,
        fileEvidence: "not-checked",
      });
      assert.deepEqual(await proof("arrpilot-fixture-attempt-b"), {
        status: "correlated",
        grabRecorded: false,
        importRecorded: true,
        failureRecorded: false,
        fileEvidence: "not-checked",
      });
      assert.equal(
        (await proof("arrpilot-fixture-unseen")).status,
        "not-observed",
      );
      assert.equal(
        (await proof("arrpilot-fixture-attempt-a", "other-source")).status,
        "unverified",
      );
      // Pinned read-only native fixture of a reported grab with a native ID.
      // Unlike the actual blackhole grab, this deliberately seeded history
      // contains an exact reference and transfer ID.
      const nativeKindForCycle = kind === "sonarr" ? "Sonarr" : "Radarr";
      const cycleBase =
        `http://127.0.0.1:${port}/compat/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&` +
        (kind === "sonarr"
          ? `includeSeries=true&includeEpisode=true&seriesIds=${target.seriesId}&episodeId=${target.episodeId}`
          : `includeMovie=true&movieIds=${target.movieId}`);
      const cycleRead = async (suffix = "") => {
        const response = await globalThis.fetch(cycleBase + suffix, {
          headers: { "X-Api-Key": key },
          redirect: "error",
          signal: globalThis.AbortSignal.timeout(6000),
        });
        assert.equal(response.status, 200);
        return response.json();
      };
      const fingerprints = createReleaseEvidenceFingerprints(
        Buffer.alloc(32, 7),
      );
      const context = {
        actor: "fixture",
        source: "arr-11111111-2222-4333-8444-555555555555",
        activationId: "22222222-3333-4444-8555-666666666666",
        operationId: "33333333-4444-4555-8666-777777777777",
        target: cycleTarget,
      };
      const stored = fingerprints.fingerprint(context, {
        guid: "arrpilot-fiction-reference",
        indexer: "Synthetic fixture",
        protocol: "usenet",
      });
      assert.ok(stored);
      const rawCycle = await cycleRead();
      const observedCycle = projectPrivateHistory(
        nativeKindForCycle,
        1,
        rawCycle,
        new Date(),
        kind === "sonarr" ? target.seriesId : target.movieId,
      );
      const evidenceOptions = {
        fingerprints,
        stored,
        context,
        windowStart: "2024-01-03T00:00:00Z",
      };
      let transfer;
      const evidence = projectReleaseEvidenceObservation({
        ...evidenceOptions,
        history: observedCycle,
        raw: rawCycle,
        onUniqueTransfer: (value) => {
          transfer = value;
        },
      });
      assert.equal(evidence.referenceMatches, 1);
      assert.ok(transfer);
      const rawRelated = await cycleRead(
        "&downloadId=" + encodeURIComponent(transfer.identity.downloadId),
      );
      const relatedCycle = projectRelatedTransferHistory(
        nativeKindForCycle,
        1,
        { page: 1, eventId: transfer.eventId },
        transfer.identity,
        rawRelated,
      );
      let repeated;
      projectReleaseEvidenceObservation({
        ...evidenceOptions,
        history: relatedCycle,
        raw: rawRelated,
        onUniqueTransfer: (value) => {
          repeated = value;
        },
      });
      const cycle = projectReleaseLifecycleHistory(
        transfer,
        repeated ?? null,
        relatedCycle,
      );
      assert.equal(cycle.state, "observed");
      assert.equal(cycle.grabs, 1);
      assert.equal(cycle.failures, 1);
      assert.equal(cycle.imports, 0);
      assert.equal(
        JSON.stringify(cycle).includes(transfer.identity.downloadId),
        false,
      );
      process.stdout.write(
        "Pinned " +
          kind +
          " seeded lifecycle: exact fingerprint, related transfer failure, unrelated import excluded; no receipt or disk proof.\n",
      );
      await populateNativeHistory(target, 26);
      if (kind === "sonarr") {
        const historyBase =
          "http://127.0.0.1:" +
          port +
          "/compat/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeSeries=true&includeEpisode=true&seriesIds=" +
          target.seriesId;
        const query = async (suffix) => {
          const response = await globalThis.fetch(historyBase + suffix, {
            headers: { "X-Api-Key": key },
            redirect: "error",
            signal: globalThis.AbortSignal.timeout(6000),
          });
          assert.equal(response.status, 200);
          return response.json();
        };
        const seriesHistory = await query("");
        const firstEpisode = await query("&episodeId=" + target.episodeId);
        const secondEpisode = await query("&episodeId=" + foreign.episodeId);
        assert.equal(seriesHistory.totalRecords, 26);
        assert.equal(firstEpisode.totalRecords, 26);
        assert.ok(
          firstEpisode.records.every(
            (row) =>
              row.seriesId === target.seriesId &&
              row.episodeId === target.episodeId,
          ),
        );
        assert.equal(secondEpisode.totalRecords, 0);
        assert.deepEqual(secondEpisode.records, []);
        process.stdout.write(
          "Pinned Sonarr episode history filter runs before pagination: 26 events for one valid episode, zero for its neighbour. No native action.\n",
        );
      }
      const partialSnapshot = await historySnapshot();
      assert.equal(partialSnapshot.total, 26);
      assert.equal(partialSnapshot.rows, 25);
      assert.equal(
        partialSnapshot.grabs +
          partialSnapshot.imports +
          partialSnapshot.failures +
          partialSnapshot.other,
        25,
      );
      assert.doesNotMatch(
        JSON.stringify(partialSnapshot),
        /arrpilot-fixture-attempt|ArrPilot fictional native history/u,
      );
      process.stdout.write(
        "Pinned " +
          kind +
          " native sampled queue empty, history 3/3 complete and 25/26 partial, aggregate counts only, no native write.\n",
      );

      assert.deepEqual(await history(), {
        status: "unverified",
        evidence: [],
        ...limits,
      });
      assert.equal(
        (await proof("arrpilot-fixture-attempt-a")).status,
        "unverified",
      );
      // Real native paged endpoint: one anchor fell onto page 2 after seeding
      // 26 events; transfer ID filter and exact media/episode scope run before
      // pagination and recover both fictional events, not the unrelated import.
      const nativeKind = kind === "sonarr" ? "Sonarr" : "Radarr";
      const base = `http://127.0.0.1:${port}/compat/api/v3/history?`;
      const include =
        kind === "sonarr"
          ? "includeSeries=true&includeEpisode=true"
          : "includeMovie=true";
      const get = async (page, extra = "") => {
        const response = await globalThis.fetch(
          base +
            `page=${page}&pageSize=25&sortKey=date&sortDirection=descending&` +
            include +
            extra,
          {
            headers: { "X-Api-Key": key },
            signal: globalThis.AbortSignal.timeout(6000),
            redirect: "error",
          },
        );
        assert.equal(response.status, 200);
        return response.json();
      };
      const last = await get(2);
      assert.equal(last.totalRecords, 26);
      assert.equal(last.records.length, 1);
      const anchor = { page: 2, eventId: last.records[0].id };
      const identity = resolveHistoryTransferAnchor(nativeKind, anchor, last);
      assert.equal(identity.downloadId, "arrpilot-fixture-attempt-a");
      const mediaScope =
        kind === "sonarr"
          ? `&seriesIds=${target.seriesId}&episodeId=${target.episodeId}`
          : `&movieIds=${target.movieId}`;
      const scoped = await get(
        1,
        mediaScope + "&downloadId=" + encodeURIComponent(identity.downloadId),
      );
      assert.equal(scoped.totalRecords, 2);
      const related = projectRelatedTransferHistory(
        nativeKind,
        1,
        anchor,
        identity,
        scoped,
      );
      assert.equal(related.state, "observed");
      assert.deepEqual(
        related.rows.map((row) => row.event),
        ["failure-recorded", "grab-recorded"],
      );
      assert.equal(
        related.relatedHistory.identity,
        "same-source-native-transfer-and-media",
      );
      assert.doesNotMatch(JSON.stringify(related), /arrpilot-fixture-attempt/u);
      const queue = await createLocalArrQueueFixture(
        kind === "sonarr" ? "Sonarr" : "Radarr",
        (raw) => projectDemoArrQueue(kind, raw),
        options,
      )();
      assert.equal(queue.size, 0);
    },
  );
  process.stdout.write(
    "Pinned " +
      kind +
      " native history: only exact synthetic request IDs correlate; an import never proves a file.\n",
  );
}

// Vendor lookup is not the release/indexer search. Both vendors query an
// upstream metadata provider for ordinary title terms. Keep this proof
// deterministic and offline: probe rejection and invalid identifiers on
// each binary, plus Sonarr's local-existing TVDB shortcut on the seeded row.
async function checkNativeTitleLookup(kind, catalogue, { port, key }) {
  await requireIsolation();
  const provider = kind === "sonarr" ? "tvdb" : "tmdb";
  const path = kind === "sonarr" ? "series" : "movie";
  const open = async (term, apiKey) => {
    const url = new URL(
      "/compat/api/v3/" + path + "/lookup",
      "http://127.0.0.1:" + port,
    );
    url.searchParams.set("term", term);
    return globalThis.fetch(url, {
      method: "GET",
      headers: apiKey ? { "X-Api-Key": apiKey } : {},
      redirect: "manual",
      signal: globalThis.AbortSignal.timeout(3000),
    });
  };
  const invalid = provider + ":invalid identifier";
  for (const apiKey of [null, "invalid-fixture-key"]) {
    const rejected = await open(invalid, apiKey);
    await rejected.body?.cancel();
    assert.ok(
      [302, 401, 403].includes(rejected.status),
      "Lookup must reject missing or wrong credentials",
    );
  }
  const empty = await open(invalid, key);
  assert.equal(empty.status, 200);
  assert.match(
    empty.headers.get("content-type") ?? "",
    /^application\/json(?:;|$)/u,
  );
  assert.deepEqual(await empty.json(), []);
  process.stdout.write(
    "Pinned " +
      kind +
      " native title lookup rejected bad credentials and returned an empty JSON array for an invalid explicit identifier.\n",
  );
  if (kind !== "sonarr") return;

  // This ID is seeded solely in the disposable SQLite fixture. The pinned
  // SkyHook implementation finds a matching local series before network I/O.
  const title = "tvdb:2000000001";
  const lookup = createDisposableArrLookupContract(async (request) => {
    assert.equal(request.method, "GET");
    assert.equal(request.path, "/api/v3/series/lookup");
    assert.equal(request.source, "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1");
    assert.equal(request.query, "term=tvdb%3A2000000001");
    const found = await open(title, key);
    assert.equal(found.status, 200);
    return {
      status: found.status,
      contentType: found.headers.get("content-type"),
      body: new Uint8Array(await found.arrayBuffer()),
    };
  });
  const result = await lookup(
    { kind, title, source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1" },
    new globalThis.AbortController().signal,
  );
  const projected = projectFixtureTitleCandidates({ kind, title }, result);
  assert.equal(projected?.state, "observed");
  assert.equal(projected.candidates.length, 1);
  assert.equal(projected.candidates[0].service, "tvdb");
  assert.equal(projected.candidates[0].id, 2000000001);
  assert.equal(projected.candidates[0].title, catalogue.series[0].title);
  // The actual active metadata projection, not only the old disposable reader.
  const sonarrProjected = projectPrivateSonarrLookup(
    {
      source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
      query: { mode: "tvdb", id: 2_000_000_001 },
    },
    new globalThis.TextEncoder().encode(JSON.stringify(result)),
  );
  assert.equal(sonarrProjected?.state, "observed");
  assert.equal(sonarrProjected.candidates.length, 1);
  assert.equal(sonarrProjected.candidates[0].tvdbId, 2_000_000_001);
  assert.equal(sonarrProjected.candidates[0].title, catalogue.series[0].title);
  assert.equal(sonarrProjected.candidates[0].registration, "not-checked");

  process.stdout.write(
    "Pinned Sonarr native title lookup projected one existing fictional series by exact TVDB ID without a metadata provider.\n",
  );
}

// Positive-only reconciliation must use the exact native filter, not an
// unfiltered catalogue or an upstream metadata lookup. This exercises a
// preseeded synthetic local movie without issuing a native write.
async function checkNativeExactRadarrRegistration(
  kind,
  catalogue,
  { port, key },
) {
  if (kind !== "radarr") return;
  await requireIsolation();
  const tmdbId = 2_000_000_003;
  const read = async (id) => {
    const url = new URL("/compat/api/v3/movie", "http://127.0.0.1:" + port);
    url.searchParams.set("tmdbId", String(id));
    const reply = await globalThis.fetch(url, {
      method: "GET",
      headers: { "X-Api-Key": key },
      redirect: "manual",
      signal: globalThis.AbortSignal.timeout(3000),
    });
    assert.equal(reply.status, 200);
    assert.match(
      reply.headers.get("content-type") ?? "",
      /^application\/json(?:;|$)/u,
    );
    return readExactRadarrRegistration(
      id,
      new Uint8Array(await reply.arrayBuffer()),
    );
  };
  const expected = catalogue.movies[0],
    registered = await read(tmdbId);
  assert.equal(registered?.state, "existing");
  assert.equal(registered.movie.nativeId, expected.id);
  assert.equal(registered.movie.tmdbId, tmdbId);
  assert.equal(registered.movie.title, expected.title);
  assert.deepEqual(await read(2_000_000_099), { state: "not-observed" });
  process.stdout.write(
    "Pinned Radarr exact TMDB registration filter qualified against seeded fiction; no metadata lookup or write.\n",
  );
}

async function checkNativeExactSonarrRegistration(
  kind,
  catalogue,
  { port, key },
) {
  if (kind !== "sonarr") return;
  await requireIsolation();
  const tvdbId = 2_000_000_001;
  const read = async (id) => {
    const url = new URL("/compat/api/v3/series", "http://127.0.0.1:" + port);
    url.searchParams.set("tvdbId", String(id));
    const reply = await globalThis.fetch(url, {
      method: "GET",
      headers: { "X-Api-Key": key },
      redirect: "manual",
      signal: globalThis.AbortSignal.timeout(3000),
    });
    assert.equal(reply.status, 200);
    assert.match(
      reply.headers.get("content-type") ?? "",
      /^application\/json(?:;|$)/u,
    );
    return readExactSonarrRegistration(
      id,
      new Uint8Array(await reply.arrayBuffer()),
    );
  };
  const existing = await read(tvdbId);
  assert.equal(existing?.state, "existing");
  assert.equal(existing.series.nativeId, catalogue.series[0].id);
  assert.equal(existing.series.tvdbId, tvdbId);
  assert.deepEqual(await read(2_000_000_099), { state: "not-observed" });
  process.stdout.write(
    "Pinned Sonarr exact TVDB registration filter qualified against seeded fiction; no metadata lookup or write.\n",
  );
}

// Use the pinned binaries' ordinary catalogue GETs, not their remote
// lookup APIs: this search identifies existing copies only.
async function checkNativeCatalogueIdentity(kind, catalogue, options) {
  const sonarr = kind === "sonarr";
  const provider = sonarr ? "tvdb" : "tmdb";
  const id = sonarr ? 2_000_000_001 : 2_000_000_003;
  const expected = sonarr ? catalogue.series[0] : catalogue.movies[0];
  const input = {
    source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
    kind,
    title: provider + ":" + id,
    year: expected.year,
  };
  const read = createLocalArrReadFixture(
    sonarr ? "Sonarr" : "Radarr",
    (raw) => projectPrivateCatalogueRows(kind, raw),
    options,
  );
  let observations = 0;
  const selection = createPrivateCatalogueSelection(
    async (actor, source, requested, permit) => {
      assert.equal(actor, "isolated-catalogue-identity");
      assert.equal(source, input.source);
      assert.equal(requested, kind);
      observations++;
      return {
        state: "available",
        value: { rows: await read(permit.signal), references: null },
      };
    },
  );
  const permission = {
    signal: globalThis.AbortSignal.timeout(6000),
    stillSignedIn: async () => true,
  };
  const run = (query) =>
    selection.search("isolated-catalogue-identity", query, permission);
  assert.equal(
    await run({ ...input, title: (sonarr ? "tmdb:" : "tvdb:") + id }),
    null,
  );
  assert.equal(observations, 0);
  const observed = await run(input);
  assert.equal(observed.state, "observed");
  assert.deepEqual(
    observed.rows.map(({ title, nativeId, canonicalId, provider }) => ({
      title,
      nativeId,
      canonicalId,
      provider,
    })),
    [
      {
        title: expected.title,
        nativeId: expected.id,
        canonicalId: id,
        provider,
      },
    ],
  );
  assert.equal(observations, 1);
  process.stdout.write(
    "Pinned " +
      kind +
      " resolved the exact identity in its existing catalogue without external lookup.\n",
  );
}

/** Qualify only the exact pinned native minimal POST and its response,
 * with a synthetic descriptor blackhole, never a download server or media.
 * The actual application workflow remains dormant and separately tested. */
async function checkPinnedSyntheticGrab(kind, binary, version) {
  await requireIsolation();
  await using feed = await startNativeReleaseFeedFixture(kind, {
    detailed: true,
    syntheticGrab: true,
  });
  await withVendor(kind, binary, version, async ({ populate, port, key }) => {
    const catalogue = await populate(feed, {
      destination: true,
      grabFixture: true,
    });
    const origin = "http://127.0.0.1:" + port + "/compat";
    const json = async (path, method = "GET", body, expectedStatus = 200) => {
      assert.match(
        path,
        /^\/api\/v3\/(?:episode\?seriesId=[1-9]\d*|release(?:\?(?:movieId|episodeId)=[1-9]\d*)?|history\?page=1&pageSize=25&sortKey=date&sortDirection=descending&(?:includeMovie=true&movieIds=[1-9]\d*|includeSeries=true&includeEpisode=true&seriesIds=[1-9]\d*))$/u,
      );
      const response = await globalThis.fetch(origin + path, {
        method,
        headers: { "X-Api-Key": key, "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: "error",
        signal: globalThis.AbortSignal.timeout(12000),
      });
      assert.equal(
        response.status,
        expectedStatus,
        "Synthetic native grab HTTP " + response.status,
      );
      return response.json();
    };
    let path, historyPath, target;
    if (kind === "sonarr") {
      const episodes = await json(
        "/api/v3/episode?seriesId=" + catalogue.series[0].id,
      );
      assert.equal(episodes.length, 1);
      assert.equal(episodes[0].hasFile, false);
      path = "/api/v3/release?episodeId=" + episodes[0].id;
      target = {
        kind: "episode",
        episodeId: episodes[0].id,
        seriesId: catalogue.series[0].id,
        seasonNumber: episodes[0].seasonNumber,
        episodeNumber: episodes[0].episodeNumber,
      };
      historyPath =
        "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeSeries=true&includeEpisode=true&seriesIds=" +
        catalogue.series[0].id;
    } else {
      assert.equal(catalogue.movies.length, 1);
      assert.equal(catalogue.movies[0].hasFile, false);
      path = "/api/v3/release?movieId=" + catalogue.movies[0].id;
      target = {
        kind: "film",
        movieId: catalogue.movies[0].id,
        tmdbId: 2000000003,
      };
      historyPath =
        "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeMovie=true&movieIds=" +
        catalogue.movies[0].id;
    }
    assert.equal((await json(historyPath)).totalRecords, 0);
    const rows = await json(path);
    const matches = rows.filter(
      (r) =>
        r.title ===
          (kind === "sonarr"
            ? "Le.Phare.en.carton.S01E01.1080p.WEB-DL.H264-FIXTURE"
            : "L.Ile.en.papier.2024.1080p.WEB-DL.H264-FIXTURE") &&
        r.approved === true &&
        r.rejected === false &&
        r.downloadAllowed === true,
    );
    assert.equal(
      matches.length,
      1,
      "Expected exactly one approved fictional release",
    );
    const native = { guid: matches[0].guid, indexerId: matches[0].indexerId };
    assert.deepEqual(await projectReleaseGrabAcceptance(native, native), {
      status: "accepted",
    });
    assert.equal(feed.stats().downloads, 0);
    // The pinned cache requires both opaque fields. A deliberately different
    // fixture GUID or indexer must be rejected before any descriptor request.
    await json(
      "/api/v3/release",
      "POST",
      { ...native, guid: "arrpilot-nonexistent-fixture-reference" },
      404,
    );
    await json(
      "/api/v3/release",
      "POST",
      { ...native, indexerId: native.indexerId + 1000000 },
      404,
    );
    assert.equal(feed.stats().downloads, 0);
    assert.equal((await json(historyPath)).totalRecords, 0);
    const windowStart = new Date(Date.now() - 120000).toISOString();
    const acknowledgment = await json("/api/v3/release", "POST", native);
    assert.deepEqual(projectReleaseGrabAcceptance(native, acknowledgment), {
      status: "accepted",
    });
    assert.equal(feed.stats().downloads, 1);
    let history;
    for (let attempt = 0; attempt < 20; attempt++) {
      history = await json(historyPath);
      if (history.totalRecords > 0) break;
      await delay(250);
    }
    assert.equal(history.totalRecords, 1);
    assert.equal(history.records[0].eventType, "grabbed");
    const fingerprints = createReleaseEvidenceFingerprints(Buffer.alloc(32, 7));
    const context = {
      actor: "fixture",
      source: "arr-11111111-2222-4333-8444-555555555555",
      activationId: "22222222-3333-4444-8555-666666666666",
      operationId: "33333333-4444-4555-8666-777777777777",
      target,
    };
    const candidate = matches[0];
    const stored = fingerprints.fingerprint(context, {
      guid: candidate.guid,
      indexer: candidate.indexer,
      protocol: candidate.protocol,
      ...(candidate.protocol === "torrent" &&
      typeof candidate.infoHash === "string"
        ? { infoHash: candidate.infoHash }
        : {}),
    });
    assert.ok(stored);
    const observed = projectPrivateHistory(
      kind === "sonarr" ? "Sonarr" : "Radarr",
      1,
      history,
      new Date(),
      kind === "sonarr" ? target.seriesId : target.movieId,
    );
    let transfer;
    const evidence = projectReleaseEvidenceObservation({
      fingerprints,
      stored,
      context,
      history: observed,
      raw: history,
      windowStart,
      onUniqueTransfer: (value) => {
        transfer = value;
      },
    });
    assert.equal(evidence.state, "observed");
    assert.equal(evidence.referenceMatches, 1);
    assert.equal(evidence.basis, "reported-result-not-receipt-correlation");
    process.stdout.write(
      "Pinned " +
        kind +
        " synthetic grab history matched the scoped keyed reported reference, not receipt causality, no raw identity projected.\n",
    );

    assert.equal(history.records[0].downloadId, undefined);
    assert.equal(transfer, undefined);
    process.stdout.write(
      "Pinned " +
        kind +
        " actual synthetic blackhole grab: no native transfer ID; lifecycle unverified.\n",
    );

    // Blackhole descriptor and exact history are asserted by withVendor
    // after stop; no repeat POST here, only one deliberate fixture operation.
  });
  process.stdout.write(
    "Pinned " +
      kind +
      " native synthetic release grab: exact GUID/indexer echo, one artificial NZB descriptor, one grabbed event, no media import, monitoring unchanged.\n",
  );
}

/** No submission. Demonstrate whether a misbehaving indexer can return the
 * same native cache identity for two distinct synthetic media in that Arr.
 * A matching pair cannot establish a globally unique media binding. */
async function checkNativeCacheIdentityCollision(kind, binary, version) {
  await requireIsolation();
  await using feed = await startNativeReleaseFeedFixture(kind, {
    detailed: true,
    batch: true,
    cacheCollision: true,
  });
  await withVendor(kind, binary, version, async ({ populate, port, key }) => {
    const catalogue = await populate(feed, { batch: true });
    const json = async (path) => {
      assert.match(
        path,
        /^\/api\/v3\/(?:episode\?seriesId=[1-9]\d*|release\?(?:movieId|episodeId)=[1-9]\d*)$/u,
      );
      const r = await globalThis.fetch(
        "http://127.0.0.1:" + port + "/compat" + path,
        {
          headers: { "X-Api-Key": key },
          redirect: "error",
          signal: globalThis.AbortSignal.timeout(12000),
        },
      );
      assert.equal(r.status, 200);
      return r.json();
    };
    const targets =
      kind === "sonarr"
        ? (await json("/api/v3/episode?seriesId=" + catalogue.series[0].id))
            .sort((a, b) => a.episodeNumber - b.episodeNumber)
            .map((x) => ({
              kind: "episode",
              episodeId: x.id,
              seriesId: x.seriesId,
              seasonNumber: x.seasonNumber,
              episodeNumber: x.episodeNumber,
            }))
        : catalogue.movies.map((x, i) => ({
            kind: "film",
            movieId: x.id,
            tmdbId: i === 0 ? 2000000003 : 2000000005,
          }));
    const pathFor = (target) =>
      "/api/v3/release?" +
      (target.kind === "episode"
        ? "episodeId=" + target.episodeId
        : "movieId=" + target.movieId);
    assert.equal(targets.length, 2);
    assert.notDeepEqual(targets[0], targets[1]);
    const registry = createNativeReleaseCollisionRegistry(),
      web = createPrivateReleasePages(undefined, registry),
      mcp = createPrivateReleasePages(undefined, registry),
      source = "arr-11111111-2222-4333-8444-555555555555";
    const candidates = [];
    let confirm;
    for (const [index, target] of targets.entries()) {
      const result = await json(pathFor(target));
      const rows = result.filter(
        (r) =>
          r.approved === true &&
          r.rejected === false &&
          r.downloadAllowed === true &&
          r.title.includes("1080p"),
      );
      assert.equal(rows.length, 1);
      const { guid, indexerId, title } = rows[0];
      assert.ok(typeof guid === "string" && guid.length > 0);
      assert.ok(Number.isSafeInteger(indexerId) && indexerId > 0);
      candidates.push({ guid, indexerId, title });
      const query = privateReleaseSearchInput.parse({ source, target });
      const projected = projectPrivateReleaseObservation(target, result);
      assert.ok(projected);
      if (index === 0) {
        const page = web.save(
          query,
          "fixture-owner",
          "web",
          "same-revision",
          target,
          projected,
        );
        assert.equal(page.status, "observed");
        const prepare = privateReleaseSearchInput.parse({
          ...query,
          sessionId: page.sessionId,
          prepareRank: result.indexOf(rows[0]) + 1,
        });
        const prior = web.readPreparation(
          prepare,
          "fixture-owner",
          "web",
          "same-revision",
        );
        assert.equal(prior?.status, "ready");
        const fresh = projectPrivateReleaseObservation(
          target,
          await json(pathFor(target)),
        );
        assert.ok(fresh);
        const reviewed = web.completePreparation(
          prepare,
          "fixture-owner",
          "web",
          "same-revision",
          prior.candidate,
          fresh,
        );
        assert.equal(reviewed.preparation?.status, "revalidated");
        confirm = privateReleaseSearchInput.parse({
          ...query,
          sessionId: page.sessionId,
          confirmPreparationRef: reviewed.preparation.preparationRef,
        });
        assert.equal(
          web.permitsGrabSelection(
            confirm,
            "fixture-owner",
            "web",
            "same-revision",
          ),
          true,
        );
      } else {
        mcp.save(
          query,
          "fixture-other",
          "mcp",
          "same-revision",
          target,
          projected,
        );
        assert.equal(
          web.permitsGrabSelection(
            confirm,
            "fixture-owner",
            "web",
            "same-revision",
          ),
          false,
        );
      }
    }
    assert.notEqual(candidates[0].title, candidates[1].title);
    assert.deepEqual(
      { guid: candidates[0].guid, indexerId: candidates[0].indexerId },
      { guid: candidates[1].guid, indexerId: candidates[1].indexerId },
    );
    assert.equal(feed.stats().downloads, 0);
    process.stdout.write(
      "Pinned " +
        kind +
        " returned one identical native GUID/indexer pair for two distinct approved synthetic targets. ArrPilot refused the previously prepared pair across Web/MCP page instances. GET only; no descriptor or command.\n",
    );
  });
}

async function runSingle(kind, binary, version) {
  await requireIsolation();
  await using feed = await startNativeReleaseFeedFixture(kind);
  await withVendor(
    kind,
    binary,
    version,
    async ({ read, port, key, stop, populate, addFilmMetadata }) => {
      const vendor = kind === "sonarr" ? "Sonarr" : "Radarr";
      const options = { port, key, basePath: "/compat" };
      const destinationReferences = {
        profiles: await checkArrReferenceLists(
          vendor,
          options,
          kind === "sonarr" ? pinnedSonarrDefaultProfileNames : undefined,
        ),
        read: createArrReferenceReader(vendor, options),
      };
      process.stdout.write(
        "Isolated profiles are valid and no root folders are configured; refused references are not treated as empty lists.\n",
      );
      if (kind === "sonarr") {
        await checkArrReadParity({
          read,
          stop,
          destinationReferences,
          readEpisodes: (id, reject) =>
            createLocalSonarrEpisodeFixture(
              id,
              (raw) => projectDemoSonarrEpisodes(id, raw),
              {
                port,
                key: reject ? "invalid-test-key-not-from-user" : key,
                basePath: "/compat",
              },
            )(),
          readQueue: (reject) =>
            createLocalArrQueueFixture(
              "Sonarr",
              (raw) => {
                const queue = projectDemoArrQueue("sonarr", raw);
                assert.deepEqual(
                  queue,
                  new Set(),
                  "The isolated queue must be empty",
                );
                return queue;
              },
              {
                port,
                key: reject ? "invalid-test-key-not-from-user" : key,
                basePath: "/compat",
              },
            )(),
          populate: async () => {
            const catalogue = await populate(feed);
            await checkNativeTitleLookup(kind, catalogue, options);
            await checkNativeExactRadarrRegistration(kind, catalogue, options);
            await checkNativeExactSonarrRegistration(kind, catalogue, options);
            await checkNativeCatalogueIdentity(kind, catalogue, options);
            await checkNativeReleaseRead(kind, catalogue, options, feed);
            return catalogue;
          },
        });
        process.stdout.write(
          "Authenticated Web and MCP handler agree on catalogue and missing episode cases, including empty and unavailable queues, rejected episode reads, and revocation.\n",
        );
      }
      if (kind === "radarr") {
        const readCollections = createLocalRadarrCollectionFixture(
          (value) => projectDemoRadarrCollections("isolated-radarr", [], value),
          { port, key, basePath: "/compat" },
        );
        assert.deepEqual(
          await readCollections(),
          [],
          "Fresh isolated Radarr collection catalogue must be empty",
        );
        await checkArrReadParity({
          kind,
          read,
          destinationReferences,
          readQueue: (reject) =>
            createLocalArrQueueFixture(
              "Radarr",
              (raw) => {
                const queue = projectDemoArrQueue("radarr", raw);
                assert.deepEqual(
                  queue,
                  new Set(),
                  "The isolated Radarr queue must be empty",
                );
                return queue;
              },
              {
                port,
                key: reject ? "invalid-test-key-not-from-user" : key,
                basePath: "/compat",
              },
            )(),
          expectedFilmDateSources: ["digital"],
          readFilmWorks: (source) =>
            createLocalArrReadFixture(
              "Radarr",
              (raw) => projectDemoRadarrWorks(source, raw),
              { port, key, basePath: "/compat" },
            )(),
          stop,
          prepareFilmMetadata: addFilmMetadata,
          readFilmResolution: async (movieId, reject) => {
            const file = await createLocalRadarrMovieFileFixture(
              movieId,
              (raw) => projectDemoRadarrFile(movieId, raw),
              {
                port,
                key: reject ? "invalid-test-key-not-from-user" : key,
                basePath: "/compat",
              },
            )();
            return file.resolution;
          },
          populate: async () => {
            const catalogue = await populate(feed);
            await checkNativeTitleLookup(kind, catalogue, options);
            await checkNativeExactRadarrRegistration(kind, catalogue, options);
            await checkNativeExactSonarrRegistration(kind, catalogue, options);
            await checkNativeCatalogueIdentity(kind, catalogue, options);
            await checkNativeReleaseRead(kind, catalogue, options, feed);
            const [movie] = catalogue.movies;
            assert.ok(movie && movie.hasFile === false);
            await checkRadarrEmptyFileCatalogue(movie.id, {
              port,
              key,
              basePath: "/compat",
            });
            return catalogue;
          },
        });
        process.stdout.write(
          "Authenticated Web and MCP handler agree on the isolated Radarr catalogue, including one synthetic movie without a file, empty or unavailable queue, revocation and unavailability.\n",
        );
      }
      process.stdout.write(
        "Isolated status and read-only compatibility verified with " +
          kind +
          " " +
          version +
          "\n",
      );
      process.stdout.write(
        "Authenticated Web matches the native profiles and authoritative empty folder list; vendor refusal, revoked grant and stopped source cannot be mistaken for an empty list.\n",
      );
    },
  );
}

async function runMixed(
  sonarrBinary,
  sonarrVersion,
  radarrBinary,
  radarrVersion,
  historyOnly = false,
) {
  await using sonarrFeed = historyOnly
    ? null
    : await startNativeReleaseFeedFixture("sonarr");
  await using radarrFeed = historyOnly
    ? null
    : await startNativeReleaseFeedFixture("radarr");
  await withVendor("radarr", radarrBinary, radarrVersion, async (radarr) => {
    await withVendor("sonarr", sonarrBinary, sonarrVersion, async (sonarr) => {
      await checkArrReadParity({
        read: sonarr.read,
        stop: sonarr.stop,
        peer: { read: radarr.read },
        dual: {
          ...(historyOnly
            ? {
                populateHistory: (target, total) =>
                  (target.kind === "episode"
                    ? sonarr
                    : radarr
                  ).populateNativeHistory(target, total),
              }
            : { releaseFeeds: { sonarr: sonarrFeed, radarr: radarrFeed } }),
          sonarr: {
            port: sonarr.port,
            key: sonarr.key,
            basePath: "/compat",
            pinnedVersion: sonarrVersion,
          },
          radarr: {
            port: radarr.port,
            key: radarr.key,
            basePath: "/compat",
            pinnedVersion: radarrVersion,
          },
        },
        populate: async () => ({
          series: await sonarr.populate(sonarrFeed),
          movies: await radarr.populate(radarrFeed),
        }),
      });
    });
  });
  if (!historyOnly)
    process.stdout.write(
      "Authenticated Web and the OAuth SDK MCP client agree on the catalogue, dated agenda and source diagnostics across both pinned binaries, a shared native ID, withdrawal of Sonarr rights and a Sonarr-only outage.\n",
    );
}

async function checkNativeRadarrCollections(binary, version) {
  await requireIsolation();
  await withVendor(
    "radarr",
    binary,
    version,
    async ({ read, port, key, populate }) => {
      const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
      const options = { port, key, basePath: "/compat" };
      const known = { source, selection: { mode: "known" } };
      const project = (query) => (value) =>
        projectPrivateRadarrCollections(
          query,
          Buffer.from(JSON.stringify(value)),
        );
      const list = createLocalRadarrCollectionFixture(project(known), options);
      const empty = await list();
      assert.equal(empty.state, "known");
      assert.deepEqual(empty.collections, []);
      const seeded = await populate(undefined, { collection: true });
      const collection = seeded.collection;
      const before = await read();
      const result = await list();
      assert.equal(result.state, "known");
      assert.deepEqual(result.collections, [
        {
          nativeId: collection.nativeId,
          tmdbId: collection.tmdbId,
          title: collection.title,
          monitored: false,
          searchOnAdd: false,
          knownMemberCount: 2,
          registeredCount: 1,
          notRegisteredCount: 1,
          excludedCount: 0,
          metadataCompleteness: "not-established",
        },
      ]);
      const exact = {
        source,
        selection: { mode: "tmdb", id: collection.tmdbId },
      };
      const detail = await createLocalRadarrCollectionDetailFixture(
        collection.tmdbId,
        project(exact),
        options,
      )();
      assert.equal(detail.state, "detail");
      assert.equal(detail.collection.nativeId, collection.nativeId);
      assert.deepEqual(
        detail.collection.members
          .map(({ tmdbId, registration, releaseState, file }) => ({
            tmdbId,
            registration,
            releaseState,
            file,
          }))
          .sort((a, b) => a.tmdbId - b.tmdbId),
        [
          {
            tmdbId: 2000000003,
            registration: "reported-registered",
            releaseState: "released",
            file: "not-checked",
          },
          {
            tmdbId: collection.futureTmdbId,
            registration: "reported-not-registered",
            releaseState: "announced",
            file: "not-checked",
          },
        ],
      );
      const absentId = collection.futureTmdbId + 1;
      const absent = await createLocalRadarrCollectionDetailFixture(
        absentId,
        project({ source, selection: { mode: "tmdb", id: absentId } }),
        options,
      )();
      assert.equal(absent.state, "not-reported");
      assert.equal(absent.collectionTmdbId, absentId);
      await assert.rejects(
        createLocalRadarrCollectionDetailFixture(
          collection.tmdbId,
          project(exact),
          { ...options, key: "invalid-test-key-not-from-user" },
        )(),
        { message: "Local Radarr collections unavailable" },
      );
      assert.deepEqual(
        await read(),
        before,
        "Collection reads never change the library",
      );
      assert.deepEqual(
        (await list()).collections,
        result.collections,
        "Collection reads never change monitoring",
      );
      const queue = await createLocalArrQueueFixture(
        "Radarr",
        (value) => value,
        options,
      )();
      assert.equal(queue.totalRecords, 0);
      process.stdout.write(
        "Pinned Radarr native collection proof: exact TMDB filter, known registered and future members, empty vs unavailable, no monitoring or transfer change.\n",
      );
    },
  );
}

const [binary, version, kind = "sonarr", peerBinary, peerVersion, ...extra] =
  process.argv.slice(2);
if (extra.length > 0) throw new Error("Unexpected compatibility arguments");
if (kind === "release-group") {
  assert.ok(binary && peerBinary && binary !== peerBinary);
  assert.equal(version, pinned.sonarr);
  assert.equal(peerVersion, pinned.radarr);
  assert.equal(process.env.ARRPILOT_CHECK_PACKAGED_NATIVE, "1");
  await using radarrGroup = await startNativeReleaseFeedFixture("radarr", {
    detailed: true,
    batch: true,
    syntheticGroupGrab: true,
  });
  await withVendor("radarr", peerBinary, peerVersion, (native) =>
    assertNativeReleaseGroupWorkflow("radarr", native, radarrGroup),
  );
  await using sonarrGroup = await startNativeReleaseFeedFixture("sonarr", {
    detailed: true,
    batch: true,
    syntheticGroupGrab: true,
  });
  await withVendor("sonarr", binary, version, (native) =>
    assertNativeReleaseGroupWorkflow("sonarr", native, sonarrGroup, {
      dropReply: true,
    }),
  );
} else if (kind === "mixed") {
  assert.ok(binary && peerBinary && binary !== peerBinary);
  assert.equal(version, pinned.sonarr);
  assert.equal(peerVersion, pinned.radarr);
  // The new pinned end-to-end admission proof runs before the lengthy
  // catalogue matrix for actionable failure feedback. All prior checks still
  // run on a successful proof; no bypass of a failed compatibility step.
  if (process.env.ARRPILOT_CHECK_PACKAGED_NATIVE === "1") {
    await using radarrGrab = await startNativeReleaseFeedFixture("radarr", {
      detailed: true,
      syntheticGrab: true,
    });
    await withVendor("radarr", peerBinary, peerVersion, (native) =>
      assertNativeReleaseGrabWorkflow("radarr", native, radarrGrab, {
        channel: "web",
      }),
    );
    await using sonarrGrab = await startNativeReleaseFeedFixture("sonarr", {
      detailed: true,
      syntheticGrab: true,
    });
    await withVendor("sonarr", binary, version, (native) =>
      assertNativeReleaseGrabWorkflow("sonarr", native, sonarrGrab, {
        channel: "mcp",
        productionOAuth: true,
        dropReply: true,
      }),
    );
  }
  await runMixed(binary, version, peerBinary, peerVersion);
  await runMixed(binary, version, peerBinary, peerVersion, true);
  if (process.env.ARRPILOT_CHECK_PACKAGED_NATIVE === "1") {
    await using sonarrPositive = await startNativeReleaseFeedFixture("sonarr", {
      detailed: true,
    });
    await using radarrPositive = await startNativeReleaseFeedFixture("radarr", {
      detailed: true,
    });
    await withVendor("sonarr", binary, version, (sonarr) =>
      withVendor("radarr", peerBinary, peerVersion, (radarr) =>
        assertPackagedNativeRead(sonarr, radarr, {
          sonarr: sonarrPositive,
          radarr: radarrPositive,
        }),
      ),
    );
    await using sonarrCommandFeed =
      await startNativeReleaseFeedFixture("sonarr");
    await using radarrCommandFeed =
      await startNativeReleaseFeedFixture("radarr");
    await withVendor("sonarr", binary, version, (native) =>
      assertTargetedSearchNativeContract("sonarr", native, sonarrCommandFeed, {
        productionOAuth: true,
      }),
    );
    await withVendor("radarr", peerBinary, peerVersion, (native) =>
      assertTargetedSearchNativeContract("radarr", native, radarrCommandFeed),
    );
    await using sonarrProductionBatchFeed = await startNativeReleaseFeedFixture(
      "sonarr",
      { batch: true },
    );
    await using radarrProductionBatchFeed = await startNativeReleaseFeedFixture(
      "radarr",
      { batch: true },
    );
    await using radarrProductionLostFeed = await startNativeReleaseFeedFixture(
      "radarr",
      { batch: true },
    );
    await withVendor("sonarr", binary, version, (native) =>
      assertTargetedSearchNativeContract(
        "sonarr",
        native,
        sonarrProductionBatchFeed,
        { batch: true, productionBatchOAuth: true },
      ),
    );
    await withVendor("radarr", peerBinary, peerVersion, (native) =>
      assertTargetedSearchNativeContract(
        "radarr",
        native,
        radarrProductionBatchFeed,
        { batch: true, productionBatchOAuth: true },
      ),
    );
    await withVendor("radarr", peerBinary, peerVersion, (native) =>
      assertTargetedSearchNativeContract(
        "radarr",
        native,
        radarrProductionLostFeed,
        { batch: true, productionBatchOAuth: true, dropFirstResponse: true },
      ),
    );
    await using sonarrBatchFeed = await startNativeReleaseFeedFixture(
      "sonarr",
      { batch: true },
    );
    await using radarrBatchFeed = await startNativeReleaseFeedFixture(
      "radarr",
      { batch: true },
    );
    await withVendor("sonarr", binary, version, (native) =>
      assertTargetedSearchNativeContract("sonarr", native, sonarrBatchFeed, {
        batch: true,
      }),
    );
    await withVendor("radarr", peerBinary, peerVersion, (native) =>
      assertTargetedSearchNativeContract("radarr", native, radarrBatchFeed, {
        batch: true,
      }),
    );
    await using sonarrSchedulerFeed = await startNativeReleaseFeedFixture(
      "sonarr",
      { batch: true },
    );
    await using radarrSchedulerFeed = await startNativeReleaseFeedFixture(
      "radarr",
      { batch: true },
    );
    await withVendor("sonarr", binary, version, (native) =>
      assertTargetedSearchNativeContract(
        "sonarr",
        native,
        sonarrSchedulerFeed,
        { batch: true, scheduler: true },
      ),
    );
    await withVendor("radarr", peerBinary, peerVersion, (native) =>
      assertTargetedSearchNativeContract(
        "radarr",
        native,
        radarrSchedulerFeed,
        { batch: true, scheduler: true },
      ),
    );
    await using radarrLostReplyFeed = await startNativeReleaseFeedFixture(
      "radarr",
      { batch: true },
    );
    await withVendor("radarr", peerBinary, peerVersion, (native) =>
      assertTargetedSearchNativeContract(
        "radarr",
        native,
        radarrLostReplyFeed,
        { batch: true, dropFirstResponse: true },
      ),
    );
  }
} else {
  assert.ok(binary && (kind === "sonarr" || kind === "radarr"));
  assert.equal(version, pinned[kind]);
  assert.equal(peerBinary, undefined);
  assert.equal(peerVersion, undefined);
  if (process.env.ARRPILOT_CHECK_DOWNLOAD_OBSERVATION_ONLY === "1") {
    await checkPinnedHistory(kind, binary, version);
  } else if (process.env.ARRPILOT_CHECK_WEBHOOK_ONLY === "1") {
    await checkPinnedWebhookAuth(kind, binary, version);
  } else if (process.env.ARRPILOT_CHECK_SYNTHETIC_HISTORY_ONLY === "1") {
    await checkPinnedHistory(kind, binary, version);
  } else if (process.env.ARRPILOT_CHECK_SYNTHETIC_CACHE_ONLY === "1") {
    await checkNativeCacheIdentityCollision(kind, binary, version);
  } else {
    if (process.env.ARRPILOT_CHECK_SYNTHETIC_GRAB_ONLY !== "1") {
      await runSingle(kind, binary, version);
      if (kind === "radarr")
        await checkNativeRadarrCollections(binary, version);
      await checkPinnedHistory(kind, binary, version);
      await checkNativeCacheIdentityCollision(kind, binary, version);
      await checkPinnedWebhookAuth(kind, binary, version);
    }
    await checkPinnedSyntheticGrab(kind, binary, version);
  }
}
