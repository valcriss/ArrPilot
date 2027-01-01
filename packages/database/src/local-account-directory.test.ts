import {
  seedFictionalPasswordCredential,
  recordFictionalMfaSession,
} from "../test/fictional-mfa-session.mjs";
import { Buffer } from "node:buffer";
import { mkdtempSync, rmSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeAll, afterAll, expect, test } from "vitest";
import { createSecretEnvelope } from "@arrpilot/security";
import { applyMigrations } from "../test/prisma-fixture.mjs";
import { readLocalAccountDirectoryUnderLease } from "./local-account-directory.js";
import { enableDatabaseWal } from "./wal-maintenance.mjs";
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
  dir = mkdtempSync(join(tmpdir(), "arrpilot-account-directory-"));
  baseline = join(dir, "baseline.sqlite");
  applyMigrations(baseline);
  await enableDatabaseWal(baseline);
  work(baseline, (db) => {
    db.exec("PRAGMA foreign_keys=ON");
    const account = db.prepare(
        "INSERT INTO user_accounts VALUES(?,?,?,?,CURRENT_TIMESTAMP)",
      ),
      factor = db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,?)"),
      session = db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)");
    account.run(admin, "admin@fixture.invalid", 1, "administrator");
    account.run(other, "observer@fixture.invalid", 1, "observer");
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
      seedFictionalPasswordCredential(db, id, now - 30000);
      session.run(
        id + "-session",
        id,
        token,
        now - 2000,
        now - 1000,
        now + 60000,
      );
      recordFictionalMfaSession(db, id, id + "-session");
    }
    for (let i = 0; i < 55; i++) {
      const id = `fixture-${i.toString().padStart(2, "0")}`;
      account.run(id, `${id}@fixture.invalid`, i % 2 === 0 ? 1 : 0, "user");
      if (i === 0)
        factor.run(id + "-factor", id, envelope(id), now - 1000, null, null);
    }
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  });
}, 90000);
afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});
test("exact active administrator sees bounded ordered safe rows including disabled and MFA state", () => {
  const file = fixture(),
    first = readLocalAccountDirectoryUnderLease(file, admin, digest, 1, now),
    secondPage = readLocalAccountDirectoryUnderLease(
      file,
      admin,
      digest,
      2,
      now,
    );
  expect(first?.total).toBe(57);
  expect(first?.items).toHaveLength(50);
  expect(secondPage?.items).toHaveLength(7);
  expect(first?.items[0]).toEqual({
    email: "admin@fixture.invalid",
    role: "administrator",
    builtinRole: true,
    active: true,
    mfa: "confirmed",
    self: true,
  });
  expect(first?.items[1]).toEqual({
    email: "fixture-00@fixture.invalid",
    role: "user",
    builtinRole: true,
    active: true,
    mfa: "pending",
    self: false,
  });
  expect(first?.items[2]).toMatchObject({
    email: "fixture-01@fixture.invalid",
    active: false,
    mfa: "missing",
  });
  expect(secondPage?.items.at(-1)).toMatchObject({
    email: "observer@fixture.invalid",
    role: "observer",
    mfa: "confirmed",
    self: false,
  });
  expect(
    new Set([...first!.items, ...secondPage!.items].map((row) => row.email))
      .size,
  ).toBe(57);
  expect(JSON.stringify(first)).not.toMatch(
    /fixture-admin|secret-envelope|digest|password|token/i,
  );
  expect(
    readLocalAccountDirectoryUnderLease(file, admin, digest, 3, now),
  ).toEqual({ page: 3, total: 57, items: [] });
});
test("observer, unknown actor, wrong or mismatched digest, invalid page and clock are denied", () => {
  const file = fixture();
  for (const [actor, key, page, time] of [
    [other, second, 1, now],
    [admin, second, 1, now],
    ["missing", digest, 1, now],
    [admin, Buffer.alloc(31), 1, now],
    [admin, digest, 0, now],
    [admin, digest, 10000, now],
    [admin, digest, 1, 0],
  ] as const)
    expect(
      readLocalAccountDirectoryUnderLease(file, actor, key, page, time),
    ).toBeNull();
});
test.each([
  "UPDATE user_accounts SET is_active=0 WHERE id='fixture-admin'",
  "UPDATE user_accounts SET role_key='observer' WHERE id='fixture-admin'",
  "UPDATE web_sessions SET revoked_at_ms=last_activity_at_ms WHERE user_id='fixture-admin'",
  "UPDATE web_sessions SET absolute_expires_at_ms=1800000000000 WHERE user_id='fixture-admin'",
  "UPDATE totp_factors SET confirmed_at_ms=NULL,last_accepted_step=NULL WHERE user_id='fixture-admin'",
])(
  "authoritative role, session or confirmation change fences directory access: %s",
  (sql) => {
    const file = fixture();
    expect(
      readLocalAccountDirectoryUnderLease(file, admin, digest, 1, now),
    ).not.toBeNull();
    work(file, (db) => db.exec(sql));
    expect(
      readLocalAccountDirectoryUnderLease(file, admin, digest, 1, now),
    ).toBeNull();
  },
);
