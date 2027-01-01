import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  createSecretEnvelope,
  hashPassword,
  readWebSessionDigest,
} from "@arrpilot/security";
import { applyMigrations } from "../test/prisma-fixture.mjs";
import { enableDatabaseWal } from "./wal-maintenance.mjs";
import {
  readMfaPolicy,
  readAccountSignInDisposition,
  readLiveSessionAssurance,
  insertSessionAssuranceWithinWriter,
  insertGrantAssuranceWithinWriter,
  readLiveGrantAssurance,
} from "./mfa-policy-store.mjs";
import {
  createPasswordOnlySessionUnderLease,
  passwordOnlyAllowedUnderLease,
} from "./web-password-only-factor.js";
import {
  changeMfaPolicyUnderLease,
  readOwnAdminMfaPolicyUnderLease,
} from "./mfa-policy-admin.js";
import { readWebSessionUnderStartupLease } from "./web-session-reader.js";
import { createWebLoginPasswordProofs } from "./web-password-factor.js";
import {
  admitSession,
  signInDisposition,
  type MfaFactorState,
  type MfaPolicyMode,
  type MfaRole,
} from "./mfa-policy-model.mjs";
const at = 1800000000000,
  admin = "fixture-admin",
  observer = "fixture-observer",
  adminEmail = "admin@fixture.invalid",
  observerEmail = "observer@fixture.invalid",
  password = "An explicitly fictitious MFA policy password",
  adminSession = "a0000000-0000-4000-8000-000000000001",
  adminDigest = Buffer.alloc(32, 42),
  grantDigest = "a".repeat(64);
const vault = createSecretEnvelope(
  "fixture-key",
  new Map([["fixture-key", Buffer.alloc(32, 7)]]),
);
const seed = Buffer.alloc(20, 8);
let root: string,
  base: string,
  hash: string,
  n = 0;
function dbWork<T>(file: string, work: (db: DatabaseSync) => T) {
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON");
    return work(db);
  } finally {
    db.close();
  }
}
function codeNow(now: number) {
  const block = Buffer.alloc(8);
  block.writeBigUInt64BE(BigInt(Math.floor(now / 30000)));
  const mac = createHmac("sha1", seed).update(block).digest();
  return String(
    (mac.readUInt32BE(mac[mac.length - 1]! & 15) & 0x7fffffff) % 1000000,
  ).padStart(6, "0");
}
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "arrpilot-mfa-fixture-"));
  base = join(root, "base.db");
  applyMigrations(base);
  await enableDatabaseWal(base);
  hash = await hashPassword(password);
  dbWork(base, (db) => {
    db.prepare(
      "INSERT INTO installation_settings VALUES(1,'fr','Europe/Paris')",
    ).run();
    const account = db.prepare(
      "INSERT INTO user_accounts VALUES(?,?,1,?,CURRENT_TIMESTAMP)",
    );
    account.run(admin, adminEmail, "administrator");
    account.run(observer, observerEmail, "observer");
    const credential = db.prepare(
      "INSERT INTO account_password_credentials VALUES(?,?,?)",
    );
    credential.run(admin, hash, at - 60000);
    credential.run(observer, hash, at - 60000);
    db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,?)").run(
      "fixture-factor",
      admin,
      vault.seal(seed, {
        purpose: "totp",
        ownerId: admin,
        recordId: "fixture-factor",
      }),
      at - 60000,
      at - 30000,
      Math.floor((at - 30000) / 30000),
    );
    db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
      adminSession,
      admin,
      adminDigest,
      at - 2000,
      at - 1000,
      at + 60000,
    );
    if (!insertSessionAssuranceWithinWriter(db, adminSession, admin, "mfa"))
      throw Error("fixture admin evidence");
  });
});
afterAll(() => {
  seed.fill(0);
  rmSync(root, { recursive: true, force: true });
});
function fixture() {
  const file = join(root, "case-" + ++n + ".db");
  copyFileSync(base, file);
  return { file, clock: () => at, signal: new AbortController().signal };
}
const binding = () => ({
  userId: observer,
  emailNormalized: observerEmail,
  roleKey: "observer",
  passwordHash: hash,
  updatedAtMs: BigInt(at - 60000),
});
test("MFA policy and assurance matrix denies all incompatible states", () => {
  for (const policy of ["all", "administrator", "optional"] as MfaPolicyMode[])
    for (const role of ["administrator", "user", "observer"] as MfaRole[])
      for (const factor of [
        "missing",
        "pending",
        "confirmed",
      ] as MfaFactorState[]) {
        const state = { policy, role, factor, active: true };
        const expected =
          factor === "confirmed"
            ? "mfa-required"
            : factor === "pending"
              ? "enrollment-required"
              : policy === "all" ||
                  (policy === "administrator" && role === "administrator")
                ? "enrollment-required"
                : "password-only-permitted";
        expect(signInDisposition(state)).toBe(expected);
        expect(admitSession({ ...state, assurance: "mfa" })).toBe(
          expected === "mfa-required",
        );
        expect(admitSession({ ...state, assurance: "password-only" })).toBe(
          expected === "password-only-permitted",
        );
      }
});
test("password-only session is permitted only for exact password proof of an eligible unenrolled account", async () => {
  const f = fixture(),
    run = async <T>(op: () => Promise<T>) => op();
  expect(dbWork(f.file, (db) => readMfaPolicy(db))).toEqual({
    mode: "administrator",
    revision: 1,
    updatedAtMs: null,
  });
  expect(dbWork(f.file, (db) => readAccountSignInDisposition(db, admin))).toBe(
    "mfa-required",
  );
  expect(
    await passwordOnlyAllowedUnderLease(f.file, run, binding(), () => true),
  ).toBe(true);
  expect(
    await passwordOnlyAllowedUnderLease(
      f.file,
      run,
      { ...binding(), passwordHash: "bad" },
      () => true,
    ),
  ).toBe(false);
  expect(
    await createPasswordOnlySessionUnderLease(
      f.file,
      run,
      { ...binding(), roleKey: "user" },
      false,
      () => true,
      f.clock,
    ),
  ).toBeNull();
  const proof = await createPasswordOnlySessionUnderLease(
    f.file,
    run,
    binding(),
    false,
    () => true,
    f.clock,
  );
  if (!proof) throw Error("fixture password-only login");
  const digest = readWebSessionDigest(proof.token);
  if (!digest) throw Error("fixture digest");
  expect(await readWebSessionUnderStartupLease(f.file, digest)).toMatchObject({
    userId: observer,
    accountActive: true,
  });
  const sessionId = dbWork(
    f.file,
    (db) =>
      db.prepare("SELECT id FROM web_sessions WHERE user_id=?").get(observer)
        ?.id,
  );
  expect(typeof sessionId).toBe("string");
  expect(
    dbWork(f.file, (db) =>
      readLiveSessionAssurance(db, sessionId as string, observer, at),
    ),
  ).toBe("password-only");
  dbWork(f.file, (db) =>
    db
      .prepare("UPDATE installation_mfa_policy SET mode='all',revision=2")
      .run(),
  );
  expect(await readWebSessionUnderStartupLease(f.file, digest)).toBeNull();
  expect(
    await createPasswordOnlySessionUnderLease(
      f.file,
      run,
      binding(),
      false,
      () => true,
      f.clock,
    ),
  ).toBeNull();
});
test("password proof registry consumes explicit password-only completion once and rechecks policy", async () => {
  const f = fixture(),
    registry = createWebLoginPasswordProofs(
      f.file,
      async (op) => op(),
      () => 1,
      f.clock,
    );
  const a = {},
    proof = await registry.issue(a, observerEmail, password);
  if (!proof) throw Error("fixture password proof");
  expect(await registry.passwordOnlyAllowed(a, proof)).toBe(true);
  expect(await registry.completePasswordOnly({}, proof)).toBeNull();
  const result = await registry.completePasswordOnly(a, proof);
  expect(result?.token).toMatch(/^ws1_/u);
  expect(await registry.completePasswordOnly(a, proof)).toBeNull();
  const b = {},
    before = await registry.issue(b, observerEmail, password);
  if (!before) throw Error("fixture proof");
  dbWork(f.file, (db) =>
    db
      .prepare("UPDATE installation_mfa_policy SET mode='all',revision=2")
      .run(),
  );
  expect(await registry.completePasswordOnly(b, before)).toBeNull();
});
test("policy change needs confirmed admin, fresh TOTP and exact revision; tighter mode revokes weaker session and grant", async () => {
  const f = fixture(),
    run = async <T>(op: () => Promise<T>) => op();
  const signIn = await createPasswordOnlySessionUnderLease(
    f.file,
    run,
    binding(),
    false,
    () => true,
    f.clock,
  );
  if (!signIn) throw Error("fixture session");
  const id = dbWork(
    f.file,
    (db) =>
      db.prepare("SELECT id FROM web_sessions WHERE user_id=?").get(observer)
        ?.id,
  );
  if (typeof id !== "string") throw Error("fixture session id");
  dbWork(f.file, (db) => {
    db.prepare(
      "INSERT INTO oauth_production_read_grants VALUES(?,?,?,'manual-client',?,?,'library:read',?,?,?,0)",
    ).run(
      grantDigest,
      "b".repeat(64),
      "c".repeat(64),
      id,
      observer,
      at,
      at,
      at + 7776000000,
    );
    if (!insertGrantAssuranceWithinWriter(db, grantDigest, id, observer, at))
      throw Error("fixture grant");
  });
  expect(
    dbWork(f.file, (db) =>
      readLiveGrantAssurance(db, grantDigest, observer, at),
    ),
  ).toBe("password-only");
  expect(
    readOwnAdminMfaPolicyUnderLease(f.file, observer, adminDigest, at),
  ).toBeNull();
  expect(
    readOwnAdminMfaPolicyUnderLease(f.file, admin, adminDigest, at),
  ).toMatchObject({ mode: "administrator", revision: 1 });
  const change = (revision: number, confirmed: boolean) =>
    changeMfaPolicyUnderLease(
      f.file,
      admin,
      adminDigest,
      "all",
      revision,
      password,
      codeNow(at),
      confirmed,
      vault.open,
      f.signal,
      f.clock,
      () => 1,
    );
  expect(await change(2, true)).toBeNull();
  expect(await change(1, false)).toBeNull();
  expect(await change(1, true)).toEqual({
    mode: "all",
    revision: 2,
    updatedAtMs: at,
    revokedSessions: 1,
    revokedGrants: 1,
  });
  expect(
    dbWork(f.file, (db) =>
      readLiveSessionAssurance(db, adminSession, admin, at),
    ),
  ).toBe("mfa");
  expect(
    dbWork(f.file, (db) => readLiveSessionAssurance(db, id, observer, at)),
  ).toBeNull();
  expect(
    dbWork(f.file, (db) =>
      readLiveGrantAssurance(db, grantDigest, observer, at),
    ),
  ).toBeNull();
  expect(
    dbWork(f.file, (db) =>
      db
        .prepare(
          "SELECT previous_mode,next_mode,revision FROM mfa_policy_events",
        )
        .get(),
    ),
  ).toMatchObject({
    previous_mode: "administrator",
    next_mode: "all",
    revision: 2,
  });
});
import { beginFirstFactorEnrollmentUnderLease } from "./first-factor-enrollment.js";
import { readOwnMfaViewUnderLease } from "./own-mfa-view.js";
import { removeOwnMfaUnderLease } from "./remove-own-mfa.js";
import { changeOwnPasswordOnlyUnderLease } from "./password-only-change.js";
import { verifyWebLoginPassword } from "@arrpilot/security";
const enrollmentId = "a0000000-0000-4000-8000-000000000022";
function enrollmentMaterial() {
  return {
    ownerId: observer,
    factorId: enrollmentId,
    secretEnvelope: vault.seal(seed, {
      purpose: "totp",
      ownerId: observer,
      recordId: enrollmentId,
    })!,
  };
}
const scoped = async <T>(op: () => Promise<T>) => op();
const ownScoped = async <T>(op: () => T | Promise<T>) => op();
async function weakDigest(f: ReturnType<typeof fixture>) {
  const login = await createPasswordOnlySessionUnderLease(
    f.file,
    scoped,
    binding(),
    false,
    () => true,
    f.clock,
  );
  const digest = login && readWebSessionDigest(login.token);
  if (!digest) throw Error("fixture weak session");
  return digest;
}
test("optional owner first-factor enrollment is exact, private, revokes old access, and removal requires fresh MFA", async () => {
  const f = fixture(),
    digest = await weakDigest(f);
  let now = at;
  expect(readOwnMfaViewUnderLease(f.file, observer, digest, now)).toMatchObject(
    {
      assurance: "password-only",
      factor: "missing",
      canEnroll: true,
      canRemove: false,
    },
  );
  expect(
    await beginFirstFactorEnrollmentUnderLease(
      f.file,
      observer,
      digest,
      "wrong-password-123",
      ownScoped,
      f.signal,
      () => now,
      () => 1,
    ),
  ).toBeNull();
  const c = await beginFirstFactorEnrollmentUnderLease(
    f.file,
    observer,
    digest,
    password,
    ownScoped,
    f.signal,
    () => now,
    () => 1,
  );
  if (!c) throw Error("fixture enrollment");
  expect(await c.stage(enrollmentMaterial(), vault.open)).toBe(true);
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare("SELECT count(*) AS n FROM totp_factors WHERE user_id=?")
          .get(observer)?.n,
    ),
  ).toBe(0);
  expect(await c.confirm(codeNow(now), vault.open)).toBe(true);
  expect(await c.confirm(codeNow(now), vault.open)).toBe(false);
  expect(await readWebSessionUnderStartupLease(f.file, digest)).toBeNull();
  expect(
    dbWork(f.file, (db) => readAccountSignInDisposition(db, observer)),
  ).toBe("mfa-required");
  now += 30000;
  const registry = createWebLoginPasswordProofs(
      f.file,
      scoped,
      () => 1,
      () => now,
    ),
    attempt = {};
  const proof = await registry.issue(attempt, observerEmail, password);
  if (!proof) throw Error("fixture proof");
  expect(await registry.passwordOnlyAllowed(attempt, proof)).toBe(false);
  const strong = await registry.completeTotp(
    attempt,
    proof,
    codeNow(now),
    vault.open,
  );
  const current = strong && readWebSessionDigest(strong.token);
  if (!current) throw Error("fixture strong session");
  now += 30000;
  dbWork(f.file, (db) => {
    db.prepare("INSERT INTO account_passkey_handles VALUES(?,?)").run(
      observer,
      "A".repeat(43),
    );
    db.prepare(
      "INSERT INTO account_passkey_credentials VALUES(?,?,?,?,?,?,?,?,?,?,?)",
    ).run(
      "a0000000-0000-4000-8000-000000000033",
      observer,
      "fixture-key-id",
      Buffer.alloc(32, 42),
      0,
      "singleDevice",
      0,
      "[]",
      now - 1000,
      null,
      null,
    );
    db.prepare(
      "INSERT INTO account_recovery_codes(digest,user_id,role_key,factor_id,credential_at_ms,created_at_ms) VALUES(?,?,?,?,?,?)",
    ).run(
      "1".repeat(64),
      observer,
      "observer",
      enrollmentId,
      at - 60000,
      now - 1000,
    );
  });
  expect(
    readOwnMfaViewUnderLease(f.file, observer, current, now),
  ).toMatchObject({ assurance: "mfa", canEnroll: false, canRemove: true });
  expect(
    await removeOwnMfaUnderLease(
      f.file,
      observer,
      current,
      password,
      codeNow(now),
      false,
      vault.open,
      f.signal,
      () => now,
      () => 1,
    ),
  ).toBe(false);
  expect(
    await removeOwnMfaUnderLease(
      f.file,
      observer,
      current,
      password,
      codeNow(now),
      true,
      vault.open,
      f.signal,
      () => now,
      () => 1,
    ),
  ).toBe(true);
  expect(await readWebSessionUnderStartupLease(f.file, current)).toBeNull();
  expect(
    dbWork(f.file, (db) => readAccountSignInDisposition(db, observer)),
  ).toBe("password-only-permitted");
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM account_passkey_credentials WHERE user_id=? AND revoked_at_ms IS NULL",
          )
          .get(observer)?.n,
    ),
  ).toBe(0);
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM account_recovery_codes WHERE user_id=?",
          )
          .get(observer)?.n,
    ),
  ).toBe(0);
  expect(
    dbWork(f.file, (db) =>
      db
        .prepare(
          "SELECT code FROM arr_account_security_notifications WHERE user_id=? ORDER BY observed_at_ms",
        )
        .all(observer)
        .map((x) => x.code),
    ),
  ).toEqual(["mfa-enrolled", "mfa-removed"]);
  expect(
    dbWork(f.file, (db) =>
      readLiveSessionAssurance(db, adminSession, admin, now - 30000),
    ),
  ).toBe("mfa");
});
test("the last confirmed administrator cannot remove all factors even under optional policy", async () => {
  const f = fixture();
  dbWork(f.file, (db) =>
    db
      .prepare("UPDATE installation_mfa_policy SET mode='optional',revision=2")
      .run(),
  );
  expect(
    readOwnMfaViewUnderLease(f.file, admin, adminDigest, at),
  ).toMatchObject({ assurance: "mfa", canRemove: false });
  expect(
    await removeOwnMfaUnderLease(
      f.file,
      admin,
      adminDigest,
      password,
      codeNow(at),
      true,
      vault.open,
      f.signal,
      f.clock,
      () => 1,
    ),
  ).toBe(false);
  expect(dbWork(f.file, (db) => readAccountSignInDisposition(db, admin))).toBe(
    "mfa-required",
  );
});
test("password-only owner can change own password but cannot use weak proof to mutate another account or enrolled factor", async () => {
  const f = fixture(),
    digest = await weakDigest(f),
    next = "A second explicitly fictitious policy password";
  expect(
    await changeOwnPasswordOnlyUnderLease(
      f.file,
      admin,
      adminDigest,
      password,
      next,
      next,
      f.signal,
      f.clock,
      () => 1,
    ),
  ).toBe(false);
  expect(
    await changeOwnPasswordOnlyUnderLease(
      f.file,
      observer,
      digest,
      "wrong-password-123",
      next,
      next,
      f.signal,
      f.clock,
      () => 1,
    ),
  ).toBe(false);
  expect(
    await changeOwnPasswordOnlyUnderLease(
      f.file,
      observer,
      digest,
      password,
      next,
      next,
      f.signal,
      f.clock,
      () => 1,
    ),
  ).toBe(true);
  expect(await readWebSessionUnderStartupLease(f.file, digest)).toBeNull();
  const actual = dbWork(
    f.file,
    (db) =>
      db
        .prepare(
          "SELECT password_hash FROM account_password_credentials WHERE user_id=?",
        )
        .get(observer)?.password_hash,
  );
  expect(await verifyWebLoginPassword(next, actual)).toBe(true);
  expect(await verifyWebLoginPassword(password, actual)).toBe(false);
  expect(
    dbWork(f.file, (db) =>
      readLiveSessionAssurance(db, adminSession, admin, at),
    ),
  ).toBe("mfa");
});
test("after policy tightening the new password proof can only enroll a missing factor, never grant a session before proof", async () => {
  const f = fixture(),
    old = await weakDigest(f);
  dbWork(f.file, (db) =>
    db
      .prepare("UPDATE installation_mfa_policy SET mode='all',revision=2")
      .run(),
  );
  let now = at;
  const registry = createWebLoginPasswordProofs(
      f.file,
      scoped,
      () => 1,
      () => now,
    ),
    attempt = {};
  const proof = await registry.issue(attempt, observerEmail, password);
  if (!proof) throw Error("fixture proof");
  expect(await registry.passwordOnlyAllowed(attempt, proof)).toBe(false);
  expect(await registry.firstFactorDisposition(attempt, proof)).toBe(
    "enrollment-required",
  );
  expect(await registry.beginFirstFactor({}, proof)).toBeNull();
  const c = await registry.beginFirstFactor(attempt, proof);
  if (!c) throw Error("fixture enrollment");
  expect(await c.stage(enrollmentMaterial(), vault.open)).toBe(true);
  expect(await registry.completePasswordOnly(attempt, proof)).toBeNull();
  expect(await c.confirm(codeNow(now), vault.open)).toBe(true);
  expect(await c.confirm(codeNow(now), vault.open)).toBe(false);
  expect(await readWebSessionUnderStartupLease(f.file, old)).toBeNull();
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM web_sessions WHERE user_id=? AND revoked_at_ms IS NULL",
          )
          .get(observer)?.n,
    ),
  ).toBe(0);
  now += 30000;
  const relogin = {},
    fresh = await registry.issue(relogin, observerEmail, password);
  if (!fresh) throw Error("fixture proof");
  expect(await registry.firstFactorDisposition(relogin, fresh)).toBeNull();
  expect(
    (await registry.completeTotp(relogin, fresh, codeNow(now), vault.open))
      ?.token,
  ).toMatch(/^ws1_/u);
});
test("policy or credential changes between proof and enrollment confirmation fail closed with no persisted factor", async () => {
  const f = fixture(),
    registry = createWebLoginPasswordProofs(f.file, scoped, () => 1, f.clock),
    attempt = {};
  const proof = await registry.issue(attempt, observerEmail, password);
  if (!proof) throw Error("fixture proof");
  const c = await registry.beginFirstFactor(attempt, proof);
  if (!c) throw Error("fixture enrollment");
  expect(await c.stage(enrollmentMaterial(), vault.open)).toBe(true);
  dbWork(f.file, (db) =>
    db
      .prepare("UPDATE installation_mfa_policy SET mode='all',revision=2")
      .run(),
  );
  expect(await c.confirm(codeNow(at), vault.open)).toBe(false);
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare("SELECT count(*) AS n FROM totp_factors WHERE user_id=?")
          .get(observer)?.n,
    ),
  ).toBe(0);
});
import { openOfflineAccountAdministration } from "./offline-account-admin.js";
import { redeemPasswordResetUnderLease } from "./password-reset-links.js";
async function issueMissingFactorReset(f: ReturnType<typeof fixture>) {
  const local = await openOfflineAccountAdministration(
    f.file,
    f.signal,
    f.clock,
    () => 1,
  );
  try {
    if (!(await local.begin(adminEmail, password, codeNow(at), vault.open)))
      throw Error("fixture issuer proof");
    const link = await local.issuePasswordReset(observerEmail);
    if (!link) throw Error("fixture missing-factor reset link");
    return link;
  } finally {
    await local.close();
  }
}
test("manual reset link for the genuinely missing factor uses the exact policy and one-use token, never signs in", async () => {
  const f = fixture(),
    old = await weakDigest(f),
    link = await issueMissingFactorReset(f),
    next = "A changed password for the fictional reset user";
  expect(
    dbWork(f.file, (db) =>
      db
        .prepare(
          "SELECT target_assurance,target_factor_id,target_policy_revision FROM password_reset_links WHERE target_id=?",
        )
        .get(observer),
    ),
  ).toEqual({
    target_assurance: "password-only",
    target_factor_id: null,
    target_policy_revision: 1,
  });
  const redeem = (code: string) =>
    redeemPasswordResetUnderLease(
      f.file,
      link.token,
      next,
      code,
      vault.open,
      f.signal,
      () => at + 1000,
      () => 1,
    );
  expect(await redeem("123456")).toBe(false);
  expect(await redeem("")).toBe(true);
  expect(await redeem("")).toBe(false);
  expect(await readWebSessionUnderStartupLease(f.file, old)).toBeNull();
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM web_sessions WHERE user_id=? AND revoked_at_ms IS NULL",
          )
          .get(observer)?.n,
    ),
  ).toBe(0);
  const actual = dbWork(
    f.file,
    (db) =>
      db
        .prepare(
          "SELECT password_hash FROM account_password_credentials WHERE user_id=?",
        )
        .get(observer)?.password_hash,
  );
  expect(await verifyWebLoginPassword(next, actual)).toBe(true);
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare(
            "SELECT code FROM arr_account_security_notifications WHERE user_id=?",
          )
          .get(observer)?.code,
    ),
  ).toBe("password-reset-link");
});
test("missing-factor reset link cannot bypass a factor enrolled after issuance or changed policy; confirmed target cannot use blank code", async () => {
  const f = fixture(),
    link = await issueMissingFactorReset(f),
    next = "A changed password for the fictional reset user";
  dbWork(f.file, (db) =>
    db
      .prepare("UPDATE installation_mfa_policy SET mode='all',revision=2")
      .run(),
  );
  expect(
    await redeemPasswordResetUnderLease(
      f.file,
      link.token,
      next,
      "",
      vault.open,
      f.signal,
      () => at + 1000,
      () => 1,
    ),
  ).toBe(false);
  const strong = fixture();
  const local = await openOfflineAccountAdministration(
    strong.file,
    strong.signal,
    strong.clock,
    () => 1,
  );
  let token: string;
  try {
    expect(
      await local.begin(adminEmail, password, codeNow(at), vault.open),
    ).toBe(true);
    const issued = await local.issuePasswordReset(adminEmail);
    if (!issued) throw Error("fixture strong link");
    token = issued.token;
  } finally {
    await local.close();
  }
  expect(
    await redeemPasswordResetUnderLease(
      strong.file,
      token,
      next,
      "",
      vault.open,
      strong.signal,
      () => at + 1000,
      () => 1,
    ),
  ).toBe(false);
  expect(
    await redeemPasswordResetUnderLease(
      strong.file,
      token,
      next,
      codeNow(at + 30000),
      vault.open,
      strong.signal,
      () => at + 30000,
      () => 1,
    ),
  ).toBe(true);
});
import { protectSensitiveAction } from "./mfa-policy-model.mjs";
test("sensitive actions require the right level, role, and freshly verified factors even under optional policy", () => {
  const strong = {
    policy: "optional",
    role: "administrator",
    factor: "confirmed",
    active: true,
    assurance: "mfa",
  } as const;
  const weak = {
    policy: "optional",
    role: "administrator",
    factor: "missing",
    active: true,
    assurance: "password-only",
  } as const;
  const member = { ...strong, role: "user" } as const;
  const fresh = {
    recentPassword: true,
    recentMfa: true,
    newFactorConfirmed: true,
    removalWouldRespectPolicy: true,
  };
  for (const a of [
    "installation-administration",
    "policy-change",
    "own-mfa-removal",
    "own-recovery-code-generation",
    "own-password-change",
    "additional-factor-enrollment",
  ]) {
    expect(protectSensitiveAction(strong, a, fresh)).toBe(true);
    expect(
      protectSensitiveAction(strong, a, { ...fresh, recentPassword: false }),
    ).toBe(false);
    expect(
      protectSensitiveAction(strong, a, { ...fresh, recentMfa: false }),
    ).toBe(false);
  }
  for (const a of [
    "installation-administration",
    "policy-change",
    "own-mfa-removal",
    "own-recovery-code-generation",
    "additional-factor-enrollment",
  ])
    expect(protectSensitiveAction(weak, a, fresh)).toBe(false);
  expect(
    protectSensitiveAction(member, "installation-administration", fresh),
  ).toBe(false);
  expect(protectSensitiveAction(member, "policy-change", fresh)).toBe(false);
  expect(
    protectSensitiveAction(strong, "own-mfa-removal", {
      ...fresh,
      removalWouldRespectPolicy: false,
    }),
  ).toBe(false);
  expect(
    protectSensitiveAction(weak, "own-password-change", {
      recentPassword: true,
    }),
  ).toBe(true);
  expect(
    protectSensitiveAction(weak, "first-factor-enrollment", {
      recentPassword: true,
      newFactorConfirmed: true,
    }),
  ).toBe(true);
  expect(
    protectSensitiveAction(weak, "first-factor-enrollment", {
      recentPassword: true,
      newFactorConfirmed: false,
    }),
  ).toBe(false);
  expect(protectSensitiveAction(strong, "first-factor-enrollment", fresh)).toBe(
    false,
  );
  expect(
    protectSensitiveAction(strong, "additional-factor-enrollment", {
      ...fresh,
      newFactorConfirmed: false,
    }),
  ).toBe(false);
  expect(protectSensitiveAction(strong, "unknown", fresh)).toBe(false);
});
test("closing restricted login enrollment while confirmation waits for the writer prevents any factor persistence", async () => {
  const f = fixture();
  let delayed = false,
    entered!: () => void,
    release!: () => void;
  const waiting = new Promise<void>((r) => (entered = r)),
    unblock = new Promise<void>((r) => (release = r));
  const run = async <T>(operation: () => Promise<T>) => {
    if (delayed) {
      entered();
      await unblock;
    }
    return operation();
  };
  const registry = createWebLoginPasswordProofs(f.file, run, () => 1, f.clock),
    attempt = {};
  const proof = await registry.issue(attempt, observerEmail, password);
  if (!proof) throw Error("fixture proof");
  const c = await registry.beginFirstFactor(attempt, proof);
  if (!c) throw Error("fixture enrollment");
  expect(await c.stage(enrollmentMaterial(), vault.open)).toBe(true);
  delayed = true;
  const pending = c.confirm(codeNow(at), vault.open);
  await waiting;
  c.close();
  release();
  expect(await pending).toBe(false);
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare("SELECT count(*) AS n FROM totp_factors WHERE user_id=?")
          .get(observer)?.n,
    ),
  ).toBe(0);
});
test("orphaned second-factor material never authorizes a password-only downgrade or first-factor replacement", async () => {
  for (const kind of ["recovery", "passkey"]) {
    const f = fixture();
    dbWork(f.file, (db) => {
      if (kind === "recovery")
        db.prepare(
          "INSERT INTO account_recovery_codes(digest,user_id,role_key,factor_id,credential_at_ms,created_at_ms) VALUES(?,?,?,?,?,?)",
        ).run(
          "1".repeat(64),
          observer,
          "observer",
          "old-factor",
          at - 60000,
          at - 1000,
        );
      else {
        db.prepare("INSERT INTO account_passkey_handles VALUES(?,?)").run(
          observer,
          "A".repeat(43),
        );
        db.prepare(
          "INSERT INTO account_passkey_credentials VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        ).run(
          "a0000000-0000-4000-8000-000000000033",
          observer,
          "fixture-key-id",
          Buffer.alloc(32, 42),
          0,
          "singleDevice",
          0,
          "[]",
          at - 1000,
          null,
          null,
        );
      }
    });
    expect(
      dbWork(f.file, (db) => readAccountSignInDisposition(db, observer)),
    ).toBe("blocked");
    expect(
      await passwordOnlyAllowedUnderLease(
        f.file,
        scoped,
        binding(),
        () => true,
      ),
    ).toBe(false);
    expect(
      await createPasswordOnlySessionUnderLease(
        f.file,
        scoped,
        binding(),
        false,
        () => true,
        f.clock,
      ),
    ).toBeNull();
    const registry = createWebLoginPasswordProofs(
        f.file,
        scoped,
        () => 1,
        f.clock,
      ),
      attempt = {},
      proof = await registry.issue(attempt, observerEmail, password);
    if (!proof) throw Error("fixture proof");
    expect(await registry.firstFactorDisposition(attempt, proof)).toBeNull();
    expect(await registry.beginFirstFactor(attempt, proof)).toBeNull();
  }
});

test("custom role password proofs and sessions bind the exact live stored definition revision", async () => {
  const f = fixture(),
    key = "custom:family";
  const {
    insertCustomRoleDefinitionWithinWriter,
    updateCustomRoleDefinitionWithinWriter,
  } = await import("./custom-role-store.mjs");
  const { readAccountMfaState } = await import("./mfa-policy-store.mjs");
  const { protectSensitiveAction } = await import("./mfa-policy-model.mjs");
  dbWork(f.file, (db) => {
    db.exec("BEGIN IMMEDIATE");
    expect(
      insertCustomRoleDefinitionWithinWriter(
        db,
        key,
        ["library:read", "calendar:read"],
        at - 2000,
      )?.revision,
    ).toBe(1);
    db.prepare("UPDATE user_accounts SET role_key=? WHERE id=?").run(
      key,
      observer,
    );
    db.exec("COMMIT");
  });
  const a = {},
    b = {},
    registry = createWebLoginPasswordProofs(f.file, scoped, () => 1, f.clock);
  const proof = await registry.issue(a, observerEmail, password);
  const stale = await registry.issue(b, observerEmail, password);
  if (!proof || !stale) throw Error("fixture custom proof");
  expect(await registry.passwordOnlyAllowed(a, proof)).toBe(true);
  const weak = await registry.completePasswordOnly(a, proof);
  const digest = weak && readWebSessionDigest(weak.token);
  if (!digest) throw Error("fixture custom weak session");
  expect(await readWebSessionUnderStartupLease(f.file, digest)).not.toBeNull();
  const identity = dbWork(f.file, (db) => readAccountMfaState(db, observer));
  expect(identity).toMatchObject({ role: key, roleRevision: 1 });
  if (!identity) throw Error("fixture custom role identity");
  expect(
    protectSensitiveAction(
      { ...identity, factor: "confirmed", assurance: "mfa" },
      "installation-administration",
      { recentPassword: true, recentMfa: true },
    ),
  ).toBe(false);
  dbWork(f.file, (db) => {
    db.exec("BEGIN IMMEDIATE");
    expect(
      updateCustomRoleDefinitionWithinWriter(
        db,
        key,
        1,
        ["library:read"],
        at - 1000,
      )?.revision,
    ).toBe(2);
    db.exec("COMMIT");
  });
  expect(await registry.passwordOnlyAllowed(b, stale)).toBe(false);
  expect(await registry.completePasswordOnly(b, stale)).toBeNull();
  expect(await readWebSessionUnderStartupLease(f.file, digest)).toBeNull();
  const c = {},
    fresh = await registry.issue(c, observerEmail, password);
  if (!fresh) throw Error("fixture new proof");
  const result = await registry.completePasswordOnly(c, fresh);
  expect(result?.token).toMatch(/^ws1_/u);
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare(
            "SELECT role_revision AS r FROM web_session_security_evidence WHERE user_id=?",
          )
          .get(observer)?.r,
    ),
  ).toBe(2);
});

test("custom TOTP session consumes the factor only for the current role revision", async () => {
  const f = fixture(),
    key = "custom:family",
    factorId = "custom-factor";
  const {
    insertCustomRoleDefinitionWithinWriter,
    updateCustomRoleDefinitionWithinWriter,
  } = await import("./custom-role-store.mjs");
  dbWork(f.file, (db) => {
    db.exec("BEGIN IMMEDIATE");
    insertCustomRoleDefinitionWithinWriter(
      db,
      key,
      ["library:read", "calendar:read"],
      at - 2000,
    );
    db.prepare("UPDATE user_accounts SET role_key=? WHERE id=?").run(
      key,
      observer,
    );
    db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,?)").run(
      factorId,
      observer,
      vault.seal(seed, {
        purpose: "totp",
        ownerId: observer,
        recordId: factorId,
      }),
      at - 60000,
      at - 30000,
      Math.floor((at - 30000) / 30000),
    );
    db.exec("COMMIT");
  });
  const registry = createWebLoginPasswordProofs(
      f.file,
      scoped,
      () => 1,
      f.clock,
    ),
    a = {};
  const old = await registry.issue(a, observerEmail, password);
  if (!old) throw Error("fixture old TOTP proof");
  dbWork(f.file, (db) => {
    db.exec("BEGIN IMMEDIATE");
    updateCustomRoleDefinitionWithinWriter(
      db,
      key,
      1,
      ["library:read"],
      at - 1000,
    );
    db.exec("COMMIT");
  });
  expect(
    await registry.completeTotp(a, old, codeNow(at), vault.open),
  ).toBeNull();
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare(
            "SELECT last_accepted_step AS s FROM totp_factors WHERE user_id=?",
          )
          .get(observer)?.s,
    ),
  ).toBe(Math.floor((at - 30000) / 30000));
  const b = {},
    proof = await registry.issue(b, observerEmail, password);
  if (!proof) throw Error("fixture fresh TOTP proof");
  expect(await registry.passwordOnlyAllowed(b, proof)).toBe(false);
  const logged = await registry.completeTotp(b, proof, codeNow(at), vault.open);
  expect(logged?.token).toMatch(/^ws1_/u);
  const digest = logged && readWebSessionDigest(logged.token);
  if (!digest) throw Error("fixture custom TOTP session");
  expect(await readWebSessionUnderStartupLease(f.file, digest)).not.toBeNull();
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare(
            "SELECT role_revision AS r FROM web_session_security_evidence WHERE user_id=?",
          )
          .get(observer)?.r,
    ),
  ).toBe(2);
});

test("role assignment or disable/re-enable cannot resurrect a previously proved password", async () => {
  const f = fixture(),
    key = "custom:family";
  const { insertCustomRoleDefinitionWithinWriter } =
    await import("./custom-role-store.mjs");
  const registry = createWebLoginPasswordProofs(
    f.file,
    scoped,
    () => 1,
    f.clock,
  );
  dbWork(f.file, (db) => {
    db.exec("BEGIN IMMEDIATE");
    insertCustomRoleDefinitionWithinWriter(
      db,
      key,
      ["library:read"],
      at - 2000,
    );
    db.prepare("UPDATE user_accounts SET role_key=? WHERE id=?").run(
      key,
      observer,
    );
    db.exec("COMMIT");
  });
  const a = {},
    proof = await registry.issue(a, observerEmail, password);
  if (!proof) throw Error("fixture custom proof");
  dbWork(f.file, (db) => {
    db.exec("BEGIN IMMEDIATE");
    db.prepare("UPDATE user_accounts SET role_key='observer' WHERE id=?").run(
      observer,
    );
    db.prepare("UPDATE user_accounts SET role_key=? WHERE id=?").run(
      key,
      observer,
    );
    db.exec("COMMIT");
  });
  expect(await registry.completePasswordOnly(a, proof)).toBeNull();
  const b = {},
    beforeDisable = await registry.issue(b, observerEmail, password);
  if (!beforeDisable) throw Error("fixture second proof");
  dbWork(f.file, (db) => {
    db.prepare("UPDATE user_accounts SET is_active=0 WHERE id=?").run(observer);
    db.prepare("UPDATE user_accounts SET is_active=1 WHERE id=?").run(observer);
  });
  expect(await registry.recheck(b, beforeDisable)).toBeNull();
  const fresh = {},
    newProof = await registry.issue(fresh, observerEmail, password);
  if (!newProof) throw Error("fixture new proof");
  expect((await registry.completePasswordOnly(fresh, newProof))?.token).toMatch(
    /^ws1_/u,
  );
});

test("custom recovery codes are exact-role one-use factors and lose authority on role revision change", async () => {
  const f = fixture(),
    key = "custom:family",
    factorId = "custom-recovery-factor";
  const {
    insertCustomRoleDefinitionWithinWriter,
    updateCustomRoleDefinitionWithinWriter,
  } = await import("./custom-role-store.mjs");
  const { generateRecoveryCodeSet } =
    await import("./account-recovery-code-token.js");
  const [old, newCode] = generateRecoveryCodeSet();
  if (!old || !newCode) throw Error("fixture codes");
  const insertCode = (db: DatabaseSync, digest: string, revision: number) => {
    const epoch = db
      .prepare(
        "SELECT revision FROM account_role_assignment_revisions WHERE user_id=?",
      )
      .get(observer)?.revision;
    db.prepare(
      "INSERT INTO account_recovery_codes VALUES(?,?,?,?,?,?,?,?)",
    ).run(
      digest,
      observer,
      key,
      factorId,
      at - 60000,
      at - 1000,
      revision,
      epoch!,
    );
  };
  dbWork(f.file, (db) => {
    db.exec("BEGIN IMMEDIATE");
    insertCustomRoleDefinitionWithinWriter(
      db,
      key,
      ["library:read", "calendar:read"],
      at - 2000,
    );
    db.prepare("UPDATE user_accounts SET role_key=? WHERE id=?").run(
      key,
      observer,
    );
    db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,?)").run(
      factorId,
      observer,
      vault.seal(seed, {
        purpose: "totp",
        ownerId: observer,
        recordId: factorId,
      }),
      at - 60000,
      at - 30000,
      Math.floor((at - 30000) / 30000),
    );
    insertCode(db, old.digest, 1);
    db.exec("COMMIT");
  });
  const registry = createWebLoginPasswordProofs(
      f.file,
      scoped,
      () => 1,
      f.clock,
    ),
    a = {};
  const before = await registry.issue(a, observerEmail, password);
  if (!before) throw Error("fixture proof");
  dbWork(f.file, (db) => {
    db.exec("BEGIN IMMEDIATE");
    updateCustomRoleDefinitionWithinWriter(
      db,
      key,
      1,
      ["library:read"],
      at - 500,
    );
    expect(
      db
        .prepare(
          "SELECT count(*) AS n FROM account_recovery_codes WHERE user_id=? AND role_revision=2",
        )
        .get(observer)?.n,
    ).toBe(0);
    insertCode(db, newCode.digest, 2);
    db.exec("COMMIT");
  });
  expect(await registry.completeRecovery(a, before, newCode.code)).toBeNull();
  const b = {},
    fresh = await registry.issue(b, observerEmail, password);
  if (!fresh) throw Error("fixture fresh proof");
  expect(await registry.completeRecovery(b, fresh, old.code)).toBeNull();
  const result = await registry.completeRecovery(b, fresh, newCode.code);
  expect(result?.token).toMatch(/^ws1_/u);
  expect(await registry.completeRecovery(b, fresh, newCode.code)).toBeNull();
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare(
            "SELECT role_revision AS r FROM web_session_security_evidence WHERE user_id=?",
          )
          .get(observer)?.r,
    ),
  ).toBe(2);
});
