export type StartupDatabaseCheck =
  | { readonly status: "verified" }
  | {
      readonly status: "blocked";
      readonly code:
        "DATABASE_MAINTENANCE_LOCKED" | "DATABASE_SCHEMA_UNVERIFIED";
    };

export function checkStartupDatabase(
  databasePath: string,
): Promise<StartupDatabaseCheck>;
