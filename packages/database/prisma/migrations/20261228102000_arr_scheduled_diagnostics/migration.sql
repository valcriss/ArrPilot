-- Only materialized when a periodic collection has produced fresh stored evidence.
CREATE TABLE arr_scheduled_diagnostics (
  instance_id TEXT NOT NULL REFERENCES arr_instances(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  activation_id TEXT NOT NULL,
  period TEXT NOT NULL CHECK(period IN ('hour','day')),
  slot_start_ms INTEGER NOT NULL CHECK(slot_start_ms>0 AND slot_start_ms % CASE period WHEN 'hour' THEN 3600000 ELSE 86400000 END=0),
  captured_at_ms INTEGER NOT NULL CHECK(captured_at_ms>=slot_start_ms AND captured_at_ms<slot_start_ms+CASE period WHEN 'hour' THEN 3600000 ELSE 86400000 END),
  payload_json TEXT NOT NULL CHECK(length(payload_json)<=4096 AND json_valid(payload_json)),
  PRIMARY KEY(instance_id,activation_id,period,slot_start_ms)
);
CREATE INDEX arr_scheduled_diagnostics_retention_idx ON arr_scheduled_diagnostics(period,captured_at_ms);
