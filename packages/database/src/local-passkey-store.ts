import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { createWebSessionToken } from "@arrpilot/security";
import { insertSessionAssuranceWithinWriter } from "./mfa-policy-store.mjs";
import {
  withArrConnectionRead,
  withArrConnectionWrite,
} from "./arr-active-connection.js";
import { authenticatingWebSessionId } from "./local-web-session-management.js";
import {
  readPasswordRecoverySnapshot,
  matchesPasswordRecoverySnapshot,
  type PasswordRecoverySnapshot,
} from "./offline-password-recovery.js";
import { recordAccountSecurityNotification } from "./local-account-security-events.js";
import { newWebAuthnUserHandle, type StoredPasskey } from "./webauthn-proof.js";
const maxActive = 16,
  maxHistory = 64,
  day = 86400000;
const time = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const canonical = (raw: unknown, max: number): raw is string =>
  typeof raw === "string" &&
  raw.length > 0 &&
  raw.length <= max &&
  /^[A-Za-z0-9_-]+$/u.test(raw) &&
  Buffer.from(raw, "base64url").toString("base64url") === raw;
const validHandle = (v: unknown): v is string =>
  canonical(v, 43) &&
  v.length === 43 &&
  Buffer.from(v, "base64url").length === 32;
const isCounter = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 0xffffffff;
const transportSet = new Set([
  "usb",
  "nfc",
  "ble",
  "internal",
  "hybrid",
  "smart-card",
]);
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length === 36 &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(v);
function validatedTransports(raw: unknown): string[] | null {
  if (
    !Array.isArray(raw) ||
    raw.length > transportSet.size ||
    raw.some((t) => typeof t !== "string" || !transportSet.has(t)) ||
    new Set(raw).size !== raw.length
  )
    return null;
  return [...raw];
}
function validPasskey(k: StoredPasskey) {
  return (
    canonical(k.id, 1024) &&
    k.publicKey instanceof Uint8Array &&
    k.publicKey.length >= 16 &&
    k.publicKey.length <= 4096 &&
    isCounter(k.counter) &&
    validatedTransports(k.transports) !== null &&
    (k.deviceType === "singleDevice" || k.deviceType === "multiDevice") &&
    typeof k.backedUp === "boolean" &&
    (k.deviceType !== "singleDevice" || !k.backedUp)
  );
}
type DbCredential = StoredPasskey & {
  recordId: string;
  createdAt: number;
  lastUsedAt: number | null;
};
function credentials(db: DatabaseSync, actor: string): DbCredential[] {
  const rows = db
    .prepare(
      "SELECT id,credential_id,public_key,counter,device_type,backed_up,transports_json,created_at_ms,last_used_at_ms FROM account_passkey_credentials WHERE user_id=? AND revoked_at_ms IS NULL ORDER BY id LIMIT 17",
    )
    .all(actor);
  if (rows.length > maxActive) throw Error("PASSKEY_LIMIT");
  return rows.map((row) => {
    const transport =
      typeof row.transports_json === "string"
        ? validatedTransports(JSON.parse(row.transports_json))
        : null;
    if (
      !uuid(row.id) ||
      typeof row.credential_id !== "string" ||
      !(row.public_key instanceof Uint8Array) ||
      !isCounter(row.counter) ||
      (row.device_type !== "singleDevice" &&
        row.device_type !== "multiDevice") ||
      (row.backed_up !== 0 && row.backed_up !== 1) ||
      !transport ||
      !time(row.created_at_ms) ||
      (row.last_used_at_ms !== null &&
        (!time(row.last_used_at_ms) || row.last_used_at_ms < row.created_at_ms))
    )
      throw Error("PASSKEY_EVIDENCE");
    const k: DbCredential = {
      recordId: row.id,
      id: row.credential_id,
      publicKey: new Uint8Array(row.public_key),
      counter: row.counter,
      deviceType: row.device_type,
      backedUp: row.backed_up === 1,
      transports: transport,
      createdAt: row.created_at_ms,
      lastUsedAt: row.last_used_at_ms,
    };
    if (!validPasskey(k)) throw Error("PASSKEY_EVIDENCE");
    return k;
  });
}
function readHandle(db: DatabaseSync, actor: string): string | null {
  const row = db
    .prepare("SELECT handle FROM account_passkey_handles WHERE user_id=?")
    .get(actor);
  if (!row) return null;
  if (!validHandle(row.handle)) throw Error("PASSKEY_HANDLE");
  return row.handle;
}
function ownAccount(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
) {
  if (!time(now) || digest.byteLength !== 32) return null;
  const session = authenticatingWebSessionId(db, actor, digest, now);
  if (!session) return null;
  const row = db
    .prepare(
      "SELECT email_normalized AS email FROM user_accounts WHERE id=? AND is_active=1",
    )
    .get(actor);
  if (typeof row?.email !== "string") return null;
  const account = readPasswordRecoverySnapshot(db, row.email, true);
  return account?.id === actor ? { session, account } : null;
}
/** An internal snapshot only. Never return account credential hash/envelope,
 * handle or key material to an HTTP list. This does not authorize enrollment. */
export function readOwnPasskeyEnrollmentSnapshot(
  file: string,
  actor: string,
  digest: Uint8Array,
  now: number,
) {
  return withArrConnectionRead(file, (db) => {
    const owner = ownAccount(db, actor, digest, now);
    if (!owner) return null;
    const existingHandle = readHandle(db, actor),
      items = credentials(db, actor);
    const count = db
      .prepare(
        "SELECT count(*) AS n FROM account_passkey_credentials WHERE user_id=?",
      )
      .get(actor)?.n;
    if (
      typeof count !== "number" ||
      count >= maxHistory ||
      items.length >= maxActive
    )
      return null;
    if (!existingHandle && items.length !== 0) throw Error("PASSKEY_HANDLE");
    return {
      ...owner,
      existingHandle,
      handle: existingHandle ?? newWebAuthnUserHandle(),
      items,
    };
  });
}
export function listOwnPasskeysUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  now = Date.now(),
) {
  return withArrConnectionRead(file, (db) => {
    if (!ownAccount(db, actor, digest, now)) return null;
    return {
      items: credentials(db, actor).map((k) => ({
        id: k.recordId,
        createdAtMs: k.createdAt,
        lastUsedAtMs: k.lastUsedAt,
        deviceType: k.deviceType,
        backedUp: k.backedUp,
        transports: k.transports,
      })),
    };
  });
}
function invalidateOwnAccess(db: DatabaseSync, actor: string, now: number) {
  db.prepare(
    "UPDATE web_sessions SET revoked_at_ms=MAX(last_activity_at_ms,?) WHERE user_id=? AND revoked_at_ms IS NULL",
  ).run(now, actor);
  db.prepare("UPDATE oauth_read_consents SET revoked=1 WHERE user_id=?").run(
    actor,
  );
  db.prepare("DELETE FROM oauth_read_consent_sources WHERE user_id=?").run(
    actor,
  );
  db.prepare(
    "UPDATE oauth_production_read_grants SET revoked=1 WHERE user_id=?",
  ).run(actor);
  db.prepare("DELETE FROM oauth_production_read_sources WHERE user_id=?").run(
    actor,
  );
  db.prepare("DELETE FROM account_recovery_codes WHERE user_id=?").run(actor);
  db.prepare(
    "DELETE FROM password_reset_links WHERE target_id=? OR issuer_id=?",
  ).run(actor, actor);
}
type EnrollmentSnapshot = NonNullable<
  ReturnType<typeof readOwnPasskeyEnrollmentSnapshot>
>;
/** Commit only library-verified registration after exact recent password+TOTP
 * proof. Recheck account/session/handle/step under writer. Any write failure
 * throws, so no factor step is consumed unless all changes commit. */
export function commitOwnPasskeyEnrollment(
  file: string,
  actor: string,
  digest: Uint8Array,
  snapshot: EnrollmentSnapshot,
  step: bigint,
  key: StoredPasskey,
  now: number,
  isLive: () => boolean,
): boolean {
  if (
    !time(now) ||
    !validPasskey(key) ||
    !validHandle(snapshot.handle) ||
    !isLive()
  )
    return false;
  try {
    return withArrConnectionWrite(file, (db) => {
      const exact = ownAccount(db, actor, digest, now),
        account = snapshot.account;
      if (
        !exact ||
        exact.session !== snapshot.session ||
        !matchesPasswordRecoverySnapshot(account, exact.account) ||
        readHandle(db, actor) !== snapshot.existingHandle ||
        !isLive() ||
        step <= BigInt(account.lastStep) ||
        now < account.confirmed ||
        now < account.credentialAt
      )
        return false;
      if (
        credentials(db, actor).length >= maxActive ||
        Number(
          db
            .prepare(
              "SELECT count(*) AS n FROM account_passkey_credentials WHERE user_id=?",
            )
            .get(actor)?.n,
        ) >= maxHistory
      )
        return false;
      if (
        db
          .prepare(
            "SELECT 1 FROM account_passkey_credentials WHERE credential_id=?",
          )
          .get(key.id)
      )
        return false;
      if (
        db
          .prepare(
            "UPDATE totp_factors SET last_accepted_step=? WHERE user_id=? AND id=? AND last_accepted_step=?",
          )
          .run(step, actor, account.factor, account.lastStep).changes !== 1
      )
        throw Error("PASSKEY_ROLLBACK");
      if (!snapshot.existingHandle)
        db.prepare("INSERT INTO account_passkey_handles VALUES(?,?)").run(
          actor,
          snapshot.handle,
        );
      db.prepare(
        "INSERT INTO account_passkey_credentials VALUES(?,?,?,?,?,?,?,?,?,NULL,NULL)",
      ).run(
        randomUUID(),
        actor,
        key.id,
        key.publicKey,
        key.counter,
        key.deviceType,
        key.backedUp ? 1 : 0,
        JSON.stringify(key.transports),
        now,
      );
      invalidateOwnAccess(db, actor, now);
      recordAccountSecurityNotification(db, actor, "passkey-enrolled", now);
      if (!isLive()) throw Error("PASSKEY_ROLLBACK");
      return true;
    });
  } catch {
    return false;
  }
}
export type PasswordBinding = Readonly<{
  userId: string;
  emailNormalized: string;
  roleKey: string;
  roleRevision?: number | null;
  assignmentRevision?: number;
  passwordHash: string;
  updatedAtMs: bigint;
}>;
function matchPasswordBinding(
  db: DatabaseSync,
  b: PasswordBinding,
): PasswordRecoverySnapshot | null {
  const a = readPasswordRecoverySnapshot(db, b.emailNormalized, true);
  return a &&
    a.id === b.userId &&
    a.role === b.roleKey &&
    a.roleRevision === (b.roleRevision ?? null) &&
    (!(a.roleRevision !== null || b.assignmentRevision !== undefined) ||
      a.assignmentRevision === b.assignmentRevision) &&
    a.hash === b.passwordHash &&
    BigInt(a.credentialAt) === b.updatedAtMs
    ? a
    : null;
}
export function readPasskeysForPasswordProof(
  file: string,
  binding: PasswordBinding,
) {
  return withArrConnectionRead(file, (db) => {
    const account = matchPasswordBinding(db, binding);
    if (!account) return null;
    const handle = readHandle(db, account.id),
      items = credentials(db, account.id);
    if (!handle || items.length === 0) return null;
    return { handle, account, items };
  });
}
function equivalent(a: DbCredential, b: DbCredential) {
  return (
    a.recordId === b.recordId &&
    a.id === b.id &&
    a.counter === b.counter &&
    a.deviceType === b.deviceType &&
    a.backedUp === b.backedUp &&
    a.createdAt === b.createdAt &&
    a.lastUsedAt === b.lastUsedAt &&
    Buffer.from(a.publicKey).equals(b.publicKey) &&
    JSON.stringify(a.transports) === JSON.stringify(b.transports)
  );
}
/** A verified assertion and exact password proof authorize one standard Web
 * session. The credential counter and event are committed atomically. */
export function commitPasskeyWebSession(
  file: string,
  binding: PasswordBinding,
  accountSnapshot: PasswordRecoverySnapshot,
  handle: string,
  snapshot: DbCredential,
  result: { counter: number; backedUp: boolean },
  now: number,
  prolonged: boolean,
  isLive: () => boolean,
): { token: string } | null {
  const lifetime = prolonged ? 30 * day : day;
  if (
    !time(now) ||
    typeof prolonged !== "boolean" ||
    now > Number.MAX_SAFE_INTEGER - lifetime ||
    !isCounter(result.counter) ||
    typeof result.backedUp !== "boolean" ||
    ((result.counter !== 0 || snapshot.counter !== 0) &&
      result.counter <= snapshot.counter) ||
    !isLive()
  )
    return null;
  try {
    return withArrConnectionWrite(file, (db) => {
      const a = matchPasswordBinding(db, binding);
      if (
        !a ||
        !matchesPasswordRecoverySnapshot(accountSnapshot, a) ||
        readHandle(db, a.id) !== handle ||
        !isLive() ||
        now < a.confirmed ||
        now < a.credentialAt
      )
        return null;
      const exact = credentials(db, a.id).find(
        (k) => k.recordId === snapshot.recordId,
      );
      if (
        !exact ||
        !equivalent(exact, snapshot) ||
        now < exact.createdAt ||
        now < (exact.lastUsedAt ?? 0) ||
        (exact.deviceType === "singleDevice" && result.backedUp)
      )
        return null;
      const changed = db
        .prepare(
          "UPDATE account_passkey_credentials SET counter=?,backed_up=?,last_used_at_ms=? WHERE id=? AND user_id=? AND counter=? AND revoked_at_ms IS NULL",
        )
        .run(
          result.counter,
          result.backedUp ? 1 : 0,
          now,
          exact.recordId,
          a.id,
          exact.counter,
        );
      if (changed.changes !== 1) throw Error("PASSKEY_ROLLBACK");
      const session = createWebSessionToken();
      try {
        const sessionId = randomUUID();
        db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
          sessionId,
          a.id,
          session.digest,
          now,
          now,
          now + lifetime,
        );
        if (
          !insertSessionAssuranceWithinWriter(
            db,
            sessionId,
            a.id,
            "mfa",
            a.roleRevision,
          )
        )
          throw Error("PASSKEY_ROLLBACK");
        recordAccountSecurityNotification(db, a.id, "passkey-used", now);
        if (!isLive()) throw Error("PASSKEY_ROLLBACK");
        return { token: session.token };
      } finally {
        session.digest.fill(0);
      }
    });
  } catch {
    return null;
  }
}

export function readOwnPasskeyRevocationSnapshot(
  file: string,
  actor: string,
  digest: Uint8Array,
  recordId: string,
  now: number,
) {
  if (!uuid(recordId)) return null;
  return withArrConnectionRead(file, (db) => {
    const owner = ownAccount(db, actor, digest, now);
    if (!owner) return null;
    const target = credentials(db, actor).find((k) => k.recordId === recordId);
    return target ? { ...owner, target } : null;
  });
}
type RevocationSnapshot = NonNullable<
  ReturnType<typeof readOwnPasskeyRevocationSnapshot>
>;
export function commitOwnPasskeyRevocation(
  file: string,
  actor: string,
  digest: Uint8Array,
  snapshot: RevocationSnapshot,
  step: bigint,
  now: number,
  isLive: () => boolean,
): boolean {
  if (!time(now) || !isLive()) return false;
  try {
    return withArrConnectionWrite(file, (db) => {
      const exact = ownAccount(db, actor, digest, now),
        account = snapshot.account;
      if (
        !exact ||
        exact.session !== snapshot.session ||
        !matchesPasswordRecoverySnapshot(account, exact.account) ||
        !isLive() ||
        step <= BigInt(account.lastStep) ||
        now < account.confirmed ||
        now < account.credentialAt
      )
        return false;
      const target = credentials(db, actor).find(
        (k) => k.recordId === snapshot.target.recordId,
      );
      if (!target || !equivalent(target, snapshot.target)) return false;
      if (
        db
          .prepare(
            "UPDATE totp_factors SET last_accepted_step=? WHERE user_id=? AND id=? AND last_accepted_step=?",
          )
          .run(step, actor, account.factor, account.lastStep).changes !== 1
      )
        throw Error("PASSKEY_ROLLBACK");
      if (
        db
          .prepare(
            "UPDATE account_passkey_credentials SET revoked_at_ms=MAX(?,created_at_ms,COALESCE(last_used_at_ms,created_at_ms)) WHERE id=? AND user_id=? AND revoked_at_ms IS NULL",
          )
          .run(now, target.recordId, actor).changes !== 1
      )
        throw Error("PASSKEY_ROLLBACK");
      invalidateOwnAccess(db, actor, now);
      recordAccountSecurityNotification(db, actor, "passkey-revoked", now);
      if (!isLive()) throw Error("PASSKEY_ROLLBACK");
      return true;
    });
  } catch {
    return false;
  }
}
