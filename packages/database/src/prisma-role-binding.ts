import { storedRoleIdentity } from "./custom-role-store.mjs";

export const selectPersistedRole = {
  key: true,
  isBuiltin: true,
  customDefinition: {
    select: { revision: true, permissionsJson: true, updatedAtMs: true },
  },
} as const;

export type PersistedRole = Readonly<{
  key: string;
  isBuiltin: boolean;
  customDefinition: null | Readonly<{
    revision: number;
    permissionsJson: string;
    updatedAtMs: bigint;
  }>;
}>;
export function roleIdentity(row: PersistedRole | undefined | null) {
  if (!row) return null;
  const definition = row.customDefinition;
  return storedRoleIdentity(
    row.key,
    row.isBuiltin,
    definition?.revision ?? null,
    definition?.permissionsJson ?? null,
    definition?.updatedAtMs ?? null,
  );
}
