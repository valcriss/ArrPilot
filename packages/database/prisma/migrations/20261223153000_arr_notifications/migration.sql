-- Minimal normalized events, independent of delivery channels.
CREATE TABLE arr_notification_events (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  dedup_key TEXT NOT NULL UNIQUE CHECK(length(dedup_key) BETWEEN 1 AND 160),
  instance_id TEXT REFERENCES arr_instances(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  activation_id TEXT CHECK(activation_id IS NULL OR length(activation_id)=36),
  category TEXT NOT NULL CHECK(category IN ('health','version','system')),
  code TEXT NOT NULL CHECK(code IN ('source-incident','native-health-warning','native-health-error','storage-warning','storage-critical','latency-warning','version-update','backup-failed','backup-overdue','backup-proof-missing')),
  transition TEXT NOT NULL CHECK(transition IN ('opened','closed','interrupted','available')),
  severity TEXT NOT NULL CHECK(severity IN ('info','warning','critical')),
  observed_at_ms INTEGER NOT NULL CHECK(observed_at_ms>0),
  candidate_version TEXT CHECK(candidate_version IS NULL OR (length(candidate_version) BETWEEN 7 AND 23 AND candidate_version NOT GLOB '*[^0-9.]*')),
  CHECK((category='system' AND instance_id IS NULL AND activation_id IS NULL) OR (category<>'system' AND instance_id IS NOT NULL AND activation_id IS NOT NULL)),
  CHECK((category='version' AND code='version-update' AND transition='available' AND candidate_version IS NOT NULL) OR (category<>'version' AND candidate_version IS NULL))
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
  category TEXT NOT NULL CHECK(category IN ('health','version')),
  mode TEXT NOT NULL CHECK(mode IN ('individual','daily','weekly','none')),
  PRIMARY KEY(user_id,instance_id,category)
);
CREATE TABLE arr_notification_system_states (
  code TEXT PRIMARY KEY NOT NULL CHECK(code IN ('backup-failed','backup-overdue','backup-proof-missing')),
  active INTEGER NOT NULL CHECK(active IN (0,1)),
  observed_at_ms INTEGER NOT NULL CHECK(observed_at_ms>0)
);
