import type { Buffer } from "node:buffer";
import { performance } from "node:perf_hooks";
import type { DatabaseSync } from "node:sqlite";
import {
  isSupportedPassword,
  matchTotpStep,
  totpSecretBytes,
  verifyWebLoginPassword,
  type SecretEnvelopeContext,
} from "@arrpilot/security";
import {
  withArrConnectionRead,
  withArrConnectionWrite,
} from "./arr-active-connection.js";
import { authenticatingWebSessionId } from "./local-web-session-management.js";
import {
  readOfflineAdminSnapshot,
  matchesOfflineAdminSnapshot,
} from "./offline-admin-totp-rotation.js";
import {
  consumeAccountAdminActorWithinWriter,
  issueAccountInvitationWithinWriter,
  cancelAccountInvitationWithinWriter,
  disableAccountWithinWriter,
  isOfflineAccountRole,
  validAccountInvitationEmail,
} from "./offline-account-admin.js";
import {
  invitationLifetimeMs,
  newInvitationToken,
} from "./local-invitation-token.js";
import { readMfaPolicy } from "./mfa-policy-store.mjs";

type Open = (encoded: string, context: SecretEnvelopeContext) => Buffer | null;
import type {
  AdminAccountCommand,
  AdminAccountResult,
  PendingAccountInvitation,
} from "./web-account-administration-contract.mjs";
export type {
  AdminAccountCommand,
  AdminAccountResult,
  PendingAccountInvitation,
} from "./web-account-administration-contract.mjs";
const validTime = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(v);
const id = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(v);
function validAdmission(actor: unknown, digest: unknown, now: unknown) {
  return (
    id(actor) &&
    digest instanceof Uint8Array &&
    digest.byteLength === 32 &&
    validTime(now)
  );
}
function commandOf(raw: unknown): AdminAccountCommand | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (Object.keys(row).length !== 3 || !validAccountInvitationEmail(row.email))
    return null;
  if (
    (row.action === "invite" || row.action === "disable") &&
    isOfflineAccountRole(row.role)
  )
    return { action: row.action, email: row.email, role: row.role };
  if (row.action === "cancel-invitation" && uuid(row.invitationId))
    return {
      action: row.action,
      email: row.email,
      invitationId: row.invitationId,
    };
  return null;
}
function adminSnapshot(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
) {
  const session = authenticatingWebSessionId(db, actor, digest, now);
  if (!session) return null;
  const user = db
    .prepare(
      "SELECT email_normalized AS email FROM user_accounts WHERE id=? AND is_active=1 AND role_key='administrator'",
    )
    .get(actor);
  if (typeof user?.email !== "string") return null;
  const owner = readOfflineAdminSnapshot(db, user.email),
    policy = readMfaPolicy(db);
  return owner?.userId === actor && policy ? { session, owner, policy } : null;
}
function pendingFrom(
  row: Record<string, unknown>,
): PendingAccountInvitation | null {
  return uuid(row.invitationId) &&
    validAccountInvitationEmail(row.email) &&
    isOfflineAccountRole(row.role) &&
    validTime(row.expiresAtMs)
    ? {
        invitationId: row.invitationId,
        email: row.email,
        role: row.role,
        expiresAtMs: row.expiresAtMs,
      }
    : null;
}
export function readWebAdminInvitationsUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  now = Date.now(),
): PendingAccountInvitation[] | null {
  if (!validAdmission(actor, digest, now)) return null;
  try {
    return withArrConnectionRead(file, (db) => {
      if (!adminSnapshot(db, actor, digest, now)) return null;
      const rows = db
        .prepare(
          "SELECT id AS invitationId,email_normalized AS email,role_key AS role,expires_at_ms AS expiresAtMs FROM offline_account_invitations WHERE expires_at_ms>? ORDER BY email_normalized COLLATE BINARY LIMIT 201",
        )
        .all(now);
      if (rows.length > 200) return null;
      const result = rows.map(pendingFrom);
      if (result.some((row) => row === null)) return null;
      return result as PendingAccountInvitation[];
    });
  } catch {
    return null;
  }
}
/** Exact current target, independent of the administrator proof. No writable
 * action is inferred from a stale directory row or an expired invitation. */
function targetSnapshot(
  db: DatabaseSync,
  command: AdminAccountCommand,
  now: number,
): string | null {
  if (command.action === "disable") {
    const row = db
      .prepare(
        "SELECT u.id,u.role_key AS role FROM user_accounts u JOIN roles r ON r.key=u.role_key AND r.is_builtin=1 WHERE u.email_normalized=? AND u.is_active=1",
      )
      .get(command.email);
    return id(row?.id) && row.role === command.role ? row.id : null;
  }
  const pending = db
    .prepare(
      "SELECT id AS invitationId,email_normalized AS email,role_key AS role,expires_at_ms AS expiresAtMs FROM offline_account_invitations WHERE email_normalized=? AND expires_at_ms>?",
    )
    .get(command.email, now);
  if (command.action === "cancel-invitation")
    return pending &&
      pendingFrom(pending)?.invitationId === command.invitationId
      ? command.invitationId
      : null;
  // No silent supersession from the browser. The operator must explicitly
  // cancel a current invitation before issuing a new one.
  return pending ||
    db
      .prepare("SELECT 1 FROM user_accounts WHERE email_normalized=?")
      .get(command.email)
    ? null
    : "absent";
}
export async function administerWebAccountUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  rawCommand: unknown,
  password: unknown,
  code: unknown,
  confirmed: unknown,
  open: Open,
  signal: AbortSignal,
  clock = Date.now,
  monotonic = () => performance.now(),
): Promise<AdminAccountResult | null> {
  const command = commandOf(rawCommand);
  if (
    !validAdmission(actor, digest, clock()) ||
    !command ||
    confirmed !== true ||
    !isSupportedPassword(password) ||
    typeof code !== "string" ||
    !/^\d{6}$/u.test(code)
  )
    return null;
  const start = monotonic();
  const fresh = () => {
    const age = monotonic() - start;
    return (
      !signal.aborted &&
      Number.isFinite(start) &&
      start >= 0 &&
      Number.isFinite(age) &&
      age >= 0 &&
      age < 120000
    );
  };
  if (!fresh()) return null;
  try {
    const initial = clock();
    if (!validTime(initial)) return null;
    const before = withArrConnectionRead(file, (db) => {
      const admin = adminSnapshot(db, actor, digest, initial);
      if (!admin || admin.owner.email === command.email) return null;
      const target = targetSnapshot(db, command, initial);
      return target ? { ...admin, target } : null;
    });
    if (
      !(await verifyWebLoginPassword(password, before?.owner.hash)) ||
      !before ||
      !fresh()
    )
      return null;
    const { owner, session, policy, target } = before;
    const seed = open(owner.envelope, {
      purpose: "totp",
      ownerId: owner.userId,
      recordId: owner.factorId,
    });
    if (!seed) return null;
    let observed: number, step: bigint | null;
    try {
      observed = clock();
      if (
        !validTime(observed) ||
        observed < initial ||
        observed < owner.confirmedAt ||
        observed < owner.credentialUpdatedAt ||
        seed.length !== totpSecretBytes ||
        !fresh()
      )
        return null;
      step = matchTotpStep(seed, code, observed, BigInt(owner.lastStep));
      if (step === null) return null;
    } finally {
      seed.fill(0);
    }
    return withArrConnectionWrite(file, (db) => {
      const now = clock();
      if (!validTime(now) || now < observed || !fresh()) return null;
      const after = adminSnapshot(db, actor, digest, now);
      if (
        !after ||
        after.session !== session ||
        after.policy.revision !== policy.revision ||
        after.policy.mode !== policy.mode ||
        !matchesOfflineAdminSnapshot(owner, after.owner) ||
        targetSnapshot(db, command, now) !== target
      )
        return null;
      if (!consumeAccountAdminActorWithinWriter(db, { owner, step }))
        throw Error("ACCOUNT_ADMIN_ROLLBACK");
      let result: AdminAccountResult;
      if (command.action === "invite") {
        const { token, digest: bearerDigest } = newInvitationToken();
        const expiresAtMs = now + invitationLifetimeMs;
        if (
          !issueAccountInvitationWithinWriter(
            db,
            owner,
            command.email,
            command.role,
            bearerDigest,
            now,
            expiresAtMs,
          )
        )
          throw Error("ACCOUNT_ADMIN_ROLLBACK");
        result = { kind: "issued", token, expiresAtMs };
      } else if (command.action === "cancel-invitation") {
        if (!cancelAccountInvitationWithinWriter(db, owner, command.email, now))
          throw Error("ACCOUNT_ADMIN_ROLLBACK");
        result = { kind: "cancelled" };
      } else {
        if (!disableAccountWithinWriter(db, owner, command.email, now))
          throw Error("ACCOUNT_ADMIN_ROLLBACK");
        result = { kind: "disabled" };
      }
      if (!fresh()) throw Error("ACCOUNT_ADMIN_ROLLBACK");
      return result;
    });
  } catch {
    return null;
  }
}
