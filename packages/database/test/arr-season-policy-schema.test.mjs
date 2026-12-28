import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { join } from "node:path";
import { test } from "node:test";
const source = "arr-11111111-2222-4333-8444-555555555555",
  activation = "11111111-2222-4333-8444-555555555555",
  epoch = "66666666-7777-4888-8999-aaaaaaaaaaaa",
  digest = "a".repeat(64),
  id = (n) => "aaaaaaaa-bbbb-4ccc-8ddd-" + String(n).padStart(12, "0");
function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  const root = fileURLToPath(new URL("../prisma/migrations/", import.meta.url));
  for (const e of readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name)))
    db.exec(readFileSync(join(root, e.name, "migration.sql"), "utf8"));
  for (const owner of ["owner", "other"])
    db.prepare(
      "INSERT INTO user_accounts(id,email_normalized,is_active,role_key,created_at) VALUES(?,?,1,'administrator',CURRENT_TIMESTAMP)",
    ).run(owner, owner + "@example.invalid");
  db.prepare(
    "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'sonarr','Fixture',1)",
  ).run(source);
  return db;
}
function policy(
  db,
  n,
  {
    owner = "owner",
    series = 81,
    tvdb = 420,
    kind = 1,
    before = 0,
    after = 1,
    at = 100 + n,
  } = {},
) {
  db.prepare(
    `INSERT INTO arr_season_policy_intents(id,creator_id,instance_id,activation_id,write_epoch,revision,channel,series_id,tvdb_id,season_number,before_enabled,enabled,evidence_digest,expected_observation_digest,state,reason,created_at_ms,updated_at_ms) VALUES(?,?,?,?,?,?,'web',?,?,?,?,?,?,?,'reserved','confirmed',?,?)`,
  ).run(
    id(n),
    owner,
    source,
    activation,
    epoch,
    digest,
    series,
    tvdb,
    kind,
    before,
    after,
    digest,
    digest,
    at,
    at,
  );
}
function episode(
  db,
  n,
  { owner = "other", series = 81, tvdb = 420, at = 100 + n } = {},
) {
  db.prepare(
    `INSERT INTO arr_episode_monitoring_intents(id,creator_id,instance_id,activation_id,write_epoch,revision,channel,series_id,tvdb_id,operation,include_specials,targets_json,changed_ids_json,evidence_digest,expected_observation_digest,state,reason,created_at_ms,updated_at_ms) VALUES(?,?,?,?,?,?,'web',?,?,'add-only',0,'[{"id":12,"tvdbId":501,"seasonNumber":1,"episodeNumber":1}]','[12]',?,?,'reserved','confirmed',?,?)`,
  ).run(
    id(n),
    owner,
    source,
    activation,
    epoch,
    digest,
    series,
    tvdb,
    digest,
    digest,
    at,
    at,
  );
}
function refuse(db, table, n) {
  db.prepare(
    `UPDATE ${table} SET state='refused',reason='preflight-refused' WHERE id=?`,
  ).run(id(n));
}
function observe(db, table, n) {
  db.prepare(
    `UPDATE ${table} SET state='dispatching',reason='claimed',claim_digest=? WHERE id=?`,
  ).run(digest, id(n));
  db.prepare(
    `UPDATE ${table} SET reason='dispatch-admitted',dispatched_at_ms=created_at_ms WHERE id=?`,
  ).run(id(n));
  db.prepare(
    `UPDATE ${table} SET state='reported',reason='native-reported',claim_digest=NULL WHERE id=?`,
  ).run(id(n));
  db.prepare(
    `UPDATE ${table} SET state='change-observed',reason='change-observed' WHERE id=?`,
  ).run(id(n));
}
test("policy and episode pending commands conflict by either identity and actor, release only after known refusal", () => {
  const db = fixture();
  try {
    policy(db, 1);
    assert.throws(() => policy(db, 2, { kind: 0, owner: "other" }), /UNIQUE/);
    assert.throws(() => episode(db, 3), /SERIES_MONITORING_CONFLICT/);
    assert.throws(
      () => episode(db, 4, { tvdb: 421 }),
      /SERIES_MONITORING_CONFLICT/,
    );
    assert.throws(
      () => episode(db, 5, { series: 82 }),
      /SERIES_MONITORING_CONFLICT/,
    );
    episode(db, 6, { series: 82, tvdb: 421 });
    refuse(db, "arr_season_policy_intents", 1);
    episode(db, 7);
    assert.throws(() => policy(db, 8), /SERIES_MONITORING_CONFLICT/);
    refuse(db, "arr_episode_monitoring_intents", 7);
    policy(db, 9, { kind: 0 });
    assert.throws(
      () =>
        db
          .prepare(
            "UPDATE arr_season_policy_intents SET season_number=2 WHERE id=?",
          )
          .run(id(9)),
      /IMMUTABLE_SEASON_POLICY_IDENTITY/,
    );
    assert.equal(
      db
        .prepare(
          "SELECT count(*) n FROM arr_season_policy_events WHERE intent_id=?",
        )
        .get(id(1)).n,
      2,
    );
  } finally {
    db.close();
  }
});
test("cross-capability later or tied intent prevents linked inverse even after the newer intent was refused", () => {
  const db = fixture();
  try {
    policy(db, 1, { at: 100 });
    observe(db, "arr_season_policy_intents", 1);
    episode(db, 2, { at: 100 });
    refuse(db, "arr_episode_monitoring_intents", 2);
    policy(db, 3, { before: 1, after: 0, at: 101 });
    assert.throws(
      () =>
        db
          .prepare("INSERT INTO arr_season_policy_reversals VALUES(?,?)")
          .run(id(3), id(1)),
      /SERIES_MONITORING_LATER_INTENT/,
    );
    refuse(db, "arr_season_policy_intents", 3);
    episode(db, 4, { at: 102 });
    observe(db, "arr_episode_monitoring_intents", 4);
    policy(db, 5, { at: 103 });
    refuse(db, "arr_season_policy_intents", 5);
    episode(db, 6, { at: 104, owner: "other" });
    assert.throws(
      () =>
        db
          .prepare("INSERT INTO arr_episode_monitoring_reversals VALUES(?,?)")
          .run(id(6), id(4)),
      /SERIES_MONITORING_LATER_INTENT/,
    );
  } finally {
    db.close();
  }
});

test("all three Sonarr policy axes block pending and later inverse decisions across native and TVDB identity", () => {
  const db = fixture();
  const global = (n, opts = {}) => {
    const { series = 81, tvdb = 420, at = 100 + n } = opts;
    db.prepare(
      `INSERT INTO arr_series_policy_intents(id,creator_id,instance_id,activation_id,write_epoch,revision,channel,series_id,tvdb_id,policy_kind,before_enabled,enabled,evidence_digest,expected_observation_digest,state,reason,created_at_ms,updated_at_ms) VALUES(?,?,?,?,?,?,'web',?,?,'series',0,1,?,?,'reserved','confirmed',?,?)`,
    ).run(
      id(n),
      "other",
      source,
      activation,
      epoch,
      digest,
      series,
      tvdb,
      digest,
      digest,
      at,
      at,
    );
  };
  try {
    policy(db, 1, { at: 100 });
    assert.throws(() => global(2), /SERIES_MONITORING_CONFLICT/);
    assert.throws(
      () => global(3, { series: 82 }),
      /SERIES_MONITORING_CONFLICT/,
    );
    assert.throws(() => global(4, { tvdb: 421 }), /SERIES_MONITORING_CONFLICT/);
    observe(db, "arr_season_policy_intents", 1);
    global(5, { at: 100 });
    assert.throws(() => policy(db, 6), /SERIES_MONITORING_CONFLICT/);
    refuse(db, "arr_series_policy_intents", 5);
    policy(db, 7, { before: 1, after: 0, at: 101 });
    assert.throws(
      () =>
        db
          .prepare("INSERT INTO arr_season_policy_reversals VALUES(?,?)")
          .run(id(7), id(1)),
      /SERIES_MONITORING_LATER_INTENT/,
    );
    refuse(db, "arr_season_policy_intents", 7);
    global(8, { at: 102 });
    observe(db, "arr_series_policy_intents", 8);
    policy(db, 9, { at: 103 });
    refuse(db, "arr_season_policy_intents", 9);
    global(10, { at: 104 });
    assert.throws(
      () =>
        db
          .prepare("INSERT INTO arr_series_policy_reversals VALUES(?,?)")
          .run(id(10), id(8)),
      /SERIES_MONITORING_LATER_INTENT/,
    );
  } finally {
    db.close();
  }
});
