BEGIN IMMEDIATE;

CREATE TABLE "web_sessions" (
  "id" TEXT NOT NULL PRIMARY KEY CHECK (
    typeof("id") = 'text' AND length("id") BETWEEN 1 AND 128
    AND instr("id", char(0)) = 0
  ),
  "user_id" TEXT NOT NULL,
  "token_digest" BLOB NOT NULL CHECK (
    typeof("token_digest") = 'blob' AND length("token_digest") = 32
  ),
  "created_at_ms" BIGINT NOT NULL CHECK (
    typeof("created_at_ms") = 'integer' AND "created_at_ms" > 0
  ),
  "last_activity_at_ms" BIGINT NOT NULL CHECK (
    typeof("last_activity_at_ms") = 'integer'
    AND "last_activity_at_ms" >= "created_at_ms"
    AND "last_activity_at_ms" < "absolute_expires_at_ms"
  ),
  "absolute_expires_at_ms" BIGINT NOT NULL CHECK (
    typeof("absolute_expires_at_ms") = 'integer'
    AND "absolute_expires_at_ms" > "created_at_ms"
    AND "absolute_expires_at_ms" - "created_at_ms" <= 2592000000
  ),
  "revoked_at_ms" BIGINT CHECK (
    "revoked_at_ms" IS NULL OR (
      typeof("revoked_at_ms") = 'integer'
      AND "revoked_at_ms" >= "last_activity_at_ms"
    )
  ),
  CONSTRAINT "web_sessions_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user_accounts" ("id")
    ON DELETE CASCADE ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX "web_sessions_token_digest_key" ON "web_sessions" ("token_digest");
CREATE INDEX "web_sessions_user_id_revoked_at_ms_idx" ON "web_sessions" ("user_id", "revoked_at_ms");
CREATE INDEX "web_sessions_absolute_expires_at_ms_idx" ON "web_sessions" ("absolute_expires_at_ms");

COMMIT;
