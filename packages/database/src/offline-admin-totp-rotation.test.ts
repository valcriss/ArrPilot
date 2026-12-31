import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  createSecretEnvelope,
  hashPassword,
  matchTotpStep,
} from "@arrpilot/security";
import { applyMigrations } from "../test/prisma-fixture.mjs";
import { enableDatabaseWal } from "./wal-maintenance.mjs";
import { acquireDatabaseMaintenance } from "./maintenance-lock.mjs";
import { openOfflineAdminTotpRotation } from "./offline-admin-totp-rotation.js";

const email = "rotation-owner@fixture.invalid";
const password = "An explicitly fictitious rotation password";
const other = "fixture-other-owner";
const user = "fixture-owner";
const at = 1800000000000;
const prior = "fixture-old-factor",
  next = "fixture-new-factor",
  otherFactor = "fixture-other-factor";
const source = "arr-00000000-0000-4000-8000-000000000001";
const vault = createSecretEnvelope(
  "installation-v1",
  new Map([["installation-v1", Buffer.alloc(32, 54)]]),
);
const wrongVault = createSecretEnvelope(
  "installation-v1",
  new Map([["installation-v1", Buffer.alloc(32, 55)]]),
);
let root: string;
let baseline: string;
let n = 0;
function seal(ownerId: string, factorId: string, byte: number) {
  const seed = Buffer.alloc(20, byte);
  try {
    const secretEnvelope = vault.seal(seed, {
      purpose: "totp",
      ownerId,
      recordId: factorId,
    });
    if (!secretEnvelope) throw Error("fixture sealing failed");
    return { ownerId, factorId, secretEnvelope };
  } finally {
    seed.fill(0);
  }
}
function codeAt(byte: number, now: number) {
  const block = Buffer.alloc(8);
  block.writeBigUInt64BE(BigInt(Math.floor(now / 30000)));
  const seed = Buffer.alloc(20, byte);
  try {
    const mac = createHmac("sha1", seed).update(block).digest();
    try {
      return String(
        (mac.readUInt32BE(mac[mac.length - 1]! & 15) & 0x7fffffff) % 1000000,
      ).padStart(6, "0");
    } finally {
      mac.fill(0);
    }
  } finally {
    seed.fill(0);
  }
}
function dbWork<T>(file: string, work: (db: DatabaseSync) => T) {
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    return work(db);
  } finally {
    db.close();
  }
}
function fixture() {
  const file = join(root, "case-" + ++n + ".db");
  copyFileSync(baseline, file);
  let mono = 100,
    wall = at;
  const controller = new AbortController();
  return {
    file,
    controller,
    advance: (ms: number) => {
      mono += ms;
      wall += ms;
    },
    open: () =>
      openOfflineAdminTotpRotation(
        file,
        controller.signal,
        () => wall,
        () => mono,
      ),
  };
}
function inspect(file: string) {
  return dbWork(file, (db) => ({
    factors: db.prepare("SELECT * FROM totp_factors ORDER BY user_id").all(),
    sessions: db
      .prepare("SELECT id,user_id,revoked_at_ms FROM web_sessions ORDER BY id")
      .all(),
    prod: db
      .prepare(
        "SELECT user_id,revoked FROM oauth_production_read_grants ORDER BY user_id",
      )
      .all(),
    legacy: db
      .prepare(
        "SELECT user_id,revoked FROM oauth_read_consents ORDER BY user_id",
      )
      .all(),
    prodSources: db
      .prepare(
        "SELECT user_id,source_id FROM oauth_production_read_sources ORDER BY user_id",
      )
      .all(),
    legacySources: db
      .prepare(
        "SELECT user_id,source_id FROM oauth_read_consent_sources ORDER BY user_id",
      )
      .all(),
    rights: db
      .prepare("SELECT * FROM arr_instance_grants ORDER BY user_id")
      .all(),
    events: db
      .prepare(
        "SELECT user_id,code,observed_at_ms FROM arr_account_security_notifications ORDER BY user_id",
      )
      .all(),
  }));
}
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "arrpilot-rotation-test-"));
  baseline = join(root, "baseline.db");
  applyMigrations(baseline);
  await enableDatabaseWal(baseline);
  const hash = await hashPassword(password);
  dbWork(baseline, (db) => {
    db.exec("PRAGMA foreign_keys=ON");
    db.prepare(
      "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'sonarr','Fixture',0)",
    ).run(source);
    for (const [id, address, factor, byte, sid, h] of [
      [user, email, prior, 42, "fixture-session", "a"],
      [
        other,
        "rotation-other@fixture.invalid",
        otherFactor,
        43,
        "other-session",
        "b",
      ],
    ] as const) {
      db.prepare(
        "INSERT INTO user_accounts VALUES(?,?,1,'administrator',CURRENT_TIMESTAMP)",
      ).run(id, address);
      db.prepare("INSERT INTO account_password_credentials VALUES(?,?,?)").run(
        id,
        hash,
        at - 60000,
      );
      db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,?)").run(
        factor,
        id,
        seal(id, factor, byte).secretEnvelope,
        at - 60000,
        at - 30000,
        Math.floor((at - 30000) / 30000),
      );
      db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
        sid,
        id,
        Buffer.alloc(32, byte),
        at - 2000,
        at - 1000,
        at + 60000,
      );
      db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,'read')").run(
        id,
        source,
      );
      db.prepare("INSERT INTO oauth_read_consents VALUES(?,?,?,?,?,?,?,0)").run(
        h.repeat(64),
        "c".repeat(64),
        "d".repeat(64),
        sid,
        id,
        at - 1000,
        at + 60000,
      );
      db.prepare("INSERT INTO oauth_read_consent_sources VALUES(?,?,?)").run(
        h.repeat(64),
        id,
        source,
      );
      // Production grants may outlive removal of the approving session.
      db.prepare(
        "INSERT INTO oauth_production_read_grants VALUES(?,?,?,'manual-client',?,?,'library:read',?,?,?,0)",
      ).run(
        h.repeat(64),
        "c".repeat(64),
        "d".repeat(64),
        id === user ? "previously-removed-session" : sid,
        id,
        at - 1000,
        at - 1000,
        at - 1000 + 7776000000,
      );
      db.prepare("INSERT INTO oauth_production_read_sources VALUES(?,?,?)").run(
        h.repeat(64),
        id,
        source,
      );
    }
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  });
}, 90000);
afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

test("offline-only admission rejects lock, invalid password and wrong key; no mutation", async () => {
  const f = fixture(),
    before = inspect(f.file);
  const lock = await acquireDatabaseMaintenance(f.file);
  try {
    await expect(f.open()).rejects.toMatchObject({
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
  } finally {
    await lock.release();
  }
  for (const [pass, open] of [
    ["invalid password value", vault.open],
    [password, wrongVault.open],
  ] as const) {
    const c = await f.open();
    try {
      expect(await c.begin(email, pass, open)).toBeNull();
      expect(await c.begin(email, password, vault.open)).toBeNull();
    } finally {
      await c.close();
    }
    expect(inspect(f.file)).toEqual(before);
  }
  const c = await f.open();
  try {
    expect(
      await c.begin("absent@fixture.invalid", password, vault.open),
    ).toBeNull();
  } finally {
    await c.close();
  }
  expect(inspect(f.file)).toEqual(before);
});

test("cancellation, replay of the same secret and expired proof do not replace the old factor", async () => {
  const f = fixture(),
    before = inspect(f.file);
  let c = await f.open();
  try {
    expect(await c.begin(email, password, vault.open)).toEqual({
      userId: user,
    });
    expect(await c.stage(seal(user, next, 42), vault.open)).toBe(false);
    expect(await c.confirm(codeAt(42, at), vault.open)).toBe(false);
  } finally {
    await c.close();
  }
  expect(inspect(f.file)).toEqual(before);
  c = await f.open();
  try {
    expect(await c.begin(email, password, vault.open)).toEqual({
      userId: user,
    });
    expect(await c.stage(seal(user, next, 47), vault.open)).toBe(true);
    expect(inspect(f.file)).toEqual(before);
    f.advance(120000);
    expect(await c.confirm(codeAt(47, at + 120000), vault.open)).toBe(false);
  } finally {
    await c.close();
  }
  expect(inspect(f.file)).toEqual(before);
  c = await f.open();
  try {
    expect(await c.begin(email, password, vault.open)).toEqual({
      userId: user,
    });
    expect(await c.stage(seal(user, next, 47), vault.open)).toBe(true);
    f.controller.abort();
    expect(await c.confirm(codeAt(47, at + 120000), vault.open)).toBe(false);
  } finally {
    await c.close();
  }
  expect(inspect(f.file)).toEqual(before);
});

test("confirmed replacement is one atomic transition; only owner sessions and OAuth grants revoked", async () => {
  const f = fixture(),
    before = inspect(f.file);
  const c = await f.open();
  try {
    expect(await c.begin(email, password, vault.open)).toEqual({
      userId: user,
    });
    expect(await c.stage(seal(user, next, 47), vault.open)).toBe(true);
    expect(inspect(f.file)).toEqual(before);
    const code = codeAt(47, at);
    const out = await Promise.all([
      c.confirm(code, vault.open),
      c.confirm(code, vault.open),
    ]);
    expect(out.sort()).toEqual([false, true]);
    expect(await c.confirm(code, vault.open)).toBe(false);
  } finally {
    await c.close();
  }
  const after = inspect(f.file);
  const current = after.factors.find((x) => x.user_id === user)!;
  expect(current).toMatchObject({
    id: next,
    user_id: user,
    confirmed_at_ms: at,
    last_accepted_step: Math.floor(at / 30000),
  });
  expect(after.factors.find((x) => x.user_id === other)).toEqual(
    before.factors.find((x) => x.user_id === other),
  );
  expect(after.sessions.find((x) => x.user_id === user)?.revoked_at_ms).toBe(
    at,
  );
  expect(after.sessions.find((x) => x.user_id === other)).toEqual(
    before.sessions.find((x) => x.user_id === other),
  );
  for (const key of ["legacy", "prod"] as const) {
    expect(after[key].find((x) => x.user_id === user)?.revoked).toBe(1);
    expect(after[key].find((x) => x.user_id === other)?.revoked).toBe(0);
  }
  for (const key of ["legacySources", "prodSources"] as const) {
    expect(after[key]).toEqual(before[key].filter((x) => x.user_id === other));
  }
  expect(after.rights).toEqual(before.rights);
  expect(after.events).toEqual([
    { user_id: user, code: "mfa-enrolled", observed_at_ms: at },
  ]);
  const seed = vault.open(String(current.secret_envelope), {
    ownerId: user,
    recordId: next,
    purpose: "totp",
  });
  if (!seed) throw Error("fixture factor missing");
  try {
    expect(
      matchTotpStep(
        seed,
        codeAt(47, at),
        at,
        BigInt(Number(current.last_accepted_step)),
      ),
    ).toBeNull();
    expect(
      matchTotpStep(
        seed,
        codeAt(47, at + 30000),
        at + 30000,
        BigInt(Number(current.last_accepted_step)),
      ),
    ).not.toBeNull();
  } finally {
    seed?.fill(0);
  }
});

test("constraint failure rolls back rotation, sessions, grants and security event", async () => {
  const f = fixture(),
    before = inspect(f.file),
    c = await f.open();
  try {
    expect(await c.begin(email, password, vault.open)).toEqual({
      userId: user,
    });
    expect(await c.stage(seal(user, otherFactor, 47), vault.open)).toBe(true);
    expect(await c.confirm(codeAt(47, at), vault.open)).toBe(false);
  } finally {
    await c.close();
  }
  expect(inspect(f.file)).toEqual(before);
});

test("failure recording the confirmed factor rolls back even prior session and OAuth revocations", async () => {
  const f = fixture(),
    before = inspect(f.file),
    c = await f.open();
  try {
    expect(await c.begin(email, password, vault.open)).toEqual({
      userId: user,
    });
    expect(await c.stage(seal(user, next, 47), vault.open)).toBe(true);
    // Inject a failure after admission, on this disposable fixture only.
    dbWork(f.file, (db) =>
      db.exec(
        "CREATE TRIGGER fixture_abort_rotation BEFORE INSERT ON arr_account_security_notifications BEGIN SELECT RAISE(ABORT,'fixture rollback'); END",
      ),
    );
    expect(await c.confirm(codeAt(47, at), vault.open)).toBe(false);
    expect(inspect(f.file)).toEqual(before);
    dbWork(f.file, (db) => db.exec("DROP TRIGGER fixture_abort_rotation"));
  } finally {
    await c.close();
  }
  expect(inspect(f.file)).toEqual(before);
});

test("wrong new code, changed old binding and close during password proof never authorize replacement", async () => {
  const f = fixture(),
    before = inspect(f.file);
  let c = await f.open();
  try {
    expect(await c.begin(email, password, vault.open)).toEqual({
      userId: user,
    });
    expect(await c.stage(seal(user, next, 47), vault.open)).toBe(true);
    expect(await c.confirm("not-a-code", vault.open)).toBe(false);
    expect(await c.confirm(codeAt(47, at), vault.open)).toBe(false);
  } finally {
    await c.close();
  }
  expect(inspect(f.file)).toEqual(before);
  c = await f.open();
  try {
    expect(await c.begin(email, password, vault.open)).toEqual({
      userId: user,
    });
    expect(await c.stage(seal(user, next, 47), vault.open)).toBe(true);
    // A competing actor ignoring the cooperative lock may change this row.
    // The test changes only the consumed step, not the factor or any grant.
    dbWork(f.file, (db) =>
      db
        .prepare(
          "UPDATE totp_factors SET last_accepted_step=last_accepted_step+1 WHERE user_id=?",
        )
        .run(user),
    );
    const changed = inspect(f.file);
    expect(await c.confirm(codeAt(47, at), vault.open)).toBe(false);
    expect(inspect(f.file)).toEqual(changed);
  } finally {
    await c.close();
  }
  const changed = inspect(f.file);
  c = await f.open();
  const proof = c.begin(email, password, vault.open);
  await c.close();
  expect(await proof).toBeNull();
  expect(inspect(f.file)).toEqual(changed);
  const missing = join(root, "no-installation.db");
  await expect(
    openOfflineAdminTotpRotation(missing, new AbortController().signal),
  ).rejects.toThrow("DATABASE_TOTP_ROTATION_UNAVAILABLE");
  expect(existsSync(missing)).toBe(false);
  expect(existsSync(missing + ".arrpilot-maintenance.lock")).toBe(false);
});
