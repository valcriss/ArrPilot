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
import {
  invitationLifetimeMs,
  newInvitationToken,
} from "./local-invitation-token.js";
import type {
  OfflineAccountAdministration,
  OfflineAccountRole,
} from "./offline-account-admin-contract.mjs";

import { recordOfflineInvitationEvent } from "./offline-invitation-audit.js";
import {
  generatePasswordResetToken,
  issuePasswordResetWithinWriter,
  cancelPasswordResetWithinWriter,
  invalidateDisabledAccountResetLinksWithinWriter,
} from "./password-reset-links.js";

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
export function validAccountInvitationEmail(v: unknown): v is string {
  return (
    typeof v === "string" &&
    v.length <= 254 &&
    v === v.toLowerCase() &&
    !/\p{C}/u.test(v) &&
    /^[^\s@]+@[^\s@]+$/u.test(v)
  );
}
export function isOfflineAccountRole(v: unknown): v is OfflineAccountRole {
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
export function consumeAccountAdminActorWithinWriter(
  db: DatabaseSync,
  a: Authority,
) {
  if (
    !db.isTransaction ||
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
export function auditOfflineAccountTransition(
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

/** Shared, caller-owned account lifecycle writes. The caller must prove a
 * current administrator and consume its factor step in this same transaction.
 * A false result must cause rollback; never publish partial transitions. */
export function issueAccountInvitationWithinWriter(
  db: DatabaseSync,
  actor: OfflineAdminSnapshot,
  email: string,
  selectedRole: OfflineAccountRole,
  digest: string,
  now: number,
  expiresAtMs: number,
) {
  if (
    !db.isTransaction ||
    !validAccountInvitationEmail(email) ||
    email === actor.email ||
    !isOfflineAccountRole(selectedRole) ||
    !clockValid(now) ||
    expiresAtMs !== now + invitationLifetimeMs ||
    !Number.isSafeInteger(expiresAtMs) ||
    !/^[0-9a-f]{64}$/u.test(digest)
  )
    return false;
  if (
    db
      .prepare("SELECT 1 FROM user_accounts WHERE email_normalized=?")
      .get(email) ||
    !db
      .prepare("SELECT 1 FROM roles WHERE key=? AND is_builtin=1")
      .get(selectedRole)
  )
    return false;
  db.prepare(
    "DELETE FROM offline_account_invitations WHERE expires_at_ms<=?",
  ).run(now);
  const existing = db
    .prepare(
      "SELECT id,role_key AS role FROM offline_account_invitations WHERE email_normalized=?",
    )
    .get(email);
  const total = Number(
    db.prepare("SELECT count(*) AS n FROM offline_account_invitations").get()
      ?.n,
  );
  if (!Number.isSafeInteger(total) || (!existing && total >= 200)) return false;
  if (existing) {
    if (typeof existing.id !== "string" || !isOfflineAccountRole(existing.role))
      return false;
    recordOfflineInvitationEvent(
      db,
      existing.id,
      actor.userId,
      "superseded",
      existing.role,
      now,
    );
  }
  const invitationId = randomUUID();
  db.prepare(
    `INSERT INTO offline_account_invitations VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(email_normalized) DO UPDATE SET id=excluded.id,token_digest=excluded.token_digest,issuer_id=excluded.issuer_id,issuer_credential_at_ms=excluded.issuer_credential_at_ms,issuer_factor_id=excluded.issuer_factor_id,role_key=excluded.role_key,created_at_ms=excluded.created_at_ms,expires_at_ms=excluded.expires_at_ms`,
  ).run(
    invitationId,
    email,
    digest,
    actor.userId,
    actor.credentialUpdatedAt,
    actor.factorId,
    selectedRole,
    now,
    expiresAtMs,
  );
  recordOfflineInvitationEvent(
    db,
    invitationId,
    actor.userId,
    "issued",
    selectedRole,
    now,
  );
  return true;
}

export function cancelAccountInvitationWithinWriter(
  db: DatabaseSync,
  actor: OfflineAdminSnapshot,
  email: string,
  now: number,
) {
  if (
    !db.isTransaction ||
    !validAccountInvitationEmail(email) ||
    !clockValid(now)
  )
    return false;
  const pending = db
    .prepare(
      "SELECT id,role_key AS role FROM offline_account_invitations WHERE email_normalized=?",
    )
    .get(email);
  if (
    !pending ||
    typeof pending.id !== "string" ||
    !isOfflineAccountRole(pending.role)
  )
    return false;
  if (
    db
      .prepare(
        "DELETE FROM offline_account_invitations WHERE email_normalized=?",
      )
      .run(email).changes !== 1
  )
    return false;
  recordOfflineInvitationEvent(
    db,
    pending.id,
    actor.userId,
    "cancelled",
    pending.role,
    now,
  );
  return true;
}

export function disableAccountWithinWriter(
  db: DatabaseSync,
  actor: OfflineAdminSnapshot,
  email: string,
  now: number,
) {
  if (
    !db.isTransaction ||
    !validAccountInvitationEmail(email) ||
    email === actor.email ||
    !clockValid(now)
  )
    return false;
  const target = db
    .prepare(
      `SELECT u.id,u.role_key AS role FROM user_accounts u
  JOIN roles r ON r.key=u.role_key WHERE u.email_normalized=? AND u.is_active=1 AND r.is_builtin=1`,
    )
    .get(email);
  if (
    !target ||
    !identifier(target.id) ||
    target.id === actor.userId ||
    !isOfflineAccountRole(target.role)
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
  const changed = db
    .prepare(
      "UPDATE user_accounts SET is_active=0 WHERE id=? AND is_active=1 AND role_key=?",
    )
    .run(target.id, target.role);
  if (changed.changes !== 1) return false;
  revoke(db, target.id, now);
  db.prepare(
    "UPDATE account_passkey_credentials SET revoked_at_ms=MAX(?,created_at_ms,COALESCE(last_used_at_ms,created_at_ms)) WHERE user_id=? AND revoked_at_ms IS NULL",
  ).run(now, target.id);
  db.prepare("DELETE FROM account_recovery_codes WHERE user_id=?").run(
    target.id,
  );
  if (
    !invalidateDisabledAccountResetLinksWithinWriter(
      db,
      actor.userId,
      target.id,
      now,
    )
  )
    return false;
  const issuerInvitations = db
    .prepare(
      "SELECT id,role_key AS role FROM offline_account_invitations WHERE issuer_id=?",
    )
    .all(target.id);
  for (const pending of issuerInvitations) {
    if (typeof pending.id !== "string" || !isOfflineAccountRole(pending.role))
      return false;
    recordOfflineInvitationEvent(
      db,
      pending.id,
      actor.userId,
      "issuer-disabled",
      pending.role,
      now,
    );
  }
  db.prepare("DELETE FROM offline_account_invitations WHERE issuer_id=?").run(
    target.id,
  );
  auditOfflineAccountTransition(
    db,
    actor.userId,
    target.id,
    "account-disabled",
    target.role,
    now,
  );
  return true;
}

/** Host-only administration. Bind a confirmed administrator's password and
 * current TOTP, then allow one explicit action. No host-only ceremony is
 * accessible through a Web/MCP route.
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
            if (validAccountInvitationEmail(email))
              s = readOfflineAdminSnapshot(db, email);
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
        !validAccountInvitationEmail(email) ||
        email === admin.owner.email ||
        !isOfflineAccountRole(selectedRole) ||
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
                !consumeAccountAdminActorWithinWriter(db, a)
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
              const superseded = db
                .prepare(
                  "SELECT id,role_key AS role FROM offline_account_invitations WHERE email_normalized=?",
                )
                .get(target.email);
              if (superseded) {
                if (
                  typeof superseded.id !== "string" ||
                  !isOfflineAccountRole(superseded.role)
                )
                  return false;
                recordOfflineInvitationEvent(
                  db,
                  superseded.id,
                  a.owner.userId,
                  "superseded-by-account",
                  superseded.role,
                  now,
                );
                db.prepare(
                  "DELETE FROM offline_account_invitations WHERE email_normalized=?",
                ).run(target.email);
              }
              recordAccountSecurityNotification(
                db,
                target.userId,
                "mfa-enrolled",
                now,
              );
              auditOfflineAccountTransition(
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
    async issueInvitation(email: string | null, selectedRole: unknown) {
      if (phase !== "admitted" || !admin || !fresh()) return null;
      const a = admin;
      phase = "spent";
      admin = null;
      if (
        !validAccountInvitationEmail(email) ||
        email === a.owner.email ||
        !isOfflineAccountRole(selectedRole)
      )
        return null;
      try {
        return await scope.run(() => {
          const now = clock();
          if (
            !clockValid(now) ||
            !Number.isSafeInteger(now + invitationLifetimeMs) ||
            !fresh()
          )
            return null;
          const { token, digest } = newInvitationToken();
          const expiresAtMs = now + invitationLifetimeMs;
          const committed = transaction((db) => {
            return (
              consumeAccountAdminActorWithinWriter(db, a) &&
              issueAccountInvitationWithinWriter(
                db,
                a.owner,
                email,
                selectedRole,
                digest,
                now,
                expiresAtMs,
              )
            );
          });
          return committed ? { token, expiresAtMs } : null;
        });
      } catch {
        return null;
      }
    },
    async cancelInvitation(email: string | null) {
      if (phase !== "admitted" || !admin || !fresh()) return false;
      const a = admin;
      phase = "spent";
      admin = null;
      if (!validAccountInvitationEmail(email)) return false;
      try {
        return await scope.run(() =>
          transaction((db) => {
            const now = clock();
            if (
              !clockValid(now) ||
              !consumeAccountAdminActorWithinWriter(db, a)
            )
              return false;
            return cancelAccountInvitationWithinWriter(db, a.owner, email, now);
          }),
        );
      } catch {
        return false;
      }
    },
    async issuePasswordReset(email: string | null) {
      if (phase !== "admitted" || !admin || !fresh()) return null;
      const a = admin;
      phase = "spent";
      admin = null;
      if (!validAccountInvitationEmail(email)) return null;
      try {
        return await scope.run(() => {
          const now = clock();
          const material = generatePasswordResetToken();
          let result: { token: string; expiresAtMs: number } | null = null;
          const committed = transaction((db) => {
            if (
              !clockValid(now) ||
              !consumeAccountAdminActorWithinWriter(db, a)
            )
              return false;
            result = issuePasswordResetWithinWriter(
              db,
              a.owner,
              email,
              now,
              material,
            );
            return result !== null;
          });
          return committed ? result : null;
        });
      } catch {
        return null;
      }
    },
    async cancelPasswordReset(email: string | null) {
      if (phase !== "admitted" || !admin || !fresh()) return false;
      const a = admin;
      phase = "spent";
      admin = null;
      if (!validAccountInvitationEmail(email)) return false;
      try {
        return await scope.run(() =>
          transaction((db) => {
            const now = clock();
            return (
              clockValid(now) &&
              consumeAccountAdminActorWithinWriter(db, a) &&
              cancelPasswordResetWithinWriter(db, a.owner.userId, email, now)
            );
          }),
        );
      } catch {
        return false;
      }
    },
    async disableAccount(email: string | null) {
      if (phase !== "admitted" || !admin || !fresh()) return false;
      const a = admin;
      phase = "spent";
      admin = null;
      if (!validAccountInvitationEmail(email) || email === a.owner.email)
        return false;
      try {
        return await scope.run(() => {
          const now = clock();
          if (!clockValid(now) || !fresh()) return false;
          return transaction((db) => {
            return (
              consumeAccountAdminActorWithinWriter(db, a) &&
              disableAccountWithinWriter(db, a.owner, email, now)
            );
          });
        });
      } catch {
        return false;
      }
    },
    close,
  });
}
