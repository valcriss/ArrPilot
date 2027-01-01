import type { CustomNativeOperation } from "./custom-native-authority.mjs";
import type { BusinessPermission } from "@arrpilot/security";
export type CustomRoleAdminDefinition = Readonly<{
  roleKey: string;
  revision: number;
  permissions: readonly BusinessPermission[];
  inUse: number;
}>;
export type InstanceGrantLevel = "none" | "read" | "write";
export type CustomRoleAdminSource = Readonly<{
  id: string;
  kind: "sonarr" | "radarr";
  name: string;
  revision: string;
  writeSupported: boolean;
}>;
export type CustomRoleAdminSourceGrant = Readonly<{
  sourceId: string;
  level: InstanceGrantLevel;
  revision: string | null;
}>;
export type CustomRoleAdminCommand =
  | {
      action: "create";
      roleKey: string;
      permissions: readonly BusinessPermission[];
    }
  | {
      action: "update";
      roleKey: string;
      expectedRevision: number;
      permissions: readonly BusinessPermission[];
    }
  | { action: "delete"; roleKey: string; expectedRevision: number }
  | {
      action: "assign";
      email: string;
      expectedRoleKey: string;
      expectedRoleRevision: number | null;
      expectedAssignmentRevision: number;
      roleKey: string;
      roleRevision: number | null;
    }
  | {
      action: "native-approval";
      email: string;
      expectedRoleKey: string;
      expectedRoleRevision: number;
      expectedAssignmentRevision: number;
      sourceId: string;
      sourceRevision: string;
      expectedGrantRevision: string;
      operation: CustomNativeOperation;
      expectedEpoch: string | null;
      expectedApprovalRevision: string | null;
      enable: boolean;
    }
  | {
      action: "source-grant";
      email: string;
      expectedRoleKey: string;
      expectedRoleRevision: number | null;
      expectedAssignmentRevision: number;
      sourceId: string;
      sourceRevision: string;
      expectedLevel: InstanceGrantLevel;
      expectedGrantRevision: string | null;
      level: InstanceGrantLevel;
    }
  | {
      action: "disable";
      email: string;
      expectedRoleKey: string;
      expectedRoleRevision: number;
      expectedAssignmentRevision: number;
    };
export type CustomRoleAdminResult = Readonly<{
  kind:
    | "created"
    | "updated"
    | "deleted"
    | "assigned"
    | "disabled"
    | "source-grant-changed"
    | "native-approval-changed";
}>;
export type CustomRoleAdminNativeApproval = Readonly<{
  sourceId: string;
  operation: CustomNativeOperation;
  epoch: string | null;
  revision: string | null;
  writeHeld: boolean;
  valid: boolean;
}>;
export type CustomRoleAdminTarget = Readonly<{
  email: string;
  roleKey: string;
  roleRevision: number | null;
  assignmentRevision: number;
  grants: readonly CustomRoleAdminSourceGrant[];
  nativeApprovals: readonly CustomRoleAdminNativeApproval[];
}>;
export type CustomRoleAdminSnapshot = Readonly<{
  items: readonly CustomRoleAdminDefinition[];
  targets: readonly CustomRoleAdminTarget[];
  sources: readonly CustomRoleAdminSource[];
  page: number;
  total: number;
}>;
