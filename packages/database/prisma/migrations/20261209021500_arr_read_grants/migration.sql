BEGIN IMMEDIATE;

CREATE TABLE "arr_instances" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_enabled" BOOLEAN NOT NULL DEFAULT false,
    CHECK (length("id") BETWEEN 1 AND 64 AND "id" GLOB '[a-z]*' AND "id" NOT GLOB '*[^a-z0-9-]*'),
    CHECK ("kind" IN ('sonarr', 'radarr')),
    CHECK (length(trim("name")) BETWEEN 1 AND 120 AND "name" = trim("name")),
    CHECK ("is_enabled" IN (0, 1))
);

CREATE TABLE "arr_instance_grants" (
    "user_id" TEXT NOT NULL,
    "instance_id" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    PRIMARY KEY ("user_id", "instance_id"),
    CHECK ("level" IN ('read', 'write')),
    CONSTRAINT "arr_instance_grants_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "user_accounts" ("id") ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT "arr_instance_grants_instance_id_fkey"
      FOREIGN KEY ("instance_id") REFERENCES "arr_instances" ("id") ON DELETE CASCADE ON UPDATE RESTRICT
);

CREATE INDEX "arr_instance_grants_instance_id_idx" ON "arr_instance_grants" ("instance_id");

COMMIT;
