import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { fixtureRehearsalNamespace } from "../application/fixture-rehearsal-catalogue.js";
import { createSqliteFixtureRehearsalCatalogue } from "./fixture-rehearsal-catalogue-sqlite.js";

const film = {
  tmdbId: 81,
  title: "Fiction de recette",
  year: 2026,
  collectionId: 42,
  profile: { id: 2, name: "Profil de recette" },
  folder: { id: 3, path: "/test-films" },
};

test("keeps films after reopening and never inserts duplicates or leaks scopes", () => {
  const temp = mkdtempSync(join(tmpdir(), "arrpilot-rehearsed-films-"));
  const file = join(temp, "fixture.sqlite");
  let db = new DatabaseSync(file);
  const scope = fixtureRehearsalNamespace("owner", "draft-1", "revision-1");
  try {
    let store = createSqliteFixtureRehearsalCatalogue(db);
    expect(store.read(scope)).toEqual([]);
    expect(store.record(scope, [film, film])).toBe("duplicate");
    expect(store.read(scope)).toEqual([]);
    expect(store.record(scope, [film])).toBe("recorded");
    db.close();
    db = new DatabaseSync(file);
    store = createSqliteFixtureRehearsalCatalogue(db);
    expect(store.read(scope)).toEqual([film]);
    expect(store.record(scope, [{ ...film, tmdbId: 82 }, film])).toBe(
      "duplicate",
    );
    expect(store.read(scope)).toEqual([film]);
    for (const other of [
      fixtureRehearsalNamespace("other", "draft-1", "revision-1"),
      fixtureRehearsalNamespace("owner", "draft-2", "revision-1"),
      fixtureRehearsalNamespace("owner", "draft-1", "revision-2"),
    ])
      expect(store.read(other)).toEqual([]);
    expect(
      store.record(scope, [{ ...film, folder: { id: 0, path: "" } }]),
    ).toBe("unavailable");
    db.prepare("UPDATE rehearsal_films SET json = ?").run("{}");
    expect(store.read(scope)).toBeNull();
    expect(store.record(scope, [{ ...film, tmdbId: 82 }])).toBe("unavailable");
  } finally {
    db.close();
    rmSync(temp, { recursive: true, force: true });
  }
});

test("separates Sonarr rehearsal rows from film rows and rejects malformed seasons", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const catalogue = createSqliteFixtureRehearsalCatalogue(db);
    const scope = fixtureRehearsalNamespace("owner", "source", "revision");
    const { tmdbId, title, year, profile, folder } = film;
    const series = {
      tvdbId: tmdbId,
      title,
      year,
      profile,
      folder,
      selection: "latest" as const,
      seasons: [2, 4],
      futureSeasons: false,
      monitored: true,
      initialSearch: false,
    };
    expect(catalogue.record(scope, [film])).toBe("recorded");
    expect(catalogue.series.read(scope)).toEqual([]);
    expect(
      catalogue.series.record(scope, [{ ...series, seasons: [2, 2] }]),
    ).toBe("unavailable");
    expect(catalogue.series.record(scope, [series])).toBe("recorded");
    expect(catalogue.series.record(scope, [series])).toBe("duplicate");
    expect(catalogue.series.read(scope)).toEqual([series]);
    expect(catalogue.read(scope)).toEqual([film]);
  } finally {
    db.close();
  }
});

test("commits the rehearsed series and replay reference together and reopens them", () => {
  const temp = mkdtempSync(join(tmpdir(), "arrpilot-series-operation-"));
  const file = join(temp, "fixture.sqlite");
  let db = new DatabaseSync(file);
  const scope = fixtureRehearsalNamespace("owner", "sonarr", "revision");
  const otherScope = fixtureRehearsalNamespace("other", "sonarr", "revision");
  const request = "a".repeat(64);
  const alternative = "b".repeat(64);
  const row = {
    tvdbId: 912,
    title: "Test Balises",
    year: 2026,
    profile: { id: 2, name: "Profil de recette" },
    folder: { id: 3, path: "/test-series" },
    selection: "latest" as const,
    seasons: [3, 5],
    futureSeasons: false,
    monitored: true,
    initialSearch: false,
  };
  try {
    let store = createSqliteFixtureRehearsalCatalogue(db).series;
    db.exec(`CREATE TRIGGER reject_receipt BEFORE INSERT ON rehearsal_series_operations
      BEGIN SELECT RAISE(FAIL, 'test only'); END;`);
    expect(store.recordOnce(scope, request, row)).toBe("unavailable");
    expect(store.read(scope)).toEqual([]);
    expect(store.replay(scope, request)).toEqual({ state: "absent" });
    db.exec("DROP TRIGGER reject_receipt");
    expect(store.recordOnce(scope, request, row)).toBe("recorded");
    db.close();
    db = new DatabaseSync(file);
    store = createSqliteFixtureRehearsalCatalogue(db).series;
    expect(store.replay(scope, request)).toEqual({ state: "recorded", row });
    expect(store.recordOnce(scope, request, row)).toBe("recorded");
    expect(store.recordOnce(scope, request, { ...row, seasons: [6] })).toBe(
      "unavailable",
    );
    expect(store.recordOnce(scope, alternative, row)).toBe("duplicate");
    expect(store.replay(scope, alternative)).toEqual({ state: "absent" });
    expect(store.replay(otherScope, request)).toEqual({ state: "absent" });
    expect(store.read(scope)).toEqual([row]);
  } finally {
    db.close();
    rmSync(temp, { recursive: true, force: true });
  }
});

test("commits or rolls back all collection films together with the receipt", () => {
  const temp = mkdtempSync(join(tmpdir(), "arrpilot-collection-receipt-"));
  const file = join(temp, "fixture.sqlite");
  let db = new DatabaseSync(file);
  const scope = fixtureRehearsalNamespace("owner", "radarr", "revision");
  const other = fixtureRehearsalNamespace("other", "radarr", "revision");
  const key = "a".repeat(64);
  const films = [film, { ...film, tmdbId: 82 }];
  const receipt = { state: "collection-recorded", rehearsal: films };
  try {
    let store = createSqliteFixtureRehearsalCatalogue(db);
    db.exec(`CREATE TRIGGER reject_collection_receipt
      BEFORE INSERT ON rehearsal_collection_receipts
      BEGIN SELECT RAISE(FAIL, 'test only'); END;`);
    expect(store.recordCollection(scope, key, films, receipt)).toBe(
      "unavailable",
    );
    expect(store.read(scope)).toEqual([]);
    expect(store.replayCollection(scope, key)).toEqual({ state: "absent" });
    db.exec("DROP TRIGGER reject_collection_receipt");
    expect(store.recordCollection(scope, key, films, receipt)).toBe("recorded");
    db.close();
    db = new DatabaseSync(file);
    store = createSqliteFixtureRehearsalCatalogue(db);
    expect(store.replayCollection(scope, key)).toEqual({
      state: "recorded",
      row: receipt,
    });
    expect(store.replayCollection(other, key)).toEqual({ state: "absent" });
    expect(store.recordCollection(scope, "b".repeat(64), films, receipt)).toBe(
      "duplicate",
    );
    expect(store.read(scope)).toEqual(films);
  } finally {
    db.close();
    rmSync(temp, { recursive: true, force: true });
  }
});
