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
import { openOfflinePasswordRecovery } from "./offline-password-recovery.js";
import { createWebLoginPasswordProofs } from "./web-password-factor.js";
import { openOfflineAccountAdministration } from "./offline-account-admin.js";
import { acquireStartupDatabase } from "./startup-check.mjs";
import {
  passwordResetDigest,
  passwordResetLifetimeMs,
} from "./password-reset-links.js";
import {
  backupLocalInstallation,
  restoreLocalInstallation,
} from "./local-recovery.mjs";
import { previewRestoreImpact } from "./local-recovery-impact.mjs";
import {
  generateRecoveryCodesOffline,
  recoveryCodeDigest,
} from "./account-recovery-codes.js";

import { changeOwnWebPasswordUnderLease } from "./web-password-change.js";
import { relyingParty } from "./webauthn-proof.js";
import { fixtureAuthenticator } from "../test/webauthn-test-fixture.mjs";
import {
  prepareOwnPasskeyEnrollmentUnderLease,
  revokeOwnPasskeyUnderLease,
} from "./web-passkey-enrollment.js";
import { listOwnPasskeysUnderLease } from "./local-passkey-store.js";
import { beginPasskeyLoginUnderLease } from "./web-passkey-login.js";
import {
  insertSessionAssuranceWithinWriter,
  insertGrantAssuranceWithinWriter,
} from "./mfa-policy-store.mjs";
import {
  generateOwnWebRecoveryCodesUnderLease,
  readOwnRecoveryCodeCountUnderLease,
} from "./web-recovery-codes.js";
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
    now: () => wall,
    admin: () =>
      openOfflineAccountAdministration(
        file,
        signal.signal,
        () => wall,
        () => mono,
      ),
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
      if (!insertSessionAssuranceWithinWriter(db, sid, id, "mfa"))
        throw Error("fixture session evidence");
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
      if (
        !insertGrantAssuranceWithinWriter(db, h.repeat(64), sid, id, at - 1000)
      )
        throw Error("fixture grant evidence");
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
const recoveryAccounts = [
  [admin, email, 42],
  [other, otherEmail, 43],
] as const;
async function performLocalRecovery(address: string, byte: number) {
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
  return { f, before };
}
test.each(recoveryAccounts)(
  "confirmed account %s resets its own password without changing source rights or another account",
  async (id, address, byte) => {
    const { f, before } = await performLocalRecovery(address, byte);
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
  },
);
test.each(recoveryAccounts)(
  "after local reset %s rejects the old password and accepts fresh login",
  async (_id, address, byte) => {
    const { f } = await performLocalRecovery(address, byte);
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

async function issueReset(f: ReturnType<typeof fixture>, target = otherEmail) {
  const c = await f.admin();
  try {
    expect(
      await c.begin(email, password, codeAt(42, f.now()), vault.open),
    ).toBe(true);
    return await c.issuePasswordReset(target);
  } finally {
    await c.close();
  }
}
function resetState(file: string) {
  return dbWork(file, (db) => ({
    links: db
      .prepare("SELECT * FROM password_reset_links ORDER BY target_id")
      .all(),
    quota: db
      .prepare(
        "SELECT target_id,kind,observed_at_ms FROM password_reset_quota ORDER BY observed_at_ms,rowid",
      )
      .all(),
    audit: db
      .prepare(
        "SELECT reset_id,actor_id,target_id,action,observed_at_ms FROM password_reset_events ORDER BY observed_at_ms,rowid",
      )
      .all(),
  }));
}
async function withOnlineReset<T>(
  f: ReturnType<typeof fixture>,
  work: (
    lease: Extract<
      Awaited<ReturnType<typeof acquireStartupDatabase>>,
      { status: "verified" }
    >,
  ) => Promise<T>,
) {
  const clock = vi.spyOn(Date, "now").mockImplementation(f.now);
  try {
    const lease = await acquireStartupDatabase(f.file);
    if (lease.status !== "verified")
      throw Error("fixture startup lease unavailable");
    try {
      return await work(lease);
    } finally {
      await lease.release();
    }
  } finally {
    clock.mockRestore();
  }
}
test("a confirmed administrator issues only a random hashed thirty-minute reset for an existing MFA account", async () => {
  const f = fixture(),
    before = snapshot(f.file);
  const issued = await issueReset(f);
  if (!issued) throw Error("fixture issuance");
  expect(issued.token).toMatch(/^apr1_[A-Za-z0-9_-]{43}$/u);
  expect(issued.expiresAtMs).toBe(at + passwordResetLifetimeMs);
  expect(passwordResetDigest(issued.token)).toMatch(/^[a-f0-9]{64}$/u);
  expect(passwordResetDigest(issued.token + "\n")).toBeNull();
  const after = snapshot(f.file);
  for (const key of [
    "accounts",
    "credentials",
    "sessions",
    "prod",
    "legacy",
    "rights",
    "events",
  ] as const)
    expect(after[key]).toEqual(before[key]);
  expect(after.factors.find((x) => x.user_id === other)).toEqual(
    before.factors.find((x) => x.user_id === other),
  );
  const evidence = resetState(f.file);
  expect(evidence.links).toEqual([
    expect.objectContaining({
      target_id: other,
      issuer_id: admin,
      target_role: "observer",
      token_digest: passwordResetDigest(issued.token),
      created_at_ms: at,
      expires_at_ms: issued.expiresAtMs,
    }),
  ]);
  expect(evidence.quota).toEqual([
    { target_id: other, kind: "issued", observed_at_ms: at },
  ]);
  expect(evidence.audit).toEqual([
    {
      reset_id: evidence.links[0]!.id,
      actor_id: admin,
      target_id: other,
      action: "issued",
      observed_at_ms: at,
    },
  ]);
  expect(JSON.stringify(evidence)).not.toContain(issued.token);
  expect(JSON.stringify(evidence.audit)).not.toContain(otherEmail);
});
test("a valid reset link plus the recipient's authenticator replaces only its credential and revokes its sessions and grants", async () => {
  const f = fixture(),
    issued = await issueReset(f);
  if (!issued) throw Error("fixture issuance");
  const before = snapshot(f.file);
  await withOnlineReset(f, async (lease) => {
    expect(
      await lease.redeemWebPasswordReset(
        issued.token,
        newPassword,
        codeAt(43, at),
        vault.open,
        f.signal.signal,
      ),
    ).toBe(true);
    expect(
      await lease.redeemWebPasswordReset(
        issued.token,
        password,
        codeAt(43, at),
        vault.open,
        f.signal.signal,
      ),
    ).toBe(false);
  });
  const after = snapshot(f.file);
  expect(after.accounts).toEqual(before.accounts);
  expect(after.rights).toEqual(before.rights);
  expect(after.credentials.find((x) => x.user_id === admin)).toEqual(
    before.credentials.find((x) => x.user_id === admin),
  );
  expect(
    await verifyPassword(
      newPassword,
      String(after.credentials.find((x) => x.user_id === other)?.password_hash),
    ),
  ).toBe(true);
  expect(after.factors.find((x) => x.user_id === other)).toEqual({
    ...before.factors.find((x) => x.user_id === other),
    last_accepted_step: Math.floor(at / 30000),
  });
  expect(after.sessions.find((x) => x.user_id === other)?.revoked_at_ms).toBe(
    at,
  );
  expect(after.sessions.find((x) => x.user_id === admin)).toEqual(
    before.sessions.find((x) => x.user_id === admin),
  );
  expect(after.prod.find((x) => x.user_id === other)?.revoked).toBe(1);
  expect(after.legacy.find((x) => x.user_id === other)?.revoked).toBe(1);
  expect(after.prod.find((x) => x.user_id === admin)).toEqual(
    before.prod.find((x) => x.user_id === admin),
  );
  expect(after.events).toEqual([
    { user_id: other, code: "password-reset-link", observed_at_ms: at },
  ]);
  expect(resetState(f.file).links).toEqual([]);
  expect(resetState(f.file).audit.map((x) => x.action)).toEqual([
    "issued",
    "attempted",
    "redeemed",
  ]);
});
test("a link without the recipient's fresh TOTP cannot change credentials; three attempts are durable across reissue", async () => {
  const f = fixture(),
    issued = await issueReset(f);
  if (!issued) throw Error("fixture issuance");
  let before = snapshot(f.file);
  await withOnlineReset(f, async (lease) => {
    for (let i = 0; i < 3; i++)
      expect(
        await lease.redeemWebPasswordReset(
          issued.token,
          newPassword,
          codeAt(43, at - 30000),
          vault.open,
          f.signal.signal,
        ),
      ).toBe(false);
    expect(
      await lease.redeemWebPasswordReset(
        issued.token,
        newPassword,
        codeAt(43, f.now()),
        vault.open,
        f.signal.signal,
      ),
    ).toBe(false);
  });
  expect(snapshot(f.file)).toEqual(before);
  expect(
    resetState(f.file).quota.filter((x) => x.kind === "attempted"),
  ).toHaveLength(3);
  f.advance(30000);
  const replacement = await issueReset(f);
  if (!replacement) throw Error("fixture replacement");
  before = snapshot(f.file);
  await withOnlineReset(f, async (lease) => {
    expect(
      await lease.redeemWebPasswordReset(
        replacement.token,
        newPassword,
        codeAt(43, f.now()),
        vault.open,
        f.signal.signal,
      ),
    ).toBe(false);
  });
  expect(snapshot(f.file)).toEqual(before);
  expect(
    resetState(f.file).quota.filter((x) => x.kind === "attempted"),
  ).toHaveLength(3);
});
test("reissue supersedes a previously issued link while preserving quota history", async () => {
  const f = fixture(),
    first = await issueReset(f);
  if (!first) throw Error("fixture issuance");
  f.advance(30000);
  const second = await issueReset(f);
  if (!second) throw Error("fixture replacement");
  expect(second.token).not.toBe(first.token);
  expect(resetState(f.file).links).toHaveLength(1);
  expect(
    resetState(f.file).quota.filter((x) => x.kind === "issued"),
  ).toHaveLength(2);
  expect(resetState(f.file).audit.map((x) => x.action)).toEqual([
    "issued",
    "superseded",
    "issued",
  ]);
  await withOnlineReset(f, async (lease) =>
    expect(
      await lease.redeemWebPasswordReset(
        first.token,
        newPassword,
        codeAt(43, f.now()),
        vault.open,
        f.signal.signal,
      ),
    ).toBe(false),
  );
});
function seedIssuedQuota(f: ReturnType<typeof fixture>, count: number) {
  dbWork(f.file, (db) => {
    for (let i = 0; i < count; i++)
      db.prepare(
        "INSERT INTO password_reset_quota VALUES(?,?, 'issued',?)",
      ).run(
        "00000000-0000-4000-8000-" + (i + 1).toString().padStart(12, "0"),
        other,
        at - 60000 - i * 30000,
      );
  });
}
test("a third issuance succeeds, a fourth is refused without replacing its pending link", async () => {
  const f = fixture();
  seedIssuedQuota(f, 2);
  const third = await issueReset(f);
  expect(third).not.toBeNull();
  const prior = resetState(f.file);
  f.advance(30000);
  expect(await issueReset(f)).toBeNull();
  expect(resetState(f.file)).toEqual(prior);
  expect(prior.quota.filter((x) => x.kind === "issued")).toHaveLength(3);
});
test("issuance quota permits an operator after the entire rolling hour elapsed", async () => {
  const f = fixture();
  seedIssuedQuota(f, 3);
  expect(await issueReset(f)).toBeNull();
  f.advance(3600000);
  expect(await issueReset(f)).not.toBeNull();
  expect(
    resetState(f.file).quota.filter((x) => x.kind === "issued"),
  ).toHaveLength(1);
});
test.each([
  [
    "expired",
    (f: ReturnType<typeof fixture>) => f.advance(passwordResetLifetimeMs),
  ],
  [
    "issuer disabled",
    (f: ReturnType<typeof fixture>) =>
      dbWork(f.file, (db) =>
        db.exec(
          "UPDATE user_accounts SET is_active=0 WHERE id='fixture-admin'",
        ),
      ),
  ],
  [
    "issuer demoted",
    (f: ReturnType<typeof fixture>) =>
      dbWork(f.file, (db) =>
        db.exec(
          "UPDATE user_accounts SET role_key='user' WHERE id='fixture-admin'",
        ),
      ),
  ],
  [
    "target credential changed",
    (f: ReturnType<typeof fixture>) =>
      dbWork(f.file, (db) =>
        db.exec(
          "UPDATE account_password_credentials SET updated_at_ms=updated_at_ms+1 WHERE user_id='fixture-other'",
        ),
      ),
  ],
  [
    "target factor changed",
    (f: ReturnType<typeof fixture>) =>
      dbWork(f.file, (db) =>
        db.exec(
          "UPDATE totp_factors SET id='changed-factor' WHERE user_id='fixture-other'",
        ),
      ),
  ],
  [
    "target disabled",
    (f: ReturnType<typeof fixture>) =>
      dbWork(f.file, (db) =>
        db.exec(
          "UPDATE user_accounts SET is_active=0 WHERE id='fixture-other'",
        ),
      ),
  ],
] as const)(
  "rejects %s before attempting password change",
  async (_name, modify) => {
    const f = fixture(),
      issued = await issueReset(f);
    if (!issued) throw Error("fixture issuance");
    modify(f);
    const before = snapshot(f.file);
    await withOnlineReset(f, async (lease) => {
      expect(
        await lease.redeemWebPasswordReset(
          issued.token,
          newPassword,
          codeAt(43, f.now()),
          vault.open,
          f.signal.signal,
        ),
      ).toBe(false);
    });
    expect(snapshot(f.file)).toEqual(before);
    expect(
      resetState(f.file).quota.filter((x) => x.kind === "attempted"),
    ).toHaveLength(0);
  },
);
test("restoring an archive cannot revive a password reset link cancelled afterwards", async () => {
  const f = fixture(),
    issued = await issueReset(f);
  if (!issued) throw Error("fixture issuance");
  const archive = join(root, "reset-archive-" + n + ".db"),
    restored = join(root, "reset-restored-" + n + ".db");
  await backupLocalInstallation(f.file, archive);
  expect(
    previewRestoreImpact(archive, "fixture", "plain", "keys-verified").reset,
  ).toMatchObject({ passwordResetLinksInvalidated: 1 });
  f.advance(30000);
  const op = await f.admin();
  try {
    expect(
      await op.begin(email, password, codeAt(42, f.now()), vault.open),
    ).toBe(true);
    expect(await op.cancelPasswordReset(otherEmail)).toBe(true);
  } finally {
    await op.close();
  }
  expect(resetState(f.file).links).toHaveLength(0);
  await restoreLocalInstallation(archive, restored, { now: f.now });
  expect(resetState(restored).links).toHaveLength(0);
  expect(resetState(archive).links).toHaveLength(1);
  expect(resetState(restored).quota).toEqual(resetState(archive).quota);
});

test("a failed security notice rolls back consumption and credential change, keeping only the durable attempt", async () => {
  const f = fixture(),
    issued = await issueReset(f);
  if (!issued) throw Error("fixture issuance");
  const before = snapshot(f.file);
  dbWork(f.file, (db) =>
    db.exec(
      "CREATE TRIGGER fixture_abort_link_reset BEFORE INSERT ON arr_account_security_notifications WHEN NEW.code='password-reset-link' BEGIN SELECT RAISE(ABORT,'fixture rollback'); END",
    ),
  );
  await withOnlineReset(f, async (lease) => {
    expect(
      await lease.redeemWebPasswordReset(
        issued.token,
        newPassword,
        codeAt(43, f.now()),
        vault.open,
        f.signal.signal,
      ),
    ).toBe(false);
  });
  expect(snapshot(f.file)).toEqual(before);
  expect(resetState(f.file).links).toHaveLength(1);
  expect(
    resetState(f.file).quota.filter((x) => x.kind === "attempted"),
  ).toHaveLength(1);
  expect(resetState(f.file).audit.map((x) => x.action)).toEqual([
    "issued",
    "attempted",
  ]);
});

async function generateCodes(
  f: ReturnType<typeof fixture>,
  address = otherEmail,
  byte = 43,
  pass = password,
) {
  return generateRecoveryCodesOffline(
    f.file,
    address,
    pass,
    codeAt(byte, f.now()),
    vault.open,
    f.signal.signal,
    f.now,
    () => 100,
  );
}
function recoveryRows(file: string) {
  return dbWork(file, (db) =>
    db.prepare("SELECT * FROM account_recovery_codes ORDER BY digest").all(),
  );
}
test("a confirmed account receives ten distinct high-entropy private recovery codes, with only bound hashes stored", async () => {
  const f = fixture(),
    before = snapshot(f.file);
  const codes = await generateCodes(f);
  if (!codes) throw Error("fixture generation");
  expect(codes).toHaveLength(10);
  expect(new Set(codes).size).toBe(10);
  for (const code of codes) {
    expect(code).toMatch(/^arc1_[A-Za-z0-9_-]{22}$/u);
    expect(code.length).toBe(27);
    expect(recoveryCodeDigest(code)).toMatch(/^[a-f0-9]{64}$/u);
    expect(recoveryCodeDigest(code + "\n")).toBeNull();
  }
  const rows = recoveryRows(f.file);
  expect(rows).toHaveLength(10);
  const digests = new Set(codes.map(recoveryCodeDigest));
  for (const row of rows) {
    expect(digests.has(String(row.digest))).toBe(true);
    expect(row).toMatchObject({
      user_id: other,
      role_key: "observer",
      factor_id: "other-factor",
      credential_at_ms: at - 60000,
      created_at_ms: at,
    });
  }
  const after = snapshot(f.file);
  for (const key of [
    "accounts",
    "credentials",
    "sessions",
    "prod",
    "legacy",
    "rights",
  ] as const)
    expect(after[key]).toEqual(before[key]);
  expect(after.factors.find((x) => x.user_id === other)).toEqual({
    ...before.factors.find((x) => x.user_id === other),
    last_accepted_step: Math.floor(at / 30000),
  });
  expect(after.factors.find((x) => x.user_id === admin)).toEqual(
    before.factors.find((x) => x.user_id === admin),
  );
  expect(after.events).toEqual([
    { user_id: other, code: "recovery-codes-generated", observed_at_ms: at },
  ]);
  for (const code of codes)
    expect(JSON.stringify(rows) + JSON.stringify(after.events)).not.toContain(
      code,
    );
});
test("regeneration revokes all old recovery codes and requires a fresh unconsumed authenticator code", async () => {
  const f = fixture(),
    first = await generateCodes(f);
  if (!first) throw Error("fixture generation");
  const prior = recoveryRows(f.file);
  expect(await generateCodes(f)).toBeNull();
  expect(recoveryRows(f.file)).toEqual(prior);
  f.advance(30000);
  const second = await generateCodes(f);
  if (!second) throw Error("fixture regeneration");
  expect(second).toHaveLength(10);
  expect(second.every((code) => !first.includes(code))).toBe(true);
  expect(recoveryRows(f.file).map((row) => row.digest)).not.toContain(
    recoveryCodeDigest(first[0]),
  );
});
test.each([
  "wrong password",
  "wrong factor",
  "aborted",
  "missing identity",
] as const)("recovery code management refuses %s", async (reason) => {
  const f = fixture(),
    before = snapshot(f.file);
  if (reason === "aborted") f.signal.abort();
  expect(
    await generateCodes(
      f,
      reason === "missing identity" ? "missing@fixture.invalid" : otherEmail,
      reason === "wrong factor" ? 42 : 43,
      reason === "wrong password" ? "Fictitious wrong password" : password,
    ),
  ).toBeNull();
  expect(recoveryRows(f.file)).toEqual([]);
  expect(snapshot(f.file)).toEqual(before);
});
test("password plus a single recovery code creates one session, consumes exactly that code, and preserves the existing TOTP", async () => {
  const f = fixture(),
    codes = await generateCodes(f);
  if (!codes) throw Error("fixture codes");
  const before = snapshot(f.file),
    beforeCodes = recoveryRows(f.file);
  await withOnlineReset(f, async (lease) => {
    const attempt = {};
    const proof = await lease.issueWebLoginPasswordProof(
      attempt,
      otherEmail,
      password,
    );
    if (!proof) throw Error("fixture password proof");
    expect(
      await lease.completeWebLoginRecoveryCode(attempt, proof, codes[0]),
    ).toEqual({ token: expect.stringMatching(/^ws1_/u) });
    expect(
      await lease.completeWebLoginRecoveryCode(attempt, proof, codes[1]),
    ).toBeNull();
  });
  const after = snapshot(f.file);
  expect(after.factors).toEqual(before.factors);
  expect(after.credentials).toEqual(before.credentials);
  expect(after.sessions).toHaveLength(before.sessions.length + 1);
  expect(after.rights).toEqual(before.rights);
  expect(after.events).toHaveLength(before.events.length + 1);
  expect(after.events).toEqual(
    expect.arrayContaining([
      ...before.events,
      { user_id: other, code: "recovery-code-used", observed_at_ms: at },
    ]),
  );
  expect(recoveryRows(f.file)).toEqual(
    beforeCodes.filter((row) => row.digest !== recoveryCodeDigest(codes[0])),
  );
});
test("one password proof shares the five-attempt budget between TOTP and recovery code", async () => {
  const f = fixture(),
    codes = await generateCodes(f);
  if (!codes) throw Error("fixture codes");
  const before = recoveryRows(f.file);
  await withOnlineReset(f, async (lease) => {
    const attempt = {};
    const proof = await lease.issueWebLoginPasswordProof(
      attempt,
      otherEmail,
      password,
    );
    if (!proof) throw Error("fixture proof");
    for (let i = 0; i < 4; i++)
      expect(
        await lease.completeWebLoginTotp(
          attempt,
          proof,
          codeAt(43, at - 30000),
          vault.open,
        ),
      ).toBeNull();
    expect(
      await lease.completeWebLoginRecoveryCode(
        attempt,
        proof,
        "arc1_" + "A".repeat(22),
      ),
    ).toBeNull();
    expect(
      await lease.completeWebLoginRecoveryCode(attempt, proof, codes[0]),
    ).toBeNull();
    expect(
      await lease.completeWebLoginTotp(
        attempt,
        proof,
        codeAt(43, at + 30000),
        vault.open,
      ),
    ).toBeNull();
  });
  expect(recoveryRows(f.file)).toEqual(before);
});
test("a recovery code cannot be replayed across two password proofs even when requests are concurrent", async () => {
  const f = fixture(),
    codes = await generateCodes(f);
  if (!codes) throw Error("fixture codes");
  await withOnlineReset(f, async (lease) => {
    const first = {},
      second = {};
    const a = await lease.issueWebLoginPasswordProof(
      first,
      otherEmail,
      password,
    );
    const b = await lease.issueWebLoginPasswordProof(
      second,
      otherEmail,
      password,
    );
    if (!a || !b) throw Error("fixture proofs");
    const result = await Promise.all([
      lease.completeWebLoginRecoveryCode(first, a, codes[0]),
      lease.completeWebLoginRecoveryCode(second, b, codes[0]),
    ]);
    expect(result.filter(Boolean)).toHaveLength(1);
    expect(
      await lease.completeWebLoginRecoveryCode(first, a, codes[0]),
    ).toBeNull();
  });
  expect(recoveryRows(f.file)).toHaveLength(9);
});
test("wrong account cannot use another account's code", async () => {
  const f = fixture(),
    codes = await generateCodes(f);
  if (!codes) throw Error("fixture codes");
  await withOnlineReset(f, async (lease) => {
    const attempt = {},
      proof = await lease.issueWebLoginPasswordProof(attempt, email, password);
    if (!proof) throw Error("fixture proof");
    expect(
      await lease.completeWebLoginRecoveryCode(attempt, proof, codes[0]),
    ).toBeNull();
  });
  expect(recoveryRows(f.file)).toHaveLength(10);
});
test.each([
  [
    "credential changed",
    "UPDATE account_password_credentials SET updated_at_ms=updated_at_ms+1 WHERE user_id='fixture-other'",
  ],
  [
    "factor changed",
    "UPDATE totp_factors SET id='changed-factor' WHERE user_id='fixture-other'",
  ],
  [
    "role changed",
    "UPDATE user_accounts SET role_key='user' WHERE id='fixture-other'",
  ],
] as const)(
  "old recovery code cannot be used after %s",
  async (_label, sql) => {
    const f = fixture(),
      codes = await generateCodes(f);
    if (!codes) throw Error("fixture codes");
    dbWork(f.file, (db) => db.exec(sql));
    await withOnlineReset(f, async (lease) => {
      const attempt = {},
        proof = await lease.issueWebLoginPasswordProof(
          attempt,
          otherEmail,
          password,
        );
      if (!proof) throw Error("fixture proof");
      expect(
        await lease.completeWebLoginRecoveryCode(attempt, proof, codes[0]),
      ).toBeNull();
    });
    expect(recoveryRows(f.file)).toHaveLength(10);
  },
);
test("a rejected audit event rolls back code consumption and new session", async () => {
  const f = fixture(),
    codes = await generateCodes(f);
  if (!codes) throw Error("fixture codes");
  const before = snapshot(f.file),
    beforeCodes = recoveryRows(f.file);
  dbWork(f.file, (db) =>
    db.exec(
      "CREATE TRIGGER fixture_abort_recovery_code BEFORE INSERT ON arr_account_security_notifications WHEN NEW.code='recovery-code-used' BEGIN SELECT RAISE(ABORT,'fixture rollback'); END",
    ),
  );
  await withOnlineReset(f, async (lease) => {
    const attempt = {},
      proof = await lease.issueWebLoginPasswordProof(
        attempt,
        otherEmail,
        password,
      );
    if (!proof) throw Error("fixture proof");
    expect(
      await lease.completeWebLoginRecoveryCode(attempt, proof, codes[0]),
    ).toBeNull();
  });
  expect(snapshot(f.file)).toEqual(before);
  expect(recoveryRows(f.file)).toEqual(beforeCodes);
});
test("restoration previews and discards all archived recovery codes", async () => {
  const f = fixture(),
    codes = await generateCodes(f);
  if (!codes) throw Error("fixture codes");
  const archive = join(root, "codes-archive-" + n + ".db"),
    restored = join(root, "codes-restored-" + n + ".db");
  await backupLocalInstallation(f.file, archive);
  expect(
    previewRestoreImpact(archive, "fixture", "plain", "keys-verified").reset,
  ).toMatchObject({ recoveryCodesInvalidated: 10 });
  await restoreLocalInstallation(archive, restored, { now: f.now });
  expect(recoveryRows(restored)).toEqual([]);
  expect(recoveryRows(archive)).toHaveLength(10);
  expect(recoveryRows(f.file)).toHaveLength(10);
});

const ownWebSessionId = "f0000000-0000-4000-8000-000000000075";
const ownWebDigest = Buffer.alloc(32, 75);
function addOwnWebSession(f: ReturnType<typeof fixture>, actor = admin) {
  dbWork(f.file, (db) => {
    db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
      ownWebSessionId,
      actor,
      ownWebDigest,
      at - 2000,
      at - 1000,
      at + 60000,
    );
    if (!insertSessionAssuranceWithinWriter(db, ownWebSessionId, actor, "mfa"))
      throw Error("fixture own evidence");
  });
}
function changeWeb(
  f: ReturnType<typeof fixture>,
  changes: {
    actor?: string;
    digest?: Uint8Array;
    current?: unknown;
    next?: unknown;
    code?: unknown;
    open?: typeof vault.open;
  } = {},
) {
  return changeOwnWebPasswordUnderLease(
    f.file,
    changes.actor ?? admin,
    changes.digest ?? ownWebDigest,
    changes.current ?? password,
    changes.next ?? newPassword,
    changes.code ?? codeAt(42, at),
    changes.open ?? vault.open,
    f.signal.signal,
    f.now,
    () => 1,
  );
}
test("Web password change revokes exactly the current owner's access and preserves the other account", async () => {
  const f = fixture();
  addOwnWebSession(f);
  const before = snapshot(f.file);
  expect(await changeWeb(f)).toBe(true);
  const after = snapshot(f.file);
  expect(after.accounts).toEqual(before.accounts);
  expect(after.rights).toEqual(before.rights);
  for (const field of [
    "credentials",
    "factors",
    "sessions",
    "prod",
    "legacy",
  ] as const)
    expect(after[field].filter((x) => x.user_id === other)).toEqual(
      before[field].filter((x) => x.user_id === other),
    );
  expect(
    after.sessions
      .filter((x) => x.user_id === admin)
      .every((x) => x.revoked_at_ms !== null),
  ).toBe(true);
  expect(after.prod.find((x) => x.user_id === admin)?.revoked).toBe(1);
  expect(after.legacy.find((x) => x.user_id === admin)?.revoked).toBe(1);
  const cred = after.credentials.find((x) => x.user_id === admin)!;
  expect(await verifyPassword(newPassword, cred.password_hash)).toBe(true);
  expect(await verifyPassword(password, cred.password_hash)).toBe(false);
  expect(after.events).toContainEqual({
    user_id: admin,
    code: "password-changed-web",
    observed_at_ms: at,
  });
  expect(await changeWeb(f)).toBe(false);
});
test("Web password change requires matching live session, current password and fresh MFA", async () => {
  const f = fixture();
  addOwnWebSession(f);
  const before = snapshot(f.file);
  expect(await changeWeb(f, { actor: other })).toBe(false);
  expect(await changeWeb(f, { digest: Buffer.alloc(32, 99) })).toBe(false);
  expect(await changeWeb(f, { next: password })).toBe(false);
  expect(
    await changeWeb(f, { current: "An incorrect fixture passphrase" }),
  ).toBe(false);
  expect(await changeWeb(f, { code: codeAt(42, at - 30000) })).toBe(false);
  expect(snapshot(f.file)).toEqual(before);
});
test("a revoked session during password verification cannot commit a change", async () => {
  const f = fixture();
  addOwnWebSession(f);
  const before = snapshot(f.file);
  expect(
    await changeWeb(f, {
      open: (...args) => {
        dbWork(f.file, (db) =>
          db
            .prepare("UPDATE web_sessions SET revoked_at_ms=? WHERE id=?")
            .run(at, ownWebSessionId),
        );
        return vault.open(...args);
      },
    }),
  ).toBe(false);
  const after = snapshot(f.file);
  expect(after.credentials).toEqual(before.credentials);
  expect(after.factors).toEqual(before.factors);
  expect(after.events).toEqual(before.events);
  expect(after.prod).toEqual(before.prod);
});
test("password write failure rolls back the consumed factor and all revocations", async () => {
  const f = fixture();
  addOwnWebSession(f);
  const before = snapshot(f.file);
  dbWork(f.file, (db) =>
    db.exec(
      "CREATE TRIGGER fixture_abort_password BEFORE UPDATE OF password_hash ON account_password_credentials BEGIN SELECT RAISE(ABORT,'fixture');END",
    ),
  );
  expect(await changeWeb(f)).toBe(false);
  expect(snapshot(f.file)).toEqual(before);
});
test("cancelled request never consumes the TOTP or password", async () => {
  const f = fixture();
  addOwnWebSession(f);
  const before = snapshot(f.file);
  expect(
    await changeWeb(f, {
      open: (...args) => {
        f.signal.abort();
        return vault.open(...args);
      },
    }),
  ).toBe(false);
  expect(snapshot(f.file)).toEqual(before);
});

test("Web password change rejects malformed or expired proofs before storage mutation", async () => {
  const f = fixture();
  addOwnWebSession(f);
  const before = snapshot(f.file);
  const run = (
    actor: string,
    key: Uint8Array,
    pass: unknown,
    next: unknown,
    code: unknown,
    signal: AbortSignal,
    mono: () => number,
    clock = f.now,
  ) =>
    changeOwnWebPasswordUnderLease(
      f.file,
      actor,
      key,
      pass,
      next,
      code,
      vault.open,
      signal,
      clock,
      mono,
    );
  const signal = f.signal.signal;
  for (const [actor, key, pass, next, code] of [
    ["", ownWebDigest, password, newPassword, codeAt(42, at)],
    [admin, Buffer.alloc(31), password, newPassword, codeAt(42, at)],
    [admin, ownWebDigest, "short", newPassword, codeAt(42, at)],
    [admin, ownWebDigest, password, "short", codeAt(42, at)],
    [admin, ownWebDigest, password, newPassword, "bad"],
  ] as const)
    expect(await run(actor, key, pass, next, code, signal, () => 1)).toBe(
      false,
    );
  for (const mono of [() => NaN, () => -1])
    expect(
      await run(
        admin,
        ownWebDigest,
        password,
        newPassword,
        codeAt(42, at),
        signal,
        mono,
      ),
    ).toBe(false);
  let reads = 0;
  expect(
    await run(
      admin,
      ownWebDigest,
      password,
      newPassword,
      codeAt(42, at),
      signal,
      () => (++reads === 1 ? 1 : 120001),
    ),
  ).toBe(false);
  expect(
    await run(
      admin,
      ownWebDigest,
      password,
      newPassword,
      codeAt(42, at),
      signal,
      () => 1,
      () => 0,
    ),
  ).toBe(false);
  expect(snapshot(f.file)).toEqual(before);
});
test("Web password change rejects missing or invalid factor envelope and rolled-back clock", async () => {
  const f = fixture();
  addOwnWebSession(f);
  const before = snapshot(f.file);
  expect(await changeWeb(f, { open: () => null })).toBe(false);
  expect(await changeWeb(f, { open: () => Buffer.alloc(19) })).toBe(false);
  let reads = 0;
  expect(
    await changeOwnWebPasswordUnderLease(
      f.file,
      admin,
      ownWebDigest,
      password,
      newPassword,
      codeAt(42, at),
      vault.open,
      f.signal.signal,
      () => (++reads === 1 ? at : at - 1),
      () => 1,
    ),
  ).toBe(false);
  expect(snapshot(f.file)).toEqual(before);
});
test("verified startup lease captures the owner's digest and closes access after password change", async () => {
  const f = fixture();
  addOwnWebSession(f);
  const clock = vi.spyOn(Date, "now").mockReturnValue(at);
  const lease = await acquireStartupDatabase(f.file);
  try {
    expect(lease.status).toBe("verified");
    if (lease.status !== "verified") throw Error("fixture");
    expect(
      await lease.changeOwnWebPassword(
        admin,
        Buffer.alloc(31),
        password,
        newPassword,
        codeAt(42, at),
        vault.open,
        f.signal.signal,
      ),
    ).toBe(false);
    const digest = Buffer.from(ownWebDigest);
    const change = lease.changeOwnWebPassword(
      admin,
      digest,
      password,
      newPassword,
      codeAt(42, at),
      vault.open,
      f.signal.signal,
    );
    digest.fill(0);
    expect(await change).toBe(true);
    expect(
      await lease.changeOwnWebPassword(
        admin,
        ownWebDigest,
        newPassword,
        password,
        codeAt(42, at),
        vault.open,
        f.signal.signal,
      ),
    ).toBe(false);
  } finally {
    if (lease.status === "verified") await lease.release();
    clock.mockRestore();
  }
});

test("new password plus a genuinely fresh TOTP step creates a new Web session after the change", async () => {
  const f = fixture();
  addOwnWebSession(f);
  expect(await changeWeb(f)).toBe(true);
  const registry = createWebLoginPasswordProofs(
    f.file,
    async (op) => op(),
    () => 1,
    f.now,
  );
  expect(await registry.issue({}, email, password)).toBeNull();
  const attempt = {},
    proof = await registry.issue(attempt, email, newPassword);
  if (!proof) throw Error("fixture new proof");
  expect(
    await registry.completeTotp(attempt, proof, codeAt(42, at), vault.open),
  ).toBeNull();
  f.advance(30000);
  expect(
    await registry.completeTotp(
      attempt,
      proof,
      codeAt(42, f.now()),
      vault.open,
    ),
  ).toEqual({ token: expect.stringMatching(/^ws1_/u) });
});

const passkeyRp = relyingParty("https://arrpilot.example.com");
async function preparePasskey(
  f: ReturnType<typeof fixture>,
  passwordValue = password,
  digest = ownWebDigest,
) {
  return prepareOwnPasskeyEnrollmentUnderLease(
    f.file,
    admin,
    digest,
    passwordValue,
    codeAt(42, f.now()),
    vault.open,
    passkeyRp,
    async (op) => op(),
    f.signal.signal,
    f.now,
    () => 1,
  );
}
test("owner enrolls real verified passkey with recent password/TOTP and protected session", async () => {
  const f = fixture();
  addOwnWebSession(f);
  const before = snapshot(f.file);
  expect(await preparePasskey(f, "Incorrect fixture passphrase")).toBeNull();
  expect(await preparePasskey(f, password, Buffer.alloc(32, 99))).toBeNull();
  const ceremony = await preparePasskey(f);
  if (!ceremony) throw Error("fixture enrollment");
  const auth = fixtureAuthenticator(passkeyRp.origin, passkeyRp.rpID);
  expect(ceremony.options.authenticatorSelection?.userVerification).toBe(
    "required",
  );
  expect(
    await ceremony.complete(auth.registration(ceremony.options.challenge)),
  ).toBe(true);
  expect(
    await ceremony.complete(auth.registration(ceremony.options.challenge)),
  ).toBe(false);
  const after = snapshot(f.file);
  expect(after.accounts).toEqual(before.accounts);
  expect(after.rights).toEqual(before.rights);
  expect(
    after.sessions
      .filter((x) => x.user_id === admin)
      .every((x) => x.revoked_at_ms !== null),
  ).toBe(true);
  expect(after.sessions.filter((x) => x.user_id === other)).toEqual(
    before.sessions.filter((x) => x.user_id === other),
  );
  expect(after.events).toContainEqual({
    user_id: admin,
    code: "passkey-enrolled",
    observed_at_ms: at,
  });
  expect(listOwnPasskeysUnderLease(f.file, admin, ownWebDigest, at)).toBeNull();
  const otherCookie = Buffer.alloc(32, 76),
    newCookie = Buffer.alloc(32, 77);
  dbWork(f.file, (db) => {
    const insert = db.prepare(
      "INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)",
    );
    insert.run(
      "f0000000-0000-4000-8000-000000000076",
      other,
      otherCookie,
      at - 1000,
      at - 500,
      at + 60000,
    );
    insert.run(
      "f0000000-0000-4000-8000-000000000077",
      admin,
      newCookie,
      at - 1000,
      at - 500,
      at + 60000,
    );
    if (
      !insertSessionAssuranceWithinWriter(
        db,
        "f0000000-0000-4000-8000-000000000076",
        other,
        "mfa",
      ) ||
      !insertSessionAssuranceWithinWriter(
        db,
        "f0000000-0000-4000-8000-000000000077",
        admin,
        "mfa",
      )
    )
      throw Error("fixture passkey sessions evidence");
  });
  const list = listOwnPasskeysUnderLease(f.file, admin, newCookie, at);
  expect(list?.items).toHaveLength(1);
  expect(JSON.stringify(list)).not.toContain(auth.id);
  expect(JSON.stringify(list)).not.toMatch(
    /publicKey|credentialId|digest|handle/i,
  );
  expect(listOwnPasskeysUnderLease(f.file, other, otherCookie, at)).toEqual({
    items: [],
  });
  const id = list!.items[0]!.id;
  f.advance(30000);
  expect(
    await revokeOwnPasskeyUnderLease(
      f.file,
      other,
      otherCookie,
      id,
      password,
      codeAt(43, f.now()),
      vault.open,
      f.signal.signal,
      f.now,
      () => 1,
    ),
  ).toBe(false);
  expect(
    await revokeOwnPasskeyUnderLease(
      f.file,
      admin,
      newCookie,
      id,
      password,
      codeAt(42, f.now()),
      vault.open,
      f.signal.signal,
      f.now,
      () => 1,
    ),
  ).toBe(true);
  expect(snapshot(f.file).events).toContainEqual({
    user_id: admin,
    code: "passkey-revoked",
    observed_at_ms: f.now(),
  });
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM account_passkey_credentials WHERE revoked_at_ms IS NULL",
          )
          .get()?.n,
    ),
  ).toBe(0);
});
test("passkey attestation rejection or cancellation consumes neither TOTP nor session", async () => {
  const f = fixture();
  addOwnWebSession(f);
  const before = snapshot(f.file);
  const ceremony = await preparePasskey(f);
  if (!ceremony) throw Error("fixture enrollment");
  const auth = fixtureAuthenticator(passkeyRp.origin, passkeyRp.rpID);
  expect(
    await ceremony.complete(
      auth.registration(ceremony.options.challenge, { fmt: "packed" }),
    ),
  ).toBe(false);
  expect(snapshot(f.file)).toEqual(before);
  const c = await preparePasskey(f);
  if (!c) throw Error("fixture enrollment");
  c.close();
  expect(await c.complete(auth.registration(c.options.challenge))).toBe(false);
  expect(snapshot(f.file)).toEqual(before);
});
test("passkey insert failure rolls back verified TOTP and owner revocations", async () => {
  const f = fixture();
  addOwnWebSession(f);
  const before = snapshot(f.file);
  const ceremony = await preparePasskey(f);
  if (!ceremony) throw Error("fixture enrollment");
  dbWork(f.file, (db) =>
    db.exec(
      "CREATE TRIGGER fixture_abort_passkey BEFORE INSERT ON account_passkey_credentials BEGIN SELECT RAISE(ABORT,'fixture');END",
    ),
  );
  const auth = fixtureAuthenticator(passkeyRp.origin, passkeyRp.rpID);
  expect(
    await ceremony.complete(auth.registration(ceremony.options.challenge)),
  ).toBe(false);
  expect(snapshot(f.file)).toEqual(before);
  expect(
    dbWork(
      f.file,
      (db) =>
        db.prepare("SELECT count(*) AS n FROM account_passkey_handles").get()
          ?.n,
    ),
  ).toBe(0);
});
test("restoration previews and discards all archived passkeys and opaque user handles", async () => {
  const f = fixture();
  addOwnWebSession(f);
  const c = await preparePasskey(f);
  if (!c) throw Error("fixture enrollment");
  const auth = fixtureAuthenticator(passkeyRp.origin, passkeyRp.rpID);
  expect(await c.complete(auth.registration(c.options.challenge))).toBe(true);
  const archive = join(root, "passkey-archive-" + n + ".db"),
    restored = join(root, "passkey-restored-" + n + ".db");
  await backupLocalInstallation(f.file, archive);
  expect(
    previewRestoreImpact(archive, "fixture", "plain", "keys-verified").reset,
  ).toMatchObject({ passkeysInvalidated: 1 });
  await restoreLocalInstallation(archive, restored, { now: f.now });
  const counts = (file: string) =>
    dbWork(file, (db) => ({
      keys: db
        .prepare("SELECT count(*) AS n FROM account_passkey_credentials")
        .get()?.n,
      handles: db
        .prepare("SELECT count(*) AS n FROM account_passkey_handles")
        .get()?.n,
    }));
  expect(counts(restored)).toEqual({ keys: 0, handles: 0 });
  expect(counts(archive)).toEqual({ keys: 1, handles: 1 });
  expect(counts(f.file)).toEqual({ keys: 1, handles: 1 });
});

test.each([
  [
    "account disabled",
    "UPDATE user_accounts SET is_active=0 WHERE id='fixture-admin'",
  ],
  [
    "factor changed",
    "UPDATE totp_factors SET confirmed_at_ms=confirmed_at_ms+1 WHERE user_id='fixture-admin'",
  ],
  [
    "password binding changed",
    "UPDATE account_password_credentials SET updated_at_ms=updated_at_ms+1 WHERE user_id='fixture-admin'",
  ],
  [
    "credential revoked",
    "UPDATE account_passkey_credentials SET revoked_at_ms=created_at_ms WHERE user_id='fixture-admin'",
  ],
  [
    "credential counter advanced",
    "UPDATE account_passkey_credentials SET counter=1 WHERE user_id='fixture-admin'",
  ],
] as const)(
  "passkey assertion fails atomically if %s after challenge admission",
  async (_label, sql) => {
    const f = fixture();
    addOwnWebSession(f);
    const c = await preparePasskey(f);
    if (!c) throw Error("fixture enrollment");
    const auth = fixtureAuthenticator(passkeyRp.origin, passkeyRp.rpID);
    expect(await c.complete(auth.registration(c.options.challenge))).toBe(true);
    const binding = dbWork(f.file, (db) => {
      const row = db
        .prepare(
          "SELECT u.id,u.email_normalized,u.role_key,p.password_hash,p.updated_at_ms FROM user_accounts u JOIN account_password_credentials p ON p.user_id=u.id WHERE u.id=?",
        )
        .get(admin);
      if (
        !row ||
        typeof row.id !== "string" ||
        typeof row.email_normalized !== "string" ||
        typeof row.role_key !== "string" ||
        typeof row.password_hash !== "string" ||
        typeof row.updated_at_ms !== "number"
      )
        throw Error("fixture binding");
      return {
        userId: row.id,
        emailNormalized: row.email_normalized,
        roleKey: row.role_key,
        passwordHash: row.password_hash,
        updatedAtMs: BigInt(row.updated_at_ms),
      };
    });
    const challenge = await beginPasskeyLoginUnderLease(
      f.file,
      async (op) => op(),
      binding,
      passkeyRp,
      false,
      () => true,
      f.now,
    );
    if (!challenge) throw Error("fixture challenge");
    dbWork(f.file, (db) => db.exec(sql));
    const before = snapshot(f.file);
    expect(
      await challenge.complete(auth.assertion(challenge.options.challenge, 2)),
    ).toBeNull();
    expect(snapshot(f.file)).toEqual(before);
  },
);

const generateWebCodes = (
  f: ReturnType<typeof fixture>,
  overrides: Partial<{
    actor: string;
    digest: Uint8Array;
    password: unknown;
    code: unknown;
    confirmed: unknown;
    signal: AbortSignal;
  }> = {},
) =>
  generateOwnWebRecoveryCodesUnderLease(
    f.file,
    overrides.actor ?? admin,
    overrides.digest ?? ownWebDigest,
    overrides.password ?? password,
    overrides.code ?? codeAt(42, f.now()),
    overrides.confirmed ?? true,
    vault.open,
    overrides.signal ?? f.signal.signal,
    f.now,
    () => 1,
  );
test("Web recovery code regeneration binds exactly to owner, TOTP and current active session", async () => {
  const f = fixture();
  addOwnWebSession(f);
  expect(
    readOwnRecoveryCodeCountUnderLease(f.file, admin, ownWebDigest, at),
  ).toEqual({ remaining: 0 });
  expect(
    readOwnRecoveryCodeCountUnderLease(f.file, other, ownWebDigest, at),
  ).toBeNull();
  const before = snapshot(f.file);
  const c = new AbortController();
  c.abort();
  for (const options of [
    { confirmed: false },
    { digest: Buffer.alloc(32, 99) },
    { actor: other },
    { signal: c.signal },
    { code: "invalid" },
  ])
    expect(await generateWebCodes(f, options)).toBeNull();
  expect(snapshot(f.file)).toEqual(before);
  const codes = await generateWebCodes(f);
  if (!codes) throw Error("fixture generation");
  expect(codes).toHaveLength(10);
  expect(
    readOwnRecoveryCodeCountUnderLease(f.file, admin, ownWebDigest, at),
  ).toEqual({ remaining: 10 });
  expect(JSON.stringify(recoveryRows(f.file))).not.toContain(codes[0]);
  const after = snapshot(f.file);
  expect(after.sessions).toEqual(before.sessions);
  expect(after.credentials).toEqual(before.credentials);
  expect(after.rights).toEqual(before.rights);
  expect(after.events).toContainEqual({
    user_id: admin,
    code: "recovery-codes-generated",
    observed_at_ms: at,
  });
  expect(await generateWebCodes(f)).toBeNull();
  expect(
    recoveryRows(f.file)
      .map((row) => row.digest)
      .sort(),
  ).toEqual(codes.map(recoveryCodeDigest).sort());
});
test("Web regeneration replaces only the owner's old codes and the newest set admits login", async () => {
  const f = fixture(),
    otherCodes = await generateCodes(f);
  if (!otherCodes) throw Error("fixture other codes");
  addOwnWebSession(f);
  const old = await generateWebCodes(f);
  if (!old) throw Error("fixture codes");
  f.advance(30000);
  const newest = await generateWebCodes(f);
  if (!newest) throw Error("fixture replacement");
  expect(newest.every((c) => !old.includes(c))).toBe(true);
  expect(
    recoveryRows(f.file)
      .filter((row) => row.user_id === other)
      .map((row) => row.digest)
      .sort(),
  ).toEqual(otherCodes.map(recoveryCodeDigest).sort());
  await withOnlineReset(f, async (lease) => {
    const attempt = {},
      proof = await lease.issueWebLoginPasswordProof(attempt, email, password);
    if (!proof) throw Error("fixture proof");
    expect(
      await lease.completeWebLoginRecoveryCode(attempt, proof, old[0]),
    ).toBeNull();
    expect(
      await lease.completeWebLoginRecoveryCode(attempt, proof, newest[0]),
    ).toEqual({ token: expect.stringMatching(/^ws1_/u) });
  });
  expect(
    readOwnRecoveryCodeCountUnderLease(f.file, admin, ownWebDigest, f.now()),
  ).toEqual({ remaining: 9 });
});
test("Web regeneration rolls back codes and TOTP if the owner event cannot commit", async () => {
  const f = fixture();
  addOwnWebSession(f);
  const before = snapshot(f.file);
  dbWork(f.file, (db) =>
    db.exec(
      "CREATE TRIGGER fixture_abort_web_codes BEFORE INSERT ON arr_account_security_notifications WHEN NEW.code='recovery-codes-generated' BEGIN SELECT RAISE(ABORT,'fixture');END",
    ),
  );
  expect(await generateWebCodes(f)).toBeNull();
  expect(snapshot(f.file)).toEqual(before);
  expect(recoveryRows(f.file)).toEqual([]);
});
test("Web recovery code lease refuses wrong password, revoked session and missing confirmation", async () => {
  const f = fixture();
  addOwnWebSession(f);
  await withOnlineReset(f, async (lease) => {
    expect(await lease.countOwnWebRecoveryCodes(admin, ownWebDigest)).toEqual({
      remaining: 0,
    });
    expect(
      await lease.generateOwnWebRecoveryCodes(
        admin,
        ownWebDigest,
        "Fictitious incorrect password",
        codeAt(42, f.now()),
        true,
        vault.open,
        f.signal.signal,
      ),
    ).toBeNull();
    expect(
      await lease.generateOwnWebRecoveryCodes(
        admin,
        ownWebDigest,
        password,
        codeAt(42, f.now()),
        false,
        vault.open,
        f.signal.signal,
      ),
    ).toBeNull();
    dbWork(f.file, (db) =>
      db
        .prepare("UPDATE web_sessions SET revoked_at_ms=? WHERE id=?")
        .run(at, ownWebSessionId),
    );
    expect(
      await lease.countOwnWebRecoveryCodes(admin, ownWebDigest),
    ).toBeNull();
    expect(
      await lease.generateOwnWebRecoveryCodes(
        admin,
        ownWebDigest,
        password,
        codeAt(42, f.now()),
        true,
        vault.open,
        f.signal.signal,
      ),
    ).toBeNull();
  });
  expect(recoveryRows(f.file)).toEqual([]);
});
