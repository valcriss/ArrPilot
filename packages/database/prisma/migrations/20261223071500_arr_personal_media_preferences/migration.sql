-- Personal intent belongs to an exact account, active source revision and
-- verified native media identity; no existing media or Arr state is modified.
BEGIN IMMEDIATE;
CREATE TABLE "arr_personal_media_preferences" (
    "user_id" TEXT NOT NULL,
    "instance_id" TEXT NOT NULL,
    "binding_revision" TEXT NOT NULL CHECK(length(binding_revision)=64 AND binding_revision NOT GLOB '*[^0-9a-f]*'),
    "target_key" TEXT NOT NULL CHECK(length(target_key) BETWEEN 1 AND 128),
    "priority" TEXT NOT NULL CHECK(priority IN ('low','normal','high')),
    "exclusion" TEXT NOT NULL CHECK(exclusion IN ('none','ignored','deferred')),
    "until_ms" INTEGER CHECK(until_ms IS NULL OR (typeof(until_ms)='integer' AND until_ms>0)),
    "reason" TEXT CHECK(reason IS NULL OR length(reason) BETWEEN 1 AND 160),
    "version" INTEGER NOT NULL CHECK(typeof(version)='integer' AND version>0),
    "updated_at_ms" INTEGER NOT NULL CHECK(typeof(updated_at_ms)='integer' AND updated_at_ms>0),
    CHECK((exclusion='deferred' AND until_ms IS NOT NULL AND until_ms>updated_at_ms) OR (exclusion IN ('none','ignored') AND until_ms IS NULL)),
    PRIMARY KEY ("user_id","instance_id","binding_revision","target_key"),
    CONSTRAINT "arr_personal_media_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_accounts" ("id") ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT "arr_personal_media_preferences_instance_id_fkey" FOREIGN KEY ("instance_id") REFERENCES "arr_instances" ("id") ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX "arr_personal_media_preferences_instance_id_idx" ON "arr_personal_media_preferences" ("instance_id");
COMMIT;
