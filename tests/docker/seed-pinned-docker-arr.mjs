import assert from "node:assert/strict";
import process from "node:process";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import {
  seedSyntheticMovie,
  seedSyntheticSeries,
} from "../../apps/server/test/pinned-arr-catalogue-seeds.mjs";

import { nativeLibraryPlan } from "./native-library-load-plan.mjs";

const [kind, path, profile = "smoke", ...extra] = process.argv.slice(2);
const plan = nativeLibraryPlan(profile, kind);
assert.equal(extra.length, 0);
assert.ok(kind === "sonarr" || kind === "radarr");
assert.ok(
  path && new RegExp("/arrpilot-native-" + kind + "-[^/]+$", "u").test(path),
);
assert.ok(process.getuid() > 0);
const net = await readFile("/proc/net/dev", "utf8");
assert.deepEqual(
  net
    .split("\n")
    .slice(2)
    .map((line) => line.split(":")[0].trim())
    .filter(Boolean),
  ["lo"],
);
assert.doesNotMatch(
  await readFile("/proc/net/route", "utf8"),
  /^\S+\s+00000000\s/mu,
);
await (kind === "sonarr" ? seedSyntheticSeries : seedSyntheticMovie)(path);

// Enlarge the disposable catalogue for the packaged read journey only. The
// native compatibility tests still use the original single-title fixture.
using database = new DatabaseSync(join(path, kind + ".db"));
database.exec("BEGIN IMMEDIATE");
try {
  if (kind === "sonarr") {
    database.exec(`
      WITH RECURSIVE n(i) AS (SELECT 2 UNION ALL SELECT i+1 FROM n WHERE i < ${plan.titles})
      INSERT INTO Series (
        TvdbId, TvRageId, TvMazeId, Title, TitleSlug, CleanTitle, SortTitle, Status,
        Images, Path, Monitored, SeasonFolder, Runtime, SeriesType,
        UseSceneNumbering, Year, Seasons, Ratings, Genres, Tags, QualityProfileId,
        OriginalLanguage, MonitorNewItems, TmdbId
      )
      SELECT 2000001000 + n.i, 0, 0, 'Série fictive ' || n.i,
        'serie-fictive-' || n.i, 'seriefictive' || n.i, 'serie fictive ' || n.i,
        s.Status, s.Images, s.Path || '-' || n.i, n.i % 2, s.SeasonFolder,
        s.Runtime, s.SeriesType, s.UseSceneNumbering, s.Year, s.Seasons,
        s.Ratings, s.Genres, s.Tags, s.QualityProfileId, s.OriginalLanguage,
        s.MonitorNewItems, s.TmdbId
      FROM Series s CROSS JOIN n
    `);
    const episode = database
      .prepare(
        "SELECT SeriesId AS seriesId FROM Episodes WHERE TvdbId = 2000000002",
      )
      .get();
    assert.ok(episode?.seriesId > 0);
    // The pinned repository compares native SQLite datetime strings. Its
    // DateTime parameters use a space, unlike the UTC timestamps on the wire.
    // Normalize the seed to the same storage representation for range reads.
    assert.equal(
      database
        .prepare(
          "UPDATE Episodes SET AirDateUtc = '2024-01-02 20:00:00' WHERE TvdbId = 2000000002",
        )
        .run().changes,
      1,
    );
    // Declared metadata only; this deliberately creates no file on disk.
    const fields = {
      SeriesId: episode.seriesId,
      SeasonNumber: 1,
      RelativePath: "fictional-sonarr-copy.mkv",
      Path: join(path, "fictional-sonarr-copy.mkv"),
      Quality: JSON.stringify({
        quality: 3,
        revision: { version: 1, real: 0 },
      }),
      Size: 345678901,
      DateAdded: "2024-01-03T00:00:00Z",
      // Sonarr's v4 resource mapper enumerates both collections even
      // when the declared file has no listed languages or subtitles.
      MediaInfo: JSON.stringify({
        width: 1920,
        height: 1080,
        audioLanguages: [],
        subtitles: [],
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
      "RelativePath",
      "Quality",
      "Size",
      "DateAdded",
      "MediaInfo",
    ])
      assert.ok(columns.has(required), "Missing fixture column " + required);
    const names = Object.keys(fields).filter((name) => columns.has(name));
    const file = database
      .prepare(
        "INSERT INTO EpisodeFiles (" +
          names.join(", ") +
          ") VALUES (" +
          names.map(() => "?").join(", ") +
          ")",
      )
      .run(...names.map((name) => fields[name]));
    assert.equal(file.changes, 1);
    assert.equal(
      database
        .prepare(
          "INSERT INTO Episodes (SeriesId, SeasonNumber, EpisodeNumber, Title, Overview, EpisodeFileId, Monitored, AirDate, AirDateUtc, TvdbId, Runtime, UnverifiedSceneNumbering) VALUES (?, 1, 2, 'Le fichier fictif', '', ?, 1, '2024-01-09', '2024-01-09 20:00:00', 2000000003, 42, 0)",
        )
        .run(episode.seriesId, Number(file.lastInsertRowid)).changes,
      1,
    );
  } else {
    database.exec(`
      WITH RECURSIVE n(i) AS (SELECT 2 UNION ALL SELECT i+1 FROM n WHERE i < ${plan.titles})
      INSERT INTO MovieMetadata (
        TmdbId, Title, CleanTitle, SortTitle, OriginalTitle, CleanOriginalTitle,
        OriginalLanguage, Status, Runtime, Year, Images, Genres, Recommendations,
        PhysicalRelease, DigitalRelease
      )
      SELECT 2000002000 + n.i, 'Film fictif ' || n.i, 'filmfictif' || n.i,
        'film fictif ' || n.i, 'Film fictif ' || n.i, 'filmfictif' || n.i,
        m.OriginalLanguage, m.Status, m.Runtime, m.Year, m.Images, m.Genres,
        m.Recommendations, m.PhysicalRelease, m.DigitalRelease
      FROM MovieMetadata m CROSS JOIN n;

      INSERT INTO Movies (
        MovieMetadataId, Path, Monitored, QualityProfileId, MinimumAvailability,
        Added, Tags, MovieFileId
      )
      SELECT e.Id, m.Path || '-' || e.TmdbId, e.TmdbId % 2, m.QualityProfileId,
        m.MinimumAvailability, m.Added, m.Tags, 0
      FROM Movies m CROSS JOIN MovieMetadata e
      WHERE e.TmdbId >= 2000002002
    `);
    // Explicit isolated native genre metadata; never an arbitrary raw label in the aggregate.
    database
      .prepare("UPDATE MovieMetadata SET Genres=? WHERE TmdbId=2000002002")
      .run(
        JSON.stringify(["Action", "Science Fiction", "Synthetic-Unclassified"]),
      );
    // Make one disposable Radarr row report a real native MovieFile model.
    // No video file is created; this validates declared metadata only.
    const film = database
      .prepare(
        "SELECT Movies.Id AS id FROM Movies JOIN MovieMetadata ON MovieMetadata.Id = Movies.MovieMetadataId WHERE TmdbId = 2000002002",
      )
      .get();
    assert.ok(film?.id > 0);
    const allowed = {
      MovieId: film.id,
      Path: join(path, "fictional-copy.mkv"),
      RelativePath: "fictional-copy.mkv",
      Quality: JSON.stringify({
        quality: 19,
        revision: { version: 1, real: 0 },
      }),
      Size: 5368709120,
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
    ])
      assert.ok(columns.has(required));
    const names = Object.keys(allowed).filter((name) => columns.has(name));
    const file = database
      .prepare(
        "INSERT INTO MovieFiles (" +
          names.join(", ") +
          ") VALUES (" +
          names.map(() => "?").join(", ") +
          ")",
      )
      .run(...names.map((name) => allowed[name]));
    assert.equal(file.changes, 1);
    assert.equal(
      database
        .prepare(
          "UPDATE Movies SET MovieFileId = ? WHERE Id = ? AND MovieFileId = 0",
        )
        .run(Number(file.lastInsertRowid), film.id).changes,
      1,
    );
  }
  if (kind === "sonarr" && plan.episodesPerSeries !== null) {
    // All values are fixed by the synthetic profile, not entered by an operator.
    const perSeries = plan.episodesPerSeries;
    database.exec(`
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < ${perSeries}),
        targets AS (SELECT Id, row_number() OVER (ORDER BY Id) AS ord FROM Series)
      INSERT INTO Episodes (
        SeriesId, SeasonNumber, EpisodeNumber, Title, Overview, EpisodeFileId,
        Monitored, AirDate, AirDateUtc, TvdbId, Runtime, UnverifiedSceneNumbering
      )
      SELECT s.Id, ((n.i - 1) / 100) + 1, ((n.i - 1) % 100) + 1,
        'Épisode fictif ' || n.i, '', 0, n.i % 2, '2024-01-02',
        '2024-01-02 20:00:00', 1900000000 + (s.ord - 1) * ${perSeries} + n.i, 42, 0
      FROM targets s CROSS JOIN n
      WHERE NOT EXISTS (
        SELECT 1 FROM Episodes e WHERE e.SeriesId = s.Id
          AND e.SeasonNumber = ((n.i - 1) / 100) + 1
          AND e.EpisodeNumber = ((n.i - 1) % 100) + 1
      )
    `);
    assert.equal(
      database.prepare("SELECT COUNT(*) AS n FROM Episodes").get().n,
      plan.episodes,
    );
    assert.equal(
      database
        .prepare(
          "SELECT COUNT(*) AS n FROM (SELECT SeriesId FROM Episodes GROUP BY SeriesId HAVING COUNT(*) = ?)",
        )
        .get(perSeries).n,
      plan.titles,
    );
  }
  assert.equal(
    database
      .prepare(
        kind === "sonarr"
          ? "SELECT COUNT(*) AS n FROM Series"
          : "SELECT COUNT(*) AS n FROM Movies",
      )
      .get().n,
    plan.titles,
  );
  database.exec("COMMIT");
} finally {
  if (database.isTransaction) database.exec("ROLLBACK");
}
