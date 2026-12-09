BEGIN IMMEDIATE;

CREATE TABLE "arr_instance_drafts" (
    "instance_id" TEXT NOT NULL PRIMARY KEY,
    "base_url" TEXT,
    "api_key_envelope" TEXT,
    CHECK ("base_url" IS NULL OR length("base_url") BETWEEN 1 AND 2048),
    CHECK ("api_key_envelope" IS NULL OR length("api_key_envelope") BETWEEN 1 AND 1024),
    CONSTRAINT "arr_instance_drafts_instance_id_fkey"
      FOREIGN KEY ("instance_id") REFERENCES "arr_instances" ("id") ON DELETE CASCADE ON UPDATE RESTRICT
);

COMMIT;
