export {
  acquireStartupDatabase,
  type InstallationSettings,
  type StartupDatabaseCheck,
} from "./startup-check.mjs";

export function commitOfflineFirstAdministrator(
  databaseFile: string,
  input: Readonly<{
    token: string;
    emailNormalized: string;
    passwordHash: string;
  }>,
): Promise<{ id: string } | null>;
