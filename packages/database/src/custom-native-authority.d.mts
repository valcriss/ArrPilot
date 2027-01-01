import type { DatabaseSync } from "node:sqlite";
import type { CustomSourceAuthority } from "./custom-role-authority.mjs";
import type { BusinessPermission } from "@arrpilot/security";
export type CustomNativeOperation =
  | "targeted-search"
  | "release-grab"
  | "movie-addition"
  | "series-addition"
  | "episode-monitoring"
  | "movie-monitoring"
  | "series-policy"
  | "season-policy";
export type CustomNativeApproval = CustomSourceAuthority &
  Readonly<{
    operation: CustomNativeOperation;
    permission: BusinessPermission;
    writeEpoch: string | null;
    approvalRevision: string | null;
    approvalValid: boolean;
    connectionRevision: string;
    writeHeld: boolean;
  }>;
export const customNativeOperations: readonly CustomNativeOperation[];
export function readCustomNativeApprovalTarget(
  db: DatabaseSync,
  input: {
    actorId: unknown;
    sourceId: unknown;
    operation: unknown;
    expectedRoleKey: unknown;
    expectedRoleRevision: unknown;
    expectedAssignmentRevision: unknown;
  },
): CustomNativeApproval | null;
export function readCustomNativeWriteAuthority(
  db: DatabaseSync,
  input: {
    actorId: unknown;
    sessionDigest: unknown;
    sourceId: unknown;
    operation: unknown;
    channel: unknown;
    expectedEpoch?: unknown;
    now: unknown;
  },
): CustomNativeApproval | null;

export function changeCustomNativeApprovalWithinWriter(
  db: DatabaseSync,
  expected: CustomNativeApproval,
  enable: boolean,
  now: number,
): CustomNativeApproval | null;

export type CustomNativeWebProof = Readonly<{
  channel: "web";
  roleKey: string;
  roleRevision: number;
  assignmentRevision: number;
}>;
export function customNativeRevisionSuffix(
  authority: CustomNativeApproval,
): readonly unknown[];

export function readCustomNativeReceiptAuthority(
  db: DatabaseSync,
  input: {
    actorId: unknown;
    sessionDigest: unknown;
    sourceId: unknown;
    operation: unknown;
    channel: unknown;
    expectedActivation?: unknown;
    now: unknown;
  },
): CustomNativeApproval | null;
export type CustomCommandWebProof = CustomNativeWebProof &
  Readonly<{
    operation: "targeted-search" | "release-grab";
    sessionDigest: Uint8Array;
    sourceId?: string;
    expectedEpoch?: string;
  }>;
export function captureCustomCommandWebProof(
  raw: unknown,
): CustomCommandWebProof | undefined | null;
export function readCustomCommandAuthority(
  db: DatabaseSync,
  actor: string,
  sourceId: string,
  proof: CustomCommandWebProof,
  write: boolean,
  expectedEpoch?: string,
): CustomNativeApproval | null;
