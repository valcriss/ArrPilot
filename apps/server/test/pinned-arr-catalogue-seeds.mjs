import assert from "node:assert/strict";
import process from "node:process";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

// Source of the deliberately small, version-pinned data layout:
// https://github.com/Sonarr/Sonarr/tree/v4.0.20.3014/src/NzbDrone.Core/Datastore/Migration
export async function seedSyntheticSeries(data, { batch = false } = {}) {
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
    if (batch) {
      const another = database
        .prepare(
          `
        INSERT INTO Episodes (SeriesId,SeasonNumber,EpisodeNumber,Title,Overview,EpisodeFileId,
          Monitored,AirDate,AirDateUtc,TvdbId,Runtime,UnverifiedSceneNumbering)
        VALUES (?,1,2,'Le second phare en papier','',0,1,'2024-01-09','2024-01-09T20:00:00Z',2000000004,42,0)
      `,
        )
        .run(id);
      assert.equal(another.changes, 1);
    }
    database.exec("COMMIT");
    return { series: [{ id, title, year, monitored: true }] };
  } finally {
    if (database.isTransaction) database.exec("ROLLBACK");
  }
}

// Radarr stores its catalogue across Movies and MovieMetadata since migration
// 207. Both rows are fixture-only and are committed before restarting Radarr.
// https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/NzbDrone.Core/Datastore/Migration/207_movie_metadata.cs
export async function seedSyntheticMovie(data, { batch = false } = {}) {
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
                  '2024-02-02', '2024-01-02')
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
    const movies = [{ id, title, year, monitored: true, hasFile: false }];
    if (batch) {
      const otherTitle = "La Montagne en carton";
      const otherMetadata = database
        .prepare(
          `
        INSERT INTO MovieMetadata (TmdbId,Title,CleanTitle,SortTitle,OriginalTitle,CleanOriginalTitle,
          OriginalLanguage,Status,Runtime,Year,Images,Genres,Recommendations,PhysicalRelease,DigitalRelease)
        VALUES (2000000005,?,'lamontagneencarton','montagne en carton',?,'lamontagneencarton',
                2,3,92,?,'[]','[]','[]','2024-02-02','2024-01-02')
      `,
        )
        .run(otherTitle, otherTitle, year);
      assert.equal(otherMetadata.changes, 1);
      const other = database
        .prepare(
          `
        INSERT INTO Movies (MovieMetadataId,Path,Monitored,QualityProfileId,MinimumAvailability,Added,Tags,MovieFileId)
        VALUES (?, ?,1,?,3,'2024-01-03T00:00:00Z','[]',0)
      `,
        )
        .run(
          Number(otherMetadata.lastInsertRowid),
          join(data, "fictional-second-movie"),
          profile.id,
        );
      assert.equal(other.changes, 1);
      const otherId = Number(other.lastInsertRowid);
      assert.ok(Number.isSafeInteger(otherId) && otherId > 0 && otherId !== id);
      movies.push({
        id: otherId,
        title: otherTitle,
        year,
        monitored: true,
        hasFile: false,
      });
    }
    database.exec("COMMIT");
    return { movies };
  } finally {
    if (database.isTransaction) database.exec("ROLLBACK");
  }
}
