import { Buffer } from "node:buffer";
import { mkdtempSync, rmSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeAll, afterAll, expect, test, vi } from "vitest";
import { createSecretEnvelope, hashPassword } from "@arrpilot/security";
import { insertSessionAssuranceWithinWriter } from "./mfa-policy-store.mjs";
import { applyMigrations } from "../test/prisma-fixture.mjs";
import {
  readLocalWebSessionsUnderLease as list,
  revokeLocalWebSessionsUnderLease as revoke,
  touchLocalWebSessionUnderLease as touch,
} from "./local-web-session-management.js";
import { enableDatabaseWal } from "./wal-maintenance.mjs";
import { acquireStartupDatabase } from "./startup-check.mjs";
const idFor = (i: number) =>
  "10000000-0000-4000-8000-" + i.toString(16).padStart(12, "0");
const now = 1800000000000,
  admin = "fixture-admin",
  other = "fixture-observer",
  digest = Buffer.alloc(32, 12),
  second = Buffer.alloc(32, 13);
const vault = createSecretEnvelope(
  "installation-v1",
  new Map([["installation-v1", Buffer.alloc(32, 54)]]),
);
function envelope(id: string) {
  const seed = Buffer.alloc(20, 42);
  try {
    const result = vault.seal(seed, {
      purpose: "totp",
      ownerId: id,
      recordId: id + "-factor",
    });
    if (!result) throw Error("fixture envelope");
    return result;
  } finally {
    seed.fill(0);
  }
}
let dir: string,
  baseline: string,
  n = 0;
function work<T>(file: string, operation: (db: DatabaseSync) => T) {
  const db = new DatabaseSync(file);
  try {
    return operation(db);
  } finally {
    db.close();
  }
}
function fixture() {
  const file = join(dir, `case-${++n}.sqlite`);
  copyFileSync(baseline, file);
  return file;
}
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "arrpilot-web-sessions-"));
  baseline = join(dir, "baseline.sqlite");
  applyMigrations(baseline);
  await enableDatabaseWal(baseline);
  const hash = await hashPassword(
    "An explicitly fictitious session fixture password",
  );
  work(baseline, (db) => {
    db.exec("PRAGMA foreign_keys=ON");
    const account = db.prepare(
        "INSERT INTO user_accounts VALUES(?,?,?,?,CURRENT_TIMESTAMP)",
      ),
      factor = db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,?)"),
      session = db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)");
    account.run(admin, "admin@fixture.invalid", 1, "administrator");
    account.run(other, "observer@fixture.invalid", 1, "observer");
    for (const id of [admin, other])
      db.prepare("INSERT INTO account_password_credentials VALUES(?,?,?)").run(
        id,
        hash,
        now - 60000,
      );
    for (const [id, token] of [
      [admin, digest],
      [other, second],
    ] as const) {
      factor.run(
        id + "-factor",
        id,
        envelope(id),
        now - 60000,
        now - 30000,
        Math.floor((now - 30000) / 30000),
      );
      session.run(
        idFor(id === admin ? 1 : 2),
        id,
        token,
        now - 2000,
        now - 1000,
        now + 60000,
      );
    }
    for (const [id, i] of [
      [admin, 1],
      [other, 2],
    ] as const)
      if (!insertSessionAssuranceWithinWriter(db, idFor(i), id, "mfa"))
        throw Error("fixture session evidence");
    for (let i = 3; i < 38; i++) {
      session.run(
        idFor(i),
        admin,
        Buffer.alloc(32, i + 20),
        now - 3000,
        now - 2000 + i,
        now + 60000,
      );
      if (!insertSessionAssuranceWithinWriter(db, idFor(i), admin, "mfa"))
        throw Error("fixture page evidence");
    }
    session.run(
      idFor(38),
      admin,
      Buffer.alloc(32, 90),
      now - 100000,
      now - 60000,
      now,
    );
    session.run(
      idFor(39),
      admin,
      Buffer.alloc(32, 91),
      now - 86400001,
      now - 86400000,
      now + 60000,
    );
    session.run(
      idFor(40),
      admin,
      Buffer.alloc(32, 92),
      now - 1000,
      now + 1,
      now + 60000,
    );
    session.run(
      idFor(41),
      admin,
      Buffer.alloc(32, 93),
      now - 1000,
      now - 500,
      now + 60000,
    );
    db.prepare("UPDATE web_sessions SET revoked_at_ms=? WHERE id=?").run(
      now,
      idFor(41),
    );
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  });
}, 90000);
afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});
test("owner-only bounded list exposes no digest, user, inactive or expired session", () => {
  const file = fixture();
  const first = list(file, admin, digest, 1, now),
    secondPage = list(file, admin, digest, 2, now);
  expect(first?.items).toHaveLength(30);
  expect(first?.total).toBe(36);
  expect(first?.items[0]).toEqual({
    id: idFor(1),
    createdAtMs: now - 2000,
    lastActivityAtMs: now - 1000,
    absoluteExpiresAtMs: now + 60000,
    current: true,
  });
  expect(secondPage?.items).toHaveLength(6);
  const items = [...first!.items, ...secondPage!.items];
  expect(new Set(items.map((i) => i.id)).size).toBe(36);
  for (const id of [2, 38, 39, 40, 41])
    expect(items.some((i) => i.id === idFor(id))).toBe(false);
  expect(JSON.stringify(items)).not.toMatch(
    /token|digest|fixture-admin|password/i,
  );
  expect(list(file, other, second, 1, now)?.items.map((i) => i.id)).toEqual([
    idFor(2),
  ]);
  expect(list(file, admin, digest, 3, now)).toEqual({
    page: 3,
    total: 36,
    items: [],
  });
});
test("invalid proof, clock, account or page is refused", () => {
  const file = fixture();
  expect(list(file, admin, second, 1, now)).toBeNull();
  expect(list(file, other, digest, 1, now)).toBeNull();
  expect(list(file, admin, Buffer.alloc(31), 1, now)).toBeNull();
  for (const page of [0, -1, 1.5, 10000, NaN])
    expect(list(file, admin, digest, page, now)).toBeNull();
  for (const clock of [0, NaN, now - 3000, now + 60000])
    expect(list(file, admin, digest, 1, clock)).toBeNull();
  work(file, (db) =>
    db.prepare("UPDATE user_accounts SET is_active=0 WHERE id=?").run(admin),
  );
  expect(list(file, admin, digest, 1, now)).toBeNull();
  expect(revoke(file, admin, digest, { all: true }, now)).toBeNull();
  expect(list(file, other, second, 1, now)?.total).toBe(1);
});
test("revocation is confined to the current account and refuses stale sessions", () => {
  const file = fixture();
  expect(revoke(file, admin, digest, { id: idFor(2) }, now)).toEqual({
    current: false,
    changed: 0,
  });
  expect(revoke(file, admin, digest, { id: idFor(38) }, now)).toEqual({
    current: false,
    changed: 0,
  });
  expect(revoke(file, admin, digest, { id: "malformed" }, now)).toBeNull();
  expect(revoke(file, admin, digest, { id: idFor(3) }, now)).toEqual({
    current: false,
    changed: 1,
  });
  expect(revoke(file, admin, digest, { id: idFor(3) }, now)).toEqual({
    current: false,
    changed: 0,
  });
  expect(list(file, admin, digest, 1, now)?.total).toBe(35);
  expect(revoke(file, admin, digest, { id: idFor(1) }, now)).toEqual({
    current: true,
    changed: 1,
  });
  expect(list(file, admin, digest, 1, now)).toBeNull();
  expect(revoke(file, admin, digest, { all: true }, now)).toBeNull();
  expect(list(file, other, second, 1, now)?.total).toBe(1);
});
test("global logout includes current, excludes other owner and cannot be replayed", () => {
  const file = fixture();
  expect(revoke(file, admin, digest, { all: true }, now)).toEqual({
    current: true,
    changed: 39,
  });
  expect(list(file, admin, digest, 1, now)).toBeNull();
  expect(revoke(file, admin, digest, { all: true }, now)).toBeNull();
  expect(list(file, other, second, 1, now)?.total).toBe(1);
  const row = work(file, (db) =>
    db
      .prepare(
        "SELECT count(*) AS n FROM web_sessions WHERE revoked_at_ms=? AND user_id=?",
      )
      .get(now, admin),
  );
  expect(row?.n).toBe(39);
  expect(
    work(file, (db) =>
      db
        .prepare(
          "SELECT count(*) AS n FROM web_sessions WHERE revoked_at_ms IS NULL AND user_id=?",
        )
        .get(admin),
    )?.n,
  ).toBe(0);
});
test("failure of the writer rolls back the entire global operation", () => {
  const file = fixture();
  work(file, (db) =>
    db.exec(
      "CREATE TRIGGER fixture_abort BEFORE UPDATE OF revoked_at_ms ON web_sessions WHEN OLD.id='" +
        idFor(10) +
        "' BEGIN SELECT RAISE(ABORT,'fixture'); END",
    ),
  );
  expect(() => revoke(file, admin, digest, { all: true }, now)).toThrow();
  expect(list(file, admin, digest, 1, now)?.total).toBe(36);
  expect(list(file, other, second, 1, now)?.total).toBe(1);
});

test("startup lease captures the digest and target, and denies access after closure", async () => {
  const file = fixture();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  const lease = await acquireStartupDatabase(file);
  try {
    expect(lease.status).toBe("verified");
    if (lease.status !== "verified") throw Error("fixture startup lease");
    const key = Buffer.from(digest);
    const pending = lease.readLocalWebSessions(admin, key, 1);
    key.fill(0);
    expect((await pending)?.total).toBe(36);
    expect(await lease.readLocalWebSessions(admin, key, 1)).toBeNull();
    expect(
      await lease.readLocalWebSessions(admin, Buffer.alloc(31), 1),
    ).toBeNull();
    const target = { id: idFor(3) },
      revocationKey = Buffer.from(digest);
    const op = lease.revokeLocalWebSessions(admin, revocationKey, target);
    target.id = idFor(2);
    revocationKey.fill(0);
    expect(await op).toEqual({ current: false, changed: 1 });
    expect(
      await lease.revokeLocalWebSessions(admin, digest, { id: idFor(3) }),
    ).toEqual({ current: false, changed: 0 });
    expect((await lease.readLocalWebSessions(other, second, 1))?.total).toBe(1);
    await lease.release();
    expect(await lease.readLocalWebSessions(admin, digest, 1)).toBeNull();
    expect(
      await lease.revokeLocalWebSessions(admin, digest, { all: true }),
    ).toBeNull();
  } finally {
    if (lease.status === "verified") await lease.release();
    clock.mockRestore();
  }
});
test("loss of the confirmed MFA proof or malformed target cannot revoke an account", () => {
  const file = fixture();
  const bad = [
    {},
    null,
    { all: false },
    { all: true, id: idFor(1) },
    { id: idFor(1), userId: other },
  ];
  for (const target of bad)
    expect(revoke(file, admin, digest, target as never, now)).toBeNull();
  work(file, (db) =>
    db
      .prepare(
        "UPDATE totp_factors SET confirmed_at_ms=NULL,last_accepted_step=NULL WHERE user_id=?",
      )
      .run(admin),
  );
  expect(list(file, admin, digest, 1, now)).toBeNull();
  expect(revoke(file, admin, digest, { all: true }, now)).toBeNull();
  expect(list(file, other, second, 1, now)?.total).toBe(1);
});

test("foreground activity advances only the live owner's recorded time, never expiry", () => {
  const file = fixture(),
    day = 86400000,
    expiry = now + 29 * day;
  work(file, (db) =>
    db
      .prepare("UPDATE web_sessions SET absolute_expires_at_ms=? WHERE id=?")
      .run(expiry, idFor(1)),
  );
  const state = () =>
    work(file, (db) =>
      db
        .prepare(
          "SELECT last_activity_at_ms,absolute_expires_at_ms FROM web_sessions WHERE id=?",
        )
        .get(idFor(1)),
    );
  expect(touch(file, admin, second, now)).toBe(false);
  expect(touch(file, admin, digest, now)).toBe(true);
  expect(state()).toEqual({
    last_activity_at_ms: now - 1000,
    absolute_expires_at_ms: expiry,
  });
  expect(touch(file, admin, digest, now + 60000)).toBe(true);
  expect(state()).toEqual({
    last_activity_at_ms: now + 60000,
    absolute_expires_at_ms: expiry,
  });
  expect(touch(file, admin, digest, now + 59999)).toBe(false);
  expect(touch(file, admin, digest, now + 60000 + day)).toBe(false);
  expect(touch(file, admin, digest, expiry)).toBe(false);
  expect(
    revoke(file, admin, digest, { all: true }, now + 60000),
  ).not.toBeNull();
  expect(touch(file, admin, digest, now + 60001)).toBe(false);
  expect(state()?.absolute_expires_at_ms).toBe(expiry);
});
test("activity can keep a prolonged session alive without moving the thirty-day boundary", () => {
  const file = fixture(),
    day = 86400000;
  const created = now - 2000,
    expiry = created + 30 * day;
  work(file, (db) =>
    db
      .prepare("UPDATE web_sessions SET absolute_expires_at_ms=? WHERE id=?")
      .run(expiry, idFor(1)),
  );
  for (let i = 1; i <= 29; i++)
    expect(touch(file, admin, digest, now + i * (day - 60000))).toBe(true);
  expect(touch(file, admin, digest, expiry)).toBe(false);
  expect(
    work(file, (db) =>
      db
        .prepare("SELECT absolute_expires_at_ms FROM web_sessions WHERE id=?")
        .get(idFor(1)),
    )?.absolute_expires_at_ms,
  ).toBe(expiry);
});
