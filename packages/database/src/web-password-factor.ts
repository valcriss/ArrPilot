import type { Buffer } from "node:buffer";
import { performance } from "node:perf_hooks";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import {
  isSupportedPassword,
  type SecretEnvelopeContext,
  verifyWebLoginPassword,
} from "@arrpilot/security";
import { storedRoleIdentity } from "./custom-role-store.mjs";
import { withArrConnectionRead } from "./arr-active-connection.js";
import { PrismaClient } from "./generated/prisma/client.js";

import {
  insertPendingAdminTotp,
  createWebTotpSessionUnderStartupLease,
  createWebRecoveryCodeSessionUnderStartupLease,
  confirmPendingAdminTotpUnderStartupLease,
  type PendingTotpMaterial,
} from "./web-totp-factor.js";

type ReadScoped = <T>(read: () => Promise<T>) => Promise<T>;

async function readOnly<T>(
  canonical: string,
  read: (db: PrismaClient) => Promise<T>,
) {
  const db = new PrismaClient({
    adapter: new PrismaBetterSqlite3({
      url: canonical,
      readonly: true,
      fileMustExist: true,
      timeout: 2_000,
    }),
  });
  try {
    return await read(db);
  } finally {
    await db.$disconnect();
  }
}

const adminProofTtlMs = 120_000;
const maxEnrollmentCodeAttempts = 5;

import type {
  AdminEnrollmentPasswordProof,
  WebLoginPasswordProof,
} from "./web-password-factor-contract.mjs";
export type {
  AdminEnrollmentPasswordProof,
  WebLoginPasswordProof,
} from "./web-password-factor-contract.mjs";

function passwordOwner(normalizedEmail: string, adminOnly: boolean) {
  return {
    is: {
      emailNormalized: normalizedEmail,
      isActive: true,
      ...(adminOnly
        ? { roleKey: "administrator", role: { is: { isBuiltin: true } } }
        : {}),
    },
  };
}

const selectCredential = {
  userId: true,
  passwordHash: true,
  updatedAtMs: true,
} as const;

type CredentialSnapshot = {
  userId: string;
  passwordHash: string;
  updatedAtMs: bigint;
};

async function verifiedPasswordSnapshot(
  canonical: string,
  readScoped: ReadScoped,
  owner: ReturnType<typeof passwordOwner> | null,
  password: unknown,
): Promise<CredentialSnapshot | null> {
  if (!isSupportedPassword(password)) return null;
  const snapshot = await readScoped(async () => {
    if (owner === null) return null;
    try {
      return await readOnly(canonical, (db) =>
        db.accountPasswordCredential.findFirst({
          where: { user: owner },
          select: selectCredential,
        }),
      );
    } catch {
      return null;
    }
  });

  // Release the single database operation slot during Argon2. HTTP callers
  // must still use a separate admission/concurrency limit before this step.
  const verified = await verifyWebLoginPassword(
    password,
    snapshot?.passwordHash,
  );
  if (!verified || snapshot === null || owner === null) return null;

  // Return only an exact snapshot of the credential that was verified.
  return readScoped(() =>
    readOnly(canonical, (db) =>
      db.accountPasswordCredential.findFirst({
        where: { ...snapshot, user: owner },
        select: selectCredential,
      }),
    ),
  );
}

type LoginCredentialSnapshot = CredentialSnapshot & {
  roleKey: string;
  roleRevision: number | null;
  assignmentRevision: number;
};
async function readLoginSnapshot(
  canonical: string,
  readScoped: ReadScoped,
  owner: ReturnType<typeof passwordOwner> | null,
): Promise<LoginCredentialSnapshot | null> {
  if (!owner) return null;
  try {
    return await readScoped(async () =>
      withArrConnectionRead(canonical, (db) => {
        // One SQLite snapshot binds password, role definition and assignment
        // revision, so mixed pre/post-role values cannot become a proof.
        const row = db
          .prepare(
            `SELECT u.id AS userId,c.password_hash AS passwordHash,c.updated_at_ms AS updatedAtMs,
        r.key AS key,r.is_builtin AS builtin,d.revision,d.permissions_json AS permissionsJson,d.updated_at_ms AS roleUpdatedAtMs,
        ar.revision AS assignmentRevision FROM user_accounts u
        JOIN account_password_credentials c ON c.user_id=u.id JOIN roles r ON r.key=u.role_key
        JOIN account_role_assignment_revisions ar ON ar.user_id=u.id LEFT JOIN custom_role_definitions d ON d.role_key=r.key
        WHERE u.email_normalized=? AND u.is_active=1`,
          )
          .get(owner.is.emailNormalized);
        if (
          !row ||
          typeof row.userId !== "string" ||
          typeof row.passwordHash !== "string" ||
          typeof row.updatedAtMs !== "number" ||
          !Number.isSafeInteger(row.updatedAtMs) ||
          row.updatedAtMs < 1 ||
          typeof row.assignmentRevision !== "number" ||
          !Number.isInteger(row.assignmentRevision) ||
          row.assignmentRevision < 1 ||
          row.assignmentRevision > 2147483647
        )
          return null;
        const identity = storedRoleIdentity(
          row.key,
          row.builtin,
          row.revision,
          row.permissionsJson,
          row.roleUpdatedAtMs,
        );
        return identity
          ? {
              userId: row.userId,
              passwordHash: row.passwordHash,
              updatedAtMs: BigInt(row.updatedAtMs),
              ...identity,
              assignmentRevision: row.assignmentRevision,
            }
          : null;
      }),
    );
  } catch {
    return null;
  }
}
function sameLoginSnapshot(
  a: LoginCredentialSnapshot,
  b: LoginCredentialSnapshot | null,
) {
  return (
    !!b &&
    a.userId === b.userId &&
    a.passwordHash === b.passwordHash &&
    a.updatedAtMs === b.updatedAtMs &&
    a.roleKey === b.roleKey &&
    a.roleRevision === b.roleRevision &&
    a.assignmentRevision === b.assignmentRevision
  );
}
async function verifiedLoginSnapshot(
  canonical: string,
  readScoped: ReadScoped,
  owner: ReturnType<typeof passwordOwner> | null,
  password: unknown,
) {
  if (!isSupportedPassword(password)) return null;
  const first = await readLoginSnapshot(canonical, readScoped, owner);
  const verified = await verifyWebLoginPassword(password, first?.passwordHash);
  if (!verified || !first) return null;
  const second = await readLoginSnapshot(canonical, readScoped, owner);
  return sameLoginSnapshot(first, second) ? first : null;
}

/** Internal password check. Both reads require the existing startup lease. */
export async function checkWebPasswordUnderStartupLease(
  canonical: string,
  readScoped: ReadScoped,
  normalizedEmail: string | null,
  password: unknown,
): Promise<{ userId: string } | null> {
  const snapshot = await verifiedPasswordSnapshot(
    canonical,
    readScoped,
    normalizedEmail === null ? null : passwordOwner(normalizedEmail, false),
    password,
  );
  return snapshot === null ? null : { userId: snapshot.userId };
}

/**
 * Private proof registry instantiated once per startup lease. Ceremony object
 * identity comes from a future local admission flow, never a request body.
 * Read-only resolution is not an authorization for a later write: a mutation
 * must require the same live credential in its own SQLite transaction.
 */
export function createAdminEnrollmentProofs(
  canonical: string,
  readScoped: ReadScoped,
  now = () => performance.now(),
  wallNow = Date.now,
) {
  const entries = new WeakMap<
    AdminEnrollmentPasswordProof,
    {
      ceremony: object;
      owner: ReturnType<typeof passwordOwner>;
      credential: CredentialSnapshot;
      startedAt: number;
      staged?: PendingTotpMaterial;
      confirmationAttempts?: number;
    }
  >();
  const fresh = (startedAt: number) => {
    const age = now() - startedAt;
    return Number.isFinite(age) && age >= 0 && age < adminProofTtlMs;
  };

  return {
    async issue(
      ceremony: object,
      normalizedEmail: string | null,
      password: unknown,
    ): Promise<AdminEnrollmentPasswordProof | null> {
      if (typeof ceremony !== "object" || ceremony === null) return null;
      const startedAt = now();
      if (!Number.isFinite(startedAt) || startedAt < 0) return null;
      const owner =
        typeof normalizedEmail === "string" && normalizedEmail.length <= 254
          ? passwordOwner(normalizedEmail, true)
          : null;
      const credential = await verifiedPasswordSnapshot(
        canonical,
        readScoped,
        owner,
        password,
      );
      if (credential === null || owner === null || !fresh(startedAt))
        return null;
      const proof = Object.freeze(
        Object.create(null),
      ) as AdminEnrollmentPasswordProof;
      entries.set(proof, { ceremony, owner, credential, startedAt });
      return proof;
    },

    async stageTotp(
      ceremony: object,
      proof: AdminEnrollmentPasswordProof,
      input: PendingTotpMaterial,
      openEnvelope: (
        envelope: string,
        context: SecretEnvelopeContext,
      ) => Buffer | null,
    ): Promise<boolean> {
      const entry = entries.get(proof);
      if (entry === undefined || entry.ceremony !== ceremony || !input)
        return false;
      const { ownerId, factorId, secretEnvelope } = input;
      if (ownerId !== entry.credential.userId) return false;
      const canStage = () =>
        entries.get(proof) === entry &&
        entry.staged === undefined &&
        fresh(entry.startedAt);
      return readScoped(async () => {
        if (!canStage()) return false;
        const saved = await insertPendingAdminTotp(
          canonical,
          { ownerId, factorId, secretEnvelope },
          openEnvelope,
          {
            email: entry.owner.is.emailNormalized,
            hash: entry.credential.passwordHash,
            updatedAtMs: entry.credential.updatedAtMs,
          },
          canStage,
          wallNow,
        );
        if (saved) entry.staged = { ownerId, factorId, secretEnvelope };
        return saved;
      });
    },

    async confirmTotp(
      ceremony: object,
      proof: AdminEnrollmentPasswordProof,
      code: unknown,
      openEnvelope: (
        envelope: string,
        context: SecretEnvelopeContext,
      ) => Buffer | null,
    ): Promise<boolean> {
      const entry = entries.get(proof);
      if (
        entry === undefined ||
        entry.ceremony !== ceremony ||
        entry.staged === undefined ||
        !fresh(entry.startedAt)
      )
        return false;
      const attempts = entry.confirmationAttempts ?? 0;
      if (attempts >= maxEnrollmentCodeAttempts) return false;
      // Reserve synchronously before any read. Concurrent calls share this budget.
      entry.confirmationAttempts = attempts + 1;
      const staged = entry.staged;
      const saved = await confirmPendingAdminTotpUnderStartupLease(
        canonical,
        readScoped,
        staged,
        code,
        openEnvelope,
        {
          email: entry.owner.is.emailNormalized,
          hash: entry.credential.passwordHash,
          updatedAtMs: entry.credential.updatedAtMs,
        },
        () =>
          entries.get(proof) === entry &&
          entry.staged === staged &&
          fresh(entry.startedAt),
        wallNow,
      );
      if (saved) entries.delete(proof);
      return saved;
    },

    discard(ceremony: object, proof: AdminEnrollmentPasswordProof): void {
      const entry = entries.get(proof);
      if (entry !== undefined && entry.ceremony === ceremony)
        entries.delete(proof);
    },

    async recheck(
      ceremony: object,
      proof: AdminEnrollmentPasswordProof,
    ): Promise<{ userId: string } | null> {
      const entry = entries.get(proof);
      if (entry === undefined || entry.ceremony !== ceremony) return null;
      if (!fresh(entry.startedAt)) {
        entries.delete(proof);
        return null;
      }
      return readScoped(async () => {
        if (entries.get(proof) !== entry || !fresh(entry.startedAt))
          return null;
        const result = await readOnly(canonical, (db) =>
          db.accountPasswordCredential.findFirst({
            where: { ...entry.credential, user: entry.owner },
            select: { userId: true },
          }),
        );
        if (result === null || !fresh(entry.startedAt)) {
          entries.delete(proof);
          return null;
        }
        return result;
      });
    },
  };
}

import {
  beginLoginFirstFactor,
  loginFirstFactorDisposition,
} from "./login-first-factor.js";
import type { FirstFactorEnrollment } from "./own-mfa-contract.mjs";
import { beginPasskeyLoginUnderLease } from "./web-passkey-login.js";
import {
  passwordOnlyAllowedUnderLease,
  createPasswordOnlySessionUnderLease,
} from "./web-password-only-factor.js";
import type {
  PasskeyRelyingParty,
  AuthenticationResponseJSON,
} from "./web-passkey-contract.mjs";

const webLoginProofTtlMs = 120_000;
const maxLoginTotpAttempts = 5;

/**
 * An internal, short-lived handle for one web sign-in attempt. It only
 * represents the password factor, not MFA or authority to create a session.
 * The caller must enforce login throttling before verification; no HTTP entry
 * point calls this registry. Any future write must check the same snapshot
 * within the write transaction rather than relying on a read-only recheck.
 */
export function createWebLoginPasswordProofs(
  canonical: string,
  readScoped: ReadScoped,
  now = () => performance.now(),
  wallNow = Date.now,
) {
  type Attempt = { cancelled: boolean };
  type Entry = {
    attempt: object;
    startedAt: number;
    owner: ReturnType<typeof passwordOwner>;
    credential: CredentialSnapshot;
    roleKey: string;
    roleRevision: number | null;
    assignmentRevision: number;
    prolonged: boolean;
    passkey?: NonNullable<
      Awaited<ReturnType<typeof beginPasskeyLoginUnderLease>>
    >;
    enrollmentSelected?: boolean;
    passkeyUnavailable?: boolean;
    totpAttempts?: number;
    completing?: boolean;
  };
  const attempts = new WeakMap<object, Attempt>();
  const entries = new WeakMap<WebLoginPasswordProof, Entry>();

  function active(attempt: object, startedAt: number): boolean {
    const age = now() - startedAt;
    return (
      attempts.get(attempt)?.cancelled === false &&
      Number.isFinite(age) &&
      age >= 0 &&
      age < webLoginProofTtlMs
    );
  }

  return {
    async issue(
      attempt: object,
      normalizedEmail: string | null,
      password: unknown,
      prolonged = false,
    ): Promise<WebLoginPasswordProof | null> {
      if (typeof prolonged !== "boolean") return null;
      if (
        typeof attempt !== "object" ||
        attempt === null ||
        attempts.has(attempt)
      )
        return null;
      const startedAt = now();
      if (!Number.isFinite(startedAt) || startedAt < 0) return null;
      attempts.set(attempt, { cancelled: false });
      const owner =
        typeof normalizedEmail === "string" && normalizedEmail.length <= 254
          ? passwordOwner(normalizedEmail, false)
          : null;
      const credential = await verifiedLoginSnapshot(
        canonical,
        readScoped,
        owner,
        password,
      );
      if (credential === null || owner === null || !active(attempt, startedAt))
        return null;
      const proof = Object.freeze(Object.create(null)) as WebLoginPasswordProof;
      entries.set(proof, {
        attempt,
        startedAt,
        owner,
        credential,
        roleKey: credential.roleKey,
        roleRevision: credential.roleRevision,
        assignmentRevision: credential.assignmentRevision,
        prolonged,
      });
      return proof;
    },

    async recheck(
      attempt: object,
      proof: WebLoginPasswordProof,
    ): Promise<{ userId: string; roleKey: string } | null> {
      const entry = entries.get(proof);
      if (entry === undefined || entry.attempt !== attempt) return null;
      const live = () =>
        entries.get(proof) === entry && active(attempt, entry.startedAt);
      if (!live()) {
        entries.delete(proof);
        return null;
      }
      const result = await readLoginSnapshot(
        canonical,
        readScoped,
        entry.owner,
      );
      if (
        !sameLoginSnapshot(
          {
            ...entry.credential,
            roleKey: entry.roleKey,
            roleRevision: entry.roleRevision,
            assignmentRevision: entry.assignmentRevision,
          },
          result,
        ) ||
        !live()
      ) {
        entries.delete(proof);
        return null;
      }
      return { userId: entry.credential.userId, roleKey: entry.roleKey };
    },

    async firstFactorDisposition(
      attempt: object,
      proof: WebLoginPasswordProof,
    ) {
      const entry = entries.get(proof);
      if (
        !entry ||
        entry.attempt !== attempt ||
        entry.completing ||
        entry.enrollmentSelected ||
        !active(attempt, entry.startedAt) ||
        (entry.totpAttempts ?? 0) >= maxLoginTotpAttempts
      )
        return null;
      entry.completing = true;
      try {
        const live = () =>
          entries.get(proof) === entry && active(attempt, entry.startedAt);
        return await loginFirstFactorDisposition(
          canonical,
          readScoped,
          {
            ...entry.credential,
            emailNormalized: entry.owner.is.emailNormalized,
            roleKey: entry.roleKey,
            roleRevision: entry.roleRevision,
            assignmentRevision: entry.assignmentRevision,
          },
          live,
        );
      } finally {
        entry.completing = false;
      }
    },
    async beginFirstFactor(
      attempt: object,
      proof: WebLoginPasswordProof,
    ): Promise<FirstFactorEnrollment | null> {
      const entry = entries.get(proof);
      if (
        !entry ||
        entry.attempt !== attempt ||
        entry.completing ||
        entry.enrollmentSelected ||
        !active(attempt, entry.startedAt) ||
        (entry.totpAttempts ?? 0) >= maxLoginTotpAttempts
      )
        return null;
      entry.completing = true;
      entry.enrollmentSelected = true;
      entry.totpAttempts = (entry.totpAttempts ?? 0) + 1;
      try {
        const live = () =>
          entries.get(proof) === entry && active(attempt, entry.startedAt);
        return await beginLoginFirstFactor(
          canonical,
          readScoped,
          {
            ...entry.credential,
            emailNormalized: entry.owner.is.emailNormalized,
            roleKey: entry.roleKey,
            roleRevision: entry.roleRevision,
            assignmentRevision: entry.assignmentRevision,
          },
          live,
          wallNow,
        );
      } finally {
        entry.completing = false;
      }
    },
    async passwordOnlyAllowed(attempt: object, proof: WebLoginPasswordProof) {
      const entry = entries.get(proof);
      if (
        !entry ||
        entry.attempt !== attempt ||
        entry.completing ||
        entry.enrollmentSelected ||
        !active(attempt, entry.startedAt) ||
        (entry.totpAttempts ?? 0) >= maxLoginTotpAttempts
      )
        return false;
      entry.completing = true;
      try {
        const live = () =>
          entries.get(proof) === entry && active(attempt, entry.startedAt);
        return await passwordOnlyAllowedUnderLease(
          canonical,
          readScoped,
          {
            ...entry.credential,
            emailNormalized: entry.owner.is.emailNormalized,
            roleKey: entry.roleKey,
            roleRevision: entry.roleRevision,
            assignmentRevision: entry.assignmentRevision,
          },
          live,
        );
      } finally {
        entry.completing = false;
      }
    },
    async completePasswordOnly(
      attempt: object,
      proof: WebLoginPasswordProof,
    ): Promise<{ token: string } | null> {
      const entry = entries.get(proof);
      if (
        !entry ||
        entry.attempt !== attempt ||
        entry.completing ||
        entry.enrollmentSelected ||
        !active(attempt, entry.startedAt)
      )
        return null;
      const used = entry.totpAttempts ?? 0;
      if (used >= maxLoginTotpAttempts) return null;
      entry.totpAttempts = used + 1;
      entry.completing = true;
      try {
        const live = () =>
          entries.get(proof) === entry && active(attempt, entry.startedAt);
        const session = await createPasswordOnlySessionUnderLease(
          canonical,
          readScoped,
          {
            ...entry.credential,
            emailNormalized: entry.owner.is.emailNormalized,
            roleKey: entry.roleKey,
            roleRevision: entry.roleRevision,
            assignmentRevision: entry.assignmentRevision,
          },
          entry.prolonged,
          live,
          wallNow,
        );
        if (session) entries.delete(proof);
        return session;
      } finally {
        entry.completing = false;
      }
    },
    async beginPasskey(
      attempt: object,
      proof: WebLoginPasswordProof,
      rp: PasskeyRelyingParty,
    ) {
      const entry = entries.get(proof);
      if (
        !entry ||
        entry.attempt !== attempt ||
        entry.completing ||
        entry.enrollmentSelected ||
        !active(attempt, entry.startedAt) ||
        (entry.totpAttempts ?? 0) >= maxLoginTotpAttempts ||
        entry.passkeyUnavailable
      )
        return null;
      if (entry.passkey) return entry.passkey.options;
      entry.completing = true;
      try {
        const live = () =>
          entries.get(proof) === entry && active(attempt, entry.startedAt);
        const ceremony = await beginPasskeyLoginUnderLease(
          canonical,
          readScoped,
          {
            ...entry.credential,
            emailNormalized: entry.owner.is.emailNormalized,
            roleKey: entry.roleKey,
            roleRevision: entry.roleRevision,
            assignmentRevision: entry.assignmentRevision,
          },
          rp,
          entry.prolonged,
          live,
          wallNow,
        );
        if (!ceremony || !live()) {
          entry.passkeyUnavailable = true;
          return null;
        }
        entry.passkey = ceremony;
        return ceremony.options;
      } finally {
        entry.completing = false;
      }
    },
    async completePasskey(
      attempt: object,
      proof: WebLoginPasswordProof,
      response: AuthenticationResponseJSON,
    ): Promise<{ token: string } | null> {
      const entry = entries.get(proof);
      if (
        !entry ||
        entry.attempt !== attempt ||
        entry.completing ||
        entry.enrollmentSelected ||
        !active(attempt, entry.startedAt)
      )
        return null;
      const used = entry.totpAttempts ?? 0;
      if (used >= maxLoginTotpAttempts) return null;
      entry.totpAttempts = used + 1;
      const ceremony = entry.passkey;
      delete entry.passkey;
      if (!ceremony) return null;
      entry.completing = true;
      try {
        const session = await ceremony.complete(response);
        if (session) entries.delete(proof);
        return session;
      } finally {
        entry.completing = false;
      }
    },
    async completeTotp(
      attempt: object,
      proof: WebLoginPasswordProof,
      code: unknown,
      openEnvelope: (
        envelope: string,
        context: SecretEnvelopeContext,
      ) => Buffer | null,
    ): Promise<{ token: string } | null> {
      const entry = entries.get(proof);
      if (
        entry === undefined ||
        entry.attempt !== attempt ||
        entry.completing ||
        entry.enrollmentSelected ||
        !active(attempt, entry.startedAt)
      )
        return null;
      const used = entry.totpAttempts ?? 0;
      if (used >= maxLoginTotpAttempts) return null;
      entry.totpAttempts = used + 1;
      entry.completing = true;
      try {
        const session = await createWebTotpSessionUnderStartupLease(
          canonical,
          readScoped,
          {
            ...entry.credential,
            emailNormalized: entry.owner.is.emailNormalized,
            roleKey: entry.roleKey,
            roleRevision: entry.roleRevision,
            assignmentRevision: entry.assignmentRevision,
          },
          code,
          openEnvelope,
          () =>
            entries.get(proof) === entry && active(attempt, entry.startedAt),
          wallNow,
          entry.prolonged,
        );
        if (session !== null) entries.delete(proof);
        return session;
      } finally {
        entry.completing = false;
      }
    },

    async completeRecovery(
      attempt: object,
      proof: WebLoginPasswordProof,
      code: unknown,
    ): Promise<{ token: string } | null> {
      const entry = entries.get(proof);
      if (
        !entry ||
        entry.attempt !== attempt ||
        entry.completing ||
        entry.enrollmentSelected ||
        !active(attempt, entry.startedAt)
      )
        return null;
      // One shared second-factor attempt budget, independent of selected method.
      const used = entry.totpAttempts ?? 0;
      if (used >= maxLoginTotpAttempts) return null;
      entry.totpAttempts = used + 1;
      entry.completing = true;
      try {
        const session = await createWebRecoveryCodeSessionUnderStartupLease(
          canonical,
          readScoped,
          {
            ...entry.credential,
            emailNormalized: entry.owner.is.emailNormalized,
            roleKey: entry.roleKey,
            roleRevision: entry.roleRevision,
            assignmentRevision: entry.assignmentRevision,
          },
          code,
          () =>
            entries.get(proof) === entry && active(attempt, entry.startedAt),
          wallNow,
          entry.prolonged,
        );
        if (session !== null) entries.delete(proof);
        return session;
      } finally {
        entry.completing = false;
      }
    },

    cancel(attempt: object): void {
      if (typeof attempt === "object" && attempt !== null) {
        attempts.set(attempt, { cancelled: true });
      }
    },
  };
}
