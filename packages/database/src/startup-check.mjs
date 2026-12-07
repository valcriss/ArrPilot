import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";

/**
 * Verify the schema while excluding cooperative maintenance operations.
 * Releases this startup-only lock before returning. Does not migrate or keep
 * a runtime database connection open.
 */
export async function checkStartupDatabase(databasePath) {
  try {
    await withDatabaseMaintenance(databasePath, assertDatabaseSchema);
    return { status: "verified" };
  } catch (error) {
    return {
      status: "blocked",
      code:
        error?.code === "DATABASE_MAINTENANCE_LOCKED"
          ? "DATABASE_MAINTENANCE_LOCKED"
          : "DATABASE_SCHEMA_UNVERIFIED",
    };
  }
}
