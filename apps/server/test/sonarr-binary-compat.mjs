import {
  createLocalArrReadFixture,
  createLocalArrReleaseFixture,
  createLocalArrNativeHistoryFixture,
  createLocalRadarrMovieFileFixture,
  createLocalArrQueueFixture,
  createLocalSonarrEpisodeFixture,
} from "../dist/infrastructure/local-arr-read-fixture.js";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { lstat, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { URL } from "node:url";
import { createLocalRadarrCollectionFixture } from "../dist/infrastructure/local-arr-read-fixture.js";
import { projectDemoRadarrCollections } from "../dist/application/demo-radarr-collections.js";
import { createLocalArrStatusFixture } from "../dist/infrastructure/local-arr-status-fixture.js";
import { createLocalRadarrMoviesReader } from "../dist/infrastructure/local-radarr-movies-reader.js";
import { createLocalSonarrSeriesReader } from "../dist/infrastructure/local-sonarr-series-reader.js";
import { projectDemoArrQueue } from "../dist/application/demo-arr-queue.js";
import { projectDemoSonarrEpisodes } from "../dist/application/demo-sonarr-episodes.js";
import { projectDemoRadarrWorks } from "../dist/application/demo-work-projection.js";
import { projectDemoRadarrFile } from "../dist/application/demo-radarr-movie-file.js";
import { startNativeReleaseFeedFixture } from "./native-release-feed-fixture.mjs";
import { checkArrReadParity } from "./sonarr-read-parity.mjs";
import { assertPackagedNativeRead } from "./packaged-native-read-proof.mjs";
import { checkRadarrEmptyFileCatalogue } from "./radarr-file-read-proof.mjs";
import {
  checkArrReferenceLists,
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

// Source of the deliberately small, version-pinned data layout:
// https://github.com/Sonarr/Sonarr/tree/v4.0.20.3014/src/NzbDrone.Core/Datastore/Migration
async function seedSyntheticSeries(data) {
  const file = join(data, "sonarr.db");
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
      database.prepare("SELECT COUNT(*) AS count FROM Series").get().count,
      0,
    );
    const profile = database
      .prepare("SELECT Id AS id FROM QualityProfiles ORDER BY Id LIMIT 1")
      .get();
    assert.ok(
      Number.isSafeInteger(profile?.id) && profile.id > 0,
      "Default Sonarr quality profile required",
    );
    const title = "Le Phare en carton";
    const year = 2024;
    const insert = database.prepare(`
      INSERT INTO Series (
        TvdbId, TvRageId, TvMazeId, Title, TitleSlug, CleanTitle, SortTitle, Status,
        Images, Path, Monitored, SeasonFolder, Runtime, SeriesType,
        UseSceneNumbering, Year, Seasons, Ratings, Genres, Tags, QualityProfileId,
        OriginalLanguage, MonitorNewItems, TmdbId
      ) VALUES (?, 0, 0, ?, ?, ?, ?, 1, '[]', ?, 1, 1, 42, 0, 0, ?,
                '[]', '{"votes":0,"value":0}', '[]', '[]', ?, 1, 0, 0)
    `);
    const created = insert.run(
      2_000_000_001,
      title,
      "le-phare-en-carton",
      "lephareencarton",
      "le phare en carton",
      join(data, "fictional-series"),
      year,
      profile.id,
    );
    assert.equal(created.changes, 1);
    const id = Number(created.lastInsertRowid);
    assert.ok(Number.isSafeInteger(id) && id > 0);
    const episode = database
      .prepare(
        `
      INSERT INTO Episodes (
        SeriesId, SeasonNumber, EpisodeNumber, Title, Overview, EpisodeFileId,
        Monitored, AirDate, AirDateUtc, TvdbId, Runtime, UnverifiedSceneNumbering
      ) VALUES (?, 1, 1, 'La lumière de papier', '', 0, 1,
                '2024-01-02', '2024-01-02T20:00:00Z', 2000000002, 42, 0)
    `,
      )
      .run(id);
    assert.equal(episode.changes, 1);
    database.exec("COMMIT");
    return { series: [{ id, title, year, monitored: true }] };
  } finally {
    if (database.isTransaction) database.exec("ROLLBACK");
  }
}

// Radarr stores its catalogue across Movies and MovieMetadata since migration
// 207. Both rows are fixture-only and are committed before restarting Radarr.
// https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/NzbDrone.Core/Datastore/Migration/207_movie_metadata.cs
async function seedSyntheticMovie(data) {
  const file = join(data, "radarr.db");
  const metadata = await lstat(file);
  assert.ok(
    metadata.isFile() &&
      metadata.nlink === 1 &&
      metadata.uid === process.getuid(),
  );
  using database = new DatabaseSync(file);
  database.exec("BEGIN IMMEDIATE");
  try {
    for (const table of ["Movies", "MovieMetadata", "MovieFiles"]) {
      assert.equal(
        database.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get()
          .count,
        0,
      );
    }
    const profile = database
      .prepare("SELECT Id AS id FROM QualityProfiles ORDER BY Id LIMIT 1")
      .get();
    assert.ok(
      Number.isSafeInteger(profile?.id) && profile.id > 0,
      "Default Radarr quality profile required",
    );
    const title = "L’Île en papier";
    const year = 2024;
    const createdMetadata = database
      .prepare(
        `
        INSERT INTO MovieMetadata (
          TmdbId, Title, CleanTitle, SortTitle, OriginalTitle, CleanOriginalTitle,
          OriginalLanguage, Status, Runtime, Year, Images, Genres, Recommendations,
          PhysicalRelease, DigitalRelease
        ) VALUES (2000000003, ?, 'lileenpapier', 'ile en papier', ?,
                  'lileenpapier', 2, 3, 92, ?, '[]', '[]', '[]',
                  '2024-01-02', '2024-01-02')
      `,
      )
      .run(title, title, year);
    assert.equal(createdMetadata.changes, 1);
    const metadataId = Number(createdMetadata.lastInsertRowid);
    assert.ok(Number.isSafeInteger(metadataId) && metadataId > 0);
    const created = database
      .prepare(
        `
        INSERT INTO Movies (
          MovieMetadataId, Path, Monitored, QualityProfileId, MinimumAvailability,
          Added, Tags, MovieFileId
        ) VALUES (?, ?, 1, ?, 3, '2024-01-03T00:00:00Z', '[]', 0)
      `,
      )
      .run(metadataId, join(data, "fictional-movie"), profile.id);
    assert.equal(created.changes, 1);
    const id = Number(created.lastInsertRowid);
    assert.ok(Number.isSafeInteger(id) && id > 0);
    database.exec("COMMIT");
    return { movies: [{ id, title, year, monitored: true, hasFile: false }] };
  } finally {
    if (database.isTransaction) database.exec("ROLLBACK");
  }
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
  return path;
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
        ? "INSERT INTO History (MovieId, SourceTitle, Date, Quality, Data, EventType, DownloadId, Languages) VALUES (?, ?, ?, ?, '{}', ?, NULL, '[]')"
        : "INSERT INTO History (SeriesId, EpisodeId, SourceTitle, Date, Quality, Data, EventType, DownloadId, Languages) VALUES (?, ?, ?, ?, ?, '{}', ?, NULL, '[]')",
    );
    const first = total === 3 ? 0 : 3;
    for (let i = first; i < total; i++)
      assert.equal(
        insert.run(
          ...mediaIds,
          "ArrPilot fictional native history",
          "2024-01-03T00:00:" + String(i).padStart(2, "0") + "Z",
          JSON.stringify({ quality: 7, revision: { version: 1, real: 0 } }),
          [1, 3, 4][i % 3],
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
      populate: async (feed) => {
        await stopForSeeding();
        const expected = await (kind === "sonarr"
          ? seedSyntheticSeries(data)
          : seedSyntheticMovie(data));
        if (feed) {
          await seedNativeReleaseFeed(data, kind, feed);
          releaseFeed = feed;
        }
        await startChild();
        await waitForStatus(child, probe, version);
        return expected;
      },
      addFilmMetadata: async (movie) => {
        assert.equal(kind, "radarr");
        assert.equal(movie.hasFile, false);
        await stopForSeeding();
        const path = await seedSyntheticFileMetadata(data, movie);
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
      assertNoTransferState(database);
      assert.equal(releaseFeed.stats().downloads, 0);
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
async function checkPinnedHistory(kind, binary, version) {
  await withVendor(
    kind,
    binary,
    version,
    async ({ port, key, populate, populateNativeHistory }) => {
      const options = { port, key, basePath: "/compat" };
      const catalogue = await populate();
      let target, foreign;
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
        };
        foreign = { ...target, episodeId: target.episodeId + 1_000_000 };
      } else {
        target = { kind: "film", movieId: catalogue.movies[0].id };
        foreign = { ...target, movieId: target.movieId + 1_000_000 };
      }
      const limits = {
        receiptCorrelation: "not-established",
        fileEvidence: "not-checked",
      };
      const empty = { status: "empty", evidence: [], ...limits };
      const history = createLocalArrNativeHistoryFixture(target, options);
      assert.deepEqual(await history(), empty);
      await populateNativeHistory(target, 3);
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
      await populateNativeHistory(target, 26);
      assert.deepEqual(await history(), {
        status: "unverified",
        evidence: [],
        ...limits,
      });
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
      " native history: exact, empty, refused and incomplete reads never prove a receipt or a file.\n",
  );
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
        profiles: await checkArrReferenceLists(vendor, options),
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

const [binary, version, kind = "sonarr", peerBinary, peerVersion, ...extra] =
  process.argv.slice(2);
if (extra.length > 0) throw new Error("Unexpected compatibility arguments");
if (kind === "mixed") {
  assert.ok(binary && peerBinary && binary !== peerBinary);
  assert.equal(version, pinned.sonarr);
  assert.equal(peerVersion, pinned.radarr);
  await runMixed(binary, version, peerBinary, peerVersion);
  await runMixed(binary, version, peerBinary, peerVersion, true);
  if (process.env.ARRPILOT_CHECK_PACKAGED_NATIVE === "1") {
    await withVendor("sonarr", binary, version, (sonarr) =>
      withVendor("radarr", peerBinary, peerVersion, (radarr) =>
        assertPackagedNativeRead(sonarr, radarr),
      ),
    );
  }
} else {
  assert.ok(binary && (kind === "sonarr" || kind === "radarr"));
  assert.equal(version, pinned[kind]);
  assert.equal(peerBinary, undefined);
  assert.equal(peerVersion, undefined);
  await runSingle(kind, binary, version);
  await checkPinnedHistory(kind, binary, version);
}
