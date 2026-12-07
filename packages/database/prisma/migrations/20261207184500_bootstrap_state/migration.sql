BEGIN IMMEDIATE;

CREATE TABLE "bootstrap_state" (
  "id" INTEGER NOT NULL PRIMARY KEY CHECK ("id" = 1),
  "token_digest" TEXT,
  "expires_at_ms" BIGINT,
  "completed_at_ms" BIGINT,
  CHECK (
    ("token_digest" IS NULL AND "expires_at_ms" IS NULL)
    OR (
      typeof("token_digest") = 'text'
      AND length("token_digest") = 64
      AND "token_digest" NOT GLOB '*[^0-9a-f]*'
      AND typeof("expires_at_ms") = 'integer'
      AND "expires_at_ms" > 0
    )
  ),
  CHECK (
    "completed_at_ms" IS NULL
    OR (
      typeof("completed_at_ms") = 'integer'
      AND "completed_at_ms" > 0
      AND "token_digest" IS NULL
      AND "expires_at_ms" IS NULL
    )
  )
);

INSERT INTO "bootstrap_state" ("id") VALUES (1);

CREATE TRIGGER "bootstrap_state_no_insert"
BEFORE INSERT ON "bootstrap_state"
BEGIN
  SELECT RAISE(ABORT, 'BOOTSTRAP_STATE_REPLACEMENT_FORBIDDEN');
END;

CREATE TRIGGER "bootstrap_state_no_delete"
BEFORE DELETE ON "bootstrap_state"
BEGIN
  SELECT RAISE(ABORT, 'BOOTSTRAP_STATE_DELETION_FORBIDDEN');
END;

CREATE TRIGGER "bootstrap_state_guard_update"
BEFORE UPDATE ON "bootstrap_state"
WHEN OLD."completed_at_ms" IS NOT NULL
  OR (
    NEW."completed_at_ms" IS NOT NULL
    AND (
      OLD."token_digest" IS NULL
      OR NEW."completed_at_ms" >= OLD."expires_at_ms"
    )
  )
BEGIN
  SELECT RAISE(ABORT, 'BOOTSTRAP_STATE_TRANSITION_FORBIDDEN');
END;

COMMIT;
