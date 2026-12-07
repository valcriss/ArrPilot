type BlockedDatabase = {
  readonly status: "blocked";
  readonly code:
    | "DATABASE_MAINTENANCE_LOCKED"
    | "DATABASE_SCHEMA_UNVERIFIED"
    | "DATABASE_LOCK_RELEASE_FAILED";
};

export type StartupDatabaseCheck =
  { readonly status: "verified" } | BlockedDatabase;

export function acquireStartupDatabase(
  databasePath: string,
): Promise<
  | { readonly status: "verified"; readonly release: () => Promise<void> }
  | BlockedDatabase
>;
