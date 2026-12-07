BEGIN;

CREATE TABLE "roles" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "is_builtin" BOOLEAN NOT NULL,
    CHECK (length("key") > 0 AND trim("key") = "key"),
    CHECK ("is_builtin" IN (0, 1)),
    CHECK ("is_builtin" = ("key" IN ('administrator', 'user', 'observer')))
);

CREATE TABLE "user_accounts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email_normalized" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL,
    "role_key" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL,
    CHECK (length("email_normalized") > 0 AND trim("email_normalized") = "email_normalized"),
    CHECK ("email_normalized" = lower("email_normalized")),
    CHECK ("is_active" IN (0, 1)),
    CONSTRAINT "user_accounts_role_key_fkey"
      FOREIGN KEY ("role_key") REFERENCES "roles" ("key") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX "user_accounts_email_normalized_key" ON "user_accounts" ("email_normalized");
CREATE INDEX "user_accounts_role_key_is_active_idx" ON "user_accounts" ("role_key", "is_active");

INSERT INTO "roles" ("key", "is_builtin")
VALUES ('administrator', 1), ('user', 1), ('observer', 1);

COMMIT;
