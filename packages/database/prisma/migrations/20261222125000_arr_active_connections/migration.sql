BEGIN IMMEDIATE;
CREATE TABLE "arr_instance_connections" (
  "instance_id" TEXT NOT NULL PRIMARY KEY,
  "base_url" TEXT NOT NULL,
  "api_key_envelope" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "activated_at_ms" INTEGER NOT NULL,
  "activation_id" TEXT NOT NULL,
  CHECK (length("base_url") BETWEEN 1 AND 2048 AND substr("base_url",1,8)='https://'),
  CHECK (length("api_key_envelope") BETWEEN 1 AND 1024),
  CHECK (length("address") BETWEEN 1 AND 64),
  CHECK (length("version") BETWEEN 7 AND 23),
  CHECK ("activated_at_ms" BETWEEN 1 AND 8640000000000000),
  CHECK (length("activation_id") = 36),
  FOREIGN KEY ("instance_id") REFERENCES "arr_instances" ("id") ON DELETE CASCADE ON UPDATE RESTRICT
);
COMMIT;
