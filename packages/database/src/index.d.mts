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

export function issueOfflineBootstrapToken(
  databaseFile: string,
): Promise<Readonly<{ token: string; expiresAtMs: number }> | null>;
