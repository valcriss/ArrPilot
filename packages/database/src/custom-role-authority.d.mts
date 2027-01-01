import type { DatabaseSync } from "node:sqlite";
export type CustomSourceAuthority = Readonly<{
  actorId: string;
  sourceId: string;
  roleKey: string;
  roleRevision: number;
  assignmentRevision: number;
  instanceLevel: "read" | "write";
  grantRevision: string;
  kind: "sonarr" | "radarr";
  activationId: string | null;
}>;
export function readCustomSourceAuthority(
  db: DatabaseSync,
  input: Readonly<{
    actorId: unknown;
    sourceId: unknown;
    permission: unknown;
    channel: unknown;
    expectedRoleKey: unknown;
    expectedRoleRevision: unknown;
    expectedAssignmentRevision: unknown;
    scopes?: unknown;
    grantSourceIds?: unknown;
  }>,
): CustomSourceAuthority | null;
export function readCustomLibrarySourceIds(
  db: DatabaseSync,
  actorId: string,
): readonly string[] | null;
export function readCurrentCustomObservationAuthority(
  db: DatabaseSync,
  actorId: string,
  sourceId: string,
  permissions: readonly import("@arrpilot/security").BusinessPermission[],
): CustomSourceAuthority | null;
