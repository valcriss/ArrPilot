-- Recent installation-wide security evidence. No account name, IP, email,
-- credential, or OAuth token is stored; no authority for external delivery.
CREATE TABLE arr_security_notifications (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  code TEXT NOT NULL CHECK(code IN ('web-password-throttled','web-totp-throttled')),
  slot INTEGER NOT NULL CHECK(slot>=0),
  observed_at_ms INTEGER NOT NULL CHECK(observed_at_ms>0),
  UNIQUE(code,slot)
);
CREATE INDEX arr_security_notification_retention_idx ON arr_security_notifications(observed_at_ms);
