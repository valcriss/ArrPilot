import type { DatabaseSync } from "node:sqlite";
import type {
  MfaPolicyMode,
  MfaRole,
  MfaFactorState,
  MfaAssurance,
} from "./mfa-policy-model.mjs";
export type MfaAccountSnapshot = Readonly<{
  userId: string;
  role: MfaRole;
  roleRevision: number | null;
  assignmentRevision: number;
  credentialAt: number;
  factor: MfaFactorState;
  factorId: string | null;
  factorConfirmedAt: number | null;
  policy: MfaPolicyMode;
  policyRevision: number;
  active: true;
}>;
export function readMfaPolicy(
  db: DatabaseSync,
): { mode: MfaPolicyMode; revision: number; updatedAtMs: number | null } | null;
export function readAccountMfaState(
  db: DatabaseSync,
  userId: string,
): MfaAccountSnapshot | null;
export function insertSessionAssuranceWithinWriter(
  db: DatabaseSync,
  sessionId: string,
  userId: string,
  assurance: MfaAssurance,
  expectedRoleRevision?: number | null,
): boolean;
export function readSessionAssuranceForResolution(
  db: DatabaseSync,
  sessionId: string,
  userId: string,
): MfaAssurance | null;
export function readLiveSessionAssurance(
  db: DatabaseSync,
  sessionId: string,
  userId: string,
  now: number,
): MfaAssurance | null;
export function insertGrantAssuranceWithinWriter(
  db: DatabaseSync,
  grantDigest: string,
  sessionId: string,
  userId: string,
  now: number,
): boolean;
export function readLiveGrantAssurance(
  db: DatabaseSync,
  grantDigest: string,
  userId: string,
  now: number,
): MfaAssurance | null;
export function readAccountSignInDisposition(
  db: DatabaseSync,
  userId: string,
):
  | "blocked"
  | "mfa-required"
  | "enrollment-required"
  | "password-only-permitted";
