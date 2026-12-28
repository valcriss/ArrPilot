-- Delivery approval binds the operator file's canonical digest, never the
-- plaintext recipient, URL or credential. A restored or revoked approval
-- cannot authorize external sends.
CREATE TABLE arr_notification_delivery_routes (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  route_digest TEXT NOT NULL CHECK(length(route_digest)=64 AND route_digest NOT GLOB '*[^0-9a-f]*'),
  actor_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  source_id TEXT REFERENCES arr_instances(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  activation_id TEXT CHECK(activation_id IS NULL OR length(activation_id)=36),
  channel TEXT NOT NULL CHECK(channel IN ('smtp','webhook')),
  mode TEXT NOT NULL CHECK(mode IN ('individual','daily','weekly')),
  approved_by TEXT REFERENCES user_accounts(id) ON DELETE SET NULL ON UPDATE RESTRICT,
  approved_at_ms INTEGER NOT NULL CHECK(approved_at_ms>0),
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  CHECK((source_id IS NULL AND activation_id IS NULL) OR (source_id IS NOT NULL AND activation_id IS NOT NULL))
);
CREATE TABLE arr_notification_deliveries (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  route_id TEXT NOT NULL REFERENCES arr_notification_delivery_routes(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  route_digest TEXT NOT NULL CHECK(length(route_digest)=64 AND route_digest NOT GLOB '*[^0-9a-f]*'),
  actor_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  activation_id TEXT CHECK(activation_id IS NULL OR length(activation_id)=36),
  window_key TEXT NOT NULL CHECK(length(window_key) BETWEEN 1 AND 60),
  item_count INTEGER NOT NULL CHECK(item_count BETWEEN 1 AND 100),
  truncated INTEGER NOT NULL CHECK(truncated IN (0,1)),
  state TEXT NOT NULL CHECK(state IN ('pending','reserved','dispatching','accepted','failed','unknown','cancelled')),
  attempts INTEGER NOT NULL CHECK(attempts BETWEEN 0 AND 3),
  due_at_ms INTEGER NOT NULL CHECK(due_at_ms>0),
  created_at_ms INTEGER NOT NULL CHECK(created_at_ms>0),
  updated_at_ms INTEGER NOT NULL CHECK(updated_at_ms>=created_at_ms),
  claim_digest BLOB CHECK(claim_digest IS NULL OR (typeof(claim_digest)='blob' AND length(claim_digest)=32)),
  reason TEXT CHECK(reason IS NULL OR reason IN ('transport-accepted','transport-rejected','transport-unavailable','transport-unknown','permission-ended','route-changed','restored','interrupted','expired')),
  CHECK((state IN ('reserved','dispatching') AND claim_digest IS NOT NULL) OR (state NOT IN ('reserved','dispatching') AND claim_digest IS NULL)),
  UNIQUE(route_id,route_digest,window_key)
);
CREATE INDEX arr_notification_delivery_due_idx ON arr_notification_deliveries(state,due_at_ms);
CREATE INDEX arr_notification_delivery_retention_idx ON arr_notification_deliveries(updated_at_ms);
CREATE UNIQUE INDEX arr_notification_delivery_claim_idx ON arr_notification_deliveries(claim_digest) WHERE claim_digest IS NOT NULL;
CREATE TABLE arr_notification_delivery_items (
  delivery_id TEXT NOT NULL REFERENCES arr_notification_deliveries(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  event_id TEXT NOT NULL REFERENCES arr_notification_events(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  PRIMARY KEY(delivery_id,event_id)
);
