-- Explicit personal library tastes, one row per account, no native media or credentials.
BEGIN IMMEDIATE;
CREATE TABLE library_taste_preferences (
 user_id TEXT PRIMARY KEY NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 liked_genres TEXT NOT NULL CHECK(length(liked_genres)<=640 AND json_valid(liked_genres) AND json_type(liked_genres)='array'),
 excluded_genres TEXT NOT NULL CHECK(length(excluded_genres)<=640 AND json_valid(excluded_genres) AND json_type(excluded_genres)='array'),
 minimum_rating_tenths INTEGER CHECK(minimum_rating_tenths IS NULL OR (typeof(minimum_rating_tenths)='integer' AND minimum_rating_tenths BETWEEN 0 AND 100)),
 ended_series_only INTEGER NOT NULL CHECK(ended_series_only IN (0,1)),
 version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 2147483647),
 updated_at_ms INTEGER NOT NULL CHECK(typeof(updated_at_ms)='integer' AND updated_at_ms>0)
);
COMMIT;
