-- Per-account visual preferences only; never contain source IDs, secrets, or native state.
BEGIN IMMEDIATE;
CREATE TABLE dashboard_layout_preferences (
 user_id TEXT PRIMARY KEY NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 widgets TEXT NOT NULL CHECK(typeof(widgets)='text' AND length(widgets) BETWEEN 1 AND 2048),
 version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 2147483647),
 updated_at_ms INTEGER NOT NULL CHECK(typeof(updated_at_ms)='integer' AND updated_at_ms>0)
);
COMMIT;
