import {
  seedFictionalConfirmedMfa,
  recordFictionalMfaSession,
} from "../test/fictional-mfa-session.mjs";
import { expect, test } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runLibraryPersonalListUnderLease as run } from "./library-personal-list.js";
import {
  runLibraryTastePreferenceUnderLease as taste,
  normalizeLibraryTasteFields,
} from "./library-taste-preference.js";
import { runLibraryWatchStatusUnderLease as watch } from "./library-watch-status.js";
const source = "arr-00000000-0000-0000-0000-000000000001";
const migrations = readdirSync(
  new URL("../prisma/migrations/", import.meta.url),
  { withFileTypes: true },
)
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
test("SQLite local list lifetime, owner/recipient isolation, CAS, invalid requests and revocation without native records", () => {
  const dir = mkdtempSync(join(tmpdir(), "arrpilot-list-vt-")),
    file = join(dir, "test.db"),
    db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL");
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
    const now = Date.now(),
      activation = randomUUID(),
      url = "https://fixture.invalid/",
      envelope = "fixture",
      address = "192.168.10.2",
      version = "7.0.3.10918";
    db.prepare("INSERT INTO arr_instances VALUES (?,'radarr','Fixture',1)").run(
      source,
    );
    db.prepare(
      "INSERT INTO arr_instance_connections VALUES (?,?,?,?,?,?,?)",
    ).run(source, url, envelope, address, version, now, activation);
    const revision = createHash("sha256")
      .update(
        JSON.stringify([
          source,
          "radarr",
          url,
          envelope,
          address,
          String(now),
          version,
          activation,
        ]),
      )
      .digest("hex");
    const sessions = new Map<string, Uint8Array>();
    for (const [actor, role] of [
      ["owner", "user"],
      ["recipient", "user"],
      ["observer", "observer"],
      ["other", "user"],
    ]) {
      db.prepare(
        "INSERT INTO user_accounts VALUES (?,?,1,?,CURRENT_TIMESTAMP)",
      ).run(actor, actor + "@fixture.invalid", role);
      if (actor !== "other")
        db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,'read')").run(
          actor,
          source,
        );
      const digest = randomBytes(32);
      sessions.set(actor, digest);
      seedFictionalConfirmedMfa(db, actor, now - 2000);
      const fixtureSessionId = randomUUID();
      db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
        fixtureSessionId,
        actor,
        digest,
        now - 1000,
        now - 500,
        now + 3600000,
      );
      recordFictionalMfaSession(db, actor, fixtureSessionId);
    }
    const q = { source, revision };
    const action = (
      actor: string,
      operation: string,
      params: object,
      digest = sessions.get(actor),
    ) =>
      run(
        file,
        actor,
        operation,
        { ...q, ...params },
        operation === "read" || operation === "list" ? undefined : digest,
      );
    const denied = { state: "not-visible" },
      invalid = { state: "invalid" },
      conflict = { state: "conflict" };
    expect(run(file, "owner", "foo", q)).toEqual(invalid);
    expect(run(file, null, "read", q)).toEqual(invalid);
    expect(run(file, "owner", "list", { ...q, page: 1, extra: 1 })).toEqual(
      invalid,
    );
    expect(run(file, "owner", "list", { ...q, page: 0 })).toEqual(invalid);
    expect(
      run(file, "owner", "list", { ...q, page: 1, revision: "b".repeat(64) }),
    ).toEqual(denied);
    expect(run(file, "other", "list", { ...q, page: 1 })).toEqual(denied);
    expect(
      run(file, "owner", "list", { ...q, page: 1 }, sessions.get("owner")),
    ).toEqual(invalid);
    expect(action("owner", "create", { name: " x ", kind: "custom" })).toEqual(
      invalid,
    );
    expect(action("owner", "create", { name: "x", kind: "wrong" })).toEqual(
      invalid,
    );
    expect(
      run(file, "owner", "create", { ...q, name: "x", kind: "custom" }),
    ).toEqual(invalid);
    expect(
      action(
        "owner",
        "create",
        { name: "x", kind: "custom" },
        new Uint8Array(32),
      ),
    ).toEqual(denied);
    expect(action("observer", "create", { name: "x", kind: "custom" })).toEqual(
      denied,
    );
    expect(action("observer", "list", { page: 1 })).toMatchObject({
      state: "listed",
      canCreate: false,
      total: 0,
    });
    const created = action("owner", "create", {
      name: "Watch",
      kind: "watch-later",
    });
    expect(created.state).toBe("saved");
    if (created.state !== "saved") throw Error("create");
    const listId = created.list.id,
      read = (actor: string) => action(actor, "read", { listId, page: 1 }),
      edit = (
        actor: string,
        op: string,
        expectedVersion: number,
        params: object = {},
      ) => action(actor, op, { listId, expectedVersion, ...params });
    expect(
      action("owner", "create", { name: "Duplicate", kind: "watch-later" }),
    ).toEqual(conflict);
    expect(action("owner", "list", { page: 1 })).toMatchObject({
      state: "listed",
      canCreate: true,
      total: 1,
    });
    expect(action("owner", "read", { listId: "no", page: 1 })).toEqual(invalid);
    expect(read("recipient")).toEqual(denied);
    expect(edit("owner", "rename", 0, { name: "New" })).toEqual(invalid);
    expect(edit("owner", "rename", 1, { name: "New" })).toMatchObject({
      state: "saved",
      list: { version: 2, name: "New" },
    });
    expect(edit("owner", "rename", 1, { name: "Stale" })).toEqual(conflict);
    const film = { kind: "film", canonicalId: 123 },
      series = { kind: "series", canonicalId: 456 };
    expect(
      edit("owner", "add-item", 2, {
        reference: { ...film, nativeId: 3 },
        title: null,
      }),
    ).toEqual(invalid);
    expect(
      edit("owner", "add-item", 2, { reference: film, title: "\x00" }),
    ).toEqual(invalid);
    expect(
      edit("owner", "add-item", 2, { reference: film, title: "Film" }),
    ).toMatchObject({ state: "saved", list: { itemCount: 1, version: 3 } });
    expect(
      edit("owner", "add-item", 3, { reference: film, title: null }),
    ).toEqual(conflict);
    expect(
      edit("owner", "add-item", 3, { reference: series, title: null }),
    ).toMatchObject({ state: "saved", list: { itemCount: 2, version: 4 } });
    expect(
      edit("owner", "move-item", 4, { reference: series, position: 0 }),
    ).toEqual(invalid);
    expect(
      edit("owner", "move-item", 4, { reference: series, position: 3 }),
    ).toEqual(invalid);
    expect(
      edit("owner", "move-item", 4, { reference: series, position: 1 }),
    ).toMatchObject({ state: "saved", list: { version: 5 } });
    expect(read("owner")).toMatchObject({
      state: "visible",
      items: [
        { ...series, position: 1 },
        { ...film, position: 2 },
      ],
      recipients: [],
    });
    expect(edit("owner", "share", 5, { recipientId: "owner" })).toEqual(
      invalid,
    );
    expect(edit("owner", "share", 5, { recipientId: "missing" })).toEqual(
      denied,
    );
    expect(
      edit("owner", "share", 5, { recipientId: "recipient" }),
    ).toMatchObject({ state: "saved", list: { version: 6, shared: true } });
    expect(edit("owner", "share", 6, { recipientId: "recipient" })).toEqual(
      conflict,
    );
    expect(read("recipient")).toMatchObject({
      state: "visible",
      list: { owned: false, canEdit: false },
      recipients: [],
    });
    expect(read("owner")).toMatchObject({
      state: "visible",
      recipients: ["recipient"],
    });
    expect(edit("recipient", "delete", 6)).toEqual(denied);
    let calls = 0;
    expect(
      run(
        file,
        "owner",
        "remove-item",
        { ...q, listId, expectedVersion: 6, reference: series },
        undefined,
        () => (++calls === 1 ? Uint8Array.from(sessions.get("owner")!) : null),
      ),
    ).toEqual(denied);
    expect(calls).toBe(2);
    expect(read("owner")).toMatchObject({ total: 2 });
    expect(
      edit("owner", "remove-item", 6, { reference: series }),
    ).toMatchObject({ state: "saved", list: { version: 7, itemCount: 1 } });
    expect(edit("owner", "remove-item", 7, { reference: series })).toEqual(
      conflict,
    );
    expect(read("owner")).toMatchObject({ items: [{ ...film, position: 1 }] });
    expect(edit("owner", "unshare", 7, { recipientId: "missing" })).toEqual(
      conflict,
    );
    expect(
      edit("owner", "unshare", 7, { recipientId: "recipient" }),
    ).toMatchObject({ state: "saved", list: { version: 8, shared: false } });
    expect(read("recipient")).toEqual(denied);
    expect(edit("owner", "delete", 8)).toEqual({ state: "deleted", listId });
    expect(read("owner")).toEqual(denied);
    const profile = {
      likedGenres: ["drama", "action"],
      excludedGenres: ["horror"],
      minimumRatingTenths: 75,
      endedSeriesOnly: true,
    };
    const save = { ...q, expectedVersion: 0, preference: profile };
    expect(normalizeLibraryTasteFields(null)).toBeNull();
    for (const bad of [
      { ...profile, likedGenres: ["action", "action"] },
      { ...profile, likedGenres: ["horror"] },
      { ...profile, likedGenres: ["bad"] },
      { ...profile, minimumRatingTenths: 101 },
      { ...profile, endedSeriesOnly: 1 },
    ])
      expect(normalizeLibraryTasteFields(bad)).toBeNull();
    expect(taste(file, "owner", "foo", q)).toEqual(invalid);
    expect(taste(file, "owner", "read", q, sessions.get("owner"))).toEqual(
      invalid,
    );
    expect(taste(file, "other", "read", q)).toEqual(denied);
    expect(
      taste(file, "owner", "read", { ...q, revision: "b".repeat(64) }),
    ).toEqual(denied);
    expect(taste(file, "observer", "read", q)).toMatchObject({
      state: "visible",
      canEdit: false,
      preference: { version: 0 },
    });
    expect(
      taste(file, "observer", "save", save, sessions.get("observer")),
    ).toEqual(denied);
    expect(taste(file, "owner", "read", q)).toMatchObject({
      state: "visible",
      canEdit: true,
      preference: { version: 0 },
    });
    expect(taste(file, "owner", "save", save)).toEqual(invalid);
    expect(taste(file, "owner", "save", save, new Uint8Array(32))).toEqual(
      denied,
    );
    let tasteCalls = 0;
    expect(
      taste(file, "owner", "save", save, undefined, () =>
        ++tasteCalls === 1 ? Uint8Array.from(sessions.get("owner")!) : null,
      ),
    ).toEqual(denied);
    expect(tasteCalls).toBe(2);
    expect(taste(file, "owner", "read", q)).toMatchObject({
      preference: { version: 0 },
    });
    expect(
      taste(file, "owner", "save", save, sessions.get("owner")),
    ).toMatchObject({
      state: "saved",
      preference: { version: 1, likedGenres: ["action", "drama"] },
    });
    expect(taste(file, "owner", "save", save, sessions.get("owner"))).toEqual(
      conflict,
    );
    expect(taste(file, "recipient", "read", q)).toMatchObject({
      preference: { version: 0 },
    });
    expect(
      taste(
        file,
        "owner",
        "save",
        { ...save, expectedVersion: 1 },
        undefined,
        () => Uint8Array.from(sessions.get("owner")!),
      ),
    ).toMatchObject({ state: "saved", preference: { version: 2 } });
    expect(taste(file, "owner", "read", q)).toMatchObject({
      state: "visible",
      preference: { version: 2, minimumRatingTenths: 75 },
    });
    db.prepare(
      "UPDATE library_taste_preferences SET liked_genres=? WHERE user_id=?",
    ).run('["drama","action"]', "owner");
    expect(taste(file, "owner", "read", q)).toEqual({ state: "unavailable" });

    const movie = { kind: "film", canonicalId: 22 };
    const show = { kind: "series", canonicalId: 22 };
    const season = { kind: "season", canonicalId: 22, seasonNumber: 1 };
    const ep = {
      kind: "episode",
      canonicalId: 22,
      seasonNumber: 1,
      episodeNumber: 3,
    };
    const w = (actor: string, operation: string, params: object) =>
      watch(
        file,
        actor,
        operation,
        { ...q, ...params },
        operation === "save" ? sessions.get(actor) : undefined,
      );
    expect(w("owner", "read", { target: movie })).toMatchObject({
      state: "visible",
      entry: { status: "unknown", version: 0 },
    });
    expect(
      w("observer", "save", {
        target: movie,
        status: "watched",
        expectedVersion: 0,
      }),
    ).toEqual(denied);
    expect(
      w("owner", "save", {
        target: movie,
        status: "watched",
        expectedVersion: 0,
      }),
    ).toMatchObject({
      state: "saved",
      entry: { target: movie, status: "watched", version: 1 },
    });
    expect(w("owner", "read", { target: show })).toMatchObject({
      entry: { status: "unknown", version: 0 },
    });
    const anotherMovie = { kind: "film", canonicalId: 23 };
    expect(
      w("owner", "read-batch", { targets: [anotherMovie, movie] }),
    ).toMatchObject({
      state: "batch",
      entries: [
        { target: anotherMovie, status: "unknown", version: 0 },
        { target: movie, status: "watched", version: 1 },
      ],
    });
    expect(w("recipient", "read-batch", { targets: [movie] })).toMatchObject({
      state: "batch",
      entries: [{ status: "unknown", version: 0 }],
    });
    expect(w("observer", "read-batch", { targets: [] })).toEqual({
      state: "batch",
      entries: [],
    });
    expect(w("owner", "read-batch", { targets: [movie, movie] })).toEqual(
      invalid,
    );
    expect(w("owner", "read-batch", { targets: [movie, show] })).toEqual(
      denied,
    );
    expect(
      w("owner", "read-batch", {
        targets: Array.from({ length: 513 }, (_, i) => ({
          kind: "film",
          canonicalId: i + 1,
        })),
      }),
    ).toEqual(invalid);

    expect(w("recipient", "read", { target: movie })).toMatchObject({
      entry: { status: "unknown" },
    });
    expect(
      w("owner", "save", {
        target: show,
        status: "in-progress",
        expectedVersion: 0,
      }),
    ).toMatchObject({ state: "saved" });
    expect(
      w("owner", "save", {
        target: season,
        status: "to-watch",
        expectedVersion: 0,
      }),
    ).toMatchObject({ state: "saved" });
    expect(
      w("owner", "save", { target: ep, status: "watched", expectedVersion: 0 }),
    ).toMatchObject({ state: "saved" });
    expect(w("owner", "read-series", { canonicalId: 22 })).toMatchObject({
      state: "series",
      entries: [
        { target: ep, status: "watched" },
        { target: season, status: "to-watch" },
        { target: show, status: "in-progress" },
      ],
    });
    expect(
      w("owner", "save", {
        target: ep,
        status: "abandoned",
        expectedVersion: 0,
      }),
    ).toEqual(conflict);
    expect(
      w("owner", "save", {
        target: { ...ep, episodeNumber: 0 },
        status: "watched",
        expectedVersion: 0,
      }),
    ).toEqual(invalid);
    expect(
      w("owner", "save", {
        target: { ...ep, nativeId: 3 },
        status: "watched",
        expectedVersion: 1,
      }),
    ).toEqual(invalid);
    let watchCalls = 0;
    expect(
      watch(
        file,
        "owner",
        "save",
        { ...q, target: ep, status: "rewatch", expectedVersion: 1 },
        undefined,
        () =>
          ++watchCalls === 1 ? Uint8Array.from(sessions.get("owner")!) : null,
      ),
    ).toEqual(denied);
    expect(watchCalls).toBe(2);
    expect(w("owner", "read", { target: ep })).toMatchObject({
      entry: { status: "watched", version: 1 },
    });
    expect(
      w("owner", "save", { target: ep, status: "unknown", expectedVersion: 1 }),
    ).toMatchObject({ entry: { status: "unknown", version: 2 } });
    expect(w("owner", "read", { target: season })).toMatchObject({
      entry: { status: "to-watch", version: 1 },
    });
    db.prepare(
      "DELETE FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
    ).run("recipient", source);
    expect(w("recipient", "read-series", { canonicalId: 22 })).toEqual(denied);
    expect(w("recipient", "read-batch", { targets: [movie] })).toEqual(denied);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
