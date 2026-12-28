BEGIN IMMEDIATE;
CREATE TABLE arr_transfer_condition_episodes (
 id TEXT PRIMARY KEY NOT NULL,
 instance_id TEXT NOT NULL REFERENCES arr_instances(id) ON UPDATE RESTRICT ON DELETE CASCADE,
 activation_id TEXT NOT NULL,
 scope_hash TEXT NOT NULL CHECK(length(scope_hash)=64 AND scope_hash NOT GLOB '*[^a-f0-9]*'),
 transfer_hash TEXT NOT NULL CHECK(length(transfer_hash)=64 AND transfer_hash NOT GLOB '*[^a-f0-9]*'),
 code TEXT NOT NULL CHECK(code IN ('download-queue-blocked','download-queue-failed','download-possible-stagnation')),
 opened_at_ms INTEGER NOT NULL CHECK(opened_at_ms>0),
 last_seen_ms INTEGER NOT NULL CHECK(last_seen_ms>=opened_at_ms),
 acknowledged_at_ms INTEGER CHECK(acknowledged_at_ms IS NULL OR acknowledged_at_ms>=opened_at_ms),
 actor_id TEXT REFERENCES user_accounts(id) ON UPDATE RESTRICT ON DELETE SET NULL,
 closed_at_ms INTEGER CHECK(closed_at_ms IS NULL OR closed_at_ms>=last_seen_ms),
 resolution TEXT CHECK(resolution IS NULL OR resolution IN ('condition-not-observed','activation-ended','restored')),
 CHECK((closed_at_ms IS NULL)=(resolution IS NULL)),
 CHECK(actor_id IS NULL OR acknowledged_at_ms IS NOT NULL)
);
CREATE UNIQUE INDEX arr_transfer_condition_open_idx ON arr_transfer_condition_episodes(instance_id,activation_id,scope_hash,transfer_hash,code) WHERE closed_at_ms IS NULL;
CREATE INDEX arr_transfer_condition_retention_idx ON arr_transfer_condition_episodes(closed_at_ms);
COMMIT;
