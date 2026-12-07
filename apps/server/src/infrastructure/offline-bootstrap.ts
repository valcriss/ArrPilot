import { commitOfflineFirstAdministrator } from "@arrpilot/database";
import {
  type BootstrapInput,
  initializeAdministrator,
} from "../application/initialize-administrator.js";

/**
 * Composition for a trusted offline caller, not an HTTP handler.
 * The database writer refuses to run while the service holds its startup lease.
 */
export function initializeOfflineAdministrator(
  databaseFile: string,
  input: BootstrapInput,
) {
  return initializeAdministrator(input, (prepared) =>
    commitOfflineFirstAdministrator(databaseFile, prepared),
  );
}
