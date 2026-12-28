-- Expand normalized notification codes while retaining every existing row and FK link.
-- Dedicated download preferences are opt-in per channel; do not inherit health routes.
BEGIN IMMEDIATE;
ALTER TABLE arr_notification_delivery_items RENAME TO arr_notification_delivery_items_before_download;
ALTER TABLE arr_notification_reads RENAME TO arr_notification_reads_before_download;
ALTER TABLE arr_calendar_notification_details RENAME TO arr_calendar_notification_details_before_download;
ALTER TABLE arr_notification_events RENAME TO arr_notification_events_before_download;
DROP INDEX arr_notification_retention_idx;
DROP INDEX arr_notification_source_idx;
CREATE TABLE arr_notification_events (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  dedup_key TEXT NOT NULL UNIQUE CHECK(length(dedup_key) BETWEEN 1 AND 160),
  instance_id TEXT REFERENCES arr_instances(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  activation_id TEXT CHECK(activation_id IS NULL OR length(activation_id)=36),
  category TEXT NOT NULL CHECK(category IN ('health','version','system','calendar','download')),
  code TEXT NOT NULL CHECK(code IN ('source-incident','native-health-warning','native-health-error','storage-warning','storage-critical','latency-warning','version-update','backup-failed','backup-overdue','backup-proof-missing','calendar-date-changed','episode-file-available','movie-file-available','digital-date-declared','finale-declared','download-queue-blocked','download-queue-failed','download-possible-stagnation')),
  transition TEXT NOT NULL CHECK(transition IN ('opened','closed','interrupted','available','condition-ended')),
  severity TEXT NOT NULL CHECK(severity IN ('info','warning','critical')),
  observed_at_ms INTEGER NOT NULL CHECK(observed_at_ms>0),
  candidate_version TEXT CHECK(candidate_version IS NULL OR (length(candidate_version) BETWEEN 7 AND 23 AND candidate_version NOT GLOB '*[^0-9.]*')),
  CHECK((category='system' AND instance_id IS NULL AND activation_id IS NULL) OR (category<>'system' AND instance_id IS NOT NULL AND activation_id IS NOT NULL)),
  CHECK((category='version' AND code='version-update' AND transition='available' AND candidate_version IS NOT NULL) OR (category<>'version' AND candidate_version IS NULL)),
  CHECK((category='calendar' AND code IN ('calendar-date-changed','episode-file-available','movie-file-available','digital-date-declared','finale-declared') AND transition='available' AND severity='info') OR (category<>'calendar' AND code NOT IN ('calendar-date-changed','episode-file-available','movie-file-available','digital-date-declared','finale-declared'))),
  CHECK((category='download' AND code IN ('download-queue-blocked','download-queue-failed','download-possible-stagnation') AND transition IN ('opened','condition-ended','interrupted') AND ((transition='opened' AND severity='warning') OR (transition<>'opened' AND severity='info'))) OR (category<>'download' AND code NOT IN ('download-queue-blocked','download-queue-failed','download-possible-stagnation') AND transition<>'condition-ended'))
);
CREATE INDEX arr_notification_retention_idx ON arr_notification_events(observed_at_ms);
CREATE INDEX arr_notification_source_idx ON arr_notification_events(instance_id,activation_id,observed_at_ms,id);
CREATE TABLE arr_notification_reads (
  user_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  event_id TEXT NOT NULL REFERENCES arr_notification_events(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  read_at_ms INTEGER NOT NULL CHECK(read_at_ms>0),
  PRIMARY KEY(user_id,event_id)
);
CREATE TABLE arr_notification_delivery_items (
  delivery_id TEXT NOT NULL REFERENCES arr_notification_deliveries(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  event_id TEXT NOT NULL REFERENCES arr_notification_events(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  PRIMARY KEY(delivery_id,event_id)
);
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
INSERT INTO arr_notification_events SELECT * FROM arr_notification_events_before_download;
INSERT INTO arr_notification_reads SELECT * FROM arr_notification_reads_before_download;
INSERT INTO arr_notification_delivery_items SELECT * FROM arr_notification_delivery_items_before_download;
INSERT INTO arr_calendar_notification_details SELECT * FROM arr_calendar_notification_details_before_download;
DROP TABLE arr_notification_delivery_items_before_download;
DROP TABLE arr_notification_reads_before_download;
DROP TABLE arr_calendar_notification_details_before_download;
DROP TABLE arr_notification_events_before_download;
CREATE TABLE arr_download_notification_preferences (
  user_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  instance_id TEXT NOT NULL REFERENCES arr_instances(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  channel TEXT NOT NULL CHECK(channel IN ('internal','smtp','webhook')),
  mode TEXT NOT NULL CHECK(mode IN ('individual','daily','weekly','none')),
  updated_at_ms INTEGER NOT NULL CHECK(typeof(updated_at_ms)='integer' AND updated_at_ms>0),
  PRIMARY KEY(user_id,instance_id,channel)
);
COMMIT;
