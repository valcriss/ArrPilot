import { acquireDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";

/**
 * Verify the schema under the same lease used by maintenance. On success
 * transfer ownership to the server until it closes. No database connection
 * survives verification, and no migration is performed.
 */
export async function acquireStartupDatabase(databasePath) {
  let lease;
  try {
    lease = await acquireDatabaseMaintenance(databasePath);
  } catch (error) {
    return {
      status: "blocked",
      code:
        error?.code === "DATABASE_MAINTENANCE_LOCKED"
          ? "DATABASE_MAINTENANCE_LOCKED"
          : "DATABASE_SCHEMA_UNVERIFIED",
    };
  }
  try {
    assertDatabaseSchema(lease.database);
    return { status: "verified", release: lease.release };
  } catch {
    try {
      await lease.release();
    } catch {
      return { status: "blocked", code: "DATABASE_LOCK_RELEASE_FAILED" };
    }
    return { status: "blocked", code: "DATABASE_SCHEMA_UNVERIFIED" };
  }
}
