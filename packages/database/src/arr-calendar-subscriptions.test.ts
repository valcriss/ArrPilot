import { expect, test, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCalendarSubscriptionUnderLease as run } from "./arr-calendar-subscriptions.js";
import { resetRestoredAccess } from "./local-recovery-impact.mjs";

const sonarr = "arr-00000000-0000-0000-0000-000000000001";
const radarr = "arr-00000000-0000-0000-0000-000000000002";
const start = 1798502400000;
const day = 86400000;
const migrations = [
  "20261207164000_accounts_roles",
  "20261208044500_web_sessions",
  "20261209021500_arr_read_grants",
  "20261209024500_arr_instance_drafts",
  "20261222125000_arr_active_connections",
  "20261229060000_arr_calendar_subscriptions",
];
function fixture(allMigrations = false) {
  const dir = mkdtempSync(join(tmpdir(), "arrpilot-calendar-subscription-"));
  const file = join(dir, "test.db");
  const db = new DatabaseSync(file, { allowExtension: false });
  const time = vi.spyOn(Date, "now").mockReturnValue(start);
  db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
  const selectedMigrations = allMigrations
    ? readdirSync(new URL("../prisma/migrations", import.meta.url), {
        withFileTypes: true,
      })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()
    : migrations;
  for (const name of selectedMigrations)
    db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/" + name + "/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
  const sessions = new Map<string, Uint8Array>();
  for (const [actor, role] of [
    ["owner", "user"],
    ["other", "user"],
    ["observer", "observer"],
  ] as const) {
    db.prepare(
      "INSERT INTO user_accounts VALUES (?,?,1,?,CURRENT_TIMESTAMP)",
    ).run(actor, actor + "@fixture.invalid", role);
    const digest = randomBytes(32);
    sessions.set(actor, digest);
    db.prepare("INSERT INTO web_sessions VALUES (?,?,?,?,?,?,NULL)").run(
      randomUUID(),
      actor,
      digest,
      start - 1000,
      start - 500,
      start + day,
    );
  }
  for (const [id, kind] of [
    [sonarr, "sonarr"],
    [radarr, "radarr"],
  ] as const) {
    db.prepare("INSERT INTO arr_instances VALUES (?,?,?,1)").run(
      id,
      kind,
      "Fixture",
    );
    db.prepare(
      "INSERT INTO arr_instance_connections VALUES (?,?,?,?,?,?,?)",
    ).run(
      id,
      "https://fixture.invalid/",
      "fixture",
      "192.168.10.2",
      "7.0.3.10918",
      start,
      randomUUID(),
    );
    for (const actor of sessions.keys())
      db.prepare("INSERT INTO arr_instance_grants VALUES (?,?,'read')").run(
        actor,
        id,
      );
  }
  const auth = (actor: string) => ({ sessionDigest: sessions.get(actor)! });
  const create = (i = 1) => ({
    id: i.toString(16).padStart(32, "0"),
    digest: createHash("sha256")
      .update("fixture-" + i)
      .digest("hex"),
    sonarr,
    radarr,
    horizon: 90,
    lifetimeDays: 10,
    includeUnmonitored: true,
    filters: {
      monitoring: "unmonitored" as const,
      eventKind: "movie-release" as const,
      fileState: "none" as const,
    },
  });
  const resolve = (digest: string) => run(file, null, "resolve", { digest });
  const dispose = () => {
    time.mockRestore();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { file, db, time, auth, create, resolve, dispose };
}
test("private feed stores digest only, binds two grants, isolates owners and rotates atomically", () => {
  const f = fixture();
  try {
    const first = f.create();
    const created = run(f.file, "owner", "create", first, f.auth("owner"));
    expect(created).toMatchObject({
      state: "created",
      subscription: {
        id: first.id,
        horizon: 90,
        includeUnmonitored: true,
        expiresAtMs: start + 10 * day,
        sonarr: { source: sonarr },
        radarr: { source: radarr },
      },
    });
    expect(JSON.stringify(created)).not.toContain(first.digest);
    expect(created).toMatchObject({
      state: "created",
      subscription: { filters: first.filters },
    });
    expect(
      run(
        f.file,
        "owner",
        "create",
        { ...f.create(2), includeUnmonitored: false },
        f.auth("owner"),
      ),
    ).toEqual({ state: "invalid" });
    expect(
      run(
        f.file,
        "owner",
        "create",
        { ...f.create(2), filters: { secret: "not permitted" } },
        f.auth("owner"),
      ),
    ).toEqual({ state: "invalid" });

    expect(run(f.file, "other", "list", {}, f.auth("other"))).toEqual({
      state: "listed",
      subscriptions: [],
    });
    expect(
      run(f.file, "observer", "create", f.create(2), f.auth("observer")),
    ).toEqual({ state: "denied" });
    expect(
      run(
        f.file,
        "owner",
        "create",
        { ...f.create(2), sonarr: radarr, radarr: sonarr },
        f.auth("owner"),
      ),
    ).toEqual({ state: "denied" });
    expect(run(f.file, "owner", "list", {}, f.auth("owner"))).toMatchObject({
      state: "listed",
      subscriptions: [{ id: first.id }],
    });
    expect(f.resolve(first.digest)).toMatchObject({
      state: "resolved",
      owner: "owner",
      subscription: { id: first.id },
    });
    const newDigest = f.create(2).digest;
    expect(
      run(
        f.file,
        "other",
        "rotate",
        { id: first.id, digest: newDigest },
        f.auth("other"),
      ),
    ).toEqual({ state: "denied" });
    const rotated = run(
      f.file,
      "owner",
      "rotate",
      { id: first.id, digest: newDigest },
      f.auth("owner"),
    );
    expect(rotated).toMatchObject({
      state: "rotated",
      subscription: { id: first.id, expiresAtMs: start + 10 * day },
    });
    expect(JSON.stringify(rotated)).not.toContain(newDigest);
    expect(f.resolve(first.digest)).toEqual({ state: "denied" });
    expect(f.resolve(newDigest)).toMatchObject({
      state: "resolved",
      owner: "owner",
    });
    expect(
      run(f.file, "owner", "revoke", { id: first.id }, f.auth("owner")),
    ).toEqual({ state: "revoked" });
    expect(f.resolve(newDigest)).toEqual({ state: "denied" });
  } finally {
    f.dispose();
  }
});
test("live OAuth authorization is rechecked and fails closed on either missing binding or revoked session", () => {
  const f = fixture();
  try {
    const first = f.create(),
      digest = f.auth("owner").sessionDigest;
    let checks = 0;
    const authorize = vi.fn(
      (
        actor: string,
        s: { source: string; revision: string },
        r: { source: string; revision: string },
      ) => {
        expect(actor).toBe("owner");
        expect(s.source).toBe(sonarr);
        expect(r.source).toBe(radarr);
        expect(s.revision).toMatch(/^[a-f0-9]{64}$/);
        expect(r.revision).toMatch(/^[a-f0-9]{64}$/);
        return ++checks < 3 ? digest : null;
      },
    );
    expect(run(f.file, "owner", "create", first, { authorize })).toEqual({
      state: "denied",
    });
    expect(f.resolve(first.digest)).toEqual({ state: "denied" });
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_calendar_subscriptions").get()
        ?.n,
    ).toBe(0);
    const valid = () => digest;
    expect(
      run(f.file, "owner", "create", first, { authorize: valid }),
    ).toMatchObject({ state: "created" });
    expect(
      run(
        f.file,
        "owner",
        "rotate",
        { id: first.id, digest: f.create(2).digest },
        { authorize: valid },
      ),
    ).toEqual({ state: "invalid" });
    expect(
      run(f.file, "owner", "list", {}, { authorizeRead: () => true }),
    ).toMatchObject({ state: "listed", subscriptions: [{ id: first.id }] });
    expect(
      run(f.file, "owner", "list", {}, { authorizeRead: () => false }),
    ).toEqual({ state: "listed", subscriptions: [] });
    expect(
      run(
        f.file,
        "owner",
        "revoke",
        { id: first.id },
        { authorizeRead: () => true },
      ),
    ).toEqual({ state: "invalid" });
    expect(run(f.file, "owner", "list", {}, { authorize: () => null })).toEqual(
      { state: "listed", subscriptions: [] },
    );
    f.db
      .prepare("UPDATE web_sessions SET revoked_at_ms=? WHERE user_id='owner'")
      .run(start);
    expect(
      run(f.file, "owner", "revoke", { id: first.id }, { authorize: valid }),
    ).toEqual({ state: "denied" });
    // An issued calendar capability is independent of browser session but never the current source grants.
    expect(f.resolve(first.digest)).toMatchObject({ state: "resolved" });
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='owner' AND instance_id=?",
      )
      .run(sonarr);
    expect(f.resolve(first.digest)).toEqual({ state: "denied" });
    f.db
      .prepare("INSERT INTO arr_instance_grants VALUES ('owner',?,'read')")
      .run(sonarr);
    expect(f.resolve(first.digest)).toEqual({ state: "denied" });
  } finally {
    f.dispose();
  }
});
test("source disable, binding change, owner change and restoration-style grant deletion permanently invalidate feeds", () => {
  for (const action of ["disable", "rebind", "owner", "restore"] as const) {
    const f = fixture();
    try {
      const first = f.create();
      expect(
        run(f.file, "owner", "create", first, f.auth("owner")),
      ).toMatchObject({ state: "created" });
      if (action === "disable") {
        f.db
          .prepare("UPDATE arr_instances SET is_enabled=0 WHERE id=?")
          .run(sonarr);
        f.db
          .prepare("UPDATE arr_instances SET is_enabled=1 WHERE id=?")
          .run(sonarr);
      } else if (action === "rebind") {
        f.db
          .prepare(
            "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id=?",
          )
          .run(randomUUID(), radarr);
      } else if (action === "owner") {
        f.db.exec(
          "UPDATE user_accounts SET is_active=0 WHERE id='owner'; UPDATE user_accounts SET is_active=1 WHERE id='owner'",
        );
      } else f.db.exec("DELETE FROM arr_instance_grants");
      expect(f.resolve(first.digest)).toEqual({ state: "denied" });
      expect(
        f.db
          .prepare("SELECT count(*) AS n FROM arr_calendar_subscriptions")
          .get()?.n,
      ).toBe(0);
    } finally {
      f.dispose();
    }
  }
});
test("expiry survives clock rollback, bounded quota and malformed inputs fail before capability creation", () => {
  const f = fixture();
  try {
    for (let i = 1; i <= 5; i++)
      expect(
        run(f.file, "owner", "create", f.create(i), f.auth("owner")),
      ).toMatchObject({ state: "created" });
    expect(
      run(f.file, "owner", "create", f.create(6), f.auth("owner")),
    ).toEqual({ state: "capacity" });
    expect(
      run(
        f.file,
        "owner",
        "create",
        { ...f.create(6), secret: "not permitted" },
        f.auth("owner"),
      ),
    ).toEqual({ state: "invalid" });
    expect(
      run(
        f.file,
        "owner",
        "create",
        { ...f.create(6), horizon: 31 },
        f.auth("owner"),
      ),
    ).toEqual({ state: "invalid" });
    expect(f.resolve("invalid")).toEqual({ state: "invalid" });
    f.time.mockReturnValue(start + 10 * day);
    expect(f.resolve(f.create().digest)).toEqual({ state: "denied" });
    f.time.mockReturnValue(start);
    expect(f.resolve(f.create().digest)).toEqual({ state: "denied" });
    expect(
      f.db
        .prepare("SELECT high_water_ms FROM arr_calendar_subscription_clock")
        .get()?.high_water_ms,
    ).toBe(start + 10 * day);
  } finally {
    f.dispose();
  }
});

test("actual restored-access reset removes persisted feed capabilities before source reauthorization", () => {
  const f = fixture(true);
  try {
    const first = f.create();
    expect(
      run(f.file, "owner", "create", first, f.auth("owner")),
    ).toMatchObject({ state: "created" });
    resetRestoredAccess(f.file, () => start);
    expect(f.resolve(first.digest)).toEqual({ state: "denied" });
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_calendar_subscriptions").get()
        ?.n,
    ).toBe(0);
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_instance_grants").get()?.n,
    ).toBe(0);
  } finally {
    f.dispose();
  }
});
