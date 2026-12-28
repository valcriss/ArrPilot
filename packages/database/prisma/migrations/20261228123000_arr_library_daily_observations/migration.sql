-- One successful current UTC-day, source/activation-scoped aggregate.
-- No title, path, native identifiers, catalogue rows or synthetic history.
BEGIN IMMEDIATE;
CREATE TABLE arr_library_daily_observations (
 instance_id TEXT NOT NULL REFERENCES arr_instances(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 activation_id TEXT NOT NULL CHECK(length(activation_id)=36),
 day_start_ms INTEGER NOT NULL CHECK(typeof(day_start_ms)='integer' AND day_start_ms>0 AND day_start_ms%86400000=0),
 captured_at_ms INTEGER NOT NULL CHECK(typeof(captured_at_ms)='integer' AND captured_at_ms>=day_start_ms AND captured_at_ms<day_start_ms+86400000),
 kind TEXT NOT NULL CHECK(kind IN ('radarr','sonarr')),
 titles INTEGER NOT NULL CHECK(typeof(titles)='integer' AND titles BETWEEN 0 AND 10000),
 monitored INTEGER NOT NULL CHECK(typeof(monitored)='integer' AND monitored BETWEEN 0 AND titles),
 reported INTEGER NOT NULL CHECK(typeof(reported)='integer' AND reported BETWEEN 0 AND titles),
 no_file INTEGER NOT NULL CHECK(typeof(no_file)='integer' AND no_file BETWEEN 0 AND titles),
 unknown_file INTEGER NOT NULL CHECK(typeof(unknown_file)='integer' AND unknown_file BETWEEN 0 AND titles),
 metric_known INTEGER NOT NULL CHECK(typeof(metric_known)='integer' AND metric_known BETWEEN 0 AND titles),
 metric_unknown INTEGER NOT NULL CHECK(typeof(metric_unknown)='integer' AND metric_unknown BETWEEN 0 AND titles),
 declared_total TEXT CHECK(declared_total IS NULL OR (length(declared_total) BETWEEN 1 AND 21 AND declared_total NOT GLOB '*[^0-9]*' AND (declared_total='0' OR substr(declared_total,1,1)<>'0'))),
 CHECK(reported+no_file+unknown_file=titles),
 CHECK((kind='radarr' AND unknown_file=0 AND metric_known+metric_unknown=reported) OR
       (kind='sonarr' AND metric_known=reported+no_file AND metric_unknown=unknown_file)),
 CHECK((metric_known=0 AND metric_unknown>0 AND declared_total IS NULL) OR
       ((metric_known>0 OR metric_unknown=0) AND declared_total IS NOT NULL)),
 CHECK(kind<>'radarr' OR metric_known=0 OR declared_total<>'0'),
 CHECK(kind<>'sonarr' OR reported=0 OR declared_total<>'0'),
 PRIMARY KEY(instance_id,activation_id,day_start_ms)
);
CREATE INDEX arr_library_daily_retention_idx ON arr_library_daily_observations(day_start_ms);
COMMIT;
