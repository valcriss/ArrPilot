-- Optional condition on explicitly selected Sonarr episode positions.
-- No observer, scheduler, or execution capability is granted by these rows.
CREATE TABLE "monitoring_rule_episode_conditions" (
  "rule_id" TEXT NOT NULL PRIMARY KEY REFERENCES "monitoring_rule_intents"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
  "mode" TEXT NOT NULL CHECK ("mode" IN ('files-present', 'profile-cutoff'))
);
CREATE TABLE "monitoring_rule_episode_positions" (
  "rule_id" TEXT NOT NULL REFERENCES "monitoring_rule_episode_conditions"("rule_id") ON DELETE CASCADE ON UPDATE RESTRICT,
  "ordinal" INTEGER NOT NULL CHECK (typeof("ordinal") = 'integer' AND "ordinal" BETWEEN 1 AND 20),
  "season" INTEGER NOT NULL CHECK (typeof("season") = 'integer' AND "season" BETWEEN 0 AND 9999),
  "episode" INTEGER NOT NULL CHECK (typeof("episode") = 'integer' AND "episode" BETWEEN 1 AND 9999),
  PRIMARY KEY ("rule_id", "ordinal")
);
CREATE UNIQUE INDEX "monitoring_rule_episode_positions_rule_id_season_episode_key"
  ON "monitoring_rule_episode_positions"("rule_id", "season", "episode");
