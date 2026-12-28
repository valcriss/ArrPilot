-- Only bounded observations under the exact current activation. No raw
-- system/status or update response, path, URL, release note, hash or secret.
CREATE TABLE arr_service_version_observations (
  instance_id TEXT NOT NULL REFERENCES arr_instances(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  activation_id TEXT NOT NULL CHECK(length(activation_id)=36),
  hour_start_ms INTEGER NOT NULL CHECK(hour_start_ms>0 AND hour_start_ms%3600000=0),
  observed_at_ms INTEGER NOT NULL CHECK(observed_at_ms>=hour_start_ms AND observed_at_ms<hour_start_ms+3600000),
  sample_at_ms INTEGER NOT NULL CHECK(sample_at_ms>=observed_at_ms AND sample_at_ms<=observed_at_ms+12000),
  version TEXT NOT NULL CHECK(length(version) BETWEEN 7 AND 23 AND version NOT GLOB '*[^0-9.]*' AND length(version)-length(replace(version,'.',''))=3),
  branch TEXT NOT NULL CHECK(branch IN ('main','master','stable','develop','beta','nightly','dev','unknown')),
  PRIMARY KEY(instance_id,activation_id,hour_start_ms)
);
CREATE INDEX arr_service_version_retention_idx ON arr_service_version_observations(hour_start_ms);

CREATE TABLE arr_service_update_observations (
  instance_id TEXT NOT NULL REFERENCES arr_instances(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  activation_id TEXT NOT NULL CHECK(length(activation_id)=36),
  day_start_ms INTEGER NOT NULL CHECK(day_start_ms>0 AND day_start_ms%86400000=0),
  checked_at_ms INTEGER NOT NULL CHECK(checked_at_ms>=day_start_ms AND checked_at_ms<day_start_ms+86400000),
  installed_version TEXT NOT NULL CHECK(length(installed_version) BETWEEN 7 AND 23 AND installed_version NOT GLOB '*[^0-9.]*' AND length(installed_version)-length(replace(installed_version,'.',''))=3),
  branch TEXT NOT NULL CHECK(branch IN ('main','master','stable','develop','beta','nightly','dev')),
  state TEXT NOT NULL CHECK(state IN ('available','current','unknown')),
  candidate_version TEXT CHECK(candidate_version IS NULL OR (length(candidate_version) BETWEEN 7 AND 23 AND candidate_version NOT GLOB '*[^0-9.]*' AND length(candidate_version)-length(replace(candidate_version,'.',''))=3)),
  CHECK((state='available' AND candidate_version IS NOT NULL AND candidate_version<>installed_version) OR (state IN ('current','unknown') AND candidate_version IS NULL)),
  PRIMARY KEY(instance_id,activation_id,day_start_ms)
);
CREATE INDEX arr_service_update_retention_idx ON arr_service_update_observations(day_start_ms);
