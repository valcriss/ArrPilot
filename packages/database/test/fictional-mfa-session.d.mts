import type { DatabaseSync } from "node:sqlite";
export function seedFictionalPasswordCredential(
  db: DatabaseSync,
  actor: string,
  at: number,
): void;
export function seedFictionalConfirmedMfa(
  db: DatabaseSync,
  actor: string,
  at: number,
): void;
export function recordFictionalMfaSession(
  db: DatabaseSync,
  actor: string,
  id: string,
): void;
