BEGIN IMMEDIATE;

CREATE TABLE "arr_demo_draft_defaults" (
    "instance_id" TEXT NOT NULL PRIMARY KEY,
    "provenance" TEXT NOT NULL DEFAULT 'local-fixture',
    "profile_id" INTEGER NOT NULL,
    "profile_name" TEXT NOT NULL,
    "folder_id" INTEGER NOT NULL,
    "folder_path" TEXT NOT NULL,
    CHECK ("provenance" = 'local-fixture'),
    CHECK ("profile_id" BETWEEN 1 AND 2147483647),
    CHECK ("folder_id" BETWEEN 1 AND 2147483647),
    CHECK (length("profile_name") BETWEEN 1 AND 120),
    CHECK (length("folder_path") BETWEEN 1 AND 256),
    CONSTRAINT "arr_demo_draft_defaults_instance_id_fkey"
      FOREIGN KEY ("instance_id") REFERENCES "arr_instance_drafts" ("instance_id") ON DELETE CASCADE ON UPDATE RESTRICT
);

COMMIT;
