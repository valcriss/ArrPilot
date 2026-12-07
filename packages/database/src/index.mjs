export { acquireStartupDatabase } from "./startup-check.mjs";

/** Load the offline writer only for explicit offline initialization. */
export async function commitOfflineFirstAdministrator(databaseFile, input) {
  const { commitFirstAdministrator } = await import("./first-admin.js");
  return commitFirstAdministrator(databaseFile, input);
}
