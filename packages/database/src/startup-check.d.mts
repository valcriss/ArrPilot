export type InstallationSettings = Readonly<{
  locale: string;
  timeZone: string;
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

export function acquireStartupDatabase(
  databasePath: string,
): Promise<
  | (VerifiedDatabase & { readonly release: () => Promise<void> })
  | BlockedDatabase
>;
