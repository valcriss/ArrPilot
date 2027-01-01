import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeAll, afterAll, expect, test } from "vitest";
import {
  createSecretEnvelope,
  hashPassword,
  verifyPassword,
} from "@arrpilot/security";
import { applyMigrations } from "../test/prisma-fixture.mjs";
import { enableDatabaseWal } from "./wal-maintenance.mjs";
import { acquireDatabaseMaintenance } from "./maintenance-lock.mjs";
import { openOfflinePasswordRecovery } from "./offline-password-recovery.js";
import { createWebLoginPasswordProofs } from "./web-password-factor.js";

const at = 1800000000000;
const admin = "fixture-admin",
  email = "admin@fixture.invalid",
  password = "An explicitly fictitious admin password";
const other = "fixture-other",
  otherEmail = "other@fixture.invalid",
  newPassword = "An explicitly fictitious recipient password";
const source = "arr-00000000-0000-4000-8000-000000000001";
const vault = createSecretEnvelope(
  "installation-v1",
  new Map([["installation-v1", Buffer.alloc(32, 54)]]),
);
let root: string,
  baseline: string,
  n = 0;
function seal(ownerId: string, factorId: string, byte: number) {
  const seed = Buffer.alloc(20, byte);
  try {
    const secretEnvelope = vault.seal(seed, {
      purpose: "totp",
      ownerId,
      recordId: factorId,
    });
    if (!secretEnvelope) throw Error("fixture");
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
  const signal = new AbortController();
  return {
    file,
    signal,
    advance: (ms: number) => {
      mono += ms;
      wall += ms;
    },
    open: () =>
      openOfflinePasswordRecovery(
        file,
        signal.signal,
        () => wall,
        () => mono,
      ),
  };
}
function snapshot(file: string) {
  return dbWork(file, (db) => ({
    accounts: db
      .prepare(
        "SELECT id,email_normalized,is_active,role_key FROM user_accounts ORDER BY id",
      )
      .all(),
    credentials: db
      .prepare("SELECT * FROM account_password_credentials ORDER BY user_id")
      .all(),
    factors: db.prepare("SELECT * FROM totp_factors ORDER BY user_id").all(),
    sessions: db
      .prepare(
        "SELECT user_id,revoked_at_ms FROM web_sessions ORDER BY user_id",
      )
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
    rights: db
      .prepare("SELECT * FROM arr_instance_grants ORDER BY user_id")
      .all(),
    events: db
      .prepare(
        "SELECT user_id,code,observed_at_ms FROM arr_account_security_notifications ORDER BY observed_at_ms,id",
      )
      .all(),
  }));
}
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "arrpilot-password-recovery-fixture-"));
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
      [admin, email, "admin-factor", 42, "admin-session", "a"],
      [other, otherEmail, "other-factor", 43, "other-session", "b"],
    ] as const) {
      db.prepare(
        "INSERT INTO user_accounts VALUES(?,?,1,?,CURRENT_TIMESTAMP)",
      ).run(id, address, id === admin ? "administrator" : "observer");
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
      db.prepare(
        "INSERT INTO oauth_production_read_grants VALUES(?,?,?,'manual-client',?,?,'library:read',?,?,?,0)",
      ).run(
        h.repeat(64),
        "c".repeat(64),
        "d".repeat(64),
        sid,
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

test("host-only recovery requires exclusive maintenance, a fresh code and the existing key", async () => {
  const f = fixture(),
    before = snapshot(f.file);
  const lock = await acquireDatabaseMaintenance(f.file);
  try {
    await expect(f.open()).rejects.toMatchObject({
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
  } finally {
    await lock.release();
  }
  const wrongVault = createSecretEnvelope(
    "installation-v1",
    new Map([["installation-v1", Buffer.alloc(32, 99)]]),
  );
  for (const [identity, code, open] of [
    [email, "bad-code", vault.open],
    [email, codeAt(42, at - 30000), vault.open],
    [email, codeAt(42, at), wrongVault.open],
    ["missing@fixture.invalid", codeAt(42, at), vault.open],
    ["bad\u0000@fixture.invalid", codeAt(42, at), vault.open],
  ] as const) {
    const c = await f.open();
    try {
      expect(await c.begin(identity, code, open)).toBe(false);
      expect(await c.begin(email, codeAt(42, at), vault.open)).toBe(false);
      expect(await c.replace(newPassword)).toBe(false);
    } finally {
      await c.close();
    }
  }
  expect(snapshot(f.file)).toEqual(before);
});
test("confirmation, cancellation, expiry, an unchanged password and stale bindings never mutate state", async () => {
  const f = fixture(),
    before = snapshot(f.file);
  for (const pass of [null, "short", password]) {
    const c = await f.open();
    try {
      expect(await c.begin(email, codeAt(42, at), vault.open)).toBe(true);
      if (pass !== null) expect(await c.replace(pass)).toBe(false);
    } finally {
      await c.close();
    }
    expect(snapshot(f.file)).toEqual(before);
  }
  const c = await f.open();
  try {
    expect(await c.begin(email, codeAt(42, at), vault.open)).toBe(true);
    f.advance(120000);
    expect(await c.replace(newPassword)).toBe(false);
  } finally {
    await c.close();
  }
  expect(snapshot(f.file)).toEqual(before);
  const g = fixture(),
    d = await g.open();
  try {
    expect(await d.begin(email, codeAt(42, at), vault.open)).toBe(true);
    dbWork(g.file, (db) =>
      db.prepare("UPDATE user_accounts SET is_active=0 WHERE id=?").run(admin),
    );
    const changed = snapshot(g.file);
    expect(await d.replace(newPassword)).toBe(false);
    expect(snapshot(g.file)).toEqual(changed);
  } finally {
    await d.close();
  }
});
test.each([
  [admin, email, 42],
  [other, otherEmail, 43],
] as const)(
  "confirmed account %s resets its own password without changing source rights or another account",
  async (id, address, byte) => {
    const f = fixture(),
      before = snapshot(f.file),
      c = await f.open();
    try {
      expect(await c.begin(address, codeAt(byte, at), vault.open)).toBe(true);
      expect(await c.replace(newPassword)).toBe(true);
      expect(await c.replace(password)).toBe(false);
    } finally {
      await c.close();
    }
    const after = snapshot(f.file);
    expect(after.accounts).toEqual(before.accounts);
    expect(after.rights).toEqual(before.rights);
    const sameOther = (
      rows: Record<string, unknown>[],
      prior: Record<string, unknown>[],
    ) =>
      expect(rows.filter((x) => x.user_id !== id)).toEqual(
        prior.filter((x) => x.user_id !== id),
      );
    sameOther(after.credentials, before.credentials);
    sameOther(after.factors, before.factors);
    sameOther(after.sessions, before.sessions);
    sameOther(after.prod, before.prod);
    sameOther(after.legacy, before.legacy);
    const credential = after.credentials.find((x) => x.user_id === id)!;
    expect(
      await verifyPassword(newPassword, String(credential.password_hash)),
    ).toBe(true);
    expect(
      await verifyPassword(password, String(credential.password_hash)),
    ).toBe(false);
    expect(credential.updated_at_ms).toBe(at);
    expect(after.factors.find((x) => x.user_id === id)).toEqual({
      ...before.factors.find((x) => x.user_id === id),
      last_accepted_step: Math.floor(at / 30000),
    });
    expect(after.sessions.find((x) => x.user_id === id)?.revoked_at_ms).toBe(
      at,
    );
    expect(after.prod.find((x) => x.user_id === id)?.revoked).toBe(1);
    expect(after.legacy.find((x) => x.user_id === id)?.revoked).toBe(1);
    expect(after.events).toEqual([
      { user_id: id, code: "password-reset-local", observed_at_ms: at },
    ]);
    const next = await f.open();
    try {
      expect(await next.begin(address, codeAt(byte, at), vault.open)).toBe(
        false,
      );
    } finally {
      await next.close();
    }
    const lock = await acquireDatabaseMaintenance(f.file);
    try {
      const proofs = createWebLoginPasswordProofs(
        lock.database,
        async (work) => work(),
        () => 100,
        () => at + 30000,
      );
      expect(await proofs.issue({}, address, password)).toBeNull();
      const attempt = {};
      const challenge = await proofs.issue(attempt, address, newPassword);
      if (!challenge)
        throw Error("updated credential did not admit a fresh login");
      expect(
        await proofs.completeTotp(
          attempt,
          challenge,
          codeAt(byte, at + 30000),
          vault.open,
        ),
      ).toEqual({ token: expect.stringMatching(/^ws1_/u) });
    } finally {
      await lock.release();
    }
  },
);
test("failed evidence insert rolls back credential, factor step, sessions, grants and owner history", async () => {
  const f = fixture(),
    before = snapshot(f.file);
  dbWork(f.file, (db) =>
    db.exec(
      "CREATE TRIGGER fixture_abort_password_reset BEFORE INSERT ON arr_account_security_notifications BEGIN SELECT RAISE(ABORT,'fixture rollback'); END",
    ),
  );
  const c = await f.open();
  try {
    expect(await c.begin(email, codeAt(42, at), vault.open)).toBe(true);
    expect(await c.replace(newPassword)).toBe(false);
  } finally {
    await c.close();
  }
  expect(snapshot(f.file)).toEqual(before);
});
test("disabled or unconfirmed identities and abort cannot use the local recovery ceremony", async () => {
  for (const sql of [
    "UPDATE user_accounts SET is_active=0 WHERE id='fixture-admin'",
    "UPDATE totp_factors SET confirmed_at_ms=NULL,last_accepted_step=NULL WHERE user_id='fixture-admin'",
  ]) {
    const f = fixture();
    dbWork(f.file, (db) => db.exec(sql));
    const before = snapshot(f.file),
      c = await f.open();
    try {
      expect(await c.begin(email, codeAt(42, at), vault.open)).toBe(false);
      expect(await c.replace(newPassword)).toBe(false);
    } finally {
      await c.close();
    }
    expect(snapshot(f.file)).toEqual(before);
  }
  const f = fixture(),
    before = snapshot(f.file),
    c = await f.open();
  try {
    expect(await c.begin(email, codeAt(42, at), vault.open)).toBe(true);
    f.signal.abort();
    expect(await c.replace(newPassword)).toBe(false);
  } finally {
    await c.close();
  }
  expect(snapshot(f.file)).toEqual(before);
});
