import type { ProductionOAuthReadScope } from "./production-oauth-read-scopes.mjs";
export type BusinessPermission =
  | ProductionOAuthReadScope
  | "preferences:write"
  | "media:add"
  | "series:add"
  | "series:monitor"
  | "movie:monitor"
  | "series:policy"
  | "season:policy"
  | "release:grab"
  | "downloads:write"
  | "automation:write";

export const businessPermissions: readonly BusinessPermission[];
export function requiredBusinessPermissions(
  permission: unknown,
): readonly BusinessPermission[] | null;
export function validateCustomBusinessRole(
  key: unknown,
  permissions: unknown,
): Readonly<{ key: string; permissions: readonly BusinessPermission[] }> | null;
export function isBuiltinInstallationAdministrator(
  role: { key?: unknown; isBuiltin?: unknown } | null,
): boolean;
export function isKnownBuiltinBusinessRole(
  role: { key?: unknown; isBuiltin?: unknown } | null,
): boolean;
export function customBusinessOperationAllowed(input: {
  role: { key?: unknown; isBuiltin?: unknown; permissions?: unknown } | null;
  permission: unknown;
  active: unknown;
  instanceLevel: unknown;
  channel: unknown;
  scopes?: unknown;
}): boolean;
