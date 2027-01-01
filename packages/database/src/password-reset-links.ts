import { Buffer } from "node:buffer";
import { createHash, randomBytes, randomUUID } from "node:crypto";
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
import {
  matchesOfflineAdminSnapshot,
  openOfflineWalDatabase,
  readOfflineAdminSnapshot,
  type OfflineAdminSnapshot,
} from "./offline-admin-totp-rotation.js";
import {
  matchesPasswordRecoverySnapshot,
  readPasswordRecoverySnapshot,
  replacePasswordWithinWriter,
  type PasswordRecoverySnapshot,
} from "./offline-password-recovery.js";

export const passwordResetLifetimeMs = 30 * 60 * 1000;
const quotaWindow = 60 * 60 * 1000;
const proofLifetime = 120000;
const prefix = "apr1_";
const positive = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const identifier = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(v);
const role = (v: unknown): v is string =>
  v === "administrator" || v === "user" || v === "observer";

type Reset = Readonly<{
  id: string;
  digest: string;
  issuer: OfflineAdminSnapshot;
  target: PasswordRecoverySnapshot;
  created: number;
  expires: number;
}>;
type OpenEnvelope = (
  envelope: string,
  context: SecretEnvelopeContext,
) => Buffer | null;
type Action =
  | "issued"
  | "superseded"
  | "cancelled"
  | "attempted"
  | "redeemed"
  | "account-disabled";

export function passwordResetDigest(token: unknown): string | null {
  if (
    typeof token !== "string" ||
    token.length !== 48 ||
    !/^apr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u.test(token)
  )
    return null;
  const bytes = Buffer.from(token.slice(prefix.length), "base64url");
  try {
    if (bytes.length !== 32 || prefix + bytes.toString("base64url") !== token)
      return null;
    return createHash("sha256")
      .update("arrpilot-password-reset-link-v1\0")
      .update(bytes)
      .digest("hex");
  } finally {
    bytes.fill(0);
  }
}
export function generatePasswordResetToken() {
  const bytes = randomBytes(32);
  try {
    const token = prefix + bytes.toString("base64url");
    const digest = passwordResetDigest(token);
    if (!digest) throw Error("PASSWORD_RESET_MATERIAL");
    return { token, digest };
  } finally {
    bytes.fill(0);
  }
}
function audit(
  db: DatabaseSync,
  id: string,
  actor: string,
  target: string,
  action: Action,
  now: number,
) {
  db.prepare("DELETE FROM password_reset_events WHERE observed_at_ms<?").run(
    now - 366 * 86400000,
  );
  db.exec(
    "DELETE FROM password_reset_events WHERE id IN (SELECT id FROM password_reset_events ORDER BY observed_at_ms DESC,id DESC LIMIT -1 OFFSET 19999)",
  );
  db.prepare("INSERT INTO password_reset_events VALUES(?,?,?,?,?,?)").run(
    randomUUID(),
    id,
    actor,
    target,
    action,
    now,
  );
}

/** Persist the account quota independently of the bounded audit history.
 * A full live quota table fails closed; never remove a recent row to admit a request. */
function reserve(
  db: DatabaseSync,
  target: string,
  kind: "issued" | "attempted",
  now: number,
) {
  db.prepare("DELETE FROM password_reset_quota WHERE observed_at_ms<=?").run(
    now - quotaWindow,
  );
  const local = db
    .prepare(
      "SELECT count(*) AS n FROM password_reset_quota WHERE target_id=? AND kind=?",
    )
    .get(target, kind)?.n;
  const total = db
    .prepare("SELECT count(*) AS n FROM password_reset_quota")
    .get()?.n;
  if (
    typeof local !== "number" ||
    typeof total !== "number" ||
    local >= 3 ||
    total >= 20000
  )
    return false;
  db.prepare("INSERT INTO password_reset_quota VALUES(?,?,?,?)").run(
    randomUUID(),
    target,
    kind,
    now,
  );
  return true;
}

/** Called only inside the confirmed administrator's existing writer. */
export function issuePasswordResetWithinWriter(
  db: DatabaseSync,
  issuer: OfflineAdminSnapshot,
  email: string,
  now: number,
  material: Readonly<{ token: string; digest: string }>,
) {
  if (
    !db.isTransaction ||
    !positive(now) ||
    !Number.isSafeInteger(now + passwordResetLifetimeMs) ||
    passwordResetDigest(material.token) !== material.digest
  )
    return null;
  const target = readPasswordRecoverySnapshot(db, email);
  if (
    !target ||
    now < target.credentialAt ||
    now < target.confirmed ||
    now < issuer.credentialUpdatedAt ||
    now < issuer.confirmedAt
  )
    return null;
  db.prepare("DELETE FROM password_reset_links WHERE expires_at_ms<=?").run(
    now,
  );
  const prior = db
    .prepare("SELECT id FROM password_reset_links WHERE target_id=?")
    .get(target.id);
  const total = db
    .prepare("SELECT count(*) AS n FROM password_reset_links")
    .get()?.n;
  if (
    typeof total !== "number" ||
    (!prior && total >= 200) ||
    !reserve(db, target.id, "issued", now)
  )
    return null;
  if (prior) {
    if (typeof prior.id !== "string") return null;
    audit(db, prior.id, issuer.userId, target.id, "superseded", now);
  }
  const id = randomUUID(),
    expiresAtMs = now + passwordResetLifetimeMs;
  db.prepare(
    `INSERT INTO password_reset_links VALUES(?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(target_id) DO UPDATE SET id=excluded.id,token_digest=excluded.token_digest,
        issuer_id=excluded.issuer_id,issuer_credential_at_ms=excluded.issuer_credential_at_ms,
        issuer_factor_id=excluded.issuer_factor_id,target_credential_at_ms=excluded.target_credential_at_ms,
        target_factor_id=excluded.target_factor_id,target_role=excluded.target_role,
        created_at_ms=excluded.created_at_ms,expires_at_ms=excluded.expires_at_ms`,
  ).run(
    id,
    target.id,
    material.digest,
    issuer.userId,
    issuer.credentialUpdatedAt,
    issuer.factorId,
    target.credentialAt,
    target.factor,
    target.role,
    now,
    expiresAtMs,
  );
  audit(db, id, issuer.userId, target.id, "issued", now);
  return { token: material.token, expiresAtMs };
}
export function cancelPasswordResetWithinWriter(
  db: DatabaseSync,
  actor: string,
  email: string,
  now: number,
) {
  if (!db.isTransaction || !positive(now) || !identifier(actor)) return false;
  const row = db
    .prepare(
      "SELECT l.id,l.target_id AS target FROM password_reset_links l JOIN user_accounts u ON u.id=l.target_id WHERE u.email_normalized=?",
    )
    .get(email);
  if (!row || typeof row.id !== "string" || !identifier(row.target))
    return false;
  if (
    db
      .prepare("DELETE FROM password_reset_links WHERE id=? AND target_id=?")
      .run(row.id, row.target).changes !== 1
  )
    return false;
  audit(db, row.id, actor, row.target, "cancelled", now);
  return true;
}
export function invalidateDisabledAccountResetLinksWithinWriter(
  db: DatabaseSync,
  actor: string,
  user: string,
  now: number,
) {
  if (
    !db.isTransaction ||
    !positive(now) ||
    !identifier(actor) ||
    !identifier(user)
  )
    return false;
  const rows = db
    .prepare(
      "SELECT id,target_id AS target FROM password_reset_links WHERE target_id=? OR issuer_id=?",
    )
    .all(user, user);
  for (const row of rows) {
    if (typeof row.id !== "string" || !identifier(row.target)) return false;
    audit(db, row.id, actor, row.target, "account-disabled", now);
  }
  db.prepare(
    "DELETE FROM password_reset_links WHERE target_id=? OR issuer_id=?",
  ).run(user, user);
  return true;
}

function readReset(
  db: DatabaseSync,
  digest: string,
  now: number,
): Reset | null {
  if (!positive(now)) return null;
  const row = db
    .prepare(
      `SELECT l.id,l.token_digest AS digest,l.target_id AS targetId,
    l.issuer_id AS issuerId,l.issuer_credential_at_ms AS issuerCredential,l.issuer_factor_id AS issuerFactor,
    l.target_credential_at_ms AS targetCredential,l.target_factor_id AS targetFactor,l.target_role AS targetRole,
    l.created_at_ms AS created,l.expires_at_ms AS expires,i.email_normalized AS issuerEmail,u.email_normalized AS targetEmail
    FROM password_reset_links l JOIN user_accounts i ON i.id=l.issuer_id
    JOIN user_accounts u ON u.id=l.target_id WHERE l.token_digest=?`,
    )
    .get(digest);
  if (
    !row ||
    typeof row.id !== "string" ||
    !/^[-a-f0-9]{36}$/u.test(row.id) ||
    row.digest !== digest ||
    !identifier(row.issuerId) ||
    !identifier(row.targetId) ||
    !identifier(row.issuerFactor) ||
    !identifier(row.targetFactor) ||
    !positive(row.issuerCredential) ||
    !positive(row.targetCredential) ||
    !role(row.targetRole) ||
    !positive(row.created) ||
    !positive(row.expires) ||
    row.expires - row.created !== passwordResetLifetimeMs ||
    now < row.created ||
    now >= row.expires ||
    typeof row.issuerEmail !== "string" ||
    typeof row.targetEmail !== "string"
  )
    return null;
  const issuer = readOfflineAdminSnapshot(db, row.issuerEmail),
    target = readPasswordRecoverySnapshot(db, row.targetEmail);
  if (
    !issuer ||
    !target ||
    issuer.userId !== row.issuerId ||
    issuer.credentialUpdatedAt !== row.issuerCredential ||
    issuer.factorId !== row.issuerFactor ||
    target.id !== row.targetId ||
    target.credentialAt !== row.targetCredential ||
    target.factor !== row.targetFactor ||
    target.role !== row.targetRole
  )
    return null;
  return {
    id: row.id,
    digest,
    issuer,
    target,
    created: row.created,
    expires: row.expires,
  };
}
function sameReset(a: Reset, b: Reset | null) {
  return (
    b !== null &&
    a.id === b.id &&
    a.digest === b.digest &&
    a.created === b.created &&
    a.expires === b.expires &&
    matchesOfflineAdminSnapshot(a.issuer, b.issuer) &&
    matchesPasswordRecoverySnapshot(a.target, b.target)
  );
}

/** One shot under a live verified startup lease: possession of the link alone
 * cannot replace a password. Reserve an account attempt before expensive work,
 * require its existing unconsumed authenticator code, revalidate all binding
 * and atomically consume the link, password change and targeted revocations. */
export async function redeemPasswordResetUnderLease(
  file: string,
  token: unknown,
  password: unknown,
  code: unknown,
  open: OpenEnvelope,
  signal: AbortSignal,
  clock = Date.now,
  monotonic = () => performance.now(),
): Promise<boolean> {
  const start = monotonic(),
    digest = passwordResetDigest(token);
  const fresh = () => {
    const age = monotonic() - start;
    return (
      !signal.aborted && Number.isFinite(age) && age >= 0 && age < proofLifetime
    );
  };
  if (
    !digest ||
    !isSupportedPassword(password) ||
    typeof code !== "string" ||
    code.length !== 6 ||
    !/^\d{6}$/u.test(code) ||
    !fresh()
  )
    return false;
  let reset: Reset | null;
  try {
    const now = clock();
    const db = openOfflineWalDatabase(file, false);
    try {
      db.exec("BEGIN IMMEDIATE");
      reset = readReset(db, digest, now);
      if (!reset || !fresh() || !reserve(db, reset.target.id, "attempted", now))
        return false;
      audit(
        db,
        reset.id,
        "system-reset-attempt",
        reset.target.id,
        "attempted",
        now,
      );
      if (!fresh()) return false;
      db.exec("COMMIT");
    } finally {
      try {
        if (db.isTransaction) db.exec("ROLLBACK");
      } finally {
        db.close();
      }
    }
    const target = reset.target;
    const seed = open(target.envelope, {
      purpose: "totp",
      ownerId: target.id,
      recordId: target.factor,
    });
    if (!seed) return false;
    let step: bigint | null;
    try {
      if (
        seed.length !== totpSecretBytes ||
        !fresh() ||
        now < target.confirmed ||
        now < target.credentialAt
      )
        return false;
      step = matchTotpStep(seed, code, now, BigInt(target.lastStep));
      if (step === null) return false;
    } finally {
      seed.fill(0);
    }
    if ((await verifyWebLoginPassword(password, target.hash)) || !fresh())
      return false;
    const hash = await hashPassword(password);
    const committedAt = clock();
    if (
      !positive(committedAt) ||
      committedAt <= target.credentialAt ||
      committedAt < now ||
      !fresh()
    )
      return false;
    const writer = openOfflineWalDatabase(file, false);
    try {
      writer.exec("BEGIN IMMEDIATE");
      if (!fresh() || !sameReset(reset, readReset(writer, digest, committedAt)))
        return false;
      if (
        writer
          .prepare(
            "DELETE FROM password_reset_links WHERE id=? AND target_id=? AND token_digest=?",
          )
          .run(reset.id, target.id, digest).changes !== 1
      )
        return false;
      if (
        !replacePasswordWithinWriter(
          writer,
          target,
          step,
          hash,
          committedAt,
          "password-reset-link",
        )
      )
        return false;
      audit(writer, reset.id, target.id, target.id, "redeemed", committedAt);
      if (!fresh()) return false;
      writer.exec("COMMIT");
      return true;
    } finally {
      try {
        if (writer.isTransaction) writer.exec("ROLLBACK");
      } finally {
        writer.close();
      }
    }
  } catch {
    return false;
  }
}
