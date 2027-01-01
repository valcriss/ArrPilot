import type { MfaPolicyMode } from "./mfa-policy-model.mjs";
export type MfaPolicyView = Readonly<{
  mode: MfaPolicyMode;
  revision: number;
  updatedAtMs: number | null;
}>;
export type MfaPolicyChange = MfaPolicyView &
  Readonly<{ revokedSessions: number; revokedGrants: number }>;
