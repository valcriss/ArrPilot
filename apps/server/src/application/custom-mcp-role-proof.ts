import type { AuthInfo } from "@modelcontextprotocol/server";
import type {
  CustomMcpSourceReadAuthorization,
  ProductionReadGrant,
} from "@arrpilot/database";
import {
  businessPermissions,
  type BusinessPermission,
} from "@arrpilot/security";
const catalog = new Set<string>(businessPermissions);
function checkedRole(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  return typeof r.roleKey === "string" &&
    /^custom:[a-z0-9][a-z0-9-]{0,47}$/u.test(r.roleKey) &&
    typeof r.roleRevision === "number" &&
    Number.isInteger(r.roleRevision) &&
    r.roleRevision >= 1 &&
    r.roleRevision <= 2147483647 &&
    typeof r.assignmentRevision === "number" &&
    Number.isInteger(r.assignmentRevision) &&
    r.assignmentRevision >= 1 &&
    r.assignmentRevision <= 2147483647 &&
    typeof r.grantDigest === "string" &&
    /^[a-f0-9]{64}$/u.test(r.grantDigest)
    ? {
        roleKey: r.roleKey,
        roleRevision: r.roleRevision,
        assignmentRevision: r.assignmentRevision,
        grantDigest: r.grantDigest,
      }
    : null;
}
/** Called only with the fresh token reader's output, never a request parameter. */
export function customMcpReadFromFreshToken(
  auth: AuthInfo,
  required: readonly BusinessPermission[],
): CustomMcpSourceReadAuthorization | null {
  const role = checkedRole(auth.extra?.["customRole"]);
  if (
    !role ||
    !required.length ||
    !required.every((scope) => auth.scopes.includes(scope))
  )
    return null;
  const scopes = auth.scopes;
  if (!scopes.every((scope) => catalog.has(scope))) return null;
  return Object.freeze({
    channel: "mcp",
    ...role,
    permissions: Object.freeze([...required]),
    scopes: Object.freeze([...scopes]) as readonly BusinessPermission[],
  });
}
/** Existing production consent reader verified the MAC and live grant. Use this
 * only for the pinned-source stamp, not a native operation or scope escalation. */
export function customMcpReadFromGrant(
  grant: ProductionReadGrant,
): CustomMcpSourceReadAuthorization | null {
  const role = checkedRole(grant.customRole);
  const scopes = [grant.scope, ...(grant.additionalScopes ?? [])];
  if (!role || !scopes.every((scope) => catalog.has(scope))) return null;
  return Object.freeze({
    channel: "mcp",
    ...role,
    permissions: Object.freeze(["library:read"] as const),
    scopes: Object.freeze(scopes) as readonly BusinessPermission[],
  });
}
/** Internal per-operation proof emitted exclusively by the production gate. */
export function customMcpReadFromBoundAuth(
  auth: AuthInfo,
): CustomMcpSourceReadAuthorization | undefined {
  const raw = auth.extra?.["customRead"];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>,
    role = checkedRole(r);
  if (
    !role ||
    r.channel !== "mcp" ||
    !Array.isArray(r.permissions) ||
    !Array.isArray(r.scopes) ||
    !r.permissions.length ||
    r.permissions.length > 8 ||
    r.scopes.length > 32 ||
    !r.permissions.every(
      (p) =>
        typeof p === "string" &&
        catalog.has(p) &&
        r.scopes instanceof Array &&
        r.scopes.includes(p),
    ) ||
    !r.scopes.every((p) => typeof p === "string" && catalog.has(p))
  )
    return undefined;
  return Object.freeze({
    channel: "mcp",
    ...role,
    permissions: Object.freeze([
      ...r.permissions,
    ]) as readonly BusinessPermission[],
    scopes: Object.freeze([...r.scopes]) as readonly BusinessPermission[],
  });
}
