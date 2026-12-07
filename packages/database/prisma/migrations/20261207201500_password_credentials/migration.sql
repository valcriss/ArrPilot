BEGIN IMMEDIATE;

CREATE TABLE "account_password_credentials" (
  "user_id" TEXT NOT NULL PRIMARY KEY,
  "password_hash" TEXT NOT NULL CHECK (
    typeof("password_hash") = 'text'
    AND length("password_hash") BETWEEN 80 AND 256
    AND instr("password_hash", char(0)) = 0
    AND "password_hash" GLOB '$argon2id$v=19$m=*$*$*'
  ),
  "updated_at_ms" BIGINT NOT NULL CHECK (
    typeof("updated_at_ms") = 'integer'
    AND "updated_at_ms" > 0
  ),
  CONSTRAINT "account_password_credentials_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user_accounts" ("id")
    ON DELETE CASCADE ON UPDATE RESTRICT
);

COMMIT;
