-- Declarative watch status belongs to an account, never to an Arr copy or playback engine.
BEGIN IMMEDIATE;
CREATE TABLE library_watch_status (
 user_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 kind TEXT NOT NULL CHECK(kind IN ('film','series','season','episode')),
 canonical_id INTEGER NOT NULL CHECK(typeof(canonical_id)='integer' AND canonical_id BETWEEN 1 AND 2147483647),
 season_number INTEGER NOT NULL CHECK(typeof(season_number)='integer' AND season_number BETWEEN -1 AND 10000),
 episode_number INTEGER NOT NULL CHECK(typeof(episode_number)='integer' AND episode_number BETWEEN -1 AND 100000),
 status TEXT NOT NULL CHECK(status IN ('unknown','to-watch','in-progress','watched','abandoned','rewatch')),
 version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 2147483647),
 updated_at_ms INTEGER NOT NULL CHECK(typeof(updated_at_ms)='integer' AND updated_at_ms>0),
 CHECK((kind IN ('film','series') AND season_number=-1 AND episode_number=-1)
    OR (kind='season' AND season_number>=0 AND episode_number=-1)
    OR (kind='episode' AND season_number>=0 AND episode_number>=1)),
 PRIMARY KEY(user_id,kind,canonical_id,season_number,episode_number)
);
CREATE INDEX library_watch_status_series_idx ON library_watch_status(user_id,canonical_id,kind,season_number,episode_number);
COMMIT;
