import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeAll, afterAll, expect, test, vi } from "vitest";
import {
  createSecretEnvelope,
  hashPassword,
  verifyPassword,
} from "@arrpilot/security";
import { applyMigrations } from "../test/prisma-fixture.mjs";
import { enableDatabaseWal } from "./wal-maintenance.mjs";
import { acquireDatabaseMaintenance } from "./maintenance-lock.mjs";
import { acquireStartupDatabase } from "./startup-check.mjs";
import { openOfflineAccountAdministration } from "./offline-account-admin.js";
import { openOfflineInvitationRedemption } from "./offline-invitation-redemption.js";
import {
  invitationDigest,
  invitationLifetimeMs,
} from "./local-invitation-token.js";
import { createWebLoginPasswordProofs } from "./web-password-factor.js";
import { readArrReadScopeUnderStartupLease } from "./arr-read-scope.js";
import {
  backupLocalInstallation,
  restoreLocalInstallation,
} from "./local-recovery.mjs";
import { previewRestoreImpact } from "./local-recovery-impact.mjs";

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
    redeem: () =>
      openOfflineInvitationRedemption(
        file,
        signal.signal,
        () => wall,
        () => mono,
      ),
    now: () => wall,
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
    invitations: db
      .prepare(
        "SELECT * FROM offline_account_invitations ORDER BY email_normalized",
      )
      .all(),
    invitationEvents: db
      .prepare(
        "SELECT invitation_id,actor_id,action,role_key,observed_at_ms FROM offline_invitation_events ORDER BY observed_at_ms,rowid",
      )
      .all(),
    events: db
      .prepare(
        "SELECT actor_id,target_id,action,target_role,observed_at_ms FROM offline_account_admin_events ORDER BY observed_at_ms,id",
      )
      .all(),
  }));
}
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "arrpilot-invitations-fixture-"));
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

async function issue(
  f: ReturnType<typeof fixture>,
  target = newEmail,
  selectedRole = "observer",
) {
  const ceremony = await f.open();
  try {
    expect(
      await ceremony.begin(email, password, codeAt(42, f.now()), vault.open),
    ).toBe(true);
    const result = await ceremony.issueInvitation(target, selectedRole);
    if (!result) throw Error("fixture invitation was not issued");
    return result;
  } finally {
    await ceremony.close();
  }
}
async function stage(f: ReturnType<typeof fixture>, token: string) {
  const c = await f.redeem();
  const entry = await c.begin(token, vault.open);
  if (!entry) {
    await c.close();
    throw Error("fixture invitation rejected");
  }
  expect(entry.email).toBe(newEmail);
  expect(await c.preparePassword(newPassword)).toBe(true);
  expect(
    await c.stageAccount(
      seal(entry.userId, "recipient-factor", 47),
      vault.open,
    ),
  ).toBe(true);
  return { c, entry };
}
test("issued bearer is random and fixed to the identity and role, hashed only, 48h lifetime and exact actor TOTP", async () => {
  const f = fixture(),
    before = snapshot(f.file),
    result = await issue(f);
  expect(result.expiresAtMs).toBe(at + invitationLifetimeMs);
  expect(result.token).toMatch(/^ari1_[A-Za-z0-9_-]{43}$/u);
  expect(invitationDigest(result.token)).toMatch(/^[a-f0-9]{64}$/u);
  expect(invitationDigest(result.token + "=")).toBeNull();
  expect(invitationDigest("ws1_" + result.token.slice(5))).toBeNull();
  const after = snapshot(f.file);
  expect(after.invitations).toEqual([
    {
      id: expect.stringMatching(/^[a-f0-9-]{36}$/u),
      email_normalized: newEmail,
      token_digest: invitationDigest(result.token),
      issuer_id: admin,
      issuer_credential_at_ms: at - 60000,
      issuer_factor_id: "admin-factor",
      role_key: "observer",
      created_at_ms: at,
      expires_at_ms: at + invitationLifetimeMs,
    },
  ]);
  expect(after.invitationEvents).toEqual([
    {
      invitation_id: after.invitations[0]!.id,
      actor_id: admin,
      action: "issued",
      role_key: "observer",
      observed_at_ms: at,
    },
  ]);
  expect(JSON.stringify(after)).not.toContain(result.token);
  expect(after.accounts).toEqual(before.accounts);
  expect(after.credentials).toEqual(before.credentials);
  expect(after.rights).toEqual(before.rights);
  expect(after.sessions).toEqual(before.sessions);
  expect(after.events).toEqual(before.events);
  expect(
    after.factors.find((x) => x.user_id === admin)?.last_accepted_step,
  ).toBe(Math.floor(at / 30000));
  const replay = await f.open();
  try {
    expect(
      await replay.begin(email, password, codeAt(42, at), vault.open),
    ).toBe(false);
    expect(await replay.issueInvitation(newEmail, "administrator")).toBeNull();
  } finally {
    await replay.close();
  }
});
test("wrong or expired token, wrong key, cancellation and expired local proof do not create or consume an account", async () => {
  const f = fixture(),
    result = await issue(f),
    before = snapshot(f.file),
    wrongVault = createSecretEnvelope(
      "installation-v1",
      new Map([["installation-v1", Buffer.alloc(32, 99)]]),
    );
  const lock = await acquireDatabaseMaintenance(f.file);
  try {
    await expect(f.redeem()).rejects.toMatchObject({
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
  } finally {
    await lock.release();
  }
  for (const [token, open] of [
    ["invalid", vault.open],
    [result.token, wrongVault.open],
  ] as const) {
    const c = await f.redeem();
    try {
      expect(await c.begin(token, open)).toBeNull();
      expect(await c.begin(result.token, vault.open)).toBeNull();
    } finally {
      await c.close();
    }
  }
  const c = await f.redeem();
  try {
    expect(await c.begin(result.token, vault.open)).not.toBeNull();
  } finally {
    await c.close();
  }
  expect(snapshot(f.file)).toEqual(before);
  const staged = await stage(f, result.token);
  try {
    f.advance(120000);
    expect(await staged.c.confirmAccount(codeAt(47, f.now()), vault.open)).toBe(
      false,
    );
  } finally {
    await staged.c.close();
  }
  expect(snapshot(f.file)).toEqual(before);
  f.advance(invitationLifetimeMs - 120000);
  const expired = await f.redeem();
  try {
    expect(await expired.begin(result.token, vault.open)).toBeNull();
  } finally {
    await expired.close();
  }
  expect(snapshot(f.file)).toEqual(before);
});
async function redeemFixtureUser() {
  const f = fixture(),
    result = await issue(f, "new@fixture.invalid", "user"),
    before = snapshot(f.file);
  const { c, entry } = await stage(f, result.token);
  try {
    expect(entry.role).toBe("user");
    expect(await c.confirmAccount(codeAt(47, f.now()), vault.open)).toBe(true);
    expect(await c.confirmAccount(codeAt(47, f.now()), vault.open)).toBe(false);
  } finally {
    await c.close();
  }
  return { f, result, before, entry };
}
test("recipient proves its own authenticator before atomic creation, no implicit source grants and no replay", async () => {
  const { f, result, before, entry } = await redeemFixtureUser();
  const after = snapshot(f.file);
  expect(after.invitations).toEqual([]);
  expect(after.invitationEvents).toEqual([
    ...before.invitationEvents,
    {
      invitation_id: before.invitations[0]!.id,
      actor_id: entry.userId,
      action: "redeemed",
      role_key: "user",
      observed_at_ms: at,
    },
  ]);
  expect(after.accounts.find((x) => x.id === entry.userId)).toMatchObject({
    email_normalized: newEmail,
    role_key: "user",
    is_active: 1,
  });
  expect(after.rights).toEqual(before.rights);
  expect(after.sessions).toEqual(before.sessions);
  expect(after.prod).toEqual(before.prod);
  expect(
    await verifyPassword(
      newPassword,
      after.credentials.find((x) => x.user_id === entry.userId)?.password_hash,
    ),
  ).toBe(true);
  expect(after.factors.find((x) => x.user_id === entry.userId)).toMatchObject({
    confirmed_at_ms: at,
    last_accepted_step: Math.floor(at / 30000),
  });
  expect(after.events).toEqual([
    {
      actor_id: admin,
      target_id: entry.userId,
      action: "account-created",
      target_role: "user",
      observed_at_ms: at,
    },
  ]);
  const replay = await f.redeem();
  try {
    expect(await replay.begin(result.token, vault.open)).toBeNull();
  } finally {
    await replay.close();
  }
});
test("recipient can subsequently complete the usual Web login and has no implicit source grants", async () => {
  const { f, entry } = await redeemFixtureUser();
  const l = await acquireDatabaseMaintenance(f.file);
  try {
    expect(
      await readArrReadScopeUnderStartupLease(l.database, entry.userId),
    ).toEqual([]);
    const proofs = createWebLoginPasswordProofs(
        l.database,
        async (work) => work(),
        () => 100,
        () => at + 30000,
      ),
      attempt = {};
    const proof = await proofs.issue(attempt, newEmail, newPassword);
    if (!proof) throw Error("recipient could not log in");
    expect(
      await proofs.completeTotp(
        attempt,
        proof,
        codeAt(47, at + 30000),
        vault.open,
      ),
    ).toEqual({ token: expect.stringMatching(/^ws1_/u) });
  } finally {
    await l.release();
  }
});
test("replacing or cancelling an invitation invalidates the previous bearer without creating any account", async () => {
  const f = fixture(),
    first = await issue(f);
  f.advance(30000);
  const replacement = await issue(f, newEmail, "user");
  expect(replacement.token).not.toBe(first.token);
  expect(replacement.expiresAtMs).toBe(f.now() + invitationLifetimeMs);
  const stale = await f.redeem();
  try {
    expect(await stale.begin(first.token, vault.open)).toBeNull();
  } finally {
    await stale.close();
  }
  f.advance(30000);
  const issuer = await f.open();
  try {
    expect(
      await issuer.begin(email, password, codeAt(42, f.now()), vault.open),
    ).toBe(true);
    expect(await issuer.cancelInvitation(newEmail)).toBe(true);
  } finally {
    await issuer.close();
  }
  const cancelled = await f.redeem();
  try {
    expect(await cancelled.begin(replacement.token, vault.open)).toBeNull();
  } finally {
    await cancelled.close();
  }
  expect(snapshot(f.file).invitations).toEqual([]);
  expect(snapshot(f.file).accounts).toHaveLength(2);
  expect(
    snapshot(f.file).invitationEvents.map((event) => event.action),
  ).toEqual(["issued", "superseded", "issued", "cancelled"]);
});
test.each([
  "UPDATE user_accounts SET is_active=0 WHERE id='fixture-admin'",
  "UPDATE user_accounts SET role_key='observer' WHERE id='fixture-admin'",
  "UPDATE account_password_credentials SET updated_at_ms=updated_at_ms+1 WHERE user_id='fixture-admin'",
  "UPDATE totp_factors SET id='fixture-replaced-factor' WHERE user_id='fixture-admin'",
])(
  "issuer authority changes invalidate a pending invitation: %s",
  async (sql) => {
    const f = fixture(),
      issued = await issue(f);
    dbWork(f.file, (db) => db.exec(sql));
    const before = snapshot(f.file),
      c = await f.redeem();
    try {
      expect(await c.begin(issued.token, vault.open)).toBeNull();
    } finally {
      await c.close();
    }
    expect(snapshot(f.file)).toEqual(before);
  },
);
test("a failed audit rolls back token consumption, account, credential, factor and notification", async () => {
  const f = fixture(),
    issued = await issue(f),
    before = snapshot(f.file);
  dbWork(f.file, (db) =>
    db.exec(
      "CREATE TRIGGER fixture_abort_invitation BEFORE INSERT ON offline_account_admin_events BEGIN SELECT RAISE(ABORT,'fixture rollback'); END",
    ),
  );
  const { c } = await stage(f, issued.token);
  try {
    expect(await c.confirmAccount(codeAt(47, f.now()), vault.open)).toBe(false);
  } finally {
    await c.close();
  }
  expect(snapshot(f.file)).toEqual(before);
});
test("already registered identity, invalid role or cancellation of a nonexistent invitation does not consume actor proof", async () => {
  const f = fixture(),
    before = snapshot(f.file);
  for (const [target, role] of [
    [otherEmail, "user"],
    [newEmail, "custom"],
    [email, "administrator"],
  ]) {
    const c = await f.open();
    try {
      expect(await c.begin(email, password, codeAt(42, at), vault.open)).toBe(
        true,
      );
      expect(await c.issueInvitation(target!, role)).toBeNull();
    } finally {
      await c.close();
    }
  }
  const c = await f.open();
  try {
    expect(await c.begin(email, password, codeAt(42, at), vault.open)).toBe(
      true,
    );
    expect(await c.cancelInvitation(newEmail)).toBe(false);
  } finally {
    await c.close();
  }
  expect(snapshot(f.file)).toEqual(before);
});

test("disabling an issuing administrator retires outstanding invitations with durable actor audit", async () => {
  const f = fixture(),
    issued = await issue(f);
  const c = await f.open();
  try {
    expect(
      await c.begin(otherEmail, password, codeAt(43, at), vault.open),
    ).toBe(true);
    expect(await c.disableAccount(email)).toBe(true);
  } finally {
    await c.close();
  }
  const after = snapshot(f.file);
  expect(after.invitations).toEqual([]);
  expect(
    after.invitationEvents.map(({ actor_id, action }) => ({
      actor_id,
      action,
    })),
  ).toEqual([
    { actor_id: admin, action: "issued" },
    { actor_id: other, action: "issuer-disabled" },
  ]);
  const stale = await f.redeem();
  try {
    expect(await stale.begin(issued.token, vault.open)).toBeNull();
  } finally {
    await stale.close();
  }
});
test("direct account creation invalidates the pending invitation within the same writer", async () => {
  const f = fixture(),
    issued = await issue(f);
  f.advance(30000);
  const c = await f.open();
  try {
    expect(
      await c.begin(email, password, codeAt(42, f.now()), vault.open),
    ).toBe(true);
    const target = await c.prepareAccount(newEmail, "observer", newPassword);
    if (!target) throw Error("fixture account");
    expect(
      await c.stageAccount(
        seal(target.userId, "direct-factor", 47),
        vault.open,
      ),
    ).toBe(true);
    expect(await c.confirmAccount(codeAt(47, f.now()), vault.open)).toBe(true);
  } finally {
    await c.close();
  }
  expect(snapshot(f.file).invitations).toEqual([]);
  expect(snapshot(f.file).invitationEvents.map((x) => x.action)).toEqual([
    "issued",
    "superseded-by-account",
  ]);
  const stale = await f.redeem();
  try {
    expect(await stale.begin(issued.token, vault.open)).toBeNull();
  } finally {
    await stale.close();
  }
});

test.each([
  "wrong owner",
  "same seed as issuer",
  "bad recipient code",
  "short password",
] as const)(
  "invalid recipient proof or material never consumes the invitation: %s",
  async (scenario) => {
    const f = fixture(),
      issued = await issue(f),
      before = snapshot(f.file),
      c = await f.redeem();
    try {
      const entry = await c.begin(issued.token, vault.open);
      if (!entry) throw Error("fixture recipient");
      if (scenario === "short password") {
        expect(await c.preparePassword("short")).toBe(false);
      } else {
        expect(await c.preparePassword(newPassword)).toBe(true);
        if (scenario === "wrong owner")
          expect(
            await c.stageAccount(
              seal("wrong-owner", "recipient-factor", 47),
              vault.open,
            ),
          ).toBe(false);
        else if (scenario === "same seed as issuer")
          expect(
            await c.stageAccount(
              seal(entry.userId, "recipient-factor", 42),
              vault.open,
            ),
          ).toBe(false);
        else {
          expect(
            await c.stageAccount(
              seal(entry.userId, "recipient-factor", 47),
              vault.open,
            ),
          ).toBe(true);
          expect(await c.confirmAccount("bad-code", vault.open)).toBe(false);
        }
      }
      expect(await c.confirmAccount(codeAt(47, f.now()), vault.open)).toBe(
        false,
      );
    } finally {
      await c.close();
    }
    expect(snapshot(f.file)).toEqual(before);
  },
);

test("restore preview counts pending invitations and restored snapshots cannot resurrect a cancelled bearer", async () => {
  const f = fixture();
  const issued = await issue(f);
  const archive = join(root, "archived-invitation-" + n + ".db");
  const restored = join(root, "restored-invitation-" + n + ".db");
  await backupLocalInstallation(f.file, archive);
  const sourceBefore = snapshot(f.file);
  const report = previewRestoreImpact(
    archive,
    "fixture",
    "plain",
    "keys-verified",
  );
  expect(report.reset).toMatchObject({ invitationTokensInvalidated: 1 });
  expect(JSON.stringify(report)).not.toContain(issued.token);
  expect(JSON.stringify(report)).not.toContain(newEmail);
  expect(snapshot(f.file)).toEqual(sourceBefore);
  expect(snapshot(archive).invitations).toHaveLength(1);
  // Restore from the older snapshot after the capability was revoked.
  f.advance(30000);
  const operator = await f.open();
  try {
    expect(
      await operator.begin(email, password, codeAt(42, f.now()), vault.open),
    ).toBe(true);
    expect(await operator.cancelInvitation(newEmail)).toBe(true);
  } finally {
    await operator.close();
  }
  expect(snapshot(f.file).invitations).toHaveLength(0);
  await restoreLocalInstallation(archive, restored, { now: f.now });
  const result = snapshot(restored);
  expect(result.invitations).toHaveLength(0);
  expect(result.invitationEvents).toEqual(sourceBefore.invitationEvents);
  expect(result.accounts).toEqual(sourceBefore.accounts);
  expect(result.credentials).toEqual(sourceBefore.credentials);
  expect(result.factors).toEqual(sourceBefore.factors);
  expect(snapshot(archive).invitations).toEqual(sourceBefore.invitations);
  const ceremony = await openOfflineInvitationRedemption(
    restored,
    f.signal.signal,
    f.now,
    () => 100,
  );
  try {
    expect(await ceremony.begin(issued.token, vault.open)).toBeNull();
  } finally {
    await ceremony.close();
  }
  expect(snapshot(restored).accounts).toEqual(sourceBefore.accounts);
});

test("an online invitation runs only under the verified startup lease and individual close leaves the server lease intact", async () => {
  const f = fixture();
  const issued = await issue(f);
  const clock = vi.spyOn(Date, "now").mockReturnValue(at);
  try {
    const lease = await acquireStartupDatabase(f.file);
    if (lease.status !== "verified")
      throw Error("fixture startup lease unavailable");
    try {
      await expect(f.redeem()).rejects.toMatchObject({
        code: "DATABASE_MAINTENANCE_LOCKED",
      });
      const invalid = new AbortController();
      invalid.abort();
      expect(
        await lease.createWebInvitationRedemption(invalid.signal),
      ).toBeNull();
      const first = await lease.createWebInvitationRedemption(f.signal.signal);
      if (!first) throw Error("fixture invitation unavailable");
      try {
        expect(await first.begin(issued.token, vault.open)).toMatchObject({
          email: newEmail,
          role: "observer",
        });
      } finally {
        await first.close();
      }
      expect(await first.preparePassword(newPassword)).toBe(false);
      await expect(f.redeem()).rejects.toMatchObject({
        code: "DATABASE_MAINTENANCE_LOCKED",
      });
      const second = await lease.createWebInvitationRedemption(f.signal.signal);
      if (!second) throw Error("fixture second invitation unavailable");
      try {
        expect(await second.begin(issued.token, vault.open)).not.toBeNull();
      } finally {
        await second.close();
      }
      expect(snapshot(f.file).invitations).toHaveLength(1);
    } finally {
      await lease.release();
    }
    expect(
      await lease.createWebInvitationRedemption(f.signal.signal),
    ).toBeNull();
  } finally {
    clock.mockRestore();
  }
});

test("two online ceremonies cannot both consume an invitation and neither can write outside its lease", async () => {
  const f = fixture(),
    issued = await issue(f);
  const clock = vi.spyOn(Date, "now").mockReturnValue(at);
  try {
    const lease = await acquireStartupDatabase(f.file);
    if (lease.status !== "verified")
      throw Error("fixture startup lease unavailable");
    try {
      const first = await lease.createWebInvitationRedemption(f.signal.signal);
      const second = await lease.createWebInvitationRedemption(f.signal.signal);
      if (!first || !second) throw Error("fixture invitation unavailable");
      try {
        const a = await first.begin(issued.token, vault.open);
        const b = await second.begin(issued.token, vault.open);
        if (!a || !b) throw Error("fixture admission rejected");
        expect(a.userId).not.toBe(b.userId);
        expect(await first.preparePassword(newPassword)).toBe(true);
        expect(await second.preparePassword(newPassword)).toBe(true);
        expect(
          await first.stageAccount(
            seal(a.userId, "online-factor-a", 47),
            vault.open,
          ),
        ).toBe(true);
        expect(
          await second.stageAccount(
            seal(b.userId, "online-factor-b", 48),
            vault.open,
          ),
        ).toBe(true);
        const before = snapshot(f.file);
        expect(before.accounts).toHaveLength(2);
        expect(before.invitations).toHaveLength(1);
        expect(await first.confirmAccount(codeAt(47, at), vault.open)).toBe(
          true,
        );
        expect(await second.confirmAccount(codeAt(48, at), vault.open)).toBe(
          false,
        );
        const after = snapshot(f.file);
        expect(after.invitations).toHaveLength(0);
        expect(after.accounts.find((x) => x.id === a.userId)).toMatchObject({
          email_normalized: newEmail,
          role_key: "observer",
          is_active: 1,
        });
        expect(after.accounts.find((x) => x.id === b.userId)).toBeUndefined();
        expect(after.sessions).toEqual(before.sessions);
        expect(after.rights).toEqual(before.rights);
      } finally {
        await first.close();
        await second.close();
      }
    } finally {
      await lease.release();
    }
  } finally {
    clock.mockRestore();
  }
});
