import { expect, test } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
const migrations = [
  "20261207164000_accounts_roles",
  "20261229000500_library_quality_goals",
];
const source = "arr-00000000-0000-0000-0000-000000000001";
const activation = randomUUID();
const revision = "a".repeat(64);
const profile = "b".repeat(64);
const now = 1798502400000;
function seeded() {
  const db = new DatabaseSync(":memory:", { allowExtension: false });
  db.exec("PRAGMA foreign_keys=ON;PRAGMA trusted_schema=OFF");
  for (const name of migrations)
    db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/" + name + "/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
  for (const id of ["owner", "other"])
    db.prepare(
      "INSERT INTO user_accounts VALUES (?,?,1,'user',CURRENT_TIMESTAMP)",
    ).run(id, id + "@fixture.invalid");
  return db;
}
const insertGoal = (
  db: DatabaseSync,
  id: string,
  owner = "owner",
  dueOn: string | null = "2027-01-31",
) =>
  db
    .prepare(
      "INSERT INTO library_quality_goals VALUES(?,?,'configured-quality-cutoff',?,'active',1,?,?)",
    )
    .run(id, owner, dueOn, now, now);
const insertFilm = (db: DatabaseSync, id: string, ordinal = 0, nativeId = 21) =>
  db
    .prepare(
      "INSERT INTO library_quality_goal_targets VALUES(?,?,?,?,?,'film',?,?,NULL,NULL,NULL,?)",
    )
    .run(id, ordinal, source, activation, revision, nativeId, 401, profile);
test("quality goal schema binds bounded exact target identities and creator lifetime without a source FK", () => {
  const db = seeded();
  try {
    const g = randomUUID(),
      other = randomUUID();
    insertGoal(db, g);
    insertGoal(db, other, "other", null);
    insertFilm(db, g);
    insertFilm(db, other);
    expect(() => insertGoal(db, randomUUID(), "nonexistent")).toThrow();
    expect(() => insertGoal(db, randomUUID(), "owner", "2027-02-31")).toThrow();
    expect(() => insertFilm(db, g, 1)).toThrow();
    expect(() => insertFilm(db, g, 25, 22)).toThrow();
    expect(() =>
      db
        .prepare(
          "INSERT INTO library_quality_goal_targets VALUES(?,?,?,?,?,'episode',?,401,?,1,2,?)",
        )
        .run(g, 1, source, activation, revision, 22, 9, profile),
    ).toThrow();
    expect(() =>
      db
        .prepare(
          "INSERT INTO library_quality_goal_targets VALUES(?,?,?,?,?,'episode',?,NULL,?,1,0,?)",
        )
        .run(g, 1, source, activation, revision, 22, 9, profile),
    ).toThrow();
    expect(() =>
      db
        .prepare(
          "INSERT INTO library_quality_goal_targets VALUES(?,?,?,?,?,'episode',?,NULL,?,1,2,?)",
        )
        .run(g, 1, source, activation, "X".repeat(64), 22, 9, profile),
    ).toThrow();
    db.prepare(
      "INSERT INTO library_quality_goal_targets VALUES(?,?,?,?,?,'episode',?,NULL,?,1,2,?)",
    ).run(g, 1, source, activation, revision, 22, 9, profile);
    expect(
      db
        .prepare(
          "SELECT count(*) AS n FROM library_quality_goal_targets WHERE goal_id=?",
        )
        .get(g)?.n,
    ).toBe(2);
    db.prepare(
      "INSERT INTO library_quality_goal_progress VALUES(?,1,?,2,1,0,1,0)",
    ).run(g, now + 1);
    expect(() =>
      db
        .prepare(
          "UPDATE library_quality_goal_progress SET unknown=0 WHERE goal_id=?",
        )
        .run(g),
    ).toThrow();
    expect(() =>
      db
        .prepare(
          "UPDATE library_quality_goal_progress SET profile_changed=3 WHERE goal_id=?",
        )
        .run(g),
    ).toThrow();
    db.prepare("DELETE FROM user_accounts WHERE id='owner'").run();
    expect(
      db.prepare("SELECT count(*) AS n FROM library_quality_goals").get()?.n,
    ).toBe(1);
    expect(
      db.prepare("SELECT count(*) AS n FROM library_quality_goal_targets").get()
        ?.n,
    ).toBe(1);
    expect(
      db
        .prepare("SELECT count(*) AS n FROM library_quality_goal_progress")
        .get()?.n,
    ).toBe(0);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  } finally {
    db.close();
  }
});
test("quality goal schema refuses malformed states, revisions and dishonest progress counts", () => {
  const db = seeded();
  try {
    const g = randomUUID();
    insertGoal(db, g);
    expect(() =>
      db
        .prepare(
          "UPDATE library_quality_goals SET status='resolved' WHERE id=?",
        )
        .run(g),
    ).toThrow();
    expect(() =>
      db
        .prepare("UPDATE library_quality_goals SET version=0 WHERE id=?")
        .run(g),
    ).toThrow();
    expect(() =>
      db
        .prepare("UPDATE library_quality_goals SET updated_at_ms=0 WHERE id=?")
        .run(g),
    ).toThrow();
    expect(() =>
      db
        .prepare(
          "UPDATE library_quality_goals SET criterion='automatic-write' WHERE id=?",
        )
        .run(g),
    ).toThrow();
    insertFilm(db, g);
    expect(() =>
      db
        .prepare(
          "UPDATE library_quality_goal_targets SET profile_revision='secret' WHERE goal_id=?",
        )
        .run(g),
    ).toThrow();
    expect(() =>
      db
        .prepare(
          "INSERT INTO library_quality_goal_progress VALUES(?,1,?,1,1,0,1,0)",
        )
        .run(g, now),
    ).toThrow();
    expect(() =>
      db
        .prepare(
          "INSERT INTO library_quality_goal_progress VALUES(?,1,?,0,0,0,0,0)",
        )
        .run(g, now),
    ).toThrow();
    expect(() =>
      db
        .prepare(
          "INSERT INTO library_quality_goal_progress VALUES(?,1,?,1,0,0,0,1)",
        )
        .run(g, now),
    ).not.toThrow();
  } finally {
    db.close();
  }
});
