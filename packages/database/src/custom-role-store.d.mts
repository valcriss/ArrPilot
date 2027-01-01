import type { DatabaseSync } from "node:sqlite";
import type { BusinessPermission } from "@arrpilot/security";
export type CustomRoleDefinition = Readonly<{
  key: string;
  isBuiltin: false;
  permissions: readonly BusinessPermission[];
  revision: number;
  updatedAtMs: number;
}>;
export function readCustomRoleDefinition(
  db: DatabaseSync,
  key: unknown,
): CustomRoleDefinition | null;
export function insertCustomRoleDefinitionWithinWriter(
  db: DatabaseSync,
  key: unknown,
  permissions: unknown,
  now: unknown,
): CustomRoleDefinition | null;
export function updateCustomRoleDefinitionWithinWriter(
  db: DatabaseSync,
  key: unknown,
  expectedRevision: unknown,
  permissions: unknown,
  now: unknown,
): CustomRoleDefinition | null;
export type StoredRoleIdentity = Readonly<{
  roleKey: string;
  roleRevision: number | null;
}>;
export function storedRoleIdentity(
  key: unknown,
  builtin: unknown,
  revision: unknown,
  permissionsJson: unknown,
  updatedAtMs: unknown,
): StoredRoleIdentity | null;
