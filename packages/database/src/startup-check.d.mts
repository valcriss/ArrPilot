export type InstallationSettings = Readonly<{
  locale: string;
  timeZone: string;
}>;

export type FirstAdminInput = Readonly<{
  token: string;
  emailNormalized: string;
  passwordHash: string;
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
      readonly hasPendingBootstrapProof: (token: unknown) => Promise<boolean>;
      readonly commitFirstAdministrator: (
        input: FirstAdminInput,
      ) => Promise<{ id: string } | null>;
    })
  | BlockedDatabase
>;
