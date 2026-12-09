import type { FirstAdminInput } from "./startup-check.mjs";

export {
  acquireStartupDatabase,
  type InstallationSettings,
  type FirstAdminInput,
  type ArrDraft,
  type ArrDemoDefaults,
  type ArrDraftList,
  type StartupDatabaseCheck,
  type WebSessionSnapshot,
} from "./startup-check.mjs";

export function commitOfflineFirstAdministrator(
  databaseFile: string,
  input: FirstAdminInput,
): Promise<{ id: string } | null>;

export function issueOfflineBootstrapToken(
  databaseFile: string,
): Promise<Readonly<{ token: string; expiresAtMs: number }> | null>;
