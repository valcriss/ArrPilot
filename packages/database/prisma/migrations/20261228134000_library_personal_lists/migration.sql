-- Account-owned lists use service-independent external identities only.
-- Shares are read-only and never contain or grant an Arr source.
BEGIN IMMEDIATE;
CREATE TABLE library_personal_lists (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
 owner_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
 kind TEXT NOT NULL CHECK(kind IN ('favorites','watch-later','custom')),
 version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 2147483647),
 created_at_ms INTEGER NOT NULL CHECK(typeof(created_at_ms)='integer' AND created_at_ms>0),
 updated_at_ms INTEGER NOT NULL CHECK(typeof(updated_at_ms)='integer' AND updated_at_ms>=created_at_ms)
);
CREATE UNIQUE INDEX library_personal_lists_builtin_idx ON library_personal_lists(owner_id,kind) WHERE kind IN ('favorites','watch-later');
CREATE INDEX library_personal_lists_owner_idx ON library_personal_lists(owner_id,updated_at_ms,id);
CREATE TABLE library_personal_list_items (
 list_id TEXT NOT NULL REFERENCES library_personal_lists(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 kind TEXT NOT NULL CHECK(kind IN ('film','series')),
 canonical_id INTEGER NOT NULL CHECK(typeof(canonical_id)='integer' AND canonical_id BETWEEN 1 AND 2147483647),
 title TEXT CHECK(title IS NULL OR length(title) BETWEEN 1 AND 160),
 position INTEGER NOT NULL CHECK(typeof(position)='integer' AND position BETWEEN 1 AND 1000),
 added_at_ms INTEGER NOT NULL CHECK(typeof(added_at_ms)='integer' AND added_at_ms>0),
 PRIMARY KEY(list_id,kind,canonical_id)
);
CREATE INDEX library_personal_list_items_order_idx ON library_personal_list_items(list_id,position,kind,canonical_id);
CREATE TABLE library_personal_list_shares (
 list_id TEXT NOT NULL REFERENCES library_personal_lists(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 recipient_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 shared_at_ms INTEGER NOT NULL CHECK(typeof(shared_at_ms)='integer' AND shared_at_ms>0),
 PRIMARY KEY(list_id,recipient_id)
);
CREATE INDEX library_personal_list_shares_recipient_idx ON library_personal_list_shares(recipient_id,list_id);
COMMIT;
