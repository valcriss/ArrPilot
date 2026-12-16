import assert from "node:assert/strict";
import process from "node:process";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import {
  seedSyntheticMovie,
  seedSyntheticSeries,
} from "../../apps/server/test/pinned-arr-catalogue-seeds.mjs";

const [kind, path, ...extra] = process.argv.slice(2);
assert.equal(extra.length, 0);
assert.ok(kind === "sonarr" || kind === "radarr");
assert.ok(path && /\/arrpilot-native-(sonarr|radarr)-[^/]+$/u.test(path));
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
      WITH RECURSIVE n(i) AS (SELECT 2 UNION ALL SELECT i+1 FROM n WHERE i < 512)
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
  } else {
    database.exec(`
      WITH RECURSIVE n(i) AS (SELECT 2 UNION ALL SELECT i+1 FROM n WHERE i < 512)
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
  }
  database.exec("COMMIT");
} finally {
  if (database.isTransaction) database.exec("ROLLBACK");
}
