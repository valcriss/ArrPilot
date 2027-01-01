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
import { openOfflineAccountAdministration } from "./offline-account-admin.js";
import { createWebLoginPasswordProofs } from "./web-password-factor.js";
import { readArrReadScopeUnderStartupLease } from "./arr-read-scope.js";

const at = 1800000000000;
const admin = "fixture-admin",
  email = "admin@fixture.invalid",
  password = "An explicitly fictitious admin password";
const other = "fixture-other",
  otherEmail = "other@fixture.invalid",
  newEmail = "new@fixture.invalid",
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
      openOfflineAccountAdministration(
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
        "SELECT actor_id,target_id,action,target_role,observed_at_ms FROM offline_account_admin_events ORDER BY observed_at_ms,id",
      )
      .all(),
  }));
}
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "arrpilot-account-admin-fixture-"));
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

test("offline admission refuses a competing maintenance lease without changing account state", async () => {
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

  expect(snapshot(f.file)).toEqual(before);
});

test.each([
  { name: "password", pass: "invalid fixture password", code: codeAt(42, at) },
  { name: "authenticator", pass: password, code: "bad-code" },
])(
  "offline administration rejects an invalid $name without changing accounts",
  async ({ pass, code }) => {
    const f = fixture(),
      before = snapshot(f.file);
    const c = await f.open();
    try {
      expect(await c.begin(email, pass, code, vault.open)).toBe(false);
    } finally {
      await c.close();
    }
    expect(snapshot(f.file)).toEqual(before);
  },
);

test.each([
  { name: "existing account", target: otherEmail, role: "observer" },
  { name: "custom role", target: newEmail, role: "custom" },
  {
    name: "NUL in identity",
    target: "bad\u0000@fixture.invalid",
    role: "user",
  },
  {
    name: "control character in identity",
    target: "bad\u0001@fixture.invalid",
    role: "observer",
  },
  { name: "self", target: email, role: "administrator" },
])(
  "offline creation refuses $name without changing account state",
  async ({ target, role }) => {
    const f = fixture(),
      before = snapshot(f.file);
    const c = await f.open();
    try {
      expect(await c.begin(email, password, codeAt(42, at), vault.open)).toBe(
        true,
      );
      expect(await c.prepareAccount(target, role, newPassword)).toBeNull();
    } finally {
      await c.close();
    }
    expect(snapshot(f.file)).toEqual(before);
  },
);

test("cancelled staged account preserves all account state", async () => {
  const f = fixture(),
    before = snapshot(f.file);
  const c = await f.open();
  try {
    expect(await c.begin(email, password, codeAt(42, at), vault.open)).toBe(
      true,
    );
    const target = await c.prepareAccount(newEmail, "observer", newPassword);
    expect(target).not.toBeNull();
    if (!target) throw Error("fixture preparation");
    expect(
      await c.stageAccount(
        seal(target.userId, "target-factor", 47),
        vault.open,
      ),
    ).toBe(true);
    expect(snapshot(f.file)).toEqual(before);
    f.signal.abort();
    expect(await c.confirmAccount(codeAt(47, at), vault.open)).toBe(false);
  } finally {
    await c.close();
  }
  expect(snapshot(f.file)).toEqual(before);
});

const roles = ["user", "observer", "administrator"] as const;

async function createConfirmedAccount(selectedRole: (typeof roles)[number]) {
  const f = fixture(),
    before = snapshot(f.file),
    c = await f.open();
  try {
    expect(await c.begin(email, password, codeAt(42, at), vault.open)).toBe(
      true,
    );
    const target = await c.prepareAccount(newEmail, selectedRole, newPassword);
    if (!target) throw Error("target missing");
    const targetId = target.userId;
    expect(
      await c.stageAccount(seal(targetId, "target-factor", 47), vault.open),
    ).toBe(true);
    expect(snapshot(f.file)).toEqual(before);
    expect(await c.confirmAccount(codeAt(47, at), vault.open)).toBe(true);
    expect(await c.confirmAccount(codeAt(47, at), vault.open)).toBe(false);
    return { f, before, targetId };
  } finally {
    await c.close();
  }
}

test.each(roles)(
  "creates a confirmed %s account atomically without source grants",
  async (selectedRole) => {
    const { f, before, targetId } = await createConfirmedAccount(selectedRole);
    const after = snapshot(f.file);
    expect(after.accounts.find((v) => v.id === targetId)).toMatchObject({
      email_normalized: newEmail,
      role_key: selectedRole,
      is_active: 1,
    });
    expect(
      await verifyPassword(
        newPassword,
        after.credentials.find((v) => v.user_id === targetId)?.password_hash,
      ),
    ).toBe(true);
    expect(after.factors.find((v) => v.user_id === targetId)).toMatchObject({
      confirmed_at_ms: at,
      last_accepted_step: Math.floor(at / 30000),
    });
    expect(
      after.factors.find((v) => v.user_id === admin)?.last_accepted_step,
    ).toBe(Math.floor(at / 30000));
    expect(after.rights).toEqual(before.rights);
    expect(after.sessions).toEqual(before.sessions);
    expect(after.prod).toEqual(before.prod);
    expect(after.events).toEqual([
      {
        actor_id: admin,
        target_id: targetId,
        action: "account-created",
        target_role: selectedRole,
        observed_at_ms: at,
      },
    ]);
  },
);
test.each(roles)(
  "rejects replay of the administrator proof after creating a %s account",
  async (selectedRole) => {
    const { f } = await createConfirmedAccount(selectedRole);
    const replay = await f.open();
    try {
      expect(
        await replay.begin(email, password, codeAt(42, at), vault.open),
      ).toBe(false);
    } finally {
      await replay.close();
    }
  },
);
test.each(roles)(
  "new %s account can complete normal login without source grants",
  async (selectedRole) => {
    const { f, targetId } = await createConfirmedAccount(selectedRole);
    const lock = await acquireDatabaseMaintenance(f.file);
    try {
      expect(
        await readArrReadScopeUnderStartupLease(lock.database, targetId),
      ).toEqual([]);
      const proof = createWebLoginPasswordProofs(
        lock.database,
        async (op) => op(),
        () => 1,
        () => at + 30000,
      );
      const attempt = {};
      const challenge = await proof.issue(attempt, newEmail, newPassword);
      if (!challenge) throw Error("new account login rejected");
      expect(
        await proof.completeTotp(
          attempt,
          challenge,
          codeAt(47, at + 30000),
          vault.open,
        ),
      ).toEqual({ token: expect.stringMatching(/^ws1_/u) });
    } finally {
      await lock.release();
    }
  },
);
test("disabling another administrator revokes only its access; self/last administrator cannot be disabled", async () => {
  const f = fixture(),
    before = snapshot(f.file);
  let c = await f.open();
  try {
    expect(await c.begin(email, password, codeAt(42, at), vault.open)).toBe(
      true,
    );
    expect(await c.disableAccount(email)).toBe(false);
  } finally {
    await c.close();
  }
  expect(snapshot(f.file)).toEqual(before);
  c = await f.open();
  try {
    expect(await c.begin(email, password, codeAt(42, at), vault.open)).toBe(
      true,
    );
    expect(await c.disableAccount(otherEmail)).toBe(true);
    expect(await c.disableAccount(otherEmail)).toBe(false);
  } finally {
    await c.close();
  }
  const after = snapshot(f.file);
  expect(after.accounts.find((v) => v.id === other)?.is_active).toBe(0);
  expect(after.accounts.find((v) => v.id === admin)?.is_active).toBe(1);
  expect(after.sessions.find((v) => v.user_id === other)?.revoked_at_ms).toBe(
    at,
  );
  expect(
    after.sessions.find((v) => v.user_id === admin)?.revoked_at_ms,
  ).toBeNull();
  for (const kind of ["prod", "legacy"] as const) {
    expect(after[kind].find((v) => v.user_id === other)?.revoked).toBe(1);
    expect(after[kind].find((v) => v.user_id === admin)?.revoked).toBe(0);
  }
  expect(after.rights).toEqual(before.rights);
  expect(after.events).toEqual([
    {
      actor_id: admin,
      target_id: other,
      action: "account-disabled",
      target_role: "administrator",
      observed_at_ms: at,
    },
  ]);
  f.advance(30000);
  c = await f.open();
  try {
    expect(
      await c.begin(email, password, codeAt(42, at + 30000), vault.open),
    ).toBe(true);
    expect(await c.disableAccount(email)).toBe(false);
  } finally {
    await c.close();
  }
  expect(snapshot(f.file)).toEqual(after);
  const lock = await acquireDatabaseMaintenance(f.file);
  try {
    expect(
      await readArrReadScopeUnderStartupLease(lock.database, other),
    ).toBeNull();
    const proof = createWebLoginPasswordProofs(
      lock.database,
      async (op) => op(),
      () => 1,
      () => at + 30000,
    );
    expect(await proof.issue({}, otherEmail, password)).toBeNull();
  } finally {
    await lock.release();
  }
});

test("audit failure after creation rolls back actor code, target account, factor and security event", async () => {
  const f = fixture(),
    before = snapshot(f.file),
    c = await f.open();
  try {
    expect(await c.begin(email, password, codeAt(42, at), vault.open)).toBe(
      true,
    );
    const target = await c.prepareAccount(newEmail, "user", newPassword);
    if (!target) throw Error("fixture target");
    expect(
      await c.stageAccount(
        seal(target.userId, "target-factor", 47),
        vault.open,
      ),
    ).toBe(true);
    dbWork(f.file, (db) =>
      db.exec(
        "CREATE TRIGGER fixture_abort_account BEFORE INSERT ON offline_account_admin_events BEGIN SELECT RAISE(ABORT,'fixture');END",
      ),
    );
    expect(await c.confirmAccount(codeAt(47, at), vault.open)).toBe(false);
    expect(snapshot(f.file)).toEqual(before);
    dbWork(f.file, (db) => db.exec("DROP TRIGGER fixture_abort_account"));
  } finally {
    await c.close();
  }
  expect(snapshot(f.file)).toEqual(before);
});
