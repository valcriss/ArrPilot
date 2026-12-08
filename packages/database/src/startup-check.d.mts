import type { Buffer } from "node:buffer";
import type { SecretEnvelopeContext } from "@arrpilot/security";

export type InstallationSettings = Readonly<{
  locale: string;
  timeZone: string;
}>;

export type FirstAdminInput = Readonly<{
  token: string;
  emailNormalized: string;
  passwordHash: string;
}>;

export type WebSessionSnapshot = Readonly<{
  userId: string;
  accountActive: true;
  createdAtMs: bigint;
  lastActivityAtMs: bigint;
  absoluteExpiresAtMs: bigint;
  revokedAtMs: null;
}>;

type VerifiedDatabase = {
  readonly status: "verified";
  readonly settings: InstallationSettings | null;
};

type BlockedDatabase = {
  readonly status: "blocked";
  readonly code:
    | "DATABASE_MAINTENANCE_LOCKED"
    | "DATABASE_SCHEMA_UNVERIFIED"
    | "DATABASE_SETTINGS_UNAVAILABLE"
    | "DATABASE_LOCK_RELEASE_FAILED";
};

export type StartupDatabaseCheck = VerifiedDatabase | BlockedDatabase;

export function acquireStartupDatabase(databasePath: string): Promise<
  | (VerifiedDatabase & {
      readonly release: () => Promise<void>;
      readonly readPendingBootstrapDeadline: () => Promise<number | null>;
      readonly readWebSession: (
        digest: unknown,
      ) => Promise<WebSessionSnapshot | null>;
      readonly checkWebPasswordFactor: (
        normalizedEmail: string | null,
        password: unknown,
      ) => Promise<{ userId: string } | null>;
      readonly consumeWebTotpFactor: (
        userId: string,
        code: unknown,
        openEnvelope: (
          envelope: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        now?: () => number,
      ) => Promise<boolean>;
      /** Internal persistence only; authorization belongs to the ceremony. */
      readonly confirmPendingAdminTotpFactor: (
        userId: string,
        factorId: string,
        code: unknown,
        openEnvelope: (
          envelope: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        now?: () => number,
      ) => Promise<boolean>;
      readonly hasPendingBootstrapProof: (token: unknown) => Promise<boolean>;
      readonly commitFirstAdministrator: (
        input: FirstAdminInput,
      ) => Promise<{ id: string } | null>;
    })
  | BlockedDatabase
>;
