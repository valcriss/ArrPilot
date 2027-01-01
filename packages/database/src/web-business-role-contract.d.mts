import type { BusinessPermission } from "@arrpilot/security";
export type WebBusinessRoleProof =
  | Readonly<{
      kind: "builtin";
      roleKey: "administrator" | "user" | "observer";
    }>
  | Readonly<{
      kind: "custom";
      roleKey: string;
      roleRevision: number;
      assignmentRevision: number;
      permissions: readonly BusinessPermission[];
    }>;
export type CustomWebSourceReadAuthorization = Readonly<{
  sessionDigest: Uint8Array;
  roleKey: string;
  roleRevision: number;
  assignmentRevision: number;
  permissions: readonly BusinessPermission[];
}>;
/** Internal verified production grant proof; never serialized to a client. */
export type CustomMcpSourceReadAuthorization = Readonly<{
  channel: "mcp";
  grantDigest: string;
  roleKey: string;
  roleRevision: number;
  assignmentRevision: number;
  permissions: readonly BusinessPermission[];
  scopes: readonly BusinessPermission[];
}>;
export type CustomSourceReadAuthorization =
  CustomWebSourceReadAuthorization | CustomMcpSourceReadAuthorization;
