BEGIN IMMEDIATE;

CREATE TABLE "totp_factors" (
  "id" TEXT NOT NULL PRIMARY KEY CHECK (
    typeof("id") = 'text' AND length("id") BETWEEN 1 AND 128
    AND instr("id", char(0)) = 0 AND "id" NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  "user_id" TEXT NOT NULL,
  -- A structural check only. The cryptographic layer must authenticate the
  -- entire envelope for this factor and owner before it can consume a code.
  "secret_envelope" TEXT NOT NULL CHECK (
    typeof("secret_envelope") = 'text'
    AND length("secret_envelope") BETWEEN 67 AND 256
    AND instr("secret_envelope", char(0)) = 0
    AND "secret_envelope" GLOB 'v1.?*.?*.?*.?*'
    AND length("secret_envelope") - length(replace("secret_envelope", '.', '')) = 4
    AND "secret_envelope" NOT GLOB '*[^A-Za-z0-9_.-]*'
  ),
  "created_at_ms" BIGINT NOT NULL CHECK (
    typeof("created_at_ms") = 'integer'
    AND "created_at_ms" BETWEEN 1 AND 9007199254740991
  ),
  "confirmed_at_ms" BIGINT CHECK (
    "confirmed_at_ms" IS NULL OR (
      typeof("confirmed_at_ms") = 'integer'
      AND "confirmed_at_ms" BETWEEN "created_at_ms" AND 9007199254740991
    )
  ),
  "last_accepted_step" BIGINT CHECK (
    ("confirmed_at_ms" IS NULL AND "last_accepted_step" IS NULL)
    OR (
      "confirmed_at_ms" IS NOT NULL AND typeof("last_accepted_step") = 'integer'
      AND "last_accepted_step" BETWEEN 0 AND 9007199254740991
    )
  ),
  CONSTRAINT "totp_factors_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user_accounts" ("id")
    ON DELETE CASCADE ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX "totp_factors_user_id_key" ON "totp_factors" ("user_id");

COMMIT;
