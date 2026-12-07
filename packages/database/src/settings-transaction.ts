import type { Prisma } from "./generated/prisma/client.js";
import { runOfflineTransaction } from "./offline-transaction.js";

type SettingsTransaction = Readonly<
  Pick<Prisma.TransactionClient, "installationSettings">
>;

/** Internal offline transaction for fixed settings repository work. */
export async function runSettingsTransaction<Result>(
  databaseFile: string,
  work: (tx: SettingsTransaction) => Promise<Result>,
): Promise<Result> {
  return runOfflineTransaction(
    databaseFile,
    "DATABASE_SETTINGS_TRANSACTION_FAILED",
    (tx) => work({ installationSettings: tx.installationSettings }),
  );
}
