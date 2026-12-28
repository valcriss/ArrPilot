-- Preserve existing notifications, read receipts, and outbox item links.
-- The old child tables are renamed before the old parent, then copied to
-- fresh constrained tables. The migration keeps foreign keys enabled.
ALTER TABLE arr_notification_delivery_items RENAME TO arr_notification_delivery_items_before_calendar;
ALTER TABLE arr_notification_reads RENAME TO arr_notification_reads_before_calendar;
ALTER TABLE arr_notification_preferences RENAME TO arr_notification_preferences_before_calendar;
ALTER TABLE arr_notification_events RENAME TO arr_notification_events_before_calendar;
DROP INDEX arr_notification_retention_idx;
DROP INDEX arr_notification_source_idx;
CREATE TABLE arr_notification_events (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  dedup_key TEXT NOT NULL UNIQUE CHECK(length(dedup_key) BETWEEN 1 AND 160),
  instance_id TEXT REFERENCES arr_instances(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  activation_id TEXT CHECK(activation_id IS NULL OR length(activation_id)=36),
  category TEXT NOT NULL CHECK(category IN ('health','version','system','calendar')),
  code TEXT NOT NULL CHECK(code IN ('source-incident','native-health-warning','native-health-error','storage-warning','storage-critical','latency-warning','version-update','backup-failed','backup-overdue','backup-proof-missing','calendar-date-changed','episode-file-available','movie-file-available','digital-date-declared','finale-declared')),
  transition TEXT NOT NULL CHECK(transition IN ('opened','closed','interrupted','available')),
  severity TEXT NOT NULL CHECK(severity IN ('info','warning','critical')),
  observed_at_ms INTEGER NOT NULL CHECK(observed_at_ms>0),
  candidate_version TEXT CHECK(candidate_version IS NULL OR (length(candidate_version) BETWEEN 7 AND 23 AND candidate_version NOT GLOB '*[^0-9.]*')),
  CHECK((category='system' AND instance_id IS NULL AND activation_id IS NULL) OR (category<>'system' AND instance_id IS NOT NULL AND activation_id IS NOT NULL)),
  CHECK((category='version' AND code='version-update' AND transition='available' AND candidate_version IS NOT NULL) OR (category<>'version' AND candidate_version IS NULL)),
  CHECK((category='calendar' AND code IN ('calendar-date-changed','episode-file-available','movie-file-available','digital-date-declared','finale-declared') AND transition='available' AND severity='info') OR (category<>'calendar' AND code NOT IN ('calendar-date-changed','episode-file-available','movie-file-available','digital-date-declared','finale-declared')))
);
CREATE INDEX arr_notification_retention_idx ON arr_notification_events(observed_at_ms);
CREATE INDEX arr_notification_source_idx ON arr_notification_events(instance_id,activation_id,observed_at_ms,id);
CREATE TABLE arr_notification_reads (
  user_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  event_id TEXT NOT NULL REFERENCES arr_notification_events(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  read_at_ms INTEGER NOT NULL CHECK(read_at_ms>0),
  PRIMARY KEY(user_id,event_id)
);
CREATE TABLE arr_notification_preferences (
  user_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  instance_id TEXT NOT NULL REFERENCES arr_instances(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  category TEXT NOT NULL CHECK(category IN ('health','version','calendar')),
  mode TEXT NOT NULL CHECK(mode IN ('individual','daily','weekly','none')),
  PRIMARY KEY(user_id,instance_id,category)
);

CREATE TABLE arr_notification_delivery_items (
  delivery_id TEXT NOT NULL REFERENCES arr_notification_deliveries(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  event_id TEXT NOT NULL REFERENCES arr_notification_events(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  PRIMARY KEY(delivery_id,event_id)
);
INSERT INTO arr_notification_events SELECT * FROM arr_notification_events_before_calendar;
INSERT INTO arr_notification_reads SELECT * FROM arr_notification_reads_before_calendar;
INSERT INTO arr_notification_preferences SELECT * FROM arr_notification_preferences_before_calendar;
INSERT INTO arr_notification_delivery_items SELECT * FROM arr_notification_delivery_items_before_calendar;
DROP TABLE arr_notification_delivery_items_before_calendar;
DROP TABLE arr_notification_reads_before_calendar;
DROP TABLE arr_notification_preferences_before_calendar;
DROP TABLE arr_notification_events_before_calendar;

-- Per-source native observation, not proof inferred from a missing row.
CREATE TABLE arr_calendar_observations (
  instance_id TEXT NOT NULL REFERENCES arr_instances(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  activation_id TEXT NOT NULL CHECK(length(activation_id)=36),
  identity_digest TEXT NOT NULL CHECK(length(identity_digest)=64 AND identity_digest NOT GLOB '*[^0-9a-f]*'),
  media_kind TEXT NOT NULL CHECK(media_kind IN ('episode','movie')),
  observed_at_ms INTEGER NOT NULL CHECK(observed_at_ms>0),
  air_at TEXT CHECK(air_at IS NULL OR length(air_at)=24),
  cinema_date TEXT CHECK(cinema_date IS NULL OR length(cinema_date)=10),
  digital_date TEXT CHECK(digital_date IS NULL OR length(digital_date)=10),
  physical_date TEXT CHECK(physical_date IS NULL OR length(physical_date)=10),
  file_state INTEGER CHECK(file_state IS NULL OR file_state IN (0,1)),
  finale_type TEXT CHECK(finale_type IS NULL OR finale_type IN ('none','midseason','season','series')),
  PRIMARY KEY(instance_id,activation_id,identity_digest)
);
CREATE INDEX arr_calendar_observation_retention_idx ON arr_calendar_observations(observed_at_ms);
-- At most one durable claim per source/activation/kind per five minute slot;
-- restart does not trigger a replay or make a failed read look successful.
CREATE TABLE arr_calendar_scan_state (
  instance_id TEXT NOT NULL REFERENCES arr_instances(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  activation_id TEXT NOT NULL CHECK(length(activation_id)=36),
  window_kind TEXT NOT NULL CHECK(window_kind IN ('near','far')),
  slot INTEGER NOT NULL CHECK(slot>=0),
  status TEXT NOT NULL CHECK(status IN ('claimed','observed','partial','unavailable')),
  observed_at_ms INTEGER NOT NULL CHECK(observed_at_ms>0),
  row_count INTEGER CHECK(row_count IS NULL OR row_count BETWEEN 0 AND 512),
  PRIMARY KEY(instance_id,activation_id,window_kind)
);
-- Private display details. Transport reads only the normalized event code;
-- no title, media ID, or date details ever leave in a webhook/email.
CREATE TABLE arr_calendar_notification_details (
  event_id TEXT PRIMARY KEY NOT NULL REFERENCES arr_notification_events(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  media_kind TEXT NOT NULL CHECK(media_kind IN ('episode','movie')),
  native_id INTEGER NOT NULL CHECK(native_id BETWEEN 1 AND 2147483647),
  series_id INTEGER CHECK(series_id IS NULL OR series_id BETWEEN 1 AND 2147483647),
  season_number INTEGER CHECK(season_number IS NULL OR season_number BETWEEN 0 AND 2147483647),
  episode_number INTEGER CHECK(episode_number IS NULL OR episode_number BETWEEN 0 AND 2147483647),
  label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 160),
  date_kind TEXT CHECK(date_kind IS NULL OR date_kind IN ('air','cinema','digital','physical')),
  previous_date TEXT CHECK(previous_date IS NULL OR length(previous_date) IN (10,24)),
  current_date TEXT CHECK(current_date IS NULL OR length(current_date) IN (10,24)),
  CHECK((media_kind='episode' AND series_id IS NOT NULL AND season_number IS NOT NULL AND episode_number IS NOT NULL) OR (media_kind='movie' AND series_id IS NULL AND season_number IS NULL AND episode_number IS NULL))
);
CREATE TABLE arr_calendar_notification_preferences (
  user_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  instance_id TEXT NOT NULL REFERENCES arr_instances(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  code TEXT NOT NULL CHECK(code IN ('calendar-date-changed','episode-file-available','movie-file-available','digital-date-declared','finale-declared')),
  channel TEXT NOT NULL CHECK(channel IN ('internal','smtp','webhook')),
  mode TEXT NOT NULL CHECK(mode IN ('individual','daily','weekly','none')),
  updated_at_ms INTEGER NOT NULL CHECK(updated_at_ms>0),
  PRIMARY KEY(user_id,instance_id,code,channel)
);
