-- Minimal retained actor/target evidence for explicit offline administration.
-- Identifiers are historical; no password, token, email or endpoint is stored.
BEGIN IMMEDIATE;
CREATE TABLE offline_account_admin_events (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 128),
  target_id TEXT NOT NULL CHECK(length(target_id) BETWEEN 1 AND 128 AND target_id<>actor_id),
  action TEXT NOT NULL CHECK(action IN ('account-created','account-disabled')),
  target_role TEXT NOT NULL CHECK(target_role IN ('administrator','user','observer')),
  observed_at_ms INTEGER NOT NULL CHECK(typeof(observed_at_ms)='integer' AND observed_at_ms>0)
);
CREATE INDEX offline_account_admin_events_at_idx ON offline_account_admin_events(observed_at_ms);
COMMIT;
