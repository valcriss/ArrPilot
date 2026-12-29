CREATE TABLE "oauth_provider_binding" (
    "id" INTEGER NOT NULL PRIMARY KEY CHECK ("id" = 1),
    "binding_digest" TEXT NOT NULL CHECK (length("binding_digest") = 64),
    "high_water_ms" BIGINT NOT NULL CHECK ("high_water_ms" >= 0)
);

CREATE TABLE "oauth_provider_state" (
    "model" TEXT NOT NULL,
    "id_digest" TEXT NOT NULL CHECK (length("id_digest") = 64),
    "uid_digest" TEXT CHECK ("uid_digest" IS NULL OR length("uid_digest") = 64),
    "grant_digest" TEXT CHECK ("grant_digest" IS NULL OR length("grant_digest") = 64),
    "expires_at_ms" BIGINT NOT NULL CHECK ("expires_at_ms" > 0),
    "envelope" TEXT NOT NULL,
    PRIMARY KEY ("model", "id_digest")
);
CREATE UNIQUE INDEX "oauth_provider_state_model_uid_digest_key" ON "oauth_provider_state"("model", "uid_digest");
CREATE INDEX "oauth_provider_state_grant_digest_idx" ON "oauth_provider_state"("grant_digest");
CREATE INDEX "oauth_provider_state_expires_at_ms_idx" ON "oauth_provider_state"("expires_at_ms");
