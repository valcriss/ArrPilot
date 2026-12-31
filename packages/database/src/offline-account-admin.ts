import { Buffer } from "node:buffer";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { DatabaseSync } from "node:sqlite";
import {
  hashPassword,
  isSupportedPassword,
  matchTotpStep,
  totpSecretBytes,
  verifyWebLoginPassword,
  type SecretEnvelopeContext,
} from "@arrpilot/security";
import { acquireDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";
import { createStartupLeaseScope } from "./startup-lease-scope.mjs";
import {
  openOfflineWalDatabase,
  readOfflineAdminSnapshot,
  matchesOfflineAdminSnapshot,
  type OfflineAdminSnapshot,
} from "./offline-admin-totp-rotation.js";
import { recordAccountSecurityNotification } from "./local-account-security-events.js";
import type {
  OfflineAccountAdministration,
  OfflineAccountRole,
} from "./offline-account-admin-contract.mjs";

type OpenEnvelope = (
  envelope: string,
  context: SecretEnvelopeContext,
) => Buffer | null;
type Material = Readonly<{
  ownerId: string;
  factorId: string;
  secretEnvelope: string;
}>;
type Account = {
  userId: string;
  email: string;
  role: OfflineAccountRole;
  hash: string;
};
type Authority = { owner: OfflineAdminSnapshot; step: bigint };
const ttl = 120000;
const day = 86400000;
function validEmail(v: unknown): v is string {
  return (
    typeof v === "string" &&
    v.length <= 254 &&
    v === v.toLowerCase() &&
    !/\p{C}/u.test(v) &&
    /^[^\s@]+@[^\s@]+$/u.test(v)
  );
}
function role(v: unknown): v is OfflineAccountRole {
  return v === "administrator" || v === "user" || v === "observer";
}
const clockValid = (v: number) => Number.isSafeInteger(v) && v > 0;
const identifier = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(v);
function ownerSeed(open: OpenEnvelope, actor: OfflineAdminSnapshot) {
  return open(actor.envelope, {
    purpose: "totp",
    ownerId: actor.userId,
    recordId: actor.factorId,
  });
}
function targetSeed(open: OpenEnvelope, m: Material) {
  return open(m.secretEnvelope, {
    purpose: "totp",
    ownerId: m.ownerId,
    recordId: m.factorId,
  });
}
/** Verify same authority within the writer and consume the already-proved
 * actor step in the same transaction as the account transition. */
function consumeActor(db: DatabaseSync, a: Authority) {
  if (
    !matchesOfflineAdminSnapshot(
      a.owner,
      readOfflineAdminSnapshot(db, a.owner.email),
    )
  )
    return false;
  return (
    db
      .prepare(
        `UPDATE totp_factors SET last_accepted_step=? WHERE user_id=? AND id=?
    AND secret_envelope=? AND confirmed_at_ms=? AND last_accepted_step=?`,
      )
      .run(
        a.step,
        a.owner.userId,
        a.owner.factorId,
        a.owner.envelope,
        a.owner.confirmedAt,
        a.owner.lastStep,
      ).changes === 1
  );
}
function audit(
  db: DatabaseSync,
  actor: string,
  target: string,
  action: "account-created" | "account-disabled",
  targetRole: OfflineAccountRole,
  now: number,
) {
  db.prepare(
    "DELETE FROM offline_account_admin_events WHERE observed_at_ms<?",
  ).run(now - 366 * day);
  db.exec(
    "DELETE FROM offline_account_admin_events WHERE id IN (SELECT id FROM offline_account_admin_events ORDER BY observed_at_ms DESC,id DESC LIMIT -1 OFFSET 19999)",
  );
  db.prepare(
    "INSERT INTO offline_account_admin_events VALUES(?,?,?,?,?,?)",
  ).run(randomUUID(), actor, target, action, targetRole, now);
}
function revoke(db: DatabaseSync, user: string, now: number) {
  db.prepare(
    "UPDATE web_sessions SET revoked_at_ms=MAX(last_activity_at_ms,?) WHERE user_id=? AND revoked_at_ms IS NULL",
  ).run(now, user);
  db.prepare("UPDATE oauth_read_consents SET revoked=1 WHERE user_id=?").run(
    user,
  );
  db.prepare("DELETE FROM oauth_read_consent_sources WHERE user_id=?").run(
    user,
  );
  db.prepare(
    "UPDATE oauth_production_read_grants SET revoked=1 WHERE user_id=?",
  ).run(user);
  db.prepare("DELETE FROM oauth_production_read_sources WHERE user_id=?").run(
    user,
  );
}

/** Host-only administration. Bind a confirmed administrator's password and
 * current TOTP, then allow one explicit action. Neither creation nor
 * disabling can be obtained from an ordinary server lease or Web/MCP route.
 * All new accounts enroll TOTP before publication; no pending account or
 * default access grant is inserted. */
export async function openOfflineAccountAdministration(
  file: string,
  signal: AbortSignal,
  clock = Date.now,
  monotonic = () => performance.now(),
): Promise<OfflineAccountAdministration> {
  const lease = await acquireDatabaseMaintenance(file);
  try {
    assertDatabaseSchema(lease.database);
    const db = openOfflineWalDatabase(lease.database, true);
    db.close();
  } catch {
    await lease.release();
    throw Error("DATABASE_OFFLINE_ACCOUNT_ADMIN_UNAVAILABLE");
  }
  const scope = createStartupLeaseScope(lease.release);
  let closed = false;
  let phase: "new" | "admitted" | "prepared" | "staged" | "spent" = "new";
  let start = 0;
  let admin: Authority | null = null;
  let account: Account | null = null;
  let staged: (Material & { createdAt: number }) | null = null;
  const fresh = () => {
    const age = monotonic() - start;
    return (
      !closed &&
      !signal.aborted &&
      Number.isFinite(age) &&
      age >= 0 &&
      age < ttl
    );
  };
  async function close() {
    closed = true;
    admin = account = staged = null;
    await scope.release();
  }
  function transaction(work: (db: DatabaseSync) => boolean) {
    const db = openOfflineWalDatabase(lease.database, false);
    try {
      db.exec("BEGIN IMMEDIATE");
      if (!fresh() || !work(db) || !fresh()) return false;
      db.exec("COMMIT");
      return true;
    } finally {
      try {
        if (db.isTransaction) db.exec("ROLLBACK");
      } finally {
        db.close();
      }
    }
  }
  return Object.freeze({
    async begin(
      email: string | null,
      password: unknown,
      code: unknown,
      open: OpenEnvelope,
    ) {
      if (phase !== "new" || closed || signal.aborted) return false;
      phase = "spent";
      start = monotonic();
      if (
        !Number.isFinite(start) ||
        start < 0 ||
        !isSupportedPassword(password)
      )
        return false;
      try {
        return await scope.run(async () => {
          let s: OfflineAdminSnapshot | null = null;
          const db = openOfflineWalDatabase(lease.database, true);
          try {
            if (validEmail(email)) s = readOfflineAdminSnapshot(db, email);
          } finally {
            db.close();
          }
          const valid = await verifyWebLoginPassword(password, s?.hash);
          if (!valid || !s || !fresh()) return false;
          const seed = ownerSeed(open, s);
          if (!seed) return false;
          try {
            const now = clock();
            if (!clockValid(now) || now < s.confirmedAt) return false;
            const step = matchTotpStep(seed, code, now, BigInt(s.lastStep));
            if (step === null || !fresh()) return false;
            const current = openOfflineWalDatabase(lease.database, true);
            try {
              if (
                !matchesOfflineAdminSnapshot(
                  s,
                  readOfflineAdminSnapshot(current, s.email),
                )
              )
                return false;
            } finally {
              current.close();
            }
            admin = { owner: s, step };
            phase = "admitted";
            return true;
          } finally {
            seed.fill(0);
          }
        });
      } catch {
        return false;
      }
    },
    async prepareAccount(
      email: string | null,
      selectedRole: unknown,
      password: unknown,
    ) {
      if (phase !== "admitted" || !admin || !fresh()) return null;
      phase = "spent";
      if (
        !validEmail(email) ||
        email === admin.owner.email ||
        !role(selectedRole) ||
        !isSupportedPassword(password)
      )
        return null;
      try {
        return await scope.run(async () => {
          const db = openOfflineWalDatabase(lease.database, true);
          try {
            if (
              db
                .prepare("SELECT 1 FROM user_accounts WHERE email_normalized=?")
                .get(email)
            )
              return null;
          } finally {
            db.close();
          }
          const hash = await hashPassword(password);
          if (!fresh()) return null;
          account = { userId: randomUUID(), email, role: selectedRole, hash };
          phase = "prepared";
          return { userId: account.userId };
        });
      } catch {
        return null;
      }
    },
    async stageAccount(material: Material, open: OpenEnvelope) {
      if (phase !== "prepared" || !account || !admin || !fresh() || !material)
        return false;
      const owner = admin.owner,
        target = account;
      phase = "spent";
      if (
        material.ownerId !== target.userId ||
        !identifier(material.factorId) ||
        material.factorId === owner.factorId ||
        typeof material.secretEnvelope !== "string" ||
        material.secretEnvelope.length < 67 ||
        material.secretEnvelope.length > 256
      )
        return false;
      try {
        return await scope.run(() => {
          if (!fresh()) return false;
          const original = ownerSeed(open, owner);
          if (!original) return false;
          let seed: Buffer | null = null;
          try {
            seed = targetSeed(open, material);
            const now = clock();
            if (
              !seed ||
              seed.length !== totpSecretBytes ||
              original.length !== totpSecretBytes ||
              timingSafeEqual(seed, original) ||
              !clockValid(now) ||
              !fresh()
            )
              return false;
            staged = { ...material, createdAt: now };
            phase = "staged";
            return true;
          } finally {
            original.fill(0);
            seed?.fill(0);
          }
        });
      } catch {
        return false;
      }
    },
    async confirmAccount(code: unknown, open: OpenEnvelope) {
      if (phase !== "staged" || !admin || !account || !staged || !fresh())
        return false;
      const a = admin,
        target = account,
        m = staged;
      phase = "spent";
      admin = account = staged = null;
      try {
        return await scope.run(() => {
          if (!fresh()) return false;
          const seed = targetSeed(open, m);
          if (!seed) return false;
          try {
            const now = clock();
            if (
              !clockValid(now) ||
              now < m.createdAt ||
              now - m.createdAt >= ttl
            )
              return false;
            const step = matchTotpStep(seed, code, now, null);
            if (
              step === null ||
              step < BigInt(m.createdAt) / 30000n ||
              !fresh()
            )
              return false;
            return transaction((db) => {
              if (
                db
                  .prepare(
                    "SELECT 1 FROM user_accounts WHERE email_normalized=?",
                  )
                  .get(target.email) ||
                !db
                  .prepare("SELECT 1 FROM roles WHERE key=? AND is_builtin=1")
                  .get(target.role) ||
                !consumeActor(db, a)
              )
                return false;
              db.prepare(
                "INSERT INTO user_accounts(id,email_normalized,is_active,role_key,created_at) VALUES(?,?,1,?,CURRENT_TIMESTAMP)",
              ).run(target.userId, target.email, target.role);
              db.prepare(
                "INSERT INTO account_password_credentials(user_id,password_hash,updated_at_ms) VALUES(?,?,?)",
              ).run(target.userId, target.hash, now);
              db.prepare(
                "INSERT INTO totp_factors(id,user_id,secret_envelope,created_at_ms,confirmed_at_ms,last_accepted_step) VALUES(?,?,?,?,?,?)",
              ).run(
                m.factorId,
                target.userId,
                m.secretEnvelope,
                m.createdAt,
                now,
                step,
              );
              recordAccountSecurityNotification(
                db,
                target.userId,
                "mfa-enrolled",
                now,
              );
              audit(
                db,
                a.owner.userId,
                target.userId,
                "account-created",
                target.role,
                now,
              );
              return true;
            });
          } finally {
            seed.fill(0);
          }
        });
      } catch {
        return false;
      }
    },
    async disableAccount(email: string | null) {
      if (phase !== "admitted" || !admin || !fresh()) return false;
      const a = admin;
      phase = "spent";
      admin = null;
      if (!validEmail(email) || email === a.owner.email) return false;
      try {
        return await scope.run(() => {
          const now = clock();
          if (!clockValid(now) || !fresh()) return false;
          return transaction((db) => {
            const target = db
              .prepare(
                `SELECT u.id,u.role_key AS role FROM user_accounts u
              JOIN roles r ON r.key=u.role_key WHERE u.email_normalized=? AND u.is_active=1 AND r.is_builtin=1`,
              )
              .get(email);
            if (
              !target ||
              !identifier(target.id) ||
              target.id === a.owner.userId ||
              !role(target.role)
            )
              return false;
            if (
              target.role === "administrator" &&
              !db
                .prepare(
                  `SELECT 1 FROM user_accounts u JOIN roles r ON r.key=u.role_key
              WHERE u.id<>? AND u.is_active=1 AND u.role_key='administrator' AND r.is_builtin=1 LIMIT 1`,
                )
                .get(target.id)
            )
              return false;
            if (!consumeActor(db, a)) return false;
            const changed = db
              .prepare(
                "UPDATE user_accounts SET is_active=0 WHERE id=? AND is_active=1 AND role_key=?",
              )
              .run(target.id, target.role);
            if (changed.changes !== 1) return false;
            revoke(db, target.id, now);
            audit(
              db,
              a.owner.userId,
              target.id,
              "account-disabled",
              target.role,
              now,
            );
            return true;
          });
        });
      } catch {
        return false;
      }
    },
    close,
  });
}
